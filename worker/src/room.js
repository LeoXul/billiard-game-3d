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

function cleanName(value, fallback) {
  const name = typeof value === 'string' ? value.trim().slice(0, 16) : '';
  return name || fallback;
}

function slotView(slot) {
  return slot ? { ...slot } : null;
}

export class Room {
  constructor() {
    this.reset();
  }

  // Fresh state once a room empties out, so a reused code never inherits old members.
  reset() {
    this.clients = new Map(); // live connections keyed by server-generated client id
    this.slots = { player1: null, player2: null }; // { id, name, connected, isAI }
    this.roomId = '';
    this.variant = '8ball';
    this.activeTurn = 0;
    this.coinQueue = [];
    this.lastShotResult = null;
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
      this.coinQueue = this.coinQueue.filter(entry => entry.id !== client.id);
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

    client.name = cleanName(msg.name, '台球客');
    if (this.occupancy() === 1 && !this.slots.player1 && !this.slots.player2) {
      this.variant = msg.variant === 'snooker' ? 'snooker' : '8ball';
    }

    // Priority: my own disconnected seat, then any AI-backfilled seat, then a free seat.
    const seat = SLOTS.find(name => this.slots[name] && !this.slots[name].connected &&
        this.slots[name].id === msg.clientId) ||
      SLOTS.find(name => this.slots[name] && !this.slots[name].connected && this.slots[name].isAI) ||
      SLOTS.find(name => !this.slots[name]);

    if (seat) {
      this.slots[seat] = { id: client.id, name: client.name, connected: true, isAI: false };
      this.coinQueue = this.coinQueue.filter(entry => entry.id !== client.id);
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

  updateCoinQueue(client, action) {
    if (client.role !== 'spectator') return;
    const queued = this.coinQueue.some(entry => entry.id === client.id);
    if (action === 'join' && !queued) this.coinQueue.push({ id: client.id, name: client.name });
    if (action === 'leave' && queued) this.coinQueue = this.coinQueue.filter(entry => entry.id !== client.id);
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
      spectators: spectators.map(member => ({ id: member.id, name: member.name })),
      spectatorCount: spectators.length,
      coinQueue: this.coinQueue.map(entry => ({ ...entry })),
      activeTurn: this.activeTurn,
      aiBackfill: this.aiBackfill,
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

  broadcastState(historyClient = null) {
    for (const client of this.clients.values()) {
      if (client.joined) client.send(JSON.stringify(this.roomState(client, client === historyClient)));
    }
  }
}
