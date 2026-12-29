// End-to-end test of the online room prototype against server/local_ws_server.mjs.
//   1. Raw WebSocket clients: room roles and every message of the room protocol.
//      (The server loads worker/src/room.js, the same protocol core the Cloudflare worker uses.)
//   2. Hand-written RFC 6455 frames: fragmentation, masking, 64-bit lengths, ping/pong, close.
//   3. js/net.js clients: URL detection, throttled aim, quick-match AI backfill, disconnect.
//
// Run: node verify/net_test.mjs   -> exits 0 only when every check passes.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer as createTcpServer, connect as tcpConnect } from 'node:net';
import { request as httpRequest } from 'node:http';
import { randomBytes, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createNetClient, resolveWsUrl } from '../js/net.js';

const WAIT_MS = 3000;
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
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

function freePort() {
  return new Promise(resolve => {
    const probe = createTcpServer();
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

function getBody(url) {
  return new Promise((resolve, reject) => {
    httpRequest(url, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    }).on('error', reject).end();
  });
}

async function startServer() {
  const port = await freePort();
  const child = spawn(process.execPath, [fileURLToPath(new URL('../server/local_ws_server.mjs', import.meta.url))], {
    env: { ...process.env, WS_PORT: String(port) },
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
  return { child, exited, port, base, ws: `ws://127.0.0.1:${port}/ws` };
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
    assert.deepEqual(state.players, { player1: { id: p1Id, name: '阿强', connected: true, isAI: false }, player2: null });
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
    assert.deepEqual(s1.spectators, [{ id: specId, name: '老王' }]);
    assert.equal(s1.players.player1.id, p1Id);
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
      assert.deepEqual(takeover.roomState.players.player2, { id: takeover.roomState.players.player2.id, name: '小美', connected: false, isAI: true });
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
  const location = {
    href: `${base}/index.html?x=1#top`, origin: base, hostname: '127.0.0.1',
    host: new URL(base).host, pathname: '/index.html', search: `?ws=${ws}`,
  };
  globalThis.location = location;
  const clients = [];
  const create = () => {
    const calls = { room: [], aim: [], commit: [], result: [], emote: [], nudge: [], takeover: [], status: [] };
    const client = createNetClient({
      onRoomState: msg => calls.room.push(msg),
      onAimSync: msg => calls.aim.push(msg),
      onShotCommit: msg => calls.commit.push(msg),
      onShotResult: msg => calls.result.push(msg),
      onEmote: msg => calls.emote.push(msg),
      onSpectatorNudge: msg => calls.nudge.push(msg),
      onAITakeover: msg => calls.takeover.push(msg),
      onStatusChange: status => calls.status.push(status),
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
      assert.deepEqual(Object.keys(state).sort(), ['activeTurn', 'aiBackfill', 'clientId', 'coinQueue', 'connected', 'players', 'role', 'roomId', 'shareUrl', 'spectatorCount', 'status', 'variant'].sort());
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
      await until(() => c2.calls.aim.length === 2, 'trailing aim_sync');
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
        spectatorCount: 0, coinQueue: [], aiBackfill: false, players: { player1: null, player2: null }, activeTurn: 0,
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

// ---- runner ----------------------------------------------------------------------------------

const server = await startServer();
try {
  console.log('Room protocol');
  await protocolChecks(server);
  console.log('WebSocket transport');
  await rawFrameChecks(server);
  console.log('net.js client');
  await netClientChecks(server);
} catch (error) {
  console.error(`\nFAILED after ${passed} passing checks: ${error.stack ?? error}`);
  process.exitCode = 1;
} finally {
  for (const conn of sockets) closeSocket(conn);
  for (const conn of rawSockets) conn.socket.destroy();
}

server.child.kill('SIGTERM');
const code = await server.exited;
if (process.exitCode) process.exit(process.exitCode);
console.log(`\nAll ${passed} checks passed (server exited with code ${code}).`);
process.exit(0);
