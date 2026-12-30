import {
  apiLobby, apiLobbyHeartbeat, apiPublicConfig, apiQuickMatchJoin, apiQuickMatchPoll, detectClientDevice,
  safeUuid,
} from './net.js';

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (tag === 'button') node.type = 'button';
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function ensure(parent, id, tag, text, className) {
  const existing = document.getElementById(id);
  if (existing) return existing;
  const node = element(tag, text, className);
  node.id = id;
  parent.append(node);
  return node;
}

function playerLabel(player) {
  if (!player) return '等待入座';
  const tier = player.tier?.label ?? player.tier;
  return (player.name || player.nickname || '游客') + (tier ? ' · ' + tier : '');
}

export function createLobbyUI({
  getProfile, getVariant, onJoinRoom, onStartQuickAIMatch, onSelectCamera, onQueueToggle, onShowToast,
} = {}) {
  const clientId = getProfile?.()?.clientId || safeUuid();
  const listeners = new AbortController();
  const listen = (node, type, handler) => node.addEventListener(type, handler, { signal: listeners.signal });
  const destroyed = () => listeners.signal.aborted;
  const modal = ensure(document.body, 'lobby-modal', 'div', '', 'modal-backdrop');
  modal.hidden = true;
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', '在线大厅');
  const card = modal.querySelector('.modal-card') || ensure(modal, 'lobby-card', 'section', '', 'modal-card glass');
  const header = card.querySelector('header') || ensure(card, 'lobby-header', 'header');
  if (!header.querySelector('h2')) header.prepend(element('h2', '在线大厅'));
  const pill = ensure(header, 'lobby-online-pill', 'span', '在线 — 人', 'tier-badge');
  const dismiss = ensure(header, 'lobby-close-btn', 'button', '×');
  dismiss.setAttribute('aria-label', '关闭大厅');
  const quick = ensure(card, 'btn-quick-match', 'button', '一键快速匹配', 'primary');
  const countdown = ensure(card, 'lobby-match-status', 'span');
  countdown.setAttribute('role', 'status');
  const reload = ensure(card, 'lobby-refresh-btn', 'button', '刷新房间');
  const rooms = ensure(card, 'lobby-rooms-list', 'div');
  const hud = ensure(document.body, 'koth-hud', 'div', '', 'glass');
  if (!document.getElementById('koth-streak')) hud.append('守擂连胜 ');
  const streak = ensure(hud, 'koth-streak', 'span');
  if (!document.getElementById('koth-queue-count')) hud.append(' · 攻擂队列 ');
  const count = ensure(hud, 'koth-queue-count', 'span');
  const queueButton = ensure(hud, 'btn-koth-queue', 'button', '加入攻擂队列');
  const cameras = ensure(document.body, 'spectator-cam-bar', 'div', '', 'glass');
  const banner = ensure(document.body, 'site-announcement-bar', 'div');
  banner.hidden = true;
  for (const [bar, position] of [[hud, 'top: 3rem'], [cameras, 'bottom: 5rem'], [banner, 'top: 0']]) {
    if (!bar.className || bar.className === 'glass') {
      bar.style.cssText += `;position:fixed;left:50%;transform:translateX(-50%);z-index:7;
        width:max-content;max-width:96vw;padding:6px 12px;text-align:center;${position}`;
    }
  }
  Object.assign(banner.style, { background: 'linear-gradient(100deg,#33230c,#61451b,#33230c)',
    color: '#ffe098', borderBottom: '1px solid #d7ab54', overflowWrap: 'anywhere' });

  let queued = false;
  function updateRoomState(state = {}) {
    if (destroyed()) return;
    const connected = state?.connected ?? (state?.status === 'connected');
    hud.hidden = !connected;
    cameras.hidden = queueButton.hidden = !connected || state.role !== 'spectator';
    if (!connected) return;
    const queue = state.challengerQueue ?? state.coinQueue ?? [];
    streak.textContent = '🔥' + (state.winStreak ?? 0);
    count.textContent = String(queue.length);
    count.title = queue.map(entry => entry.name || entry.nickname || '游客').join('、');
    queued = !!state.clientId && queue.some(entry => (entry.clientId ?? entry.id) === state.clientId);
    queueButton.textContent = queued ? '取消排队' : '加入攻擂队列';
  }
  updateRoomState();
  listen(queueButton, 'click', () => onQueueToggle?.(!queued));
  for (const [mode, label] of [['top', '俯视'], ['fpv', '选手视角'], ['free', '自由视角']]) {
    const button = cameras.querySelector(`[data-mode="${mode}"],[data-camera="${mode}"]`)
      || ensure(cameras, 'spectator-cam-' + mode, 'button', label);
    button.dataset.mode = mode;
    listen(button, 'click', () => onSelectCamera?.(mode));
  }

  function roomRow(room) {
    const row = element('article', '', 'lobby-room');
    row.style.cssText = 'border-top:1px solid #ffffff24;margin-top:12px;padding-top:12px;overflow-wrap:anywhere';
    const badge = element('span', room.variant === 'snooker' ? '斯诺克' : '8球', 'tier-badge');
    const crown = room.winStreak ? ' 👑🔥' + room.winStreak : '';
    const names = playerLabel(room.player1) + crown + ' vs ' + playerLabel(room.player2);
    const watch = element('button', '观战');
    const challenge = element('button', '排队攻擂');
    watch.dataset.room = challenge.dataset.room = room.roomId;
    challenge.dataset.queue = 'true';
    row.append(element('strong', '#' + room.roomId + ' '), badge, element('p', names),
      `观战 ${room.spectatorCount ?? room.spectators ?? 0} · 排队 ${room.queueCount ?? 0} `, watch, challenge);
    return row;
  }

  listen(rooms, 'click', event => {
    const button = event.target.closest('button[data-room]');
    if (!button) return;
    close();
    onJoinRoom?.(button.dataset.room, button.dataset.queue ? { spectate: true, autoQueue: true } : { spectate: true });
  });

  function showOnline(data) {
    if (!destroyed() && data?.onlineCount != null) pill.textContent = '在线 ' + data.onlineCount + ' 人';
  }

  let revision = 0;
  async function refresh() {
    const current = ++revision;
    try {
      const data = await apiLobby();
      if (destroyed() || current !== revision) return;
      showOnline(data);
      rooms.replaceChildren(...(data.rooms || []).map(roomRow));
      if (!rooms.childElementCount) rooms.textContent = '暂无公开房间，试试一键快速匹配吧！';
    } catch {
      if (!destroyed() && current === revision) rooms.textContent = '大厅加载失败，请刷新重试';
    }
  }

  async function refreshConfig() {
    try {
      const { announcement, event } = await apiPublicConfig();
      if (destroyed()) return;
      const parts = [];
      if (announcement) parts.push('📢 ' + announcement);
      if (event?.active) parts.push(`🏆 ${event.name} · ${event.multiplier ?? 1}x 积分`);
      banner.textContent = parts.join('　·　');
      banner.hidden = !parts.length;
    } catch { /* Keep the last successful announcement. */ }
  }

  let match = null;
  function cancelMatch() {
    if (!match) return;
    clearInterval(match.poll);
    clearInterval(match.tick);
    clearTimeout(match.timeout);
    match = null;
    quick.textContent = '一键快速匹配';
    countdown.textContent = '';
  }

  async function startQuickMatch() {
    if (match || destroyed()) return;
    if (modal.hidden) open();
    const variant = getVariant?.() || '8ball';
    const profile = getProfile?.() || {};
    const attempt = match = {};
    quick.textContent = '取消匹配';
    countdown.textContent = '正在连接…';
    function accept(result) {
      if (match !== attempt || !result?.matched || !result.roomId) return false;
      close();
      onJoinRoom?.(result.roomId, { spectate: false });
      return true;
    }

    let result;
    try {
      result = await apiQuickMatchJoin({ variant, clientId, name: profile.name || profile.nickname || '游客',
        tier: profile.tier?.label ?? profile.tier ?? '' });
      if (!result?.matched && !result?.ticketId) throw new Error('missing_ticket');
    } catch {
      if (match !== attempt) return;
      cancelMatch();
      onShowToast?.('匹配连接失败，请重试');
      return;
    }
    if (match !== attempt || accept(result)) return;
    let seconds = 10;
    const display = () => { countdown.textContent = `正在匹配真人对手… ${seconds}s`; };
    display();
    attempt.tick = setInterval(() => { seconds--; display(); }, 1000);
    attempt.poll = setInterval(async () => {
      if (attempt.pending) return;
      attempt.pending = true;
      const response = await apiQuickMatchPoll(result.ticketId).catch(() => null);
      attempt.pending = false;
      accept(response);
    }, 1200);
    attempt.timeout = setTimeout(() => {
      close();
      onShowToast?.('暂未匹配到真人，已为你安排同段位 AI 对手！');
      onStartQuickAIMatch?.(variant);
    }, 10000);
  }

  let refreshTimer;
  function open() {
    if (destroyed()) return;
    modal.hidden = false;
    quick.focus();
    clearInterval(refreshTimer);
    refreshTimer = setInterval(refresh, 15000);
    return refresh();
  }

  function close() {
    modal.hidden = true;
    cancelMatch();
    clearInterval(refreshTimer);
    revision++;
  }

  listen(dismiss, 'click', close);
  listen(reload, 'click', refresh);
  listen(quick, 'click', () => match ? cancelMatch() : startQuickMatch());
  listen(modal, 'click', event => { if (event.target === modal) close(); });
  listen(document, 'keydown', event => { if (!modal.hidden && event.key === 'Escape') close(); });

  function heartbeat() {
    apiLobbyHeartbeat({ clientId, device: detectClientDevice() }).then(showOnline).catch(() => {});
  }
  heartbeat();
  const presenceTimer = setInterval(heartbeat, 30000);
  refreshConfig();

  function destroy() {
    close();
    clearInterval(presenceTimer);
    listeners.abort();
    hud.hidden = cameras.hidden = banner.hidden = true;
  }

  return { open, close, refresh, refreshConfig, updateRoomState, startQuickMatch, destroy };
}
