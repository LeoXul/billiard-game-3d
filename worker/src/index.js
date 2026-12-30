// Cloudflare Workers + Durable Objects entry point.
// GET /ws?room=XXXX            -> WebSocket upgrade for a room
// GET /room/XXXX               -> same
// GET /ws?room=new (or none)   -> server assigns a free 4-char room code
// GET /health                  -> { ok: true }
// The room protocol itself lives in room.js (shared with the local Node server).

import { Room as RoomCore, generateRoomCode, normalizeRoomCode } from './room.js';
import { Accounts, CORS_HEADERS, jsonResponse } from './accounts.js';

export { Accounts };
export { Lobby } from './lobby.js';

const globalObject = binding => binding?.get(binding.idFromName('global'));

async function authorized(header, token, timingSafeEqual) {
  const digest = value => crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  const [expected, actual] = await Promise.all([digest('Bearer ' + token), digest(header || '')]);
  if (timingSafeEqual) return timingSafeEqual(expected, actual);
  if (crypto.subtle.timingSafeEqual) return crypto.subtle.timingSafeEqual(expected, actual);
  const a = new Uint8Array(expected);
  const b = new Uint8Array(actual);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function routeApi(request, accounts, lobby, adminToken, timingSafeEqual) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  const internal = (target, name) => {
    url.pathname = '/internal/' + name;
    return target.fetch(new Request(url, request));
  };
  if (path.startsWith('/api/admin/')) {
    if (!adminToken) return jsonResponse({ error: 'admin_not_configured' }, 503);
    if (!await authorized(request.headers.get('Authorization'), adminToken, timingSafeEqual)) {
      return jsonResponse({ error: 'unauthorized' }, 401);
    }
    switch (request.method + ' ' + path) {
      case 'GET /api/admin/overview': {
        const [live, stats] = await Promise.all([
          internal(lobby, 'overview'), internal(accounts, 'admin/stats'),
        ]);
        if (!live.ok || !stats.ok) return jsonResponse({ error: 'overview_unavailable' }, 503);
        return jsonResponse({ ...await live.json(), ...await stats.json() });
      }
      case 'GET /api/admin/users':
      case 'GET /api/admin/matches':
      case 'POST /api/admin/delete-user': return internal(accounts, path.slice(5));
      case 'POST /api/admin/config': return internal(lobby, 'config');
      case 'POST /api/admin/close-room': return internal(lobby, 'close-room');
      case 'POST /api/admin/clear-chat': return internal(lobby, 'clear-chat');
      default: return jsonResponse({ error: 'not_found' }, 404);
    }
  }
  if (path === '/api/lobby' || path === '/api/lobby/heartbeat' ||
      path === '/api/chat/global' ||
      path.startsWith('/api/matchmaking/') || path === '/api/config/public') {
    return lobby.fetch(request);
  }
  if (request.method === 'POST' && ['/api/match', '/api/match/report'].includes(path)) {
    const { event } = await (await lobby.fetch(new Request('https://lobby.internal/api/config/public'))).json();
    request = new Request(request);
    request.headers.set('X-Event-Multiplier', String(event.active ? event.multiplier : 1));
  }
  return accounts.fetch(request);
}

// { code: 'A7K2' } | { code: null } for a new room | { error: [status, message] }
function parseRoomRoute(url) {
  let raw;
  if (url.pathname === '/ws') {
    raw = url.searchParams.get('room');
  } else {
    const match = /^\/room\/([^/]+)\/?$/.exec(url.pathname);
    if (!match) return { error: [404, 'not_found'] };
    raw = match[1];
  }
  if (raw === null || raw.trim() === '' || raw.trim().toUpperCase() === 'NEW') return { code: null };
  const code = normalizeRoomCode(raw);
  return code ? { code } : { error: [400, 'invalid_room_code'] };
}

async function openRoom(request, env, code, create) {
  const url = new URL('https://room.internal/ws');
  url.searchParams.set('room', code);
  if (create) url.searchParams.set('create', '1');
  if (new URL(request.url).searchParams.get('isPublic') === 'false') url.searchParams.set('isPublic', 'false');
  return env.ROOM.get(env.ROOM.idFromName(code)).fetch(new Request(url, { headers: request.headers }));
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.protocol === 'http:' && url.hostname === 'pool.leoxulei.com') {
      return Response.redirect('https://' + url.host + url.pathname + url.search, 301);
    }

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
    if (url.pathname === '/health') return jsonResponse({ ok: true, rooms: null, transport: 'cloudflare-workers' });
    if (url.pathname.startsWith('/api/')) {
      return routeApi(request, globalObject(env.ACCOUNTS), globalObject(env.LOBBY), env.ADMIN_TOKEN);
    }
    if (env.ASSETS && !/^\/(api|ws|room|health)(\/|$)/.test(url.pathname)) {
      if (['/admin', '/admin/'].includes(url.pathname)) {
        const res = await env.ASSETS.fetch(new Request(new URL('/admin.html', request.url), request));
        if (res.status < 300 || res.status >= 400 || res.status === 304) return res;
      }
      return env.ASSETS.fetch(request);
    }
    if (url.pathname !== '/ws' && !url.pathname.startsWith('/room/')) return jsonResponse({ error: 'not_found' }, 404);
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return jsonResponse({ error: 'websocket_required' }, 426);
    }

    const route = parseRoomRoute(url);
    if (route.error) return jsonResponse({ error: route.error[1] }, route.error[0]);
    if (route.code) return openRoom(request, env, route.code, false);

    // New room: pick a code that is not in use (the object answers 409 when it is).
    for (let attempt = 0; attempt < 8; attempt++) {
      const response = await openRoom(request, env, generateRoomCode(), true);
      if (response.status !== 409) return response;
    }
    return jsonResponse({ error: 'rooms_busy' }, 503);
  },
};

// Durable Object: one instance per room code. It owns the room state (inherited from
// the shared protocol core) and upgrades the socket into it.
export class Room extends RoomCore {
  constructor(state, env) {
    super(snapshot => {
      const send = async () => {
        await globalObject(env.LOBBY).fetch(new Request('https://lobby.internal/internal/room-update', {
          method: 'POST', body: JSON.stringify(snapshot),
        }));
      };
      this.pending = (this.pending || Promise.resolve()).then(send).catch(err => console.warn('Lobby update failed', err));
      state.waitUntil(this.pending);
      if (snapshot.occupancy && !this.refresh) this.refresh = setInterval(() => this.notifyLobby(), 60000);
      if (!snapshot.occupancy) {
        clearInterval(this.refresh);
        this.refresh = null;
      }
    });
    this.roomId = '';
  }

  async fetch(request) {
    const url = new URL(request.url);
    const code = normalizeRoomCode(url.searchParams.get('room'));
    if (!code) return new Response(null, { status: 404 });
    if (url.searchParams.get('create') === '1' && this.occupancy() > 0) return new Response(null, { status: 409 });
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('WebSocket required', { status: 426 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();
    if (!this.roomId) {
      this.roomId = code;
      this.isPublic = url.searchParams.get('isPublic') !== 'false';
    }

    const member = this.attach(
      text => server.send(text),
      () => server.close(1011, 'room_error'),
    );
    server.addEventListener('message', event => {
      if (typeof event.data !== 'string') return;
      try { this.receive(member, event.data); } catch { /* a malformed frame never kills the room */ }
    });
    const leave = () => {
      this.detach(member);
      if (!this.occupancy()) this.reset(); // a reused code starts clean
    };
    server.addEventListener('close', leave);
    server.addEventListener('error', leave);

    return new Response(null, { status: 101, webSocket: client, headers: CORS_HEADERS });
  }
}
