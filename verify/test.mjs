import { chromium } from '/workspace/know-your-schedule-upgrade/05_应用程序/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.wasm': 'image/wasm',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const f = path.join(root, p);
  fs.readFile(f, (e, d) => {
    if (e) {
      res.writeHead(404);
      res.end('Not found: ' + p);
      return;
    }
    res.writeHead(200, { 'content-type': mime[path.extname(f)] || 'application/octet-stream' });
    res.end(d);
  });
});

const desktop = { width: 1280, height: 720 };
const mobile = { width: 390, height: 844 };
const errors = [], warnings = [];
let baseUrl, browser, relay;

function monitor(page, tag) {
  page.on('console', message => {
    const detail = `${tag} ${message.type()}: ${message.text()} ${message.location().url}`;
    if (message.type() === 'error') errors.push(detail);
    if (message.type() === 'warning') warnings.push(detail);
  });
  page.on('pageerror', error => errors.push(`${tag} pageerror: ${error.stack || error}`));
  page.on('crash', () => errors.push(`${tag} crashed`));
  page.on('requestfailed', r => errors.push(`${tag} ${r.url()} ${r.failure()?.errorText}`));
  page.on('response', r => {
    if (r.status() >= 400) errors.push(`${tag} HTTP ${r.status()} ${r.url()}`);
  });
  page.on('websocket', ws => ws.on('socketerror', e => errors.push(`${tag} ${ws.url()} ${e}`)));
}

async function load(page, tag, url = baseUrl) {
  monitor(page, tag);
  page.setDefaultTimeout(60000);
  await page.goto(url);
  await page.waitForFunction(() => window.__game?.ready, null, { polling: 100 });
  assert.deepEqual(await page.evaluate(() => ({ width: innerWidth, height: innerHeight })), page.viewportSize());
}

async function capture(page, name) {
  await page.screenshot({ path: path.join(root, 'verify', `v5_${name}.png`) });
  console.log('Captured', name);
}

async function checkDesktop() {
  const page = await browser.newPage({ viewport: desktop });
  // Step the game at fixed intervals so the short-lived card and particle bursts
  // can be photographed even on slow software WebGL renderers.
  const start = new Date();
  await page.clock.install({ time: start });
  await page.clock.pauseAt(new Date(start.getTime() + 1000));
  await load(page, 'desktop');
  await page.mouse.click(640, 360);
  await page.waitForFunction(() => {
    const audio = window.__game.getAudioStatus();
    return audio.decodedCount >= 6 && audio.decodedCount === audio.totalSamples;
  }, null, { polling: 100 });
  const spec = await page.evaluate(() => window.__game.getTableSpec());
  assert.ok(Math.abs(spec.tableW - 2.54) < 0.01 && Math.abs(spec.tableH - 1.27) < 0.01, '9 ft pool table');
  const audio = await page.evaluate(() => {
    const game = window.__game;
    game.setCamera('aim');
    game.setElevation(45);
    game.setBgmEnabled(true);
    game.setBgmTrack(1);
    game.stepPhysics(0.1);
    return game.getAudioStatus();
  });
  console.log('AUDIO STATUS:', audio.decodedCount, 'samples decoded');
  assert.ok(audio.bgmEnabled && audio.bgmTrack === 1, 'BGM track switch');
  const elevation = () => page.evaluate(() => window.__game.getElevation());
  assert.equal(await elevation(), 45);
  await page.keyboard.press('KeyE');
  assert.equal(await elevation(), 50);
  await page.keyboard.press('KeyQ');
  assert.equal(await elevation(), 45);

  const snooker = await page.evaluate(() => {
    const game = window.__game;
    game.setVariant('snooker');
    game.setElevation(0);
    return { width: game.getTableSpec().tableW, count: game.getState().balls.length };
  });
  assert.ok(Math.abs(snooker.width - 3.569) < 0.01 && snooker.count === 22, '12 ft snooker with 22 balls');

  const challenge = await page.evaluate(() => {
    const game = window.__game;
    if (!game.loadBottleChallenge('bottle_masse')) return null;
    game.setPartyMode(true);
    game.drawPartyCard('golden_pocket');
    game.stepPhysics(0.2);
    const { obstacles, partyMode } = game.getState();
    return { obstacles, partyMode, card: game.getActivePartyCard() };
  });
  assert.ok(challenge?.partyMode && challenge.obstacles.length === 2 &&
    challenge.obstacles.every(o => o.type === 'bottle' && !o.knocked), 'Massé challenge with two upright bottles');
  const { id, goldenPocketIndex } = challenge.card;
  assert.equal(id, 'golden_pocket');
  assert.ok(Number.isInteger(goldenPocketIndex) && goldenPocketIndex >= 0 && goldenPocketIndex < 6);
  await page.clock.fastForward(500);
  assert.ok(await page.locator('#party-card-banner').isVisible());
  await capture(page, 'bottles_party');

  await page.clock.fastForward(3000);
  const celebration = await page.evaluate(() => {
    const game = window.__game;
    game.setPartyMode(false);
    game.triggerWomanCelebration('kiss');
    // The bar scene advances by at most 50 ms per draw. First burst at 1.23 s.
    for (let i = 0; i < 36; i++) game.stepPhysics(0.05);
    return game.getState().celebration;
  });
  assert.equal(celebration, 'kiss');
  await capture(page, 'celebration');
  await page.close();
}

async function checkMobile() {
  const page = await browser.newPage({ viewport: mobile, hasTouch: true, isMobile: true });
  await load(page, 'mobile');
  await page.evaluate(() => window.__game.setElevation(35));
  await page.waitForFunction(() => window.__game.getElevation() === 35);
  const rect = await page.locator('#btn-shoot').boundingBox();
  assert.ok(rect && rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= mobile.width &&
    rect.y + rect.height <= mobile.height, 'Mobile shot button fits the viewport');
  await capture(page, 'mobile');
  await page.close();
}

async function checkOnline() {
  // Use the local endpoint selected by the game itself, including on the invite URL.
  relay = spawn(process.execPath, ['server/local_ws_server.mjs'], {
    cwd: root, env: { ...process.env, WS_PORT: '8767' }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  await Promise.race([
    once(relay.stdout, 'data'),
    once(relay, 'exit').then(([code]) => { throw new Error(`WebSocket server exited (${code})`); }),
  ]);
  const context = await browser.newContext({ viewport: desktop, permissions: ['clipboard-write'] });
  const host = await context.newPage();
  const guest = await context.newPage();
  function observeFrames(page) {
    const frames = [];
    page.on('websocket', socket => {
      socket.on('framereceived', ({ payload }) => {
        try {
          frames.push(JSON.parse(payload));
        } catch (error) {
          errors.push(`Invalid frame from ${socket.url()}: ${error.message}`);
        }
      });
    });
    return frames;
  }
  const hostFrames = observeFrames(host), guestFrames = observeFrames(guest);

  await load(host, 'host');
  await host.locator('#btn-online').click();
  await host.locator('#online-name').fill('Alex');
  await host.locator('#btn-create-room').click();
  await host.waitForFunction(() => window.__game.getOnlineState().role === 'player1');
  const code = await host.locator('#room-code').textContent();
  assert.match(code, /^[A-Z0-9]{4}$/);
  const invite = await host.locator('#room-url').inputValue();
  assert.equal(invite, `${baseUrl}?room=${code}`);
  await load(guest, 'guest', invite);

  const tabs = [host, guest];
  await Promise.all(tabs.map(async (page, i) => {
    await page.waitForFunction(({ code, role }) => {
      const room = window.__game.getOnlineState();
      return room.connected && room.status === 'connected' && room.roomId === code &&
        room.role === role && room.activeTurn === 0 && !room.aiBackfill &&
        room.players.player1?.connected && room.players.player2?.connected &&
        window.__game.getState().currentPlayer === 1 &&
        document.querySelector('#btn-shoot').disabled === (role === 'player2');
    }, { code, role: 'player' + (i + 1) });
    assert.ok(await page.locator('#room-pill').isVisible());
    assert.equal(await page.locator('#room-code').textContent(), code);
  }));
  console.log('Connected two players in room', code);
  await host.bringToFront();
  await host.mouse.move(700, 300);
  await host.mouse.down();
  await host.mouse.move(700, 350);
  await host.mouse.up();
  const angle = await host.evaluate(() => window.__game.getState().aim.angleRad);
  assert.ok(Math.abs(angle) > 0.1, 'Dragging on the felt changed the aim');
  await host.evaluate(() => window.__game.setElevation(25));
  // The remote cue interpolates towards the sender's aim, which includes breathing sway.
  await guest.waitForFunction(angle => {
    const aim = window.__game.getState().aim;
    return aim.elevationDeg === 25 && Math.abs(aim.angleRad - angle) < 0.015;
  }, angle);
  assert.ok(guestFrames.some(m => m.type === 'aim_sync' && m.fromRole === 'player1' &&
    m.elevationDeg === 25 && Math.abs(m.angle - angle) < 0.015), 'Guest received host aim');
  await capture(host, 'online_lobby');

  // A soft miss hands the cue ball to player two without relying on a random break.
  assert.equal(await guest.evaluate(() => window.__game.shoot(0, 0.05)), false, 'Inactive player cannot shoot');
  assert.ok(await host.evaluate(angle => window.__game.shoot(angle, 0.05).ok, angle));
  await host.evaluate(() => { window.__game.stepPhysics(8); });
  await Promise.all(tabs.map(page => page.waitForFunction(() => {
    const room = window.__game.getOnlineState(), game = window.__game.getState();
    return room.connected && room.activeTurn === 1 && game.currentPlayer === 2 &&
      game.shotCount === 1 && game.ballInHand && !game.inFlight;
  })));
  const commit = guestFrames.find(m => m.type === 'shot_commit' && m.fromRole === 'player1');
  const result = guestFrames.find(m => m.type === 'shot_result' && m.fromRole === 'player1');
  assert.ok(commit?.shotId && result?.shotId === commit.shotId && result.nextTurn === 1,
    'Guest received a matching shot and result');
  const cue = page => page.evaluate(() => {
    const { x, z } = window.__game.getState().balls[0];
    return { x, z };
  });
  assert.deepEqual(await cue(guest), await cue(host), 'Settled cue position');

  await guest.bringToFront();
  await guest.mouse.click(600, 320);
  await guest.waitForFunction(() => !document.querySelector('#btn-shoot').disabled);
  await guest.keyboard.press('KeyE');
  await host.waitForFunction(() => !window.__game.getState().ballInHand && window.__game.getElevation() === 5);
  assert.ok(await host.locator('#btn-shoot').isDisabled());
  assert.deepEqual(await cue(host), await cue(guest), 'Free placement synchronized back to host');
  assert.ok(hostFrames.some(m => m.type === 'aim_sync' && m.fromRole === 'player2' &&
    m.elevationDeg === 5), 'Host received guest aim');
  console.log('WebSocket aim, shot, turn change, placement and reverse aim passed');
  await context.close();
}

try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    args: [
      '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required',
    ],
  });
  await checkDesktop();
  await checkMobile();
  await checkOnline();
} catch (error) {
  errors.push(error.stack || String(error));
} finally {
  try {
    await browser?.close();
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    if (relay && relay.exitCode === null && relay.signalCode === null) {
      const stopped = once(relay, 'exit');
      relay.kill();
      await stopped;
    }
  }
}
console.log(`ERRORS: ${errors.length}`);
for (const e of errors) console.error(e);
console.log(`WARNINGS: ${warnings.length}`);
for (const w of warnings) console.warn(w);
if (errors.length || warnings.length) process.exitCode = 1;
