// Room protocol core shared by BOTH transports: the Cloudflare Durable Object
// (worker/src/index.js) and the local Node server (server/local_ws_server.mjs).
// It is transport-agnostic: every connection is injected as { send(text), close() },
// so the same code path guarantees an identical protocol on both sides.

const CODE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const SLOTS = ['player1', 'player2'];
export const ROOM_CODE_RE = /^[A-Z0-9]{4}$/;
export const MAX_MESSAGE_BYTES = 1 << 20;

export function normalizeRoomCode(value) {
  const code = String(value ?? '').trim().toUpperCase();
  return ROOM_CODE_RE.test(code) ? code : '';
}

export function generateRoomCode() {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, byte => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join('');
}

const CHAT_MAX_LENGTH = 160;
const CHAT_RATE_MS = 400;
const CHAT_HISTORY_LIMIT = 30;

function cleanName(value, fallback) {
  const name = typeof value === 'string' ? value.trim().slice(0, 16) : '';
  return name || fallback;
}

function sanitizeText(value, maxLength) {
  return typeof value === 'string'
    ? value.replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, maxLength)
    : '';
}

function profileFields(profile = {}) {
  const out = {};
  if (profile.username) out.username = profile.username;
  if (profile.avatar) out.avatar = profile.avatar;
  if (profile.points !== null && profile.points !== undefined) out.points = profile.points;
  if (profile.tier) out.tier = profile.tier;
  if (profile.tierId) out.tierId = profile.tierId;
  return out;
}

function slotView(slot) {
  if (!slot) return null;
  const { id, ...rest } = slot;
  return { clientId: id, id, ...rest };
}

export class Room {
  constructor(onStateChange) {
    this.onStateChange = onStateChange;
    this.reset();
  }

  // Fresh state once a room empties out, so a reused code never inherits old members.
  reset() {
    this.clients = new Map(); // live connections keyed by server-generated client id
    this.slots = { player1: null, player2: null }; // { id, name, connected, isAI }
    this.roomId = '';
    this.variant = '8ball';
    this.activeTurn = 0;
    this.challengerQueue = [];
    this.winStreak = 0;
    this.isPublic = true;
    this.lastShotResult = null;
    this.chatHistory = []; // last 30 sanitized chat messages
    this.crazyUsed = { player1: false, player2: false };
  }

  get coinQueue() {
    return this.challengerQueue.map(({ id, name }) => ({ id, name }));
  }

  get aiBackfill() {
    return SLOTS.some(slot => this.slots[slot]?.isAI);
  }

  occupancy() {
    return this.clients.size;
  }

  attach(send, close) {
    const client = {
      id: crypto.randomUUID(), name: '', role: null, joined: false,
      profile: {}, lastChatAt: 0,
      send: text => { try { send(text); } catch { /* socket already gone */ } },
      close: () => { try { close(); } catch { /* socket already gone */ } },
    };
    this.clients.set(client.id, client);
    return client;
  }

  // Every disconnect of a player hands the seat to the AI and tells everyone else.
  detach(client) {
    if (!this.clients.delete(client.id)) return;
    if (!client.joined) return;

    const slot = SLOTS.find(name => this.slots[name]?.id === client.id);
    if (slot) {
      Object.assign(this.slots[slot], { connected: false, isAI: true });
      this.takeover('disconnect', slot);
    } else {
      this.challengerQueue = this.challengerQueue.filter(entry => entry.id !== client.id);
    }
    this.broadcastState();
  }

  receive(client, text) {
    if (!this.clients.has(client.id)) return;
    let msg;
    try { msg = JSON.parse(text); } catch { return; }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return;

    if (msg.type === 'join') return this.join(client, msg);
    if (!client.joined) return; // everything else requires a completed join

    switch (msg.type) {
      case 'aim_sync':
      case 'shot_commit':
      case 'shot_result':
        return this.relay(client, msg);
      case 'emote':
        return this.emote(client, msg);
      case 'queue_join':
      case 'queue_leave':
        return this.updateCoinQueue(client, msg.type.slice(6));
      case 'match_complete':
        return this.complete(client, msg.winnerRole);
      case 'danmaku_event':
      case 'chat':
        return this.chat(client, msg);
      case 'crazy_danmaku':
        return this.crazyDanmaku(client);
      case 'spectator_nudge':
        return this.broadcast({ type: 'spectator_nudge', fromName: client.name, kind: msg.kind });
      case 'coin_queue':
        return this.updateCoinQueue(client, msg.action);
      case 'request_ai_takeover':
        return this.takeover(msg.reason === 'timeout' ? 'timeout' : 'manual');
      case 'rematch':
        return this.rematch(client);
      case 'ping':
        return client.send(JSON.stringify({ type: 'pong', ts: Number.isFinite(msg.ts) ? msg.ts : Date.now() }));
      default:
    }
  }

  join(client, msg) {
    if (client.joined) return;
    if (!this.clients.has(client.id)) return;

    client.name = cleanName(msg.name ?? msg.nickname, '台球客');
    const points = Number(msg.points);
    client.profile = {
      username: sanitizeText(msg.username, 32),
      avatar: sanitizeText(msg.avatar, 64),
      points: Number.isFinite(points) ? Math.max(0, Math.floor(points)) : null,
      tier: sanitizeText(msg.tier, 24),
      tierId: sanitizeText(msg.tierId, 24),
    };
    if (!this.slots.player1 && !this.slots.player2) {
      if (typeof msg.isPublic === 'boolean') this.isPublic = msg.isPublic;
      this.variant = msg.variant === 'snooker' ? 'snooker' : '8ball';
    }

    // Priority: my own disconnected seat, then any AI-backfilled seat, then a free seat.
    const seat = SLOTS.find(name => this.slots[name] && !this.slots[name].connected &&
        this.slots[name].id === msg.clientId) ||
      SLOTS.find(name => this.slots[name] && !this.slots[name].connected && this.slots[name].isAI) ||
      SLOTS.find(name => !this.slots[name]);

    if (seat) {
      if (seat === 'player1' && this.slots.player1?.id !== msg.clientId) this.winStreak = 0;
      this.slots[seat] = {
        id: client.id, name: client.name, connected: true, isAI: false,
        ...profileFields(client.profile),
      };
      this.challengerQueue = this.challengerQueue.filter(entry => entry.id !== client.id);
    }
    client.joined = true;
    client.role = seat || 'spectator';
    this.broadcastState(client);
  }

  relay(client, msg) {
    const out = { ...msg, type: msg.type, fromRole: client.role };
    this.sendToOthers(client, out);

    if (msg.type === 'shot_result' && client.role !== 'spectator') {
      if (msg.nextTurn === 0 || msg.nextTurn === 1) this.activeTurn = msg.nextTurn;
      if (msg.rematch) this.crazyUsed = { player1: false, player2: false };
      this.lastShotResult = out;
      this.broadcastState();
    }
  }

  emote(client, msg) {
    this.broadcast({
      type: 'emote', fromRole: client.role, fromName: client.name,
      emoteId: msg.emoteId, label: msg.label, emoji: msg.emoji,
    });
  }

  chat(client, msg) {
    const now = Date.now();
    if (now - client.lastChatAt < CHAT_RATE_MS) return;
    const text = sanitizeText(msg.text, CHAT_MAX_LENGTH);
    if (!text) return;
    client.lastChatAt = now;
    if (msg.type === 'danmaku_event') {
      return this.broadcast({ type: msg.type, text, style: sanitizeText(msg.style, 24) || 'gold', ts: now });
    }
    const rawColor = typeof msg.color === 'string' ? msg.color.trim() : '';
    const color = rawColor && /^(?:#(?:[0-9a-f]{3}|[0-9a-f]{6})|gold|white|red|blue|green|yellow|pink|cyan|purple|orange)$/i.test(rawColor)
      ? rawColor : undefined;
    const message = {
      danmaku: msg.danmaku !== false, color,
      id: crypto.randomUUID(),
      senderId: client.id,
      nickname: client.name,
      avatar: client.profile.avatar ?? '',
      tier: client.profile.tier ?? '',
      role: client.role,
      text,
      ts: now,
    };
    const quickPhraseId = sanitizeText(msg.quickPhraseId, 32);
    if (quickPhraseId) message.quickPhraseId = quickPhraseId;
    this.chatHistory.push(message);
    if (this.chatHistory.length > CHAT_HISTORY_LIMIT) {
      this.chatHistory = this.chatHistory.slice(-CHAT_HISTORY_LIMIT);
    }
    this.broadcast({ type: 'chat', message, danmaku: message.danmaku, color });
  }

  crazyDanmaku(client) {
    if (!SLOTS.includes(client.role)) {
      return client.send(JSON.stringify({ type: 'error', message: '仅对战选手可使用疯狂弹幕' }));
    }
    if (this.crazyUsed[client.role]) {
      return client.send(JSON.stringify({ type: 'error', message: '本局疯狂弹幕已使用' }));
    }
    this.crazyUsed[client.role] = true;
    this.broadcast({ type: 'crazy_danmaku', fromRole: client.role, fromName: client.name, ts: Date.now() });
    this.broadcastState();
  }

  updateCoinQueue(client, action) {
    if (client.role !== 'spectator') return;
    const queued = this.challengerQueue.some(entry => entry.id === client.id);
    if (action === 'join' && !queued) this.challengerQueue.push(this.challenger(client));
    if (action === 'leave' && queued) this.challengerQueue = this.challengerQueue.filter(entry => entry.id !== client.id);
    this.broadcastState();
  }

  challenger(client) {
    return { id: client.id, name: client.name, tier: client.profile.tier, avatar: client.profile.avatar };
  }

  complete(client, winnerRole) {
    if (!SLOTS.includes(client.role) || !SLOTS.includes(winnerRole)) return;
    const winner = this.clients.get(this.slots[winnerRole]?.id);
    const loser = this.clients.get(this.slots[winnerRole === 'player1' ? 'player2' : 'player1']?.id);
    if (!winner || !loser) return;
    this.winStreak = winnerRole === 'player1' ? this.winStreak + 1 : 1;
    winner.role = 'player1';
    this.slots.player1 = this.slots[winnerRole];
    loser.role = 'spectator';
    this.slots.player2 = null;
    if (this.challengerQueue.length) {
      const next = this.clients.get(this.challengerQueue.shift().id);
      this.challengerQueue.push(this.challenger(loser));
      next.role = 'player2';
      this.slots.player2 = { id: next.id, name: next.name, connected: true, isAI: false, ...profileFields(next.profile) };
    }
    this.activeTurn = 0;
    this.lastShotResult = null;
    this.crazyUsed = { player1: false, player2: false };
    this.broadcastState();
  }

  // Only an empty seat can be handed to the AI; a connected human is never replaced.
  takeover(reason, currentSlot) {
    const slot = currentSlot || SLOTS.find(name => !this.slots[name]);
    if (!slot) return;
    if (!currentSlot) this.slots[slot] = { id: `ai:${slot}`, name: '电脑补位', connected: false, isAI: true };
    for (const target of this.clients.values()) {
      target.send(JSON.stringify({
        type: 'ai_takeover', slot, reason, roomState: this.roomState(target),
      }));
    }
  }

  rematch(client) {
    this.activeTurn = 0;
    this.lastShotResult = null;
    this.crazyUsed = { player1: false, player2: false };
    this.broadcast({ type: 'rematch', fromRole: client.role, fromName: client.name });
    this.broadcastState();
  }

  roomState(client, withHistory = false) {
    const spectators = [...this.clients.values()].filter(member => member.joined && member.role === 'spectator');
    return {
      type: 'room_state',
      roomId: this.roomId,
      role: client.role,
      clientId: client.id,
      variant: this.variant,
      players: { player1: slotView(this.slots.player1), player2: slotView(this.slots.player2) },
      spectators: spectators.map(member => ({ clientId: member.id, id: member.id, name: member.name, ...profileFields(member.profile) })),
      spectatorCount: spectators.length,
      coinQueue: this.coinQueue,
      challengerQueue: this.challengerQueue.map(entry => ({ ...entry })),
      winStreak: this.winStreak,
      isPublic: this.isPublic,
      activeTurn: this.activeTurn,
      aiBackfill: this.aiBackfill,
      crazyUsed: { ...this.crazyUsed },
      chatHistory: this.chatHistory.map(entry => ({ ...entry })),
      // Sent only on join so a late joiner can rebuild the table.
      ...(withHistory && this.lastShotResult ? { lastShotResult: this.lastShotResult } : {}),
    };
  }

  broadcast(message) {
    const text = JSON.stringify(message);
    for (const client of this.clients.values()) if (client.joined) client.send(text);
  }

  sendToOthers(client, message) {
    const text = JSON.stringify(message);
    for (const other of this.clients.values()) {
      if (other.joined && other.id !== client.id) other.send(text);
    }
  }

  notifyLobby() {
    if (!this.onStateChange) return;
    const { roomId, variant, isPublic, winStreak, slots } = this;
    const player1 = slots.player1?.connected ? slots.player1 : null;
    const player2 = slots.player2?.connected ? slots.player2 : null;
    const spectators = [...this.clients.values()].filter(c => c.role === 'spectator').length;
    this.onStateChange({ roomId, variant, isPublic, winStreak, player1, player2, spectators,
      occupancy: spectators + Number(!!player1) + Number(!!player2), queueCount: this.challengerQueue.length });
  }

  broadcastState(historyClient = null) {
    this.notifyLobby();
    for (const client of this.clients.values()) {
      if (client.joined) client.send(JSON.stringify(this.roomState(client, client === historyClient)));
    }
  }
}
