// Online room client. Transport only: it connects, keeps the last room_state and
// relays messages to the handlers. Game logic stays in app.js.

const AIM_THROTTLE_MS = 100;
const CONNECT_TIMEOUT_MS = 10000;
const KEEPALIVE_MS = 25000;
const LOCAL_WS_URL = 'ws://127.0.0.1:8767/ws';

// ?ws= override > local dev server > same-origin wss in production.
export function resolveWsUrl(search = globalThis.location?.search ?? '', hostname = globalThis.location?.hostname ?? '', host = globalThis.location?.host ?? '') {
  const forced = new URLSearchParams(search).get('ws');
  if (forced) return forced;
  if (hostname === '127.0.0.1' || hostname === 'localhost') return LOCAL_WS_URL;
  return `wss://${host}/ws`;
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

export function createNetClient(handlers = {}) {
  const clientId = crypto.randomUUID();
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

  const state = {
    status: 'idle', roomId: null, role: null, clientId: null, variant: null, players: { player1: null, player2: null },
    spectatorCount: 0, coinQueue: [], aiBackfill: false, activeTurn: 0,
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
    Object.assign(state, {
      status: 'idle', roomId: null, role: null, clientId: null, variant: null, players: { player1: null, player2: null },
      spectatorCount: 0, coinQueue: [], aiBackfill: false, activeTurn: 0,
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
    state.aiBackfill = !!msg.aiBackfill;
    state.activeTurn = msg.activeTurn ?? 0;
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
      case 'spectator_nudge': return emit('onSpectatorNudge', msg);
      case 'ai_takeover':
        if (msg.roomState) applyRoomState(msg.roomState);
        return emit('onAITakeover', msg);
      default:
    }
  }

  function open(room, { name, variant } = {}) {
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
        send({ type: 'join', name, variant, clientId });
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
      aiBackfill: state.aiBackfill,
      players: state.players,
      activeTurn: state.activeTurn,
    }),
  };
}
