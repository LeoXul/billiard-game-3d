// Online room client. Transport only: it connects, keeps the last room_state and
// relays messages to the handlers. Game logic stays in app.js.

const AIM_THROTTLE_MS = 100;
const CONNECT_TIMEOUT_MS = 10000;
const KEEPALIVE_MS = 25000;
const LOCAL_WS_URL = 'ws://127.0.0.1:8767/ws';
const LOCAL_API_BASE = 'http://127.0.0.1:8767';

// ?ws= override > local dev server > same-origin wss in production.
export function resolveWsUrl(search = globalThis.location?.search ?? '', hostname = globalThis.location?.hostname ?? '', host = globalThis.location?.host ?? '', protocol = globalThis.location?.protocol ?? 'https:') {
  const forced = new URLSearchParams(search).get('ws');
  if (forced) {
    try {
      const url = new URL(forced);
      if (url.protocol === 'ws:' || url.protocol === 'wss:' || url.protocol === 'http:' || url.protocol === 'https:') {
        if (!url.pathname || url.pathname === '/') url.pathname = '/ws';
        if (url.protocol === 'http:') url.protocol = 'ws:';
        else if (url.protocol === 'https:') url.protocol = 'wss:';
        return url.toString();
      }
    } catch { /* use the literal override */ }
    return forced;
  }
  if (hostname === '127.0.0.1' || hostname === 'localhost') return LOCAL_WS_URL;
  const scheme = String(protocol || 'https:').startsWith('http:') ? 'ws:' : 'wss:';
  return `${scheme}//${host}/ws`;
}

// ?api= override > origin of ?ws= (dev harness) > local dev server > same-origin in production.
export function resolveApiBase(search = globalThis.location?.search ?? '', hostname = globalThis.location?.hostname ?? '', host = globalThis.location?.host ?? '', protocol = globalThis.location?.protocol ?? 'https:') {
  const params = new URLSearchParams(search);
  const forced = params.get('api');
  if (forced) return forced.replace(/\/+$/, '');
  const ws = params.get('ws');
  if (ws) {
    try {
      const url = new URL(ws);
      if (url.protocol === 'ws:' || url.protocol === 'wss:') {
        return `${url.protocol === 'wss:' ? 'https:' : 'http:'}//${url.host}`;
      }
    } catch { /* fall through to the default */ }
  }
  if (hostname === '127.0.0.1' || hostname === 'localhost') return LOCAL_API_BASE;
  const scheme = String(protocol || 'https:').endsWith(':') ? protocol : `${protocol}:`;
  return `${scheme}//${host}`;
}

// ---- Account / points REST API --------------------------------------------------------------

function tokenOf(value) {
  if (typeof value === 'string') return value;
  return value?.token ?? value?.guestToken ?? null;
}

export function detectClientDevice() {
  const view = globalThis.window ?? globalThis;
  return view.matchMedia?.('(pointer: coarse)').matches || view.innerWidth <= 900 ||
    /Mobi|Android|iPhone|iPad/i.test(view.navigator?.userAgent ?? '') ? 'mobile' : 'desktop';
}

async function apiRequest(path, { method = 'GET', body, token } = {}) {
  const headers = { 'X-Client-Device': detectClientDevice() };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${resolveApiBase()}${path}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  let data = null;
  try { data = await response.json(); } catch { /* non-JSON error body */ }
  if (!response.ok) {
    const error = new Error(data?.error || `http_${response.status}`);
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

export function apiLobby() {
  return apiRequest('/api/lobby');
}

export function apiLobbyHeartbeat(payload = {}) {
  return apiRequest('/api/lobby/heartbeat', { method: 'POST', body: payload });
}

export function apiQuickMatchJoin(payload = {}) {
  return apiRequest('/api/matchmaking/join', { method: 'POST', body: payload });
}

export function apiQuickMatchPoll(ticketId) {
  return apiRequest('/api/matchmaking/poll?ticketId=' + encodeURIComponent(ticketId));
}

export function apiPublicConfig() {
  return apiRequest('/api/config/public');
}

export function apiGlobalChat(since) {
  const query = Number.isFinite(since) ? '?since=' + encodeURIComponent(String(since)) : '';
  return apiRequest('/api/chat/global' + query);
}

export function apiSendGlobalChat(payload = {}, token) {
  return apiRequest('/api/chat/global', { method: 'POST', body: payload, token: tokenOf(token) });
}

export function apiRegister(payload = {}, guestToken) {
  const { username, password, nickname, avatar, upgradeToken, ...rest } = payload || {};
  const body = { username, password, ...(nickname !== undefined ? { nickname } : {}),
    ...(avatar !== undefined ? { avatar } : {}), ...rest };
  const token = tokenOf(guestToken) || tokenOf(upgradeToken) || tokenOf(body.guestToken);
  delete body.upgradeToken;
  delete body.guestToken;
  return apiRequest('/api/auth/register', { method: 'POST', body, token });
}

export function apiLogin(payload = {}) {
  const { username, password } = payload || {};
  return apiRequest('/api/auth/login', { method: 'POST', body: { username, password } });
}

export function apiGuest(payload = {}) {
  const { nickname, avatar } = payload || {};
  const body = { ...(nickname !== undefined ? { nickname } : {}), ...(avatar !== undefined ? { avatar } : {}) };
  return apiRequest('/api/auth/guest', { method: 'POST', body });
}

export function apiMe(token) {
  return apiRequest('/api/auth/me', { token: tokenOf(token) });
}

// Accepts both the contract order (token, payload) and (payload, token).
export function apiReportMatch(tokenOrPayload, payloadOrToken = {}) {
  const firstIsToken = typeof tokenOrPayload === 'string' ||
    tokenOrPayload?.token !== undefined || tokenOrPayload?.guestToken !== undefined;
  const body = { ...(firstIsToken ? payloadOrToken : tokenOrPayload) };
  const token = tokenOf(firstIsToken ? tokenOrPayload : payloadOrToken) || tokenOf(body.guestToken);
  delete body.token;
  delete body.guestToken;
  return apiRequest('/api/match/report', { method: 'POST', body, token });
}

export function apiLeaderboard() {
  return apiRequest('/api/leaderboard');
}

export function generateRoomCode() {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, byte => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'[byte % 36]).join('');
}

function shareUrlFor(roomId) {
  const location = globalThis.location;
  if (!location?.href) return `?room=${roomId}`;
  const url = new URL(location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('room', roomId);
  return url.toString();
}

export function safeUuid() {
  const cryptoObj = globalThis.crypto;
  if (typeof cryptoObj?.randomUUID === 'function') {
    return cryptoObj.randomUUID();
  }
  if (typeof cryptoObj?.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    cryptoObj.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  let time = Date.now();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, ch => {
    const r = (time + Math.random() * 16) % 16 | 0;
    time = Math.floor(time / 16);
    return (ch === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export function createNetClient(handlers = {}) {
  const clientId = safeUuid();
  const emit = (name, payload) => {
    try { handlers[name]?.(payload); } catch (err) { console.error(`[net] ${name} handler failed`, err); }
  };

  let socket = null;
  let pending = null; // resolve/reject of the in-flight connect
  let matchTimer = null;
  let keepalive = null;
  let aimTimer = null;
  let lastAimAt = 0;
  let queuedAim = null;
  let lastChatSignature = '';

  const state = {
    status: 'idle', roomId: null, role: null, clientId: null, variant: null, players: { player1: null, player2: null },
    spectatorCount: 0, coinQueue: [], challengerQueue: [], winStreak: 0, aiBackfill: false, activeTurn: 0,
    crazyUsed: { player1: false, player2: false }, chatHistory: [],
  };

  function setStatus(status) {
    if (state.status === status) return;
    state.status = status;
    emit('onStatusChange', status);
  }

  function resetState() {
    clearTimeout(matchTimer);
    clearInterval(keepalive);
    clearTimeout(aimTimer);
    matchTimer = keepalive = aimTimer = null;
    pending = null;
    queuedAim = null;
    lastAimAt = 0;
    lastChatSignature = '';
    Object.assign(state, {
      status: 'idle', roomId: null, role: null, clientId: null, variant: null, players: { player1: null, player2: null },
      spectatorCount: 0, coinQueue: [], challengerQueue: [], winStreak: 0, aiBackfill: false, activeTurn: 0,
      crazyUsed: { player1: false, player2: false }, chatHistory: [],
    });
  }

  function send(payload) {
    if (socket?.readyState === 1) socket.send(JSON.stringify(payload));
  }

  function shareUrl() {
    return state.roomId ? shareUrlFor(state.roomId) : null;
  }

  function applyRoomState(msg) {
    state.roomId = msg.roomId ?? state.roomId;
    state.role = msg.role ?? null;
    state.clientId = msg.clientId ?? state.clientId;
    state.variant = msg.variant ?? null;
    state.players = msg.players ?? state.players;
    state.spectatorCount = msg.spectatorCount ?? 0;
    state.coinQueue = msg.coinQueue ?? [];
    state.challengerQueue = Array.isArray(msg.challengerQueue) ? msg.challengerQueue : state.coinQueue;
    state.winStreak = Number(msg.winStreak) || 0;
    state.aiBackfill = !!msg.aiBackfill;
    state.activeTurn = msg.activeTurn ?? 0;
    if (msg.crazyUsed && typeof msg.crazyUsed === 'object') {
      state.crazyUsed = { player1: !!msg.crazyUsed.player1, player2: !!msg.crazyUsed.player2 };
    }
    if (Array.isArray(msg.chatHistory)) {
      state.chatHistory = msg.chatHistory.slice(-30);
      const signature = state.chatHistory.map(entry => entry?.id ?? entry?.ts).join(',');
      if (signature !== lastChatSignature) {
        lastChatSignature = signature;
        emit('onChatHistory', state.chatHistory);
      }
    }
  }

  function handleIncoming(msg) {
    switch (msg.type) {
      case 'room_state': {
        applyRoomState(msg);
        if (pending) {
          clearTimeout(pending.timer);
          const { resolve } = pending;
          pending = null;
          resolve({ roomId: state.roomId, role: state.role, shareUrl: shareUrl() });
        }
        // Quick match: a human opponent arrived, so stop waiting for the AI.
        if (state.players?.player2?.connected && !state.players.player2.isAI) {
          clearTimeout(matchTimer);
          matchTimer = null;
        }
        return emit('onRoomState', msg);
      }
      case 'aim_sync': return emit('onAimSync', msg);
      case 'shot_commit': return emit('onShotCommit', msg);
      case 'shot_result': return emit('onShotResult', msg);
      case 'emote': return emit('onEmote', msg);
      case 'danmaku_event': return emit('onDanmakuEvent', msg);
      case 'crazy_danmaku': return emit('onCrazyDanmaku', msg);
      case 'error': return emit('onError', msg);
      case 'rematch': return emit('onRematch', msg);
      case 'chat': {
        const message = msg.message;
        if (message) {
          if (msg.danmaku !== undefined) message.danmaku ??= msg.danmaku;
          if (msg.color !== undefined) message.color ??= msg.color;
          state.chatHistory = [...state.chatHistory, message].slice(-30);
          lastChatSignature = state.chatHistory.map(entry => entry?.id ?? entry?.ts).join(',');
          emit('onChatHistory', state.chatHistory);
        }
        return emit('onChat', message);
      }
      case 'spectator_nudge': return emit('onSpectatorNudge', msg);
      case 'ai_takeover':
        if (msg.roomState) applyRoomState(msg.roomState);
        return emit('onAITakeover', msg);
      default:
    }
  }

  function open(room, { name, variant, avatar, points, tier, tierId, username } = {}) {
    disconnect();
    return new Promise((resolve, reject) => {
      const url = `${resolveWsUrl()}?room=${encodeURIComponent(room)}`;
      const ws = (socket = new WebSocket(url));
      setStatus('connecting');
      pending = {
        resolve,
        reject,
        timer: setTimeout(() => {
          ws.close();
          failPending(new Error('connect_timeout'));
        }, CONNECT_TIMEOUT_MS),
      };
      ws.onopen = () => {
        setStatus('connected');
        send({ type: 'join', name, variant, clientId, avatar, points, tier, tierId, username });
        keepalive = setInterval(() => send({ type: 'ping' }), KEEPALIVE_MS);
      };
      ws.onmessage = event => {
        let msg;
        try { msg = JSON.parse(event.data); } catch { return; }
        if (msg && typeof msg === 'object') handleIncoming(msg);
      };
      ws.onerror = () => {
        if (socket !== ws) return;
        setStatus('error');
        failPending(new Error('connection_failed'));
      };
      ws.onclose = () => {
        if (socket !== ws) return;
        clearInterval(keepalive);
        clearTimeout(aimTimer);
        aimTimer = keepalive = null;
        queuedAim = null;
        socket = null;
        if (state.status !== 'error') setStatus('closed');
        failPending(new Error('connection_closed'));
      };
    });
  }

  function failPending(err) {
    if (!pending) return;
    const { reject } = pending;
    clearTimeout(pending.timer);
    pending = null;
    reject(err);
  }

  async function quickMatch({ name, variant, timeoutMs = 10000 } = {}) {
    const result = await open('new', { name, variant });
    if (state.players?.player2?.connected && !state.players.player2.isAI) return result; // opponent is already here
    matchTimer = setTimeout(() => {
      matchTimer = null;
      if (!state.players?.player2?.connected) send({ type: 'request_ai_takeover', reason: 'timeout' });
    }, timeoutMs);
    return result;
  }

  function disconnect() {
    if (!socket && state.status === 'idle' && !pending) return;
    clearTimeout(matchTimer);
    matchTimer = null;
    failPending(new Error('disconnected'));
    const ws = socket;
    socket = null; // ignore the late close event of this socket
    resetState();
    if (ws) {
      try { ws.close(1000, 'client_left'); } catch { /* already closed */ }
      ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null;
    }
    setStatus('disconnected');
  }

  function sendChat(text, quickPhraseId, opts) {
    const payload = typeof text === 'object' && text !== null
      ? { type: 'chat', text: text.text, quickPhraseId: text.quickPhraseId }
      : { type: 'chat', text, quickPhraseId };
    payload.danmaku = opts?.danmaku ?? text?.danmaku ?? true;
    payload.color = opts?.color ?? text?.color;
    return send(payload);
  }

  function sendAim(aim) {
    queuedAim = aim;
    const flush = () => {
      aimTimer = null;
      lastAimAt = Date.now();
      send({ type: 'aim_sync', ...queuedAim });
      queuedAim = null;
    };
    const wait = lastAimAt + AIM_THROTTLE_MS - Date.now();
    if (wait <= 0 && !aimTimer) return flush();
    if (!aimTimer) aimTimer = setTimeout(flush, Math.max(wait, 0));
  }

  return {
    connect: (options = {}) => open(options.room ?? options.roomId ?? options.code ?? 'new', options),
    createRoom: (options = {}) => open('new', options),
    joinRoom: (roomId, options = {}) => {
      const code = String(roomId ?? '').trim().toUpperCase();
      return code ? open(code, options) : Promise.reject(new Error('invalid_room_code'));
    },
    quickMatch,
    disconnect,
    sendAim,
    sendShotCommit: shot => send({ type: 'shot_commit', ...shot }),
    sendShotResult: result => send({ type: 'shot_result', ...result }),
    sendEmote: emote => send({ type: 'emote', ...emote }),
    sendChat,
    sendQueueJoin: (meta = {}) => send({ type: 'queue_join', ...meta }),
    sendQueueLeave: () => send({ type: 'queue_leave' }),
    sendMatchComplete: winnerRole => send({ type: 'match_complete', winnerRole }),
    sendDanmakuEvent: (text, style = 'gold') => send({ type: 'danmaku_event', text, style }),
    sendCrazyDanmaku: () => send({ type: 'crazy_danmaku' }),
    sendSpectatorNudge: kind => send({ type: 'spectator_nudge', kind }),
    toggleCoinQueue: join => send({ type: 'coin_queue', action: join ? 'join' : 'leave' }),
    requestAITakeover: () => send({ type: 'request_ai_takeover' }),
    ping: () => send({ type: 'ping', ts: Date.now() }),
    getState: () => ({
      connected: socket?.readyState === 1,
      status: state.status,
      roomId: state.roomId,
      role: state.role,
      clientId: state.clientId,
      variant: state.variant,
      shareUrl: shareUrl(),
      spectatorCount: state.spectatorCount,
      coinQueue: state.coinQueue.map(entry => ({ ...entry })),
      challengerQueue: state.challengerQueue.map(entry => ({ ...entry })),
      winStreak: state.winStreak,
      aiBackfill: state.aiBackfill,
      players: state.players,
      activeTurn: state.activeTurn,
      crazyUsed: { ...state.crazyUsed },
      chatHistory: state.chatHistory.map(entry => ({ ...entry })),
    }),
  };
}
