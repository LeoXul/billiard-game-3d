// Zero-dependency local WebSocket server for online rooms (RFC 6455 hand-written on
// node:http). It speaks the exact room protocol of worker/src/room.js because both
// transports load that same protocol core; this file only owns the wire transport.
//
//   GET /ws?room=XXXX  |  /room/XXXX  -> WebSocket upgrade (room omitted or "new" = new code)
//   GET /health                        -> { ok: true, rooms }
//
// Listen: process.env.WS_PORT || 8767 on 127.0.0.1.

import { routeApi } from '../worker/src/index.js';
import { LobbyCore } from '../worker/src/lobby.js';
import { createServer } from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { URL } from 'node:url';
import { Room, generateRoomCode, normalizeRoomCode, MAX_MESSAGE_BYTES } from '../worker/src/room.js';
import { AccountsCore, CORS_HEADERS } from '../worker/src/accounts.js';

const HOST = '127.0.0.1';
const PORT = Number(process.env.WS_PORT) || 8767;
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const OPCODE = { CONTINUATION: 0x0, TEXT: 0x1, BINARY: 0x2, CLOSE: 0x8, PING: 0x9, PONG: 0xa };
const KEEPALIVE_MS = 30000;
const DEAD_AFTER_MS = 75000;

const CORS = CORS_HEADERS;
const rooms = new Map(); // room code -> Room
const connections = new Set();

// ---- Account persistence (server/data/accounts.json) ---------------------------------------

const ACCOUNTS_FILE = process.env.ACCOUNTS_DATA_FILE ||
  join(dirname(fileURLToPath(import.meta.url)), 'data', 'accounts.json');

const accounts = new AccountsCore({
  load: () => {
    try { return JSON.parse(readFileSync(ACCOUNTS_FILE, 'utf8')); }
    catch (err) { if (err.code === 'ENOENT') return null; throw err; }
  },
  save: data => {
    mkdirSync(dirname(ACCOUNTS_FILE), { recursive: true });
    const temp = `${ACCOUNTS_FILE}.${process.pid}.tmp`;
    writeFileSync(temp, JSON.stringify(data, null, 2));
    renameSync(temp, ACCOUNTS_FILE);
  },
  digest: (password, salt) => createHash('sha256').update(`${salt}:${password}`).digest('hex'),
});

const configFile = ACCOUNTS_FILE + '.config';
function readLobbyStore() {
  try {
    const data = JSON.parse(readFileSync(configFile, 'utf8'));
    if (data && typeof data === 'object' && data.__store === true) return data;
    return data ? { __store: true, config: data } : { __store: true };
  } catch (err) {
    if (err.code === 'ENOENT') return { __store: true };
    throw err;
  }
}
const lobby = new LobbyCore({
  get(key) {
    const store = readLobbyStore();
    return store[key];
  },
  put(key, value) {
    const store = readLobbyStore();
    store[key] = value;
    mkdirSync(dirname(configFile), { recursive: true });
    writeFileSync(configFile, JSON.stringify(store));
  },
}, request => accounts.fetch(request).catch(err => console.warn('Peak update failed', err)));
const adminToken = process.env.ADMIN_TOKEN || 'local-dev-admin';

// ---- Wire format --------------------------------------------------------------------------

function encodeFrame(opcode, payload = Buffer.alloc(0)) {
  const length = payload.length;
  let header;
  if (length < 126) {
    header = Buffer.from([0x80 | opcode, length]);
  } else if (length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeUInt32BE(0, 2);
    header.writeUInt32BE(length, 6);
  }
  return Buffer.concat([header, payload]);
}

// Returns null while the buffer holds less than one whole frame.
function decodeFrame(buffer) {
  if (buffer.length < 2) return null;
  const fin = (buffer[0] & 0x80) !== 0;
  const opcode = buffer[0] & 0x0f;
  const masked = (buffer[1] & 0x80) !== 0;
  let length = buffer[1] & 0x7f;
  let offset = 2;
  if (length === 126) {
    if (buffer.length < 4) return null;
    length = buffer.readUInt16BE(2);
    offset = 4;
  } else if (length === 127) {
    if (buffer.length < 10) return null;
    if (buffer.readUInt32BE(2) !== 0) throw new ProtocolError(1009, 'frame too large');
    length = buffer.readUInt32BE(6);
    offset = 10;
  }
  if (length > MAX_MESSAGE_BYTES) throw new ProtocolError(1009, 'message too large');
  const maskKey = masked ? buffer.subarray(offset, offset + 4) : null;
  if (masked) offset += 4;
  if (buffer.length < offset + length) return null;

  const payload = Buffer.alloc(length);
  for (let i = 0; i < length; i++) payload[i] = buffer[offset + i] ^ (masked ? maskKey[i & 3] : 0);
  return { fin, opcode, masked, payload, consumed: offset + length };
}

class ProtocolError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// ---- Connection ---------------------------------------------------------------------------

class Connection {
  constructor(socket, room, head) {
    this.socket = socket;
    this.room = room;
    this.buffer = Buffer.alloc(0);
    this.fragments = null; // { opcode, chunks } while a fragmented message is incoming
    this.closeSent = false;
    this.closed = false;
    this.lastSeen = Date.now();
    this.member = room.attach(text => this.write(OPCODE.TEXT, Buffer.from(text)), () => this.close(1001, 'server_shutdown'));

    socket.setNoDelay(true);
    socket.on('data', chunk => this.onData(chunk));
    socket.on('end', () => { this.destroy(); socket.end(); });
    socket.on('error', () => this.destroy());
    socket.on('close', () => this.destroy());
    connections.add(this);
    if (head?.length) this.onData(head);
  }

  write(opcode, payload) {
    if (!this.closed) this.socket.write(encodeFrame(opcode, payload));
  }

  close(code, reason) {
    if (this.closed) return;
    const payload = Buffer.alloc(2 + Buffer.byteLength(reason));
    payload.writeUInt16BE(code, 0);
    payload.write(reason, 2);
    if (!this.closeSent) {
      this.closeSent = true;
      this.write(OPCODE.CLOSE, payload);
    }
    this.socket.end();
    setTimeout(() => this.socket.destroy(), 1000).unref();
    this.destroy();
  }

  // Releases the room seat right away; the socket itself is torn down by the timer above.
  destroy() {
    if (this.closed) return;
    this.closed = true;
    connections.delete(this);
    this.room.detach(this.member);
    if (!this.room.occupancy()) rooms.delete(this.room.roomId);
  }

  onData(chunk) {
    this.lastSeen = Date.now();
    this.buffer = Buffer.concat([this.buffer, chunk]);
    try {
      this.drain();
    } catch (err) {
      this.close(err instanceof ProtocolError ? err.code : 1002, 'protocol_error');
    }
  }

  drain() {
    for (let frame = decodeFrame(this.buffer); frame && !this.closed; frame = decodeFrame(this.buffer)) {
      this.buffer = this.buffer.subarray(frame.consumed);
      if (!frame.masked) throw new ProtocolError(1002, 'client frames must be masked'); // RFC 6455 §5.1
      this.handle(frame);
    }
  }

  handle(frame) {
    const control = (frame.opcode & 0x8) !== 0;
    if (control && (!frame.fin || frame.payload.length > 125)) throw new ProtocolError(1002, 'bad control frame');
    if (frame.payload.length > MAX_MESSAGE_BYTES) throw new ProtocolError(1009, 'message too large');

    switch (frame.opcode) {
      case OPCODE.PING:
        return this.write(OPCODE.PONG, frame.payload);
      case OPCODE.PONG:
        return;
      case OPCODE.CLOSE:
        return this.close(frame.payload.length >= 2 ? frame.payload.readUInt16BE(0) : 1000, 'bye');
      case OPCODE.TEXT:
      case OPCODE.BINARY:
        if (this.fragments) throw new ProtocolError(1002, 'unexpected data frame during fragmentation');
        if (frame.fin) return this.deliver(frame.opcode, frame.payload);
        this.fragments = { opcode: frame.opcode, chunks: [frame.payload] };
        return;
      case OPCODE.CONTINUATION:
        if (!this.fragments) throw new ProtocolError(1002, 'unexpected continuation frame');
        this.fragments.chunks.push(frame.payload);
        if (Buffer.concat(this.fragments.chunks).length > MAX_MESSAGE_BYTES) throw new ProtocolError(1009, 'message too large');
        if (frame.fin) {
          const message = this.fragments;
          this.fragments = null;
          return this.deliver(message.opcode, Buffer.concat(message.chunks));
        }
        return;
      default:
        throw new ProtocolError(1002, 'unknown opcode');
    }
  }

  deliver(opcode, payload) {
    if (opcode === OPCODE.TEXT) this.room.receive(this.member, payload.toString('utf8'));
    // Binary frames are not part of the room protocol and are ignored.
  }
}

// ---- HTTP + handshake ----------------------------------------------------------------------

function sendJson(res, status, body) {
  const data = body === null ? '' : JSON.stringify(body);
  res.writeHead(status, { ...CORS, 'Content-Type': 'application/json; charset=utf-8' });
  res.end(data);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

function rejectUpgrade(socket, status, text) {
  socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nAccess-Control-Allow-Origin: *\r\n\r\n`);
}

function getRoom(code, isPublic) {
  let room = rooms.get(code);
  if (!room) {
    room = new Room(snapshot => lobby.updateRoom(snapshot));
    room.isPublic = isPublic;
    room.roomId = code;
    rooms.set(code, room);
  }
  return room;
}

function onUpgrade(req, socket, head) {
  const url = new URL(req.url, `http://${HOST}`);
  let raw;
  if (url.pathname === '/ws') {
    raw = url.searchParams.get('room') ?? '';
  } else {
    const match = /^\/room\/([^/]+)\/?$/.exec(url.pathname);
    if (!match) return rejectUpgrade(socket, '404 Not Found', '');
    raw = match[1];
  }

  let code = normalizeRoomCode(raw);
  if (!raw.trim() || raw.trim().toUpperCase() === 'NEW') {
    do code = generateRoomCode(); while (rooms.has(code));
  } else if (!code) {
    return rejectUpgrade(socket, '400 Bad Request', '');
  }

  const key = req.headers['sec-websocket-key'];
  if (String(req.headers.upgrade).toLowerCase() !== 'websocket' || typeof key !== 'string' ||
      !/^[A-Za-z0-9+/]{22}==$/.test(key)) {
    return rejectUpgrade(socket, '400 Bad Request', '');
  }
  if (req.headers['sec-websocket-version'] !== '13') {
    socket.end('HTTP/1.1 426 Upgrade Required\r\nSec-WebSocket-Version: 13\r\nConnection: close\r\n\r\n');
    return;
  }

  const accept = createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n` +
    'Access-Control-Allow-Origin: *\r\n\r\n',
  );
  new Connection(socket, getRoom(code, url.searchParams.get('isPublic') !== 'false'), head);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${HOST}`);
  const pathname = url.pathname;
  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS);
    return res.end();
  }
  if (['/admin', '/admin/', '/admin.html'].includes(pathname)) {
    try {
      const html = readFileSync(new URL('../admin.html', import.meta.url));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(html);
    } catch { return sendJson(res, 404, { error: 'not_found' }); }
  }
  if (pathname.startsWith('/api/')) {
    try {
      const body = req.method === 'POST' ? await readBody(req) : '';
      const headers = { ...req.headers };
      if (!headers['x-forwarded-for'] && req.socket?.remoteAddress) {
        headers['x-forwarded-for'] = req.socket.remoteAddress;
      }
      const request = new Request(url, { method: req.method, headers, body: body || undefined });
      const result = await routeApi(request, accounts, lobby, adminToken, timingSafeEqual);
      res.writeHead(result.status, Object.fromEntries(result.headers));
      return res.end(await result.text());
    } catch (err) {
      console.error('[accounts] request failed', err);
      return sendJson(res, 500, { error: 'internal_error' });
    }
  }
  if (pathname === '/health') {
    const live = [...rooms.values()].filter(room => room.occupancy() > 0).length;
    return sendJson(res, 200, { ok: true, rooms: live });
  }
  if (pathname === '/ws' || pathname.startsWith('/room/')) {
    return sendJson(res, 426, { error: 'websocket_required' });
  }
  return sendJson(res, 404, { error: 'not_found' });
});

server.on('upgrade', onUpgrade);

const keepalive = setInterval(() => {
  const now = Date.now();
  lobby.prune(now);
  for (const room of rooms.values()) room.notifyLobby();
  for (const connection of [...connections]) {
    if (now - connection.lastSeen > DEAD_AFTER_MS) connection.close(1001, 'heartbeat_timeout');
    else connection.write(OPCODE.PING, Buffer.alloc(0));
  }
}, KEEPALIVE_MS);
keepalive.unref();

server.listen(PORT, HOST, () => {
  console.log(`WebSocket 服务已启动：ws://${HOST}:${PORT}/ws (健康检查 http://${HOST}:${PORT}/health)`);
});
