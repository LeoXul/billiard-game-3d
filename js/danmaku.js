// Floating bullet-comment (danmaku) overlay constrained to the upper safe band.
// Renders exclusively via textContent (XSS-safe) and auto-throttles to protect WebGL FPS.

const STORAGE_KEY = 'billiard_danmaku_enabled';
const LANE_COUNT = 6;
const MAX_ACTIVE = 24;
const MAX_QUEUE = 48;
const MAX_TEXT_LENGTH = 120;
const SAFE_COLOR_RE = /^(?:#(?:[0-9a-f]{3}|[0-9a-f]{6})|gold|white|red|blue|green|yellow|pink|cyan|purple|orange)$/i;

function readStoredEnabled() {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (raw === 'false' || raw === '0') return false;
    return true;
  } catch {
    return true;
  }
}

function writeStoredEnabled(value) {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, value ? 'true' : 'false');
  } catch {
    // Storage unavailable (private browsing / restricted iframe).
  }
}

function sanitizeText(value, maxLength = MAX_TEXT_LENGTH) {
  return String(value ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLength);
}

function safeColor(value) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  return SAFE_COLOR_RE.test(trimmed) ? trimmed : '';
}

export function createDanmakuOverlay(containerEl) {
  let enabled = readStoredEnabled();
  let destroyed = false;
  let drainTimer = null;
  let laneCursor = 0;

  const laneBusyUntil = new Array(LANE_COUNT).fill(0);
  const activeItems = new Map();
  const queue = [];

  if (containerEl) {
    containerEl.style.pointerEvents = 'none';
    containerEl.dataset.enabled = String(enabled);
  }

  function pickLane(now) {
    for (let offset = 0; offset < LANE_COUNT; offset++) {
      const idx = (laneCursor + offset) % LANE_COUNT;
      if (laneBusyUntil[idx] <= now) {
        laneCursor = (idx + 1) % LANE_COUNT;
        return idx;
      }
    }
    return -1;
  }

  function earliestLaneTime() {
    let earliest = Infinity;
    for (let i = 0; i < LANE_COUNT; i++) {
      if (laneBusyUntil[i] < earliest) earliest = laneBusyUntil[i];
    }
    return earliest;
  }

  function scheduleDrain(delayMs = 160) {
    if (destroyed || drainTimer !== null || !queue.length) return;
    drainTimer = setTimeout(() => {
      drainTimer = null;
      drainQueue();
    }, Math.max(80, Math.min(delayMs, 2000)));
  }

  function removeItem(el) {
    const fallbackTimer = activeItems.get(el);
    if (fallbackTimer !== undefined) clearTimeout(fallbackTimer);
    if (activeItems.delete(el)) {
      el.remove();
      if (queue.length) scheduleDrain(80);
    }
  }

  function spawn(entry, lane, now) {
    if (!containerEl || destroyed || !enabled) return false;
    const { text, opts } = entry;
    const isGold = Boolean(opts.gold || opts.style === 'gold');
    const el = document.createElement('div');
    el.className = 'danmaku-item' + (isGold ? ' gold' : '') + (opts.isEvent ? ' event' : '');
    if (opts.style && opts.style !== 'gold' && /^[a-z0-9_-]{1,24}$/i.test(opts.style)) {
      el.classList.add('style-' + opts.style.toLowerCase());
    }

    if (opts.tier) {
      const tierText = sanitizeText(opts.tier, 20);
      if (tierText) {
        const tierSpan = document.createElement('span');
        tierSpan.className = 'danmaku-tier';
        tierSpan.textContent = tierText;
        el.appendChild(tierSpan);
      }
    }

    if (opts.author) {
      const authorText = sanitizeText(opts.author, 20);
      if (authorText) {
        const authorSpan = document.createElement('span');
        authorSpan.className = 'danmaku-author';
        authorSpan.textContent = authorText + '：';
        el.appendChild(authorSpan);
      }
    }

    const bodySpan = document.createElement('span');
    bodySpan.className = 'danmaku-text';
    bodySpan.textContent = text;
    el.appendChild(bodySpan);

    const color = safeColor(opts.color);
    if (color && !isGold) el.style.color = color;

    // Distribute 6 non-overlapping horizontal lanes across the safe band.
    const laneTopPct = 3 + lane * (94 / LANE_COUNT);
    el.style.top = laneTopPct.toFixed(2) + '%';

    const visibleChars = text.length + (opts.author ? String(opts.author).length + 1 : 0);
    const baseDuration = isGold ? 9.2 : 7.6;
    const durationSec = Math.min(11.5, baseDuration + Math.min(2.2, visibleChars * 0.045) + (lane % 3) * 0.35);
    el.style.setProperty('--dm-duration', durationSec.toFixed(2) + 's');

    // Reserve the lane until the bullet tail clears the right entry zone.
    const clearanceMs = Math.min(3600, Math.max(1350, 1050 + visibleChars * 68));
    laneBusyUntil[lane] = now + clearanceMs;

    const reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const cleanupDelay = reducedMotion ? 3200 : Math.ceil(durationSec * 1000) + 900;
    const fallbackTimer = setTimeout(() => removeItem(el), cleanupDelay);
    activeItems.set(el, fallbackTimer);
    containerEl.appendChild(el);
    el.addEventListener('animationend', () => removeItem(el), { once: true });
    return true;
  }

  function drainQueue() {
    if (destroyed || !enabled || !containerEl) return;
    const now = Date.now();
    while (queue.length && activeItems.size < MAX_ACTIVE) {
      const lane = pickLane(now);
      if (lane < 0) {
        scheduleDrain(Math.max(120, earliestLaneTime() - now));
        return;
      }
      const next = queue.shift();
      spawn(next, lane, now);
    }
    if (queue.length) scheduleDrain(250);
  }

  function enqueue(entry) {
    if (queue.length >= MAX_QUEUE) {
      const dropIndex = queue.findIndex(item => !item.opts.priority);
      queue.splice(dropIndex >= 0 ? dropIndex : 0, 1);
    }
    if (entry.opts.priority) queue.unshift(entry);
    else queue.push(entry);
  }

  function emit(text, opts = {}) {
    if (destroyed || !enabled || !containerEl) return false;
    const clean = sanitizeText(text);
    if (!clean) return false;

    const normalizedOpts = opts && typeof opts === 'object' ? opts : {};
    const entry = { text: clean, opts: normalizedOpts };
    const now = Date.now();

    if (activeItems.size < MAX_ACTIVE) {
      const lane = pickLane(now);
      if (lane >= 0) return spawn(entry, lane, now);
    }

    enqueue(entry);
    scheduleDrain(Math.max(120, earliestLaneTime() - now));
    return true;
  }

  function emitEvent(text, style = 'gold') {
    const resolvedStyle = typeof style === 'string' && style.trim() ? style.trim() : 'gold';
    return emit(text, {
      gold: resolvedStyle === 'gold',
      style: resolvedStyle,
      isEvent: true,
      priority: true,
    });
  }

  function clear() {
    queue.length = 0;
    if (drainTimer !== null) {
      clearTimeout(drainTimer);
      drainTimer = null;
    }
    laneBusyUntil.fill(0);
    for (const [el, timer] of activeItems) {
      clearTimeout(timer);
      el.remove();
    }
    activeItems.clear();
  }

  function setEnabled(bool) {
    enabled = Boolean(bool);
    writeStoredEnabled(enabled);
    if (containerEl) containerEl.dataset.enabled = String(enabled);
    if (!enabled) clear();
    return enabled;
  }

  function isEnabled() {
    return enabled;
  }

  function toggle() {
    return setEnabled(!enabled);
  }

  function destroy() {
    destroyed = true;
    clear();
  }

  return {
    emit,
    emitEvent,
    setEnabled,
    isEnabled,
    toggle,
    clear,
    destroy,
  };
}
