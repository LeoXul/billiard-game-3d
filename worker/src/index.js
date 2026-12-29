// Cloudflare Workers + Durable Objects entry point.
// GET /ws?room=XXXX            -> WebSocket upgrade for a room
// GET /room/XXXX               -> same
// GET /ws?room=new (or none)   -> server assigns a free 4-char room code
// GET /health                  -> { ok: true }
// The room protocol itself lives in room.js (shared with the local Node server).

import { Room as RoomCore, generateRoomCode, normalizeRoomCode } from './room.js';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': '*',
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
  });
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
  const inner = new Request(`https://room.internal/ws?room=${code}${create ? '&create=1' : ''}`, {
    headers: request.headers,
  });
  return env.ROOM.get(env.ROOM.idFromName(code)).fetch(inner);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
    if (url.pathname === '/health') return json({ ok: true, rooms: null, transport: 'cloudflare-workers' });
    if (url.pathname !== '/ws' && !url.pathname.startsWith('/room/')) return json({ error: 'not_found' }, 404);
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return json({ error: 'websocket_required' }, 426);
    }

    const route = parseRoomRoute(url);
    if (route.error) return json({ error: route.error[1] }, route.error[0]);
    if (route.code) return openRoom(request, env, route.code, false);

    // New room: pick a code that is not in use (the object answers 409 when it is).
    for (let attempt = 0; attempt < 8; attempt++) {
      const response = await openRoom(request, env, generateRoomCode(), true);
      if (response.status !== 409) return response;
    }
    return json({ error: 'rooms_busy' }, 503);
  },
};

// Durable Object: one instance per room code. It owns the room state (inherited from
// the shared protocol core) and upgrades the socket into it.
export class Room extends RoomCore {
  constructor() {
    super();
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
    if (!this.roomId) this.roomId = code;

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
