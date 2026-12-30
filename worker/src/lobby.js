import { generateRoomCode, normalizeRoomCode } from './room.js';
import { jsonResponse } from './accounts.js';

const clean = value => typeof value === 'string' ? value.replace(/[<>\x00-\x1f]/g, '').trim().slice(0, 256) : '';
const ok = fields => jsonResponse({ ok: true, ...fields });
const invalid = () => jsonResponse({ error: 'invalid_request' }, 400);

export class LobbyCore {
  constructor(storage, onPeak) {
    this.onPeak = onPeak;
    this.rooms = new Map();
    this.closed = new Map();
    this.presence = new Map();
    this.tickets = new Map();
    this.storage = storage;
    this.config = { announcement: '', event: { active: false, name: '', multiplier: 1 } };
    this.ready = Promise.resolve(storage?.get('config')).then(value => {
      if (value) this.config = value;
    });
  }

  prune(now) {
    for (const [map, ttl] of [[this.rooms, 120000], [this.closed, 120000], [this.presence, 60000], [this.tickets, 30000]]) {
      for (const [key, entry] of map) if (now - entry.updatedAt > ttl) map.delete(key);
    }
  }

  recordPeak() {
    if (!this.onPeak) return;
    const day = Math.floor((Date.now() + 28800000) / 86400000);
    const onlineCount = this.onlineCount();
    if (day === this.day && onlineCount <= this.peak) return;
    this.day = day;
    this.peak = onlineCount;
    const request = new Request('https://accounts.internal/internal/admin/peak', {
      method: 'POST', body: JSON.stringify({ onlineCount }),
    });
    this.onPeak(request);
  }

  updateRoom(snapshot) {
    const { roomId, variant, isPublic = true, player1, player2, spectators = 0,
      queueCount = 0, winStreak = 0 } = snapshot;
    if (snapshot.deleted || snapshot.occupancy === 0) {
      this.closed.delete(roomId);
      return this.rooms.delete(roomId);
    }
    // Keep an admin-removed room unlisted through refreshes until it empties.
    if (this.closed.has(roomId)) {
      this.closed.set(roomId, { updatedAt: Date.now() });
      return;
    }
    const player = p => p ? { name: p.name, tier: p.tier || '' } : null;
    this.rooms.set(roomId, { roomId, variant, isPublic, player1: player(player1), player2: player(player2),
      spectators, queueCount, winStreak, status: player1 && player2 ? 'playing' : 'waiting', updatedAt: Date.now() });
    this.recordPeak();
  }

  onlineCount() {
    // Heartbeats reporting a room overlap with its live WebSocket occupants.
    const counts = new Map();
    for (const { roomId } of this.presence.values()) counts.set(roomId, (counts.get(roomId) || 0) + 1);
    for (const room of this.rooms.values()) {
      const occupants = Number(!!room.player1) + Number(!!room.player2) + room.spectators;
      counts.set(room.roomId, Math.max(occupants, counts.get(room.roomId) || 0));
    }
    return [...counts.values()].reduce((sum, count) => sum + count, 0);
  }

  join(body, now) {
    const clientId = clean(body.clientId);
    if (!clientId) return invalid();
    const variant = clean(body.variant) || '8ball';
    let opponent;
    for (const [ticketId, ticket] of this.tickets) {
      if (ticket.matched) continue;
      if (ticket.clientId === clientId) {
        if (ticket.variant === variant) return ok({ matched: false, ticketId, waitMs: now - ticket.updatedAt });
        this.tickets.delete(ticketId);
      } else if (ticket.variant === variant) opponent ??= ticket;
    }
    if (!opponent) {
      const ticketId = crypto.randomUUID();
      this.tickets.set(ticketId, { clientId, variant, updatedAt: now });
      return ok({ matched: false, ticketId, waitMs: 0 });
    }
    const reserved = new Set([...this.tickets.values()].map(t => t.roomId));
    let roomId;
    do roomId = generateRoomCode(); while (this.rooms.has(roomId) || this.closed.has(roomId) || reserved.has(roomId));
    Object.assign(opponent, { matched: true, roomId, waitMs: now - opponent.updatedAt, updatedAt: now });
    return ok({ matched: true, roomId, role: 'player2' });
  }

  async fetch(request) {
    await this.ready;
    const url = new URL(request.url);
    const body = request.method === 'POST' ? await request.json().catch(() => null) : {};
    if (!body || typeof body !== 'object' || Array.isArray(body)) return invalid();
    const now = Date.now();
    this.prune(now);
    switch (request.method + ' ' + url.pathname) {
      case 'GET /api/lobby':
      case 'GET /internal/overview': {
        const admin = url.pathname === '/internal/overview';
        const rooms = [...this.rooms.values()].filter(room => admin || room.isPublic);
        return ok({ rooms, onlineCount: this.onlineCount(), activeRooms: rooms.length,
          totalSpectators: rooms.reduce((n, room) => n + room.spectators, 0),
          ...(admin && { config: this.config }) });
      }
      case 'POST /api/lobby/heartbeat': {
        const id = clean(body.clientId);
        if (!id) return invalid();
        this.presence.set(id, { updatedAt: now, roomId: normalizeRoomCode(body.roomId), device: clean(body.device) });
        this.recordPeak();
        return ok({ onlineCount: this.onlineCount() });
      }
      case 'POST /internal/room-update':
        this.updateRoom(body);
        return ok();
      case 'POST /internal/close-room': {
        const id = normalizeRoomCode(body.roomId);
        if (!id) return invalid();
        if (this.rooms.delete(id)) this.closed.set(id, { updatedAt: now });
        return ok();
      }
      case 'POST /api/matchmaking/join': return this.join(body, now);
      case 'GET /api/matchmaking/poll': {
        const ticket = this.tickets.get(url.searchParams.get('ticketId'));
        if (!ticket) return jsonResponse({ error: 'ticket_expired' }, 404);
        return ok(ticket.matched ? { matched: true, roomId: ticket.roomId, role: 'player1', waitMs: ticket.waitMs }
          : { matched: false, waitMs: now - ticket.updatedAt });
      }
      case 'GET /api/config/public': return ok(this.config);
      case 'POST /internal/config': {
        const event = { ...this.config.event, ...body.event };
        if (!Number.isFinite(event.multiplier) || event.multiplier <= 0) return invalid();
        const config = { announcement: clean(body.announcement ?? this.config.announcement),
          event: { active: event.active === true, name: clean(event.name), multiplier: event.multiplier } };
        await this.storage?.put('config', config);
        this.config = config;
        return ok(config);
      }
      default: return jsonResponse({ error: 'not_found' }, 404);
    }
  }
}

export class Lobby extends LobbyCore {
  constructor(state, env) {
    super(state.storage, request => {
      const accounts = env.ACCOUNTS.get(env.ACCOUNTS.idFromName('global'));
      state.waitUntil(accounts.fetch(request).catch(err => console.warn('Peak update failed', err)));
    });
  }
}
