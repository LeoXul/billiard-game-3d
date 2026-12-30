// End-to-end test of the online room prototype against server/local_ws_server.mjs.
//   1. Raw WebSocket clients: room roles and every message of the room protocol.
//      (The server loads worker/src/room.js, the same protocol core the Cloudflare worker uses.)
//   2. Hand-written RFC 6455 frames: fragmentation, masking, 64-bit lengths, ping/pong, close.
//   3. js/net.js clients: URL detection, throttled aim, quick-match AI backfill, disconnect.
//   4. Account REST API: tiers, profile shapes, match reports and leaderboard.
//   5. In-room chat & profile carryover.
//
// Run: node verify/net_test.mjs   -> exits 0 only when every check passes.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createServer as createTcpServer, connect as tcpConnect } from 'node:net';
import { request as httpRequest } from 'node:http';
import { randomBytes, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  createNetClient, resolveWsUrl, resolveApiBase,
  apiRegister, apiLogin, apiGuest, apiMe, apiReportMatch, apiLeaderboard,
} from '../js/net.js';

const WAIT_MS = 3000;
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const TIERS = [
  { min: 0, tier: '青铜', tierId: 'bronze' },
  { min: 300, tier: '白银', tierId: 'silver' },
  { min: 700, tier: '黄金', tierId: 'gold' },
  { min: 1300, tier: '铂金', tierId: 'platinum' },
  { min: 2100, tier: '钻石', tierId: 'diamond' },
  { min: 3200, tier: '147宗师', tierId: 'master' },
];
const PROFILE_KEYS = [
  'id', 'username', 'nickname', 'avatar', 'isGuest', 'points', 'tier', 'tierId',
  'wins', 'losses', 'games', 'bestBreak', 'createdAt',
].sort();
let passed = 0;

async function check(label, run) {
  await run();
  passed++;
  console.log(`  ok  ${label}`);
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function until(probe, label, timeout = WAIT_MS) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await probe();
    if (value) return value;
    if (Date.now() > end) throw new Error(`timeout waiting for ${label}`);
    await sleep(10);
  }
}

function expectedTier(points) {
  let found = TIERS[0];
  for (const entry of TIERS) if (points >= entry.min) found = entry;
  return found;
}

function assertProfile(profile) {
  assert.deepEqual(Object.keys(profile).sort(), PROFILE_KEYS);
  const tier = expectedTier(profile.points);
  assert.equal(profile.tier, tier.tier);
  assert.equal(profile.tierId, tier.tierId);
  assert.ok(profile.id);
  assert.equal(typeof profile.isGuest, 'boolean');
  for (const key of ['points', 'wins', 'losses', 'games', 'bestBreak']) {
    assert.ok(Number.isInteger(profile[key]) && profile[key] >= 0, `${key} is a non-negative integer`);
  }
}

function setLocation(base, ws) {
  globalThis.location = {
    href: `${base}/index.html?x=1#top`, origin: base, hostname: '127.0.0.1',
    host: new URL(base).host, pathname: '/index.html', search: `?ws=${ws}`,
  };
}

function freePort() {
  return new Promise(resolve => {
    const probe = createTcpServer();
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

function getBody(url, headers = {}) {
  return new Promise((resolve, reject) => {
    httpRequest(url, { headers }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    }).on('error', reject).end();
  });
}

function requestJson(url, { method = 'GET', body, token } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : JSON.stringify(body);
    const headers = {
      ...(payload !== null ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
    const req = httpRequest(url, { method, headers }, res => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { text += chunk; });
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: text ? JSON.parse(text) : null,
      }));
    });
    req.on('error', reject);
    if (payload === null) req.end(); else req.end(payload);
  });
}

async function startServer() {
  const port = await freePort();
  const accountsFile = `${tmpdir()}/billiard-accounts-${randomBytes(6).toString('hex')}.json`;
  const child = spawn(process.execPath, [fileURLToPath(new URL('../server/local_ws_server.mjs', import.meta.url))], {
    env: { ...process.env, ADMIN_TOKEN: 'test-admin', WS_PORT: String(port), ACCOUNTS_DATA_FILE: accountsFile },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { output += chunk; });
  const exited = new Promise(resolve => child.on('exit', resolve));
  const base = `http://127.0.0.1:${port}`;
  await until(async () => {
    try { return (await getBody(`${base}/health`)).status === 200; } catch { return false; }
  }, 'server start').catch(async error => {
    child.kill();
    throw new Error(`${error.message}\n${output}`);
  });
  return { child, exited, port, base, ws: `ws://127.0.0.1:${port}/ws`, accountsFile };
}

// ---- Built-in WebSocket client with a per-connection message queue -------------------------

function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const conn = { ws, messages: [], waiters: [], closed: false };
    const timer = setTimeout(() => reject(new Error(`connect timeout ${url}`)), WAIT_MS);
    ws.onopen = () => { clearTimeout(timer); resolve(conn); };
    ws.onerror = () => { clearTimeout(timer); reject(new Error(`connect failed ${url}`)); };
    ws.onmessage = event => {
      const msg = JSON.parse(event.data);
      const waiterIndex = conn.waiters.findIndex(waiter => waiter.matches(msg));
      if (waiterIndex >= 0) {
        const [waiter] = conn.waiters.splice(waiterIndex, 1);
        clearTimeout(waiter.timer);
        waiter.resolve(msg);
      } else {
        conn.messages.push(msg);
      }
    };
    ws.onclose = () => {
      conn.closed = true;
      for (const waiter of conn.waiters.splice(0)) {
        clearTimeout(waiter.timer);
        waiter.reject(new Error('socket closed while waiting'));
      }
    };
  });
}

function next(conn, matches, label = 'message') {
  const match = typeof matches === 'function' ? matches : msg => msg.type === matches;
  const queued = conn.messages.find(match);
  if (queued) {
    conn.messages.splice(conn.messages.indexOf(queued), 1);
    return Promise.resolve(queued);
  }
  return new Promise((resolve, reject) => {
    const waiter = { matches: match, resolve, reject, timer: null };
    waiter.timer = setTimeout(() => {
      conn.waiters = conn.waiters.filter(entry => entry !== waiter);
      reject(new Error(`timeout waiting for ${label}`));
    }, WAIT_MS);
    conn.waiters.push(waiter);
  });
}

const send = (conn, msg) => conn.ws.send(JSON.stringify(msg));

function closeSocket(conn) {
  if (!conn || conn.closed) return;
  conn.ws.close();
}

// All sockets of a run, closed by the runner whether it passes or fails.
const sockets = []; // built-in WebSocket connections
const rawSockets = []; // hand-written connections (socket only, no frames parsed)

// ---- Hand-written RFC 6455 client ---------------------------------------------------------

function connectRaw(port) {
  return new Promise((resolve, reject) => {
    const conn = { socket: tcpConnect(port, '127.0.0.1'), chunks: [], frames: [], cursor: 0, ended: false };
    rawSockets.push(conn);
    conn.socket.on('data', chunk => conn.chunks.push(chunk));
    conn.socket.on('end', () => { conn.ended = true; });
    conn.socket.on('error', () => { conn.ended = true; });
    conn.data = () => Buffer.concat(conn.chunks);
    conn.socket.on('connect', () => resolve(conn));
    conn.socket.on('error', reject);
  });
}

async function rawHandshake(port, path, headers = '') {
  const conn = await connectRaw(port);
  const key = randomBytes(16).toString('base64');
  conn.socket.write(
    `GET ${path} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
    `Sec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n${headers}\r\n`,
  );
  const head = await until(() => {
    const index = conn.data().indexOf('\r\n\r\n');
    return index >= 0 ? conn.data().subarray(0, index).toString('utf8') : null;
  }, 'handshake response');
  const [statusLine, ...lines] = head.split('\r\n');
  conn.cursor = Buffer.byteLength(head) + 4; // frames start after the blank line
  return {
    conn,
    status: Number(statusLine.split(' ')[1]),
    headers: Object.fromEntries(lines.map(line => [line.slice(0, line.indexOf(':')).toLowerCase(), line.slice(line.indexOf(':') + 1).trim()])),
    expectedAccept: createHash('sha1').update(key + WS_GUID).digest('base64'),
  };
}

function maskedFrame(opcode, payload, fin = true) {
  const body = Buffer.from(payload, 'utf8');
  const mask = Buffer.from([0x11, 0x22, 0x33, 0x44]);
  let header;
  if (body.length < 126) {
    header = Buffer.from([(fin ? 0x80 : 0) | opcode, 0x80 | body.length]);
  } else if (body.length < 65536) {
    header = Buffer.alloc(4);
    header[1] = 0x80 | 126;
    header.writeUInt16BE(body.length, 2);
  } else {
    header = Buffer.alloc(10);
    header[1] = 0x80 | 127;
    header.writeUInt32BE(body.length, 6);
  }
  header[0] = (fin ? 0x80 : 0) | opcode;
  const masked = Buffer.alloc(body.length);
  for (let i = 0; i < body.length; i++) masked[i] = body[i] ^ mask[i & 3];
  return Buffer.concat([header, mask, masked]);
}

// Server frames are never masked; a masked header (0x80 bit) would be a protocol bug.
function parseServerFrames(buffer) {
  const frames = [];
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const opcode = buffer[offset] & 0x0f;
    assert.equal(buffer[offset + 1] & 0x80, 0, 'server frames must be unmasked');
    let length = buffer[offset + 1] & 0x7f;
    let headerLength = 2;
    if (length === 126) {
      if (offset + 4 > buffer.length) break;
      length = buffer.readUInt16BE(offset + 2);
      headerLength = 4;
    } else if (length === 127) {
      if (offset + 10 > buffer.length) break;
      length = Number(buffer.readBigUInt64BE(offset + 2));
      headerLength = 10;
    }
    if (offset + headerLength + length > buffer.length) break;
    frames.push({ fin: (buffer[offset] & 0x80) !== 0, opcode, payload: buffer.subarray(offset + headerLength, offset + headerLength + length) });
    offset += headerLength + length;
  }
  return { frames, offset };
}

// Waits for the first not-yet-consumed server frame that satisfies predicate.
async function nextRawFrame(conn, predicate, label) {
  return until(() => {
    const { frames, offset } = parseServerFrames(conn.data().subarray(conn.cursor));
    conn.cursor += offset;
    conn.frames.push(...frames);
    const frame = conn.frames.find(predicate) || null;
    if (frame) conn.frames.splice(conn.frames.indexOf(frame), 1);
    return frame;
  }, label);
}

// ---- 1. Room protocol with built-in WebSocket clients --------------------------------------

async function protocolChecks(server) {
  const { base, ws } = server;
  const open = async (path, join) => {
    const conn = await connect(new URL(path, ws).toString());
    sockets.push(conn);
    send(conn, join);
    return conn;
  };
  const liveRooms = async () => JSON.parse((await getBody(`${base}/health`)).body).rooms;
  let roomId, p1Id, specId;

  await check('GET /health returns { ok: true, rooms } and unknown paths 404, both with CORS', async () => {
    const health = await getBody(`${base}/health`);
    assert.equal(health.status, 200);
    assert.equal(health.headers['access-control-allow-origin'], '*');
    assert.deepEqual(JSON.parse(health.body), { ok: true, rooms: 0 });
    const missing = await getBody(`${base}/nope`);
    assert.equal(missing.status, 404);
    assert.equal(missing.headers['access-control-allow-origin'], '*');
  });

  await check('room creation assigns a 4-char code and the player1 role', async () => {
    const p1 = await open('?room=new', { type: 'join', name: '阿强', variant: '8ball' });
    const state = await next(p1, 'room_state');
    roomId = state.roomId;
    p1Id = state.clientId;
    assert.match(roomId, /^[A-Z0-9]{4}$/);
    assert.equal(state.role, 'player1');
    assert.equal(state.variant, '8ball');
    assert.equal(state.activeTurn, 0);
    assert.equal(state.aiBackfill, false);
    assert.equal(state.spectatorCount, 0);
    assert.deepEqual(state.spectators, []);
    assert.deepEqual(state.coinQueue, []);
    assert.deepEqual(state.players, {
      player1: { clientId: p1Id, id: p1Id, name: '阿强', connected: true, isAI: false },
      player2: null,
    });
    assert.deepEqual(state.chatHistory, []);
    assert.equal(p1.messages.length, 0, 'no stray messages after joining');
    assert.equal(await liveRooms(), 1);
  });

  await check('second joiner becomes player2 and the next one a spectator (/room/CODE path)', async () => {
    const p1 = sockets[0];
    const p2 = await open(`?room=${roomId}`, { type: 'join', name: '小美', variant: 'snooker' });
    const spectator = await open(`/room/${roomId}`, { type: 'join', name: '老王' });
    const [s2, s3, s1] = await Promise.all([
      next(p2, 'room_state'),
      next(spectator, 'room_state'),
      next(p1, msg => msg.type === 'room_state' && msg.spectatorCount === 1, 'room_state with spectator'),
    ]);
    assert.equal(s2.role, 'player2');
    assert.equal(s2.variant, '8ball', 'the room keeps the variant chosen by its creator');
    assert.equal(s2.players.player2.name, '小美');
    assert.equal(s3.role, 'spectator');
    specId = s3.clientId;
    assert.equal(s1.spectatorCount, 1);
    assert.deepEqual(s1.spectators, [{ clientId: specId, id: specId, name: '老王' }]);
    assert.equal(s1.players.player1.clientId, p1Id);
    assert.equal(s1.players.player2.connected, true);
  });

  await check('ping is answered with pong', async () => {
    send(sockets[0], { type: 'ping', ts: 123 });
    assert.deepEqual(await next(sockets[0], 'pong'), { type: 'pong', ts: 123 });
  });

  await check('aim_sync from player1 reaches player2 and the spectator, not the sender', async () => {
    const [p1, p2, spectator] = sockets;
    const aim = { type: 'aim_sync', angle: 0.5, spinX: 0.2, spinY: -0.1, elevationDeg: 12, pullback: 0.35, cueId: 'pro', cuePos: { x: 0.1, z: 0.2 } };
    send(p1, aim);
    const expected = { ...aim, fromRole: 'player1' };
    assert.deepEqual(await next(p2, 'aim_sync'), expected);
    assert.deepEqual(await next(spectator, 'aim_sync'), expected);
    await sleep(60);
    assert.equal(p1.messages.filter(msg => msg.type === 'aim_sync').length, 0);
  });

  await check('shot_commit and shot_result are broadcast; the result updates activeTurn in room_state', async () => {
    const [p1, p2, spectator] = sockets;
    const commit = { type: 'shot_commit', shotId: 's1', angle: 1.1, power: 0.7, spinX: 0, spinY: 0.3, elevationDeg: 5, chalkLevel: 80, cueId: 'wood' };
    send(p2, commit);
    assert.deepEqual(await next(p1, 'shot_commit'), { ...commit, fromRole: 'player2' });
    assert.deepEqual(await next(spectator, 'shot_commit'), { ...commit, fromRole: 'player2' });

    const result = { type: 'shot_result', shotId: 's1', balls: [{ id: 0, x: 0.1, z: 0.2 }], rulesSnapshot: { shotCount: 2, currentPlayer: 1 }, nextTurn: 1 };
    send(p2, result);
    assert.deepEqual(await next(p1, 'shot_result'), { ...result, fromRole: 'player2' });
    assert.deepEqual(await next(spectator, 'shot_result'), { ...result, fromRole: 'player2' });
    for (const conn of sockets) {
      const state = await next(conn, msg => msg.type === 'room_state' && msg.activeTurn === 1, 'room_state with activeTurn 1');
      assert.equal(state.activeTurn, 1);
    }
    assert.equal(p2.messages.filter(msg => msg.type === 'shot_result').length, 0, 'the sender only gets room_state back');
  });

  await check('spectator emote and spectator_nudge are echoed to everyone in the room', async () => {
    const spectator = sockets[2];
    const emote = { type: 'emote', emoteId: 'clap', label: '鼓掌 👏', emoji: '👏' };
    send(spectator, emote);
    for (const conn of sockets) assert.deepEqual(await next(conn, 'emote'), { ...emote, fromRole: 'spectator', fromName: '老王' });
    send(spectator, { type: 'spectator_nudge', kind: 'cheer' });
    for (const conn of sockets) assert.deepEqual(await next(conn, 'spectator_nudge'), { type: 'spectator_nudge', fromName: '老王', kind: 'cheer' });
  });

  await check('coin_queue join and leave are reflected in room_state', async () => {
    const spectator = sockets[2];
    send(spectator, { type: 'coin_queue', action: 'join' });
    for (const conn of sockets) assert.deepEqual((await next(conn, msg => msg.type === 'room_state' && msg.coinQueue.length === 1)).coinQueue, [{ id: specId, name: '老王' }]);
    send(spectator, { type: 'coin_queue', action: 'leave' });
    for (const conn of sockets) assert.deepEqual((await next(conn, msg => msg.type === 'room_state' && msg.coinQueue.length === 0)).coinQueue, []);
  });

  await check('a late joiner receives the last shot result to rebuild the table', async () => {
    const late = await open(`?room=${roomId}`, { type: 'join', name: '观众乙' });
    const state = await next(late, 'room_state');
    assert.equal(state.role, 'spectator');
    assert.equal(state.spectatorCount, 2);
    assert.equal(state.lastShotResult.shotId, 's1');
    assert.equal(state.lastShotResult.fromRole, 'player2');
    closeSocket(late);
    await next(sockets[0], msg => msg.type === 'room_state' && msg.spectatorCount === 1);
  });

  await check('rematch resets activeTurn for everyone', async () => {
    send(sockets[1], { type: 'rematch' });
    for (const conn of sockets.slice(0, 3)) {
      assert.deepEqual(await next(conn, 'rematch'), { type: 'rematch', fromRole: 'player2', fromName: '小美' });
      assert.equal((await next(conn, msg => msg.type === 'room_state' && msg.activeTurn === 0)).activeTurn, 0);
    }
  });

  await check('player2 disconnecting triggers an ai_takeover (reason disconnect) to everyone left', async () => {
    const [p1, p2, spectator] = sockets;
    p2.ws.close();
    for (const conn of [p1, spectator]) {
      const takeover = await next(conn, 'ai_takeover');
      assert.equal(takeover.slot, 'player2');
      assert.equal(takeover.reason, 'disconnect');
      assert.equal(takeover.roomState.clientId, conn === p1 ? p1Id : specId, 'room_state is addressed to its recipient');
      assert.deepEqual(takeover.roomState.players.player2, {
        clientId: takeover.roomState.players.player2.clientId,
        id: takeover.roomState.players.player2.id,
        name: '小美', connected: false, isAI: true,
      });
      assert.equal(takeover.roomState.aiBackfill, true);
      assert.equal((await next(conn, msg => msg.type === 'room_state' && msg.aiBackfill)).aiBackfill, true);
    }
    await until(() => p2.closed, 'player2 socket to close');
  });

  await check('a human joining an AI-backfilled seat takes it over', async () => {
    const newbie = await open(`?room=${roomId}`, { type: 'join', name: '新球友' });
    sockets.push(newbie);
    assert.equal((await next(newbie, 'room_state')).role, 'player2');
    const state = await next(sockets[0], msg => msg.type === 'room_state' && msg.players.player2.name === '新球友');
    assert.equal(state.players.player2.isAI, false);
    assert.equal(state.aiBackfill, false);
  });

  await check('request_ai_takeover fills the empty seat (reason timeout) and is a no-op when both seats are taken', async () => {
    const loner = await open('?room=new', { type: 'join', name: '独狼', variant: 'snooker' });
    const state = await next(loner, 'room_state');
    assert.notEqual(state.roomId, roomId);
    assert.equal(state.variant, 'snooker');
    assert.equal(await liveRooms(), 2);

    send(loner, { type: 'request_ai_takeover', reason: 'timeout' });
    const takeover = await next(loner, 'ai_takeover');
    assert.equal(takeover.slot, 'player2');
    assert.equal(takeover.reason, 'timeout');
    assert.equal(takeover.roomState.players.player2.isAI, true);
    assert.equal(takeover.roomState.players.player2.connected, false);

    const partner = await open(`?room=${state.roomId}`, { type: 'join', name: '搭档' });
    sockets.push(partner);
    await next(loner, msg => msg.type === 'room_state' && msg.players.player2.name === '搭档');
    send(loner, { type: 'request_ai_takeover' });
    await sleep(80);
    assert.equal(loner.messages.filter(msg => msg.type === 'ai_takeover').length, 0, 'a connected human is never replaced');
    closeSocket(loner);
    closeSocket(partner);
    await until(async () => (await liveRooms()) === 1, 'empty rooms are removed');
  });

  await check('a plain request_ai_takeover reports reason manual', async () => {
    const solo = await open('?room=new', { type: 'join', name: '独侠' });
    send(solo, { type: 'request_ai_takeover' });
    const takeover = await next(solo, 'ai_takeover');
    assert.equal(takeover.slot, 'player2');
    assert.equal(takeover.reason, 'manual');
    closeSocket(solo);
  });

  for (const conn of sockets) closeSocket(conn);
  await until(async () => (await liveRooms()) === 0, 'all protocol check rooms to close');
}

// ---- 2. Hand-written frames -----------------------------------------------------------------

async function rawFrameChecks(server) {
  const { port } = server;
  const textFrame = frame => frame.opcode === 0x1 && frame.fin;
  let roomCode;
  let roomOwner;

  await check('RFC 6455 handshake answers 101 with the correct Sec-WebSocket-Accept and CORS', async () => {
    const { conn, status, headers, expectedAccept } = await rawHandshake(port, '/ws?room=new');
    roomOwner = conn;
    assert.equal(status, 101);
    assert.equal(headers['sec-websocket-accept'], expectedAccept);
    assert.equal(headers['access-control-allow-origin'], '*');
    // This socket stays open, so the room keeps its player1 for the checks below.
    conn.socket.write(maskedFrame(0x1, JSON.stringify({ type: 'join', name: '原始帧' })));
    const room = JSON.parse((await nextRawFrame(conn, textFrame, 'room_state')).payload.toString('utf8'));
    roomCode = room.roomId;
    assert.equal(room.role, 'player1');
    assert.equal(room.players.player1.name, '原始帧');
  });

  await check('a fragmented masked message is reassembled', async () => {
    const { conn } = await rawHandshake(port, `/room/${roomCode}`);
    const join = JSON.stringify({ type: 'join', name: '分片人🍺' });
    conn.socket.write(Buffer.concat([
      maskedFrame(0x1, join.slice(0, 9), false),
      maskedFrame(0x0, join.slice(9, 20), false),
      maskedFrame(0x0, join.slice(20), true),
    ]));
    const state = JSON.parse((await nextRawFrame(conn, textFrame, 'room_state')).payload.toString('utf8'));
    assert.equal(state.players.player1.name, '原始帧', 'the previous raw player still owns the seat');
    assert.equal(state.role, 'player2');
    assert.equal(state.players.player2.name, '分片人🍺');
    conn.socket.destroy();
    await until(async () => JSON.parse((await getBody(`http://127.0.0.1:${port}/health`)).body).rooms === 1, 'the refused seat to be released');
  });

  await check('protocol ping/pong, coalesced frames and multi-byte payloads over 64 KiB', async () => {
    const { conn } = await rawHandshake(port, `/ws?room=${roomCode}`);
    conn.socket.write(maskedFrame(0x1, JSON.stringify({ type: 'join', name: '大量' })));
    await nextRawFrame(conn, textFrame, 'room_state');
    conn.socket.write(maskedFrame(0x9, 'hb'));
    const pong = await nextRawFrame(conn, frame => frame.opcode === 0xa, 'pong frame');
    assert.equal(pong.payload.toString('utf8'), 'hb');

    const label = '啤酒🍺'.repeat(14000);
    conn.socket.write(Buffer.concat([
      maskedFrame(0x1, JSON.stringify({ type: 'ping', ts: 7 })),
      maskedFrame(0x1, JSON.stringify({ type: 'emote', emoteId: 'beer', label, emoji: '🍺' })),
    ]));
    const emote = JSON.parse((await nextRawFrame(conn, frame => textFrame(frame) && frame.payload.length > 100000, 'large emote echo')).payload.toString('utf8'));
    assert.equal(emote.label, label);
    assert.equal(emote.emoji, '🍺');
    assert.equal(emote.fromName, '大量');
    const appPong = JSON.parse((await nextRawFrame(conn, textFrame, 'application pong')).payload.toString('utf8'));
    assert.deepEqual(appPong, { type: 'pong', ts: 7 });
    conn.socket.destroy();
  });

  await check('an unmasked client frame is refused with close code 1002', async () => {
    const { conn } = await rawHandshake(port, `/ws?room=${roomCode}`);
    conn.socket.write(Buffer.from([0x81, 0x02, 0x7b, 0x7d]));
    const close = await nextRawFrame(conn, frame => frame.opcode === 0x8, 'close frame');
    assert.equal(close.payload.readUInt16BE(0), 1002);
    await until(() => conn.ended, 'server to end the refused socket');
  });

  await check('a clean client close is echoed and the empty room is released', async () => {
    const { conn } = await rawHandshake(port, '/ws?room=new');
    conn.socket.write(maskedFrame(0x1, JSON.stringify({ type: 'join', name: '告别' })));
    const room = JSON.parse((await nextRawFrame(conn, textFrame, 'room_state')).payload.toString('utf8'));
    const body = Buffer.alloc(5);
    body.writeUInt16BE(1000, 0);
    body.write('bye', 2);
    conn.socket.write(maskedFrame(0x8, body));
    const close = await nextRawFrame(conn, frame => frame.opcode === 0x8, 'close echo');
    assert.equal(close.payload.readUInt16BE(0), 1000);
    await until(() => conn.ended, 'server to end the closed socket');
    const { conn: rejoin } = await rawHandshake(port, `/ws?room=${room.roomId}`);
    rejoin.socket.write(maskedFrame(0x1, JSON.stringify({ type: 'join', name: '重逢' })));
    const fresh = JSON.parse((await nextRawFrame(rejoin, textFrame, 'room_state')).payload.toString('utf8'));
    assert.equal(fresh.role, 'player1', 'a released room code starts clean');
    rejoin.socket.write(maskedFrame(0x8, body));
    await until(() => rejoin.ended, 'server to end the socket');
  });

  await check('invalid room codes and unknown upgrade paths are rejected', async () => {
    assert.equal((await rawHandshake(port, '/ws?room=AB')).status, 400);
    assert.equal((await rawHandshake(port, '/ws?room=A1B-')).status, 400);
    assert.equal((await rawHandshake(port, '/nowhere')).status, 404);
  });

  roomOwner?.socket.destroy();
  await until(async () => JSON.parse((await getBody(`http://127.0.0.1:${port}/health`)).body).rooms === 0, 'raw frame room to close');
}

// ---- 3. js/net.js ----------------------------------------------------------------------------

async function netClientChecks(server) {
  const { base, ws } = server;
  setLocation(base, ws);
  const clients = [];
  const create = () => {
    const calls = { room: [], aim: [], commit: [], result: [], emote: [], nudge: [], takeover: [], status: [], chat: [], history: [] };
    const client = createNetClient({
      onRoomState: msg => calls.room.push(msg),
      onAimSync: msg => calls.aim.push(msg),
      onShotCommit: msg => calls.commit.push(msg),
      onShotResult: msg => calls.result.push(msg),
      onEmote: msg => calls.emote.push(msg),
      onSpectatorNudge: msg => calls.nudge.push(msg),
      onAITakeover: msg => calls.takeover.push(msg),
      onStatusChange: status => calls.status.push(status),
      onChat: msg => calls.chat.push(msg),
      onChatHistory: history => calls.history.push(history),
    });
    clients.push(client);
    return Object.assign(client, { calls });
  };
  const lastState = client => client.calls.room.at(-1);

  try {
    await check('WS URL detection: ?ws= wins, localhost uses port 8767, production uses wss on same host', () => {
      assert.equal(resolveWsUrl(), ws);
      assert.equal(resolveWsUrl('', '127.0.0.1'), 'ws://127.0.0.1:8767/ws');
      assert.equal(resolveWsUrl('', 'localhost'), 'ws://127.0.0.1:8767/ws');
      assert.equal(resolveWsUrl('', 'billiard.example.com', 'billiard.example.com'), 'wss://billiard.example.com/ws');
      assert.equal(resolveWsUrl(`?ws=${ws}`, 'localhost'), ws);
      assert.equal(resolveWsUrl('?ws=ws://127.0.0.1:9999', 'localhost'), 'ws://127.0.0.1:9999/ws');
    });

    await check('createRoom / joinRoom resolve with role and share URL and track room state', async () => {
      const c1 = create();
      const created = await c1.createRoom({ name: '甲', variant: 'snooker' });
      assert.match(created.roomId, /^[A-Z0-9]{4}$/);
      assert.equal(created.role, 'player1');
      assert.equal(created.shareUrl, `${base}/index.html?room=${created.roomId}`);
      assert.deepEqual(c1.calls.status, ['connecting', 'connected']);

      const c2 = create();
      assert.equal((await c2.joinRoom(created.roomId.toLowerCase(), { name: '乙' })).role, 'player2');
      const c3 = create();
      assert.equal((await c3.joinRoom(created.roomId, { name: '丙' })).role, 'spectator');
      await until(() => lastState(c1).spectatorCount === 1 && lastState(c1).players.player2, 'player2 and spectator to show up');
      assert.equal(lastState(c2).variant, 'snooker');
      const state = c1.getState();
      assert.deepEqual(Object.keys(state).sort(), ['activeTurn', 'aiBackfill', 'challengerQueue', 'chatHistory', 'clientId', 'coinQueue', 'connected', 'crazyUsed', 'players', 'role', 'roomId', 'shareUrl', 'spectatorCount', 'status', 'variant', 'winStreak'].sort());
      assert.deepEqual(state.crazyUsed, { player1: false, player2: false });
      assert.equal(state.connected, true);
      assert.equal(state.status, 'connected');
      assert.equal(state.role, 'player1');
      assert.equal(state.variant, 'snooker');
      assert.equal(state.spectatorCount, 1);
      assert.equal(state.aiBackfill, false);
      assert.equal(state.activeTurn, 0);
      assert.equal(c2.getState().clientId, lastState(c2).clientId);
    });

    const [c1, c2, c3] = clients;
    await check('sendAim is throttled to ~100ms and keeps the latest aim', async () => {
      c1.sendAim({ angle: 0.1 });
      c1.sendAim({ angle: 0.2 });
      c1.sendAim({ angle: 0.3 });
      await sleep(40);
      assert.deepEqual(c2.calls.aim.map(msg => [msg.type, msg.fromRole, msg.angle]), [['aim_sync', 'player1', 0.1]]);
      await until(() => c2.calls.aim.length === 2 && c3.calls.aim.length === 2, 'trailing aim_sync');
      assert.equal(c2.calls.aim[1].angle, 0.3);
      assert.equal(c3.calls.aim.length, 2);
      await sleep(60);
      assert.equal(c2.calls.aim.length, 2);
    });

    await check('shot commit, shot result, emote and spectator actions reach the other clients', async () => {
      c1.sendShotCommit({ shotId: 'n1', angle: 0.3, power: 0.8 });
      await until(() => c2.calls.commit.length === 1, 'shot_commit');
      assert.equal(c2.calls.commit[0].shotId, 'n1');
      assert.equal(c2.calls.commit[0].fromRole, 'player1');

      c2.sendShotResult({ shotId: 'n1', balls: [], rulesSnapshot: { shotCount: 1 }, nextTurn: 1 });
      await until(() => c1.calls.result.length === 1 && c1.getState().activeTurn === 1, 'shot_result and activeTurn');
      assert.equal(c1.calls.result[0].fromRole, 'player2');
      await until(() => c3.getState().activeTurn === 1, 'spectator activeTurn');

      c1.sendEmote({ emoteId: 'clap', label: '鼓掌', emoji: '👏' });
      await until(() => c1.calls.emote.length === 1 && c2.calls.emote.length === 1, 'emote echo');
      assert.deepEqual([c2.calls.emote[0].fromRole, c2.calls.emote[0].emoji], ['player1', '👏']);

      c3.sendSpectatorNudge('cheer');
      await until(() => c1.calls.nudge.length === 1, 'spectator_nudge');
      assert.deepEqual([c1.calls.nudge[0].fromName, c1.calls.nudge[0].kind], ['丙', 'cheer']);

      c3.toggleCoinQueue(true);
      await until(() => c1.getState().coinQueue.length === 1, 'coin_queue join');
      assert.equal(c1.getState().coinQueue[0].name, '丙');
      c3.toggleCoinQueue(false);
      await until(() => c1.getState().coinQueue.length === 0, 'coin_queue leave');
    });

    await check('quickMatch asks for an AI opponent when nobody joins before the timeout', async () => {
      const c4 = create();
      const matched = await c4.quickMatch({ name: '丁', timeoutMs: 250 });
      assert.equal(matched.role, 'player1');
      assert.equal(c4.getState().aiBackfill, false);
      const started = Date.now();
      await until(() => c4.calls.takeover.length === 1, 'timeout ai_takeover', WAIT_MS + 1000);
      assert.equal(c4.calls.takeover[0].reason, 'timeout');
      assert.equal(c4.calls.takeover[0].slot, 'player2');
      assert.ok(Date.now() - started >= 150, 'the takeover waits for the match timeout');
      assert.equal(c4.getState().aiBackfill, true);

      c4.requestAITakeover();
      await sleep(80);
      assert.equal(c4.calls.takeover.length, 1, 'no empty seat, nothing to take over');

      const c5 = create();
      assert.equal((await c5.joinRoom(matched.roomId, { name: '戊' })).role, 'player2');
      await until(() => c4.getState().players.player2.name === '戊', 'human replaces the AI');
      assert.equal(c4.getState().aiBackfill, false);
    });

    await check('an unreachable server rejects the promise and reports the error status', async () => {
      const c6 = create();
      const deadPort = await freePort();
      location.search = `?ws=ws://127.0.0.1:${deadPort}/ws`;
      await assert.rejects(c6.joinRoom('ABCD'), /connection/);
      location.search = `?ws=${ws}`;
      assert.equal(c6.getState().status, 'error');
      assert.equal(c6.getState().connected, false);
      assert.equal(c6.getState().roomId, null);
    });

    await check('disconnect() closes cleanly, resets state and hands the seat to the AI', async () => {
      const c6 = clients.at(-1);
      c6.disconnect();
      c2.disconnect();
      assert.equal(c6.getState().status, 'disconnected');
      assert.deepEqual(c2.getState(), {
        connected: false, status: 'disconnected', roomId: null, role: null, clientId: null, variant: null, shareUrl: null,
        spectatorCount: 0, coinQueue: [],
        challengerQueue: [],
        winStreak: 0, aiBackfill: false, players: { player1: null, player2: null }, activeTurn: 0,
        crazyUsed: { player1: false, player2: false }, chatHistory: [],
      });
      assert.ok(c2.calls.status.includes('disconnected'));
      await until(() => c1.calls.takeover.length === 1, 'disconnect ai_takeover');
      assert.deepEqual([c1.calls.takeover[0].slot, c1.calls.takeover[0].reason], ['player2', 'disconnect']);
    });

    await check('every empty room is released once its clients leave', async () => {
      for (const client of clients) client.disconnect();
      const { body } = await getBody(`${base}/health`);
      await until(async () => JSON.parse((await getBody(`${base}/health`)).body).rooms === 0, 'rooms to drop to zero');
      assert.deepEqual(JSON.parse(body).ok, true);
    });
  } finally {
    for (const client of clients) client.disconnect();
    delete globalThis.location;
  }
}

// ---- 4. Account system & points/leaderboard REST API ----------------------------------------

async function accountChecks(server) {
  const { base, ws } = server;
  const suffix = randomBytes(3).toString('hex');
  const user = name => `${name}_${suffix}`;
  setLocation(base, ws);
  try {
    await check('CORS preflight and full CORS headers on all /api endpoints', async () => {
      for (const path of ['/api/auth/guest', '/api/auth/register', '/api/auth/login', '/api/auth/me', '/api/match/report', '/api/leaderboard']) {
        const res = await requestJson(`${base}${path}`, { method: 'OPTIONS' });
        assert.equal(res.status, 204);
        assert.equal(res.headers['access-control-allow-origin'], '*');
        assert.match(res.headers['access-control-allow-methods'], /GET/);
        assert.match(res.headers['access-control-allow-methods'], /POST/);
        assert.match(res.headers['access-control-allow-methods'], /OPTIONS/);
        assert.match(res.headers['access-control-allow-headers'], /Authorization/);
        assert.match(res.headers['access-control-allow-headers'], /Content-Type/);
        const get = await getBody(`${base}${path}`);
        assert.equal(get.headers['access-control-allow-origin'], '*');
      }
    });

    await check('POST /api/auth/guest returns { token, profile } with 青铜/bronze and me returns { profile }', async () => {
      const guest = await requestJson(`${base}/api/auth/guest`, {
        method: 'POST', body: { nickname: '游客甲', avatar: '🕶️' },
      });
      assert.equal(guest.status, 200);
      assert.equal(guest.headers['access-control-allow-origin'], '*');
      assert.deepEqual(Object.keys(guest.body).sort(), ['profile', 'token']);
      assert.ok(guest.body.token);
      assertProfile(guest.body.profile);
      assert.match(guest.body.profile.username, /^guest_/);
      assert.equal(guest.body.profile.nickname, '游客甲');
      assert.equal(guest.body.profile.avatar, '🕶️');
      assert.equal(guest.body.profile.isGuest, true);
      assert.equal(guest.body.profile.points, 0);
      assert.equal(guest.body.profile.tier, '青铜');
      assert.equal(guest.body.profile.tierId, 'bronze');
      const me = await requestJson(`${base}/api/auth/me`, { token: guest.body.token });
      assert.equal(me.status, 200);
      assert.deepEqual(Object.keys(me.body), ['profile']);
      assert.deepEqual(me.body.profile, guest.body.profile);
      assert.equal((await requestJson(`${base}/api/auth/me`)).status, 401);
      assert.equal((await requestJson(`${base}/api/auth/me`, { token: 'not-a-token' })).status, 401);
    });

    let userId;
    await check('POST /api/auth/register validates username/password and returns { token, profile }; duplicate is 409', async () => {
      const badUser = await requestJson(`${base}/api/auth/register`, {
        method: 'POST', body: { username: 'ab', password: 'secret123' },
      });
      assert.equal(badUser.status, 400);
      const badPass = await requestJson(`${base}/api/auth/register`, {
        method: 'POST', body: { username: user('alice'), password: '123' },
      });
      assert.equal(badPass.status, 400);
      const reg = await requestJson(`${base}/api/auth/register`, {
        method: 'POST', body: { username: user('alice'), password: 'secret123' },
      });
      assert.equal(reg.status, 200);
      assert.deepEqual(Object.keys(reg.body).sort(), ['profile', 'token']);
      assert.ok(reg.body.token);
      assertProfile(reg.body.profile);
      assert.equal(reg.body.profile.username, user('alice'));
      assert.equal(reg.body.profile.nickname, user('alice'));
      assert.equal(reg.body.profile.avatar, '🎱');
      assert.equal(reg.body.profile.isGuest, false);
      assert.equal(reg.body.profile.points, 0);
      assert.equal(reg.body.profile.tier, '青铜');
      assert.equal(reg.body.profile.tierId, 'bronze');
      assert.equal('salt' in reg.body.profile, false);
      assert.equal('passwordHash' in reg.body.profile, false);
      userId = reg.body.profile.id;
      const dup = await requestJson(`${base}/api/auth/register`, {
        method: 'POST', body: { username: user('ALICE'), password: 'other123' },
      });
      assert.equal(dup.status, 409);
      assert.equal(dup.body.error, 'username_taken');
    });

    await check('POST /api/auth/login returns { token, profile }; wrong password returns 401', async () => {
      const login = await requestJson(`${base}/api/auth/login`, {
        method: 'POST', body: { username: user('alice'), password: 'secret123' },
      });
      assert.equal(login.status, 200);
      assert.deepEqual(Object.keys(login.body).sort(), ['profile', 'token']);
      assert.ok(login.body.token);
      assertProfile(login.body.profile);
      assert.equal(login.body.profile.id, userId);
      const wrong = await requestJson(`${base}/api/auth/login`, {
        method: 'POST', body: { username: user('alice'), password: 'wrongpass' },
      });
      assert.equal(wrong.status, 401);
      assert.equal(wrong.body.error, 'invalid_credentials');
      const unknown = await requestJson(`${base}/api/auth/login`, {
        method: 'POST', body: { username: user('nobody'), password: 'secret123' },
      });
      assert.equal(unknown.status, 401);
    });

    await check('guest-to-registered upgrade preserves id, token, points, stats and bestBreak', async () => {
      const guest = await requestJson(`${base}/api/auth/guest`, { method: 'POST' });
      const guestToken = guest.body.token;
      const guestId = guest.body.profile.id;
      const report = await requestJson(`${base}/api/match/report`, {
        method: 'POST', token: guestToken,
        body: { won: true, variant: '8ball', mode: 'ai', maxStreak: 2, maxBreak: 35, bonusPoints: 40 },
      });
      assert.equal(report.status, 200);
      assert.deepEqual(Object.keys(report.body).sort(), ['awarded', 'profile']);
      assertProfile(report.body.profile);
      assert.ok(report.body.awarded > 0);
      assert.equal(report.body.profile.points, report.body.awarded);
      assert.equal(report.body.profile.bestBreak, 35);
      const upgrade = await requestJson(`${base}/api/auth/register`, {
        method: 'POST', token: guestToken,
        body: { username: user('upgraded'), password: 'pass1234' },
      });
      assert.equal(upgrade.status, 200);
      assert.equal(upgrade.body.token, guestToken);
      assert.deepEqual(Object.keys(upgrade.body).sort(), ['profile', 'token']);
      assert.equal(upgrade.body.profile.id, guestId);
      assert.equal(upgrade.body.profile.isGuest, false);
      assert.equal(upgrade.body.profile.username, user('upgraded'));
      assert.equal(upgrade.body.profile.points, report.body.profile.points);
      assert.equal(upgrade.body.profile.wins, 1);
      assert.equal(upgrade.body.profile.games, 1);
      assert.equal(upgrade.body.profile.bestBreak, 35);
      const me = await requestJson(`${base}/api/auth/me`, { token: guestToken });
      assert.deepEqual(me.body.profile, upgrade.body.profile);
      const login = await requestJson(`${base}/api/auth/login`, {
        method: 'POST', body: { username: user('upgraded'), password: 'pass1234' },
      });
      assert.equal(login.status, 200);
      assert.equal(login.body.profile.points, upgrade.body.profile.points);
    });

    await check('POST /api/match/report awards verified points, tracks stats and crosses all six rank tiers', async () => {
      const create = async name => (await requestJson(`${base}/api/auth/register`, {
        method: 'POST', body: { username: user(name), password: 'pass1234' },
      })).body;
      const climber = await create('climber');
      const rich = await requestJson(`${base}/api/match/report`, {
        method: 'POST', token: climber.token,
        body: {
          won: true, variant: 'snooker', mode: 'online', opponentType: 'human', difficulty: 'pro',
          maxStreak: 3, maxBreak: 42, trickShotId: 'masse_bottle', bonusPoints: 300,
          achievements: ['first_pot'],
        },
      });
      assert.equal(rich.status, 200);
      assert.deepEqual(Object.keys(rich.body).sort(), ['awarded', 'profile']);
      assert.ok(Number.isInteger(rich.body.awarded) && rich.body.awarded > 0);
      assert.ok(rich.body.awarded <= 1000, 'per-report award is capped');
      assertProfile(rich.body.profile);
      assert.equal(rich.body.profile.points, rich.body.awarded);
      assert.equal(rich.body.profile.wins, 1);
      assert.equal(rich.body.profile.losses, 0);
      assert.equal(rich.body.profile.games, 1);
      assert.equal(rich.body.profile.bestBreak, 42);

      // Land exactly on every tier boundary to verify all six labels and ids.
      const walker = await create('tierwalker');
      let points = 0;
      let wins = 0;
      const seenTiers = new Set(['bronze']);
      for (const { min, tier, tierId } of TIERS.slice(1)) {
        while (points < min) {
          const gap = min - points;
          const report = await requestJson(`${base}/api/match/report`, {
            method: 'POST', token: walker.token,
            body: { won: true, mode: 'ai', bonusPoints: Math.min(500, Math.max(0, gap - 30)) },
          });
          assert.equal(report.status, 200);
          assertProfile(report.body.profile);
          assert.equal(report.body.profile.points, points + report.body.awarded);
          points = report.body.profile.points;
          wins++;
        }
        assert.equal(points, min);
        const me = await requestJson(`${base}/api/auth/me`, { token: walker.token });
        assert.equal(me.body.profile.tier, tier);
        assert.equal(me.body.profile.tierId, tierId);
        seenTiers.add(tierId);
      }
      assert.equal(seenTiers.size, 6, 'all six rank tiers were reached');
      const loss = await requestJson(`${base}/api/match/report`, {
        method: 'POST', token: walker.token, body: { won: false, mode: 'ai' },
      });
      assert.equal(loss.status, 200);
      assert.equal(loss.body.profile.losses, 1);
      assert.equal(loss.body.profile.wins, wins);
      assert.equal(loss.body.profile.games, wins + 1);
      assert.equal(loss.body.profile.tier, '147宗师');
      assert.equal((await requestJson(`${base}/api/match/report`, { method: 'POST', body: { won: true } })).status, 401);
      assert.equal((await requestJson(`${base}/api/match/report`, { method: 'POST', token: walker.token, body: {} })).status, 400);
    });

    await check('GET /api/leaderboard returns Top 20 with rank, nickname, avatar, tier, tierId and games', async () => {
      const create = async name => (await requestJson(`${base}/api/auth/register`, {
        method: 'POST', body: { username: user(name), password: 'pass1234', nickname: `${name}哥`, avatar: '👑' },
      })).body;
      const low = await create('low');
      const mid = await create('mid');
      const high = await create('high');
      await requestJson(`${base}/api/match/report`, { method: 'POST', token: low.token, body: { won: false } });
      for (let i = 0; i < 4; i++) {
        const r = await requestJson(`${base}/api/match/report`, { method: 'POST', token: mid.token, body: { won: true } });
        assert.equal(r.status, 200);
      }
      for (let i = 0; i < 12; i++) {
        const r = await requestJson(`${base}/api/match/report`, { method: 'POST', token: high.token, body: { won: true, bonusPoints: 100 } });
        assert.equal(r.status, 200);
      }
      const board = await requestJson(`${base}/api/leaderboard`);
      assert.equal(board.status, 200);
      assert.ok(Array.isArray(board.body.leaderboard));
      assert.ok(board.body.leaderboard.length <= 20);
      const mine = board.body.leaderboard.filter(entry => entry.username.endsWith(`_${suffix}`));
      assert.deepEqual(mine.map(entry => entry.username), [
        user('tierwalker'), user('high'), user('climber'), user('upgraded'), user('mid'), user('low'), user('alice'),
      ]);
      for (const [i, entry] of board.body.leaderboard.entries()) {
        assert.equal(entry.rank, i + 1);
        assert.deepEqual(Object.keys(entry).sort(), ['rank', 'username', 'nickname', 'avatar', 'points', 'tier', 'tierId', 'wins', 'games', 'bestBreak'].sort());
        assert.deepEqual([entry.tier, entry.tierId], [expectedTier(entry.points).tier, expectedTier(entry.points).tierId]);
      }
      assert.ok(board.body.leaderboard.every((entry, i, arr) => i === 0 || arr[i - 1].points > entry.points ||
        (arr[i - 1].points === entry.points && arr[i - 1].wins >= entry.wins)));
      assert.equal(mine.some(entry => entry.username.startsWith('guest_')), false);
      assert.equal(mine[0].tier, '147宗师');
      assert.equal(mine[0].tierId, 'master');
      const highEntry = mine.find(entry => entry.username === user('high'));
      assert.equal(highEntry.nickname, 'high哥');
      assert.equal(highEntry.avatar, '👑');
      assert.equal(highEntry.tier, expectedTier(highEntry.points).tier);
      assert.equal(highEntry.tierId, expectedTier(highEntry.points).tierId);
      assert.ok(highEntry.games >= 12);
    });

    await check('js/net.js REST helpers call the same endpoints with v6 shapes', async () => {
      assert.equal(resolveApiBase(), base);
      assert.equal(resolveApiBase('?api=https://api.example.com/'), 'https://api.example.com');
      assert.equal(resolveApiBase('', 'billiard.example.com', 'billiard.example.com'), 'https://billiard.example.com');
      assert.equal(resolveApiBase('', 'billiard.example.com', 'billiard.example.com', 'http:'), 'http://billiard.example.com');
      const guest = await apiGuest({ nickname: '小游客', avatar: '🔥' });
      assert.equal(guest.profile.isGuest, true);
      assert.equal(guest.profile.nickname, '小游客');
      assert.equal(guest.profile.avatar, '🔥');
      assert.equal(guest.profile.tier, '青铜');
      const name = user('helper');
      const registered = await apiRegister({ username: name, password: 'pass1234', upgradeToken: guest.token });
      assert.equal(registered.profile.id, guest.profile.id);
      assert.equal(registered.token, guest.token);
      assert.equal((await apiMe(guest.token)).profile.username, name);
      const login = await apiLogin({ username: name, password: 'pass1234' });
      assert.ok(login.token);
      const report = await apiReportMatch(login.token, {
        won: true, variant: '8ball', mode: 'ai', difficulty: 'rookie', maxStreak: 1, maxBreak: 20,
      });
      assert.equal(report.profile.points, report.awarded);
      assert.equal(report.profile.bestBreak, 20);
      assert.ok((await apiLeaderboard()).leaderboard.some(entry => entry.username === name && entry.points === report.awarded));
      await assert.rejects(apiLogin({ username: name, password: 'bad' }), err => err.status === 401);
    });
  } finally {
    delete globalThis.location;
  }
}

// ---- 5. In-room chat & profile carryover ----------------------------------------------------

async function chatChecks(server) {
  const { base, ws } = server;
  // Keep the ?ws= override active for createNetClient calls in this final section.
  setLocation(base, ws);
  const open = async (path, join) => {
    const conn = await connect(new URL(path, ws).toString());
    sockets.push(conn);
    send(conn, join);
    return conn;
  };
  const liveRooms = async () => JSON.parse((await getBody(`${base}/health`)).body).rooms;
  const p1 = await open('?room=new', {
    type: 'join', name: '球星', username: 'star_player', avatar: '🎱', points: 350, tier: '白银', tierId: 'silver',
  });
  const created = await next(p1, 'room_state');
  const roomId = created.roomId;
  const p2 = await open(`?room=${roomId}`, {
    type: 'join', name: '球友', username: 'friend', points: 10, tier: '青铜', tierId: 'bronze',
  });
  const spectator = await open(`?room=${roomId}`, {
    type: 'join', name: '路人', avatar: 'hat', points: 80, tier: '青铜', tierId: 'bronze',
  });

  try {
    await check('join carries profile fields into room_state.players and spectators', async () => {
      assert.equal(created.players.player1.clientId, created.clientId);
      assert.equal(created.players.player1.username, 'star_player');
      assert.equal(created.players.player1.avatar, '🎱');
      assert.equal(created.players.player1.points, 350);
      assert.equal(created.players.player1.tier, '白银');
      assert.equal(created.players.player1.tierId, 'silver');
      assert.deepEqual(created.chatHistory, []);
      const s2 = await next(p2, 'room_state');
      assert.equal(s2.role, 'player2');
      assert.deepEqual(s2.players.player1, created.players.player1);
      assert.equal(s2.players.player2.username, 'friend');
      assert.equal(s2.players.player2.points, 10);
      assert.equal(s2.players.player2.tier, '青铜');
      const s3 = await next(spectator, 'room_state');
      assert.equal(s3.role, 'spectator');
      assert.equal(s3.spectators[0].clientId, s3.clientId);
      assert.equal(s3.spectators[0].avatar, 'hat');
      assert.equal(s3.spectators[0].points, 80);
      assert.equal(s3.spectators[0].tier, '青铜');
    });

    await check('chat sanitizes control chars and angle brackets, caps length, broadcasts and keeps history', async () => {
      send(p1, { type: 'chat', text: '  大家好 <script>alert(1)</script>\n\x07 ', quickPhraseId: 'gl1' });
      const expected = '大家好 scriptalert(1)/script';
      for (const conn of [p1, p2, spectator]) {
        const msg = await next(conn, 'chat');
        assert.equal(msg.message.text, expected);
        assert.equal(msg.message.senderId, created.players.player1.clientId);
        assert.equal(msg.message.nickname, '球星');
        assert.equal(msg.message.avatar, '🎱');
        assert.equal(msg.message.tier, '白银');
        assert.equal(msg.message.role, 'player1');
        assert.equal(msg.message.quickPhraseId, 'gl1');
        assert.ok(msg.message.ts > 0);
      }
      const late = await open(`?room=${roomId}`, { type: 'join', name: '迟到' });
      const state = await next(late, 'room_state');
      assert.equal(state.chatHistory.length, 1);
      assert.equal(state.chatHistory[0].text, expected);
      assert.equal(state.chatHistory[0].nickname, '球星');
      closeSocket(late);

      await sleep(420); // clear p1's 400ms rate limit
      send(p1, { type: 'chat', text: 'X'.repeat(300) });
      send(p1, { type: 'chat', text: 'rate limited' });
      const capped = await next(p2, 'chat');
      assert.equal(capped.message.text.length, 160);
      assert.match(capped.message.text, /^X{160}$/);
      await sleep(60);
      assert.equal(p2.messages.filter(msg => msg.type === 'chat').length, 0, 'messages faster than 400ms are dropped');
      await sleep(420);
      send(p1, { type: 'chat', text: '<>' });
      await sleep(60);
      assert.equal(p2.messages.filter(msg => msg.type === 'chat').length, 0, 'empty sanitized messages are dropped');
    });

    await check('chatHistory keeps only the last 30 messages', async () => {
      const batch = [];
      for (let i = 0; i < 8; i++) {
        batch.push(await open(`?room=${roomId}`, { type: 'join', name: `群${i}` }));
      }
      for (const [i, conn] of batch.entries()) {
        (async () => {
          for (let j = 0; j < 4; j++) {
            send(conn, { type: 'chat', text: `batch-${i}-${j}` });
            if (j < 3) await sleep(420);
          }
        })();
      }
      await until(() => p1.messages.filter(msg => msg.type === 'chat').length === 33, '32 batch chat broadcasts', WAIT_MS + 4000);
      const late = await open(`?room=${roomId}`, { type: 'join', name: '复核' });
      const history = (await next(late, 'room_state')).chatHistory;
      assert.equal(history.length, 30);
      assert.ok(history.every(entry => /^batch-\d-\d$/.test(entry.text)));
      const lastChat = p1.messages.filter(msg => msg.type === 'chat').at(-1).message;
      assert.equal(history.at(-1).text, lastChat.text);
      closeSocket(late);
      for (const conn of batch) closeSocket(conn);
    });

    await check('js/net.js passes profile on join, exposes chatHistory and emits onChat/onChatHistory', async () => {
      const calls = { chat: [], history: [], room: [] };
      const client = createNetClient({
        onChat: m => calls.chat.push(m),
        onChatHistory: h => calls.history.push(h),
        onRoomState: m => calls.room.push(m),
      });
      const otherCalls = { chat: [] };
      const other = createNetClient({ onChat: m => otherCalls.chat.push(m) });
      try {
        const created = await client.createRoom({
          name: '网客', username: 'net_user', avatar: 'a1', points: 220, tier: '黄金', tierId: 'gold',
        });
        const p1State = client.getState().players.player1;
        assert.equal(p1State.username, 'net_user');
        assert.equal(p1State.avatar, 'a1');
        assert.equal(p1State.points, 220);
        assert.equal(p1State.tier, '黄金');
        assert.equal(p1State.tierId, 'gold');
        await other.joinRoom(created.roomId, { name: '陪练' });
        client.sendChat('你好 <b>世界</b>', 'hi');
        await until(() => calls.chat.length === 1 && otherCalls.chat.length === 1, 'chat on both net clients');
        assert.equal(calls.chat[0].text, '你好 b世界/b');
        assert.equal(calls.chat[0].nickname, '网客');
        assert.equal(calls.chat[0].avatar, 'a1');
        assert.equal(calls.chat[0].tier, '黄金');
        assert.equal(calls.chat[0].quickPhraseId, 'hi');
        assert.equal(client.getState().chatHistory.length, 1);
        assert.equal(other.getState().chatHistory.length, 1);
        assert.deepEqual(calls.history.at(-1), client.getState().chatHistory);
        const late = createNetClient({});
        await late.joinRoom(created.roomId, { name: '新观众' });
        assert.equal(late.getState().chatHistory.length, 1);
        assert.equal(late.getState().chatHistory[0].text, '你好 b世界/b');
        late.disconnect();
      } finally {
        client.disconnect();
        other.disconnect();
      }
    });

    await check('final: ?ws= URL and valid 4-char room code connect cleanly with profile and chat carryover', async () => {
      // The ?ws= override must point at the running local server, and joinRoom must
      // use the exact 4-char code returned by createRoom (never a stale/empty code).
      assert.equal(resolveWsUrl(), ws);
      const hostCalls = { chat: [], room: [] };
      const host = createNetClient({
        onChat: m => hostCalls.chat.push(m),
        onRoomState: m => hostCalls.room.push(m),
      });
      const guestCalls = { chat: [], room: [] };
      const guest = createNetClient({
        onChat: m => guestCalls.chat.push(m),
        onRoomState: m => guestCalls.room.push(m),
      });
      try {
        const created = await host.createRoom({
          name: '房主', username: 'host_player', avatar: '👑', points: 650, tier: '黄金', tierId: 'gold',
        });
        assert.match(created.roomId, /^[A-Z0-9]{4}$/);
        assert.equal(host.getState().status, 'connected');
        assert.equal(host.getState().connected, true);
        const joined = await guest.joinRoom(created.roomId, {
          name: '来客', username: 'guest_player', avatar: '🦊', points: 325, tier: '白银', tierId: 'silver',
        });
        assert.equal(joined.roomId, created.roomId);
        assert.equal(joined.role, 'player2');
        assert.equal(guest.getState().status, 'connected');
        assert.equal(guest.getState().players.player1.tier, '黄金');
        assert.equal(host.getState().players.player2.tier, '白银');
        host.sendChat('欢迎来一局', 'welcome');
        await until(() => hostCalls.chat.length === 1 && guestCalls.chat.length === 1, 'final check chat delivery');
        assert.equal(guestCalls.chat[0].nickname, '房主');
        assert.equal(guestCalls.chat[0].tier, '黄金');
        assert.equal(host.getState().chatHistory.length, 1);
        assert.equal(guest.getState().chatHistory.length, 1);
      } finally {
        host.disconnect();
        guest.disconnect();
      }
    });

    for (const conn of sockets) closeSocket(conn);
    await until(async () => (await liveRooms()) === 0, 'chat check rooms to close');
  } finally {
    delete globalThis.location;
  }
}

// ---- runner ----------------------------------------------------------------------------------

async function v7Checks({ base, ws }) {
  const api = (path, body, token) => requestJson(base + '/api/' + path, {
    method: body ? 'POST' : 'GET', body, token,
  });
  const admin = async (path, body) => {
    const result = await api('admin/' + path, body, 'test-admin');
    assert.equal(result.status, 200, path + JSON.stringify(result.body));
    return result.body;
  };
  const open = async (name, room = 'new', isPublic = true) => {
    const conn = await connect(ws + '?room=' + room);
    sockets.push(conn);
    send(conn, { type: 'join', name, isPublic, tier: 'gold', avatar: 'star' });
    return [conn, await next(conn, 'room_state')];
  };
  const [a, { roomId }] = await open('King');
  const [b] = await open('Rival', roomId);
  const [c, spectator] = await open('Next', roomId);
  const [hidden, privateState] = await open('Hidden', 'new', false);
  const listing = async () => (await api('lobby')).body;
  await check('public lobby lists live occupants and deduplicates heartbeats', async () => {
    const live = await listing();
    assert.equal(live.rooms.some(r => r.roomId === privateState.roomId), false);
    const room = live.rooms.find(r => r.roomId === roomId);
    assert.equal(room.status, 'playing');
    assert.equal(room.spectators, 1);
    assert.deepEqual(room.player1, { name: 'King', tier: 'gold' });
    for (let i = 0; i < 2; i++) {
      const beat = await api('lobby/heartbeat', { clientId: 'visitor', device: 'mobile' });
      assert.equal(beat.body.onlineCount, live.onlineCount + 1);
    }
  });
  await check('quick match isolates variants and returns complementary roles', async () => {
    const join = async (clientId, variant = '8ball') =>
      (await api('matchmaking/join', { clientId, variant, name: clientId, tier: 'gold' })).body;
    const first = await join('one');
    assert.equal(first.matched, false);
    assert.equal((await join('one')).ticketId, first.ticketId);
    assert.equal((await join('other', 'snooker')).matched, false);
    const second = await join('two');
    assert.match(second.roomId, /^[A-Z0-9]{4}$/);
    const poll = (await api('matchmaking/poll?ticketId=' + first.ticketId)).body;
    assert.equal(poll.roomId, second.roomId);
    assert.equal(poll.role, 'player1');
    assert.equal(second.role, 'player2');
    assert.ok(poll.waitMs >= 0);
  });
  await check('queue join, duplicate prevention, leave and legacy mirror', async () => {
    for (const [type, length] of [['queue_join', 1], ['queue_join', 1], ['queue_leave', 0], ['queue_join', 1]]) {
      send(c, { type });
      const state = await next(c, 'room_state');
      assert.equal(state.challengerQueue.length, length);
      assert.equal(state.coinQueue.length, length);
      if (length) assert.deepEqual(state.challengerQueue[0],
        { id: spectator.clientId, name: 'Next', tier: 'gold', avatar: 'star' });
    }
  });
  await check('king defends twice, then challenger takes the table', async () => {
    for (const [winnerRole, streak, king, rival] of [
      ['player1', 1, 'King', 'Next'], ['player1', 2, 'King', 'Rival'], ['player2', 1, 'Rival', 'Next'],
    ]) {
      send(a, { type: 'match_complete', winnerRole });
      const state = await next(c, 'room_state');
      assert.equal(state.winStreak, streak);
      assert.equal(state.players.player1.name, king);
      assert.equal(state.players.player2.name, rival);
      assert.equal(state.role, rival === 'Next' ? 'player2' : 'spectator');
      assert.equal(state.challengerQueue.length, 1);
    }
    const room = (await listing()).rooms.find(r => r.roomId === roomId);
    assert.equal(room.winStreak, 1);
    assert.equal(room.queueCount, 1);
  });
  await check('chat danmaku flags, color validation and sanitized events', async () => {
    send(a, { type: 'chat', text: '<hello>', danmaku: false, color: '#abcd12' });
    const chat = await next(b, 'chat');
    assert.equal(chat.message.text, 'hello');
    assert.equal(chat.message.danmaku, false);
    assert.equal(chat.color, '#abcd12');
    send(b, { type: 'chat', text: 'default', color: 'url(bad)' });
    const plain = await next(c, msg => msg.type === 'chat' && msg.message.text === 'default');
    assert.equal(plain.danmaku, true);
    assert.equal(plain.message.color, undefined);
    send(c, { type: 'danmaku_event', text: '<great>' });
    const event = await next(a, 'danmaku_event');
    assert.equal(event.style, 'gold');
    assert.equal(event.text, 'great');
    assert.ok(event.ts > 0);
  });
  await check('admin rejects missing, incorrect and unconfigured credentials', async () => {
    for (const token of [undefined, 'wrong']) assert.equal((await api('admin/overview', undefined, token)).status, 401);
    const worker = (await import('../worker/src/index.js')).default;
    const res = await worker.fetch(new Request(base + '/api/admin/overview'), {});
    assert.equal(res.status, 503);
    assert.equal((await res.json()).error, 'admin_not_configured');
    assert.equal((await admin('overview')).rooms.some(r => r.roomId === privateState.roomId), true);
  });
  const user = (await api('auth/register', { username: 'track_v7', password: 'test_pass', device: 'mobile' })).body;
  await check('public event config controls match awards and recent history', async () => {
    assert.equal((await api('config/public')).body.event.active, false);
    const config = { announcement: 'Double points', event: { active: true, name: 'Final', multiplier: 2 } };
    await admin('config', config);
    assert.deepEqual((await api('config/public')).body, { ok: true, ...config });
    const match = await api('match', { won: true, eventMultiplier: 99, maxBreak: 2, durationSec: 70 }, user.token);
    assert.equal(match.body.awarded, 92);
    const { matches } = await admin('matches?limit=1');
    assert.equal(matches.length, 1);
    assert.equal(matches[0].pointsAwarded, 92);
    assert.equal(matches[0].device, 'mobile');
    const overview = await admin('overview');
    assert.equal(overview.dailyTrend.length, 7);
    assert.ok(overview.todayMatches >= 1 && overview.todayDau >= 1);
    assert.ok(overview.dailyTrend.at(-1).peakOnline >= 4);
  });
  await check('admin user search exposes only public fields and deletion revokes sessions', async () => {
    const { users } = await admin('users?filter=registered&q=TRACK_V7');
    assert.equal(users.length, 1);
    assert.equal(users[0].totalMatches, 1);
    assert.equal(users[0].bestBreak, 2);
    for (const record of (await admin('users')).users) {
      for (const key of ['passwordHash', 'salt', 'token', 'tokens']) assert.ok(!(key in record));
    }
    const login = await api('auth/login', { username: 'track_v7', password: 'test_pass' });
    await admin('delete-user', { id: users[0].id });
    for (const token of [user.token, login.body.token]) assert.equal((await api('auth/me', undefined, token)).status, 401);
    assert.deepEqual((await admin('users?q=track_v7')).users, []);
  });
  await check('admin close-room removes registry entry', async () => {
    await admin('close-room', { roomId });
    send(c, { type: 'rematch' });
    await next(c, 'rematch');
    assert.equal((await listing()).rooms.some(r => r.roomId === roomId), false);
  });

  await check('GET/POST /api/chat/global stores messages, filters by since, sanitizes XSS, enforces rate limit', async () => {
    const empty = await api('chat/global');
    assert.equal(empty.status, 200);
    assert.deepEqual(empty.body.messages, []);

    const badEmpty = await api('chat/global', { clientId: 'gc-bad', name: '甲', text: ' <> \x07 ' });
    assert.equal(badEmpty.status, 400);
    const badLong = await api('chat/global', { clientId: 'gc-bad', name: '甲', text: 'A'.repeat(161) });
    assert.equal(badLong.status, 400);

    const first = await api('chat/global', {
      clientId: 'gc-1', name: '阿强', tier: '黄金', avatar: '🎱', role: 'player',
      text: '你好 <img src=x onerror=alert(1)> 公屏！', color: '#ffd56b',
    });
    assert.equal(first.status, 200);
    assert.equal(first.body.ok, true);
    const m1 = first.body.message;
    assert.ok(m1.id && m1.ts > 0);
    assert.equal(m1.name, '阿强');
    assert.equal(m1.tier, '黄金');
    assert.equal(m1.avatar, '🎱');
    assert.equal(m1.role, 'player');
    assert.equal(m1.text, '你好 img src=x onerror=alert(1) 公屏！');
    assert.equal(m1.color, '#ffd56b');
    assert.equal(m1.danmaku, true);

    const tooFast = await api('chat/global', { clientId: 'gc-1', name: '阿强', text: '连发测试' });
    assert.equal(tooFast.status, 429);

    const second = await api('chat/global', {
      clientId: 'gc-2', name: '观战客', tier: '青铜', avatar: '🕶️', role: 'spectator',
      text: '精彩一杆！', color: 'url(bad)', danmaku: false,
    });
    assert.equal(second.status, 200);
    assert.equal(second.body.message.role, 'spectator');
    assert.equal(second.body.message.color, '#ffffff');
    assert.equal(second.body.message.danmaku, false);

    const all = await api('chat/global');
    assert.equal(all.status, 200);
    assert.equal(all.body.messages.length, 2);
    assert.equal(all.body.messages[0].id, m1.id);

    const filtered = await api('chat/global?since=' + m1.ts);
    assert.equal(filtered.status, 200);
    assert.equal(filtered.body.messages.length, 1);
    assert.equal(filtered.body.messages[0].id, second.body.message.id);
  });

  await check('POST /api/admin/clear-chat enforces auth and empties global chat history', async () => {
    const noAuth = await api('admin/clear-chat', {});
    assert.equal(noAuth.status, 401);
    const wrongAuth = await api('admin/clear-chat', {}, 'wrong-token');
    assert.equal(wrongAuth.status, 401);
    const cleared = await admin('clear-chat', {});
    assert.equal(cleared.ok, true);
    const after = await api('chat/global');
    assert.equal(after.status, 200);
    assert.deepEqual(after.body.messages, []);
  });

  await check('spectator room chat + danmaku broadcasts role=spectator to player1, player2 and spectators', async () => {
    const [p1, st1] = await open('主球手');
    const [p2] = await open('对手', st1.roomId);
    const [spec1] = await open('观战甲', st1.roomId);
    const [spec2] = await open('观战乙', st1.roomId);
    try {
      await next(p1, msg => msg.type === 'room_state' && msg.spectatorCount === 2, 'room_state with 2 spectators');
      send(spec1, { type: 'chat', text: '观战来加油！', danmaku: true, color: '#5eead4' });
      for (const conn of [p1, p2, spec1, spec2]) {
        const msg = await next(conn, m => m.type === 'chat' && m.message?.text === '观战来加油！', 'spectator chat broadcast');
        assert.equal(msg.message.role, 'spectator');
        assert.equal(msg.message.nickname, '观战甲');
        assert.equal(msg.message.danmaku, true);
        assert.equal(msg.danmaku, true);
        assert.equal(msg.color, '#5eead4');
        assert.equal(msg.message.color, '#5eead4');
      }
    } finally {
      for (const conn of [p1, p2, spec1, spec2]) closeSocket(conn);
    }
  });

  await check('crazy_danmaku works once per match, rejects duplicate and spectator, resets on rematch and match_complete', async () => {
    const [p1, st1] = await open('一哥');
    const [p2] = await open('二哥', st1.roomId);
    const [spec] = await open('旁观者', st1.roomId);
    try {
      assert.deepEqual(st1.crazyUsed, { player1: false, player2: false });
      await next(p1, msg => msg.type === 'room_state' && msg.spectatorCount === 1, 'room ready');

      // Spectator rejected
      send(spec, { type: 'crazy_danmaku' });
      const specErr = await next(spec, 'error', 'spectator crazy_danmaku error');
      assert.ok(specErr.message);

      // Player1 succeeds once
      send(p1, { type: 'crazy_danmaku' });
      for (const conn of [p1, p2, spec]) {
        const crazy = await next(conn, 'crazy_danmaku', 'crazy_danmaku broadcast');
        assert.equal(crazy.fromRole, 'player1');
        assert.equal(crazy.fromName, '一哥');
        assert.ok(crazy.ts > 0);
        const updated = await next(conn, m => m.type === 'room_state' && m.crazyUsed?.player1 === true, 'crazyUsed updated');
        assert.deepEqual(updated.crazyUsed, { player1: true, player2: false });
      }

      // 2nd attempt in same match rejected
      send(p1, { type: 'crazy_danmaku' });
      const dupErr = await next(p1, 'error', 'duplicate crazy_danmaku error');
      assert.equal(dupErr.message, '本局疯狂弹幕已使用');

      // Reset on rematch
      send(p1, { type: 'rematch' });
      const afterRematch = await next(p1, m => m.type === 'room_state' && m.crazyUsed?.player1 === false, 'crazyUsed reset on rematch');
      assert.deepEqual(afterRematch.crazyUsed, { player1: false, player2: false });

      // Player1 can use again after rematch
      send(p1, { type: 'crazy_danmaku' });
      const crazyAgain = await next(p2, 'crazy_danmaku', 'crazy_danmaku after rematch');
      assert.equal(crazyAgain.fromRole, 'player1');
      await next(p1, m => m.type === 'room_state' && m.crazyUsed?.player1 === true, 'crazyUsed true again');

      // Reset on match_complete
      send(p1, { type: 'match_complete', winnerRole: 'player1' });
      const afterComplete = await next(p1, m => m.type === 'room_state' && m.crazyUsed?.player1 === false, 'crazyUsed reset on match_complete');
      assert.deepEqual(afterComplete.crazyUsed, { player1: false, player2: false });
    } finally {
      for (const conn of [p1, p2, spec]) closeSocket(conn);
    }
  });
  await check('lobby expires tickets, heartbeats and rooms independently', async () => {
    const { LobbyCore } = await import('../worker/src/lobby.js');
    const lobby = new LobbyCore();
    const post = (path, body) => lobby.fetch(new Request(base + path, { method: 'POST', body: JSON.stringify(body) }));
    await post('/api/matchmaking/join', { clientId: 'waiting' });
    await post('/api/lobby/heartbeat', { clientId: 'visitor' });
    await post('/internal/room-update', { roomId: 'ABCD', player1: { name: 'Host' } });
    const now = Date.now();
    lobby.prune(now + 30001);
    assert.equal(lobby.tickets.size, 0);
    assert.equal(lobby.onlineCount(), 2);
    lobby.prune(now + 60001);
    assert.equal(lobby.onlineCount(), 1);
    lobby.prune(now + 120001);
    assert.equal(lobby.rooms.size, 0);
  });
  await check('account storage retains lifetime totals beyond the 200-match history', async () => {
    const { AccountsCore } = await import('../worker/src/accounts.js');
    let saved;
    const storage = { load: () => saved, save: data => { saved = data; } };
    const accounts = new AccountsCore(storage);
    const guest = await accounts.handle('POST', '/api/auth/guest', '{}');
    for (let i = 0; i < 202; i++) {
      await accounts.handle('POST', '/api/match', JSON.stringify({ won: false, durationSec: i }),
        'Bearer ' + guest.body.token, new Headers({ 'X-Client-Device': 'mobile' }));
    }
    const restored = new AccountsCore({ ...storage, load: () => structuredClone(saved) });
    const { body } = await restored.handle('GET', '/internal/admin/stats');
    assert.equal(body.totalMatches, 202);
    assert.equal(body.modeBreakdown.ai, 202);
    assert.equal(body.deviceBreakdown.mobile, 1);
    const history = await restored.handle('GET', '/internal/admin/matches?limit=500');
    assert.equal(history.body.matches.length, 200);
    assert.equal(history.body.matches.at(-1).durationSec, 2);
  });
  for (const conn of [a, b, c, hidden]) closeSocket(conn);
}

const server = await startServer();
try {
  console.log('Room protocol');
  await protocolChecks(server);
  console.log('WebSocket transport');
  await rawFrameChecks(server);
  console.log('net.js client');
  await netClientChecks(server);
  console.log('Account REST API');
  await accountChecks(server);
  console.log('In-room chat');
  await chatChecks(server);
  console.log('Lobby, King of the Table and admin');
  await v7Checks(server);
} catch (error) {
  console.error(`\nFAILED after ${passed} passing checks: ${error.stack ?? error}`);
  process.exitCode = 1;
} finally {
  for (const conn of sockets) closeSocket(conn);
  for (const conn of rawSockets) conn.socket.destroy();
}

server.child.kill('SIGTERM');
const code = await server.exited;
try { unlinkSync(server.accountsFile + '.config'); } catch { /* no config saved */ }
try { unlinkSync(server.accountsFile); } catch { /* already removed */ }
if (process.exitCode) process.exit(process.exitCode);
console.log(`\nAll ${passed} checks passed (server exited with code ${code}).`);
process.exit(0);
