import { chromium } from '/workspace/know-your-schedule-upgrade/05_应用程序/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';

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
let baseUrl, browser, relay, accountsDir;

async function startRelay() {
  accountsDir = fs.mkdtempSync(path.join(tmpdir(), 'billiard-v6-e2e-'));
  relay = spawn(process.execPath, ['server/local_ws_server.mjs'], {
    cwd: root, stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, WS_PORT: '8767', ACCOUNTS_DATA_FILE: path.join(accountsDir, 'accounts.json') },
  });
  await Promise.race([
    once(relay.stdout, 'data'),
    once(relay, 'exit').then(([code]) => { throw new Error(`WebSocket server exited (${code})`); }),
  ]);
}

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

async function newPlayer(tag, options) {
  // Each player gets a separate localStorage and a fixed day. Pause idle WebGL
  // frames during form entry and step short-lived animations explicitly.
  const page = await browser.newPage(options);
  monitor(page, tag);
  page.setDefaultTimeout(60000);
  const start = new Date('2026-06-15T12:00:00Z');
  await page.clock.install({ time: start });
  await page.clock.pauseAt(new Date(start.getTime() + 1000));
  return page;
}

async function load(page, url = baseUrl) {
  await page.goto(url);
  await page.waitForFunction(() => window.__game?.ready, null, { polling: 100 });
  assert.deepEqual(await page.evaluate(() => ({ width: innerWidth, height: innerHeight })), page.viewportSize());
}

async function capture(page, name) {
  await page.screenshot({ path: path.join(root, 'verify', `v6_${name}.png`) });
  console.log('Captured', name);
}

async function checkDesktop(page) {
  // Observe the actual scene and camera via Three's devtools events.
  await page.addInitScript(() => {
    window.__THREE_DEVTOOLS__ = new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail }) => {
      if (detail.isScene) detail.onAfterRender = (_, scene, camera) => {
        if (scene === detail) window.rendered = { scene, camera };
      };
    });
  });
  await load(page);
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

  await page.clock.fastForward(3000);
  const closeup = await page.evaluate(() => {
    const game = window.__game;
    game.setPartyMode(false);
    if (!game.triggerWomanCelebration('kiss')) return null;
    // Wait 1.6 simulated seconds for the approach, camera blend and kiss.
    // The bar advances by at most 50 ms per draw.
    for (let i = 0; i < 32; i++) game.stepPhysics(0.05);
    const { scene, camera } = window.rendered;
    const faces = [];
    scene.traverseVisible(patron => {
      if (!patron.name.startsWith('BarPatron_')) return;
      patron.traverseVisible(mesh => {
        const map = mesh.material?.map;
        if (mesh.geometry?.type !== 'SphereGeometry' || !map?.isCanvasTexture ||
            map.image.width < 1024 || map.image.height < 512) return;
        const world = mesh.getWorldPosition(mesh.position.clone());
        const { x, y, z } = world.clone().project(camera);
        if (z > -1 && z < 1 && Math.abs(x) < 0.2 && Math.abs(y) < 0.7) {
          faces.push(world.distanceTo(camera.position));
        }
      });
    });
    return { count: game.getPatronCount(), mode: game.getState().celebration, faces };
  });
  assert.equal(closeup?.mode, 'kiss');
  assert.ok(closeup.count >= 6, '3D bar patrons loaded');
  assert.equal(closeup.faces.length, 1, 'One unobstructed face in the center of the frame');
  assert.ok(closeup.faces[0] < 2, 'Camera moved within two meters of the character');
  await capture(page, 'characters_closeup');

  await page.evaluate(() => {
    window.__game.reset();
    document.querySelector('#distractions-enabled').click();
  });
  await register(page, 0);

  // A soft miss and then the preset's winning cut exercise the actual review,
  // achievement toast and scorecard without waiting for a full rack.
  const review = await page.evaluate(() => {
    const game = window.__game;
    game.loadChallengePreset('power_cluster_break');
    game.setElevation(0);
    game.shoot(0, 0.05);
    game.stepPhysics(8);
    return game.getLastShotAnalysis();
  });
  assert.equal(review?.targetBallId, 8);
  assert.ok(await page.locator('#shot-analysis-pill').isVisible());
  assert.equal(await page.locator('#shot-analysis-pill span').textContent(), review.tipText);
  await page.locator('#btn-ideal-line').click();
  const [report, win] = await Promise.all([
    page.waitForResponse('**/api/match/report'),
    page.evaluate(() => {
      const game = window.__game;
      game.loadChallengePreset('power_cluster_break');
      game.setCue('house');
      game.shoot(-Math.PI / 18, 0.515);
      game.stepPhysics(20);
      return { won: game.getState().gameOver, achievements: game.getProfile().achievements };
    }),
  ]);
  assert.ok(win.won && win.achievements.includes('first_pot') && win.achievements.includes('challenge_clear'));
  assert.ok(await page.locator('#achievement-toast').isVisible());
  const { awarded, profile } = await report.json();
  assert.ok(awarded > 0 && profile.points === awarded && profile.games === 1 && profile.wins === 1);
  await page.locator('#btn-copy-scorecard:enabled').waitFor();
  assert.ok(await page.locator('#scorecard-modal').isVisible());
  assert.match(await page.locator('#scorecard-stats').textContent(), /100%.*\+\d+/);
  assert.ok(await page.locator('#scorecard-rank progress').isVisible());
  await page.locator('#btn-scorecard-close').click();
  await page.evaluate(() => window.__game.reset());
  // Drain the timed achievement banners before the online match.
  for (const _ of win.achievements) await page.clock.fastForward(2500);
  const player = await page.evaluate(() => window.__game.getProfile());
  assert.equal(player.id, profile.id);
  assert.ok(player.points >= 50 + awarded);
  await page.locator('#btn-account').click();
  assert.equal(await page.locator('#achievement-grid .unlocked').count(), player.achievements.length);
  assert.ok(await page.locator('[data-id="first_pot"].unlocked').isVisible());
  await page.locator('#btn-account-close').click();
  return player;
}

async function checkMobile(page) {
  await load(page);
  const player = await register(page, 1);
  const aim = await page.evaluate(() => {
    const game = window.__game;
    game.setElevation(35);
    game.setGyroEnabled(true);
    game.injectGyroSample({ alpha: 0, beta: 45, gamma: 0 });
    game.recenterGyro();
    const before = game.getState().aim.angleRad;
    game.injectGyroSample({ alpha: 20, beta: 45, gamma: 15 });
    const after = game.stepPhysics(0.3).aim.angleRad;
    game.recenterGyro();
    return { before, after, centered: game.stepPhysics(0.2).aim.angleRad };
  });
  const delta = Math.abs(aim.after - aim.before);
  assert.ok(delta > 0.001 && delta < Math.PI / 36, 'Gyro makes a bounded aim adjustment');
  assert.ok(Math.abs(aim.centered - aim.after) < 0.001, 'Recenter holds the new heading');
  assert.equal(await page.evaluate(() => window.__game.getElevation()), 35);
  assert.equal(await page.locator('#btn-gyro').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('#btn-account b').innerText(), '50分');
  for (const selector of ['#btn-shoot', '#btn-account', '#btn-account b', '#btn-fullscreen', '#btn-gyro', '#btn-gyro-recenter']) {
    const rect = await page.locator(selector).boundingBox();
    assert.ok(rect && rect.width && rect.height && rect.x >= 0 && rect.y >= 0 &&
      rect.x + rect.width <= mobile.width && rect.y + rect.height <= mobile.height, selector + ' fits on mobile');
  }
  await capture(page, 'mobile');
  await page.evaluate(() => window.__game.setGyroEnabled(false));
  for (const expected of [true, false]) {
    assert.equal(await page.evaluate(() => window.__game.toggleFullscreen()), expected);
    assert.equal(await page.evaluate(() => !!document.fullscreenElement ||
      document.documentElement.classList.contains('pseudo-fullscreen')), expected);
    assert.equal(await page.locator('#btn-fullscreen').getAttribute('aria-pressed'), String(expected));
  }
  return player;
}

async function register(page, index) {
  const username = ['v6_alex', 'v6_jo'][index];
  const nickname = ['Alex', 'Jo'][index], avatar = ['👑', '🦊'][index];
  assert.equal(await page.locator('#btn-account b').innerText(), '50分', 'Daily bonus for a fresh profile');
  await page.locator('#btn-account').click();
  await page.locator('#account-tabs [data-tab="register"]').click();
  await page.locator('#account-username').fill(username);
  await page.locator('#account-password').fill('pool-test');
  await page.locator('#account-nickname').fill(nickname);
  await page.locator('#avatar-options').getByText(avatar, { exact: true }).click();
  await page.locator('#account-submit').click();
  await page.locator('#account-stats').waitFor();
  const profile = await page.evaluate(() => window.__game.getProfile());
  assert.ok(profile.token && profile.id && !profile.isGuest);
  assert.equal(profile.username, username);
  assert.equal(profile.nickname, nickname);
  assert.equal(profile.avatar, avatar);
  assert.equal(profile.points, 50);
  assert.equal(await page.locator('#btn-account strong').innerText(), nickname);
  assert.equal(await page.locator('#btn-account .tier-badge').innerText(), profile.tier.label);
  assert.ok(await page.locator('#achievement-grid').isVisible());
  assert.equal(await page.locator('#achievement-grid .achievement.locked').count(), 12);
  await page.locator('#btn-account-close').click();
  return profile;
}

async function checkChat(host, guest, frames) {
  await host.locator('#btn-chat').click();
  const input = host.locator('#chat-input');
  assert.ok(await input.evaluate(el => el === document.activeElement));
  const controls = () => host.evaluate(() => {
    const { aim, cameraMode, shotCount, inFlight } = window.__game.getState();
    const { elevationDeg, power01, striking, chalking } = aim;
    return { elevationDeg, power01, striking, chalking, cameraMode, shotCount, inFlight,
      fullscreen: document.querySelector('#btn-fullscreen').getAttribute('aria-pressed') };
  });
  const before = await controls();
  await host.keyboard.type('e cqvf');
  assert.equal(await input.inputValue(), 'e cqvf');
  assert.deepEqual(await controls(), before, 'Chat consumes hotkeys on the active turn');

  const greeting = '准备好了吗？';
  await input.fill(greeting);
  await input.press('Enter');
  await guest.locator('#chat-unread').waitFor();
  assert.equal(await guest.locator('#chat-unread').innerText(), '1');
  const rateLimit = delay(410); // Measured from delivery, past the relay's 400 ms limit.
  await guest.locator('#btn-chat').click();
  assert.ok(await guest.locator('#chat-unread').isHidden());
  assert.equal(await guest.locator('#chat-feed .chat-text').innerText(), greeting);
  await guest.locator('#chat-input').fill('准备好了，开球吧！');
  await guest.locator('#btn-chat-send').click();
  await host.locator('#chat-feed').getByText('准备好了，开球吧！', { exact: true }).waitFor();
  const phrases = host.locator('#chat-phrases button');
  assert.equal(await phrases.count(), 5);
  await Promise.all([rateLimit, host.clock.fastForward(500)]);
  await phrases.filter({ hasText: '手下留情' }).click();
  await guest.locator('#chat-feed').getByText('手下留情').waitFor();
  const messages = await guest.evaluate(() => window.__game.getChatMessages());
  assert.deepEqual(messages.map(m => [m.nickname, m.text]), [
    ['Alex', greeting], ['Jo', '准备好了，开球吧！'], ['Alex', '手下留情'],
  ]);
  assert.equal(messages[2].quickPhraseId, 'go_easy');
  assert.deepEqual(frames.filter(m => m.type === 'chat').map(m => m.message), messages);
  assert.deepEqual(await guest.locator('#chat-feed .chat-text').allInnerTexts(), messages.map(m => m.text));
  assert.ok(await guest.locator('#chat-panel').isVisible());
  await capture(guest, 'online_chat');
  await Promise.all([host, guest].map(page => page.locator('#btn-chat-close').click()));
}

async function checkLeaderboard(page, players) {
  const { awarded, profile } = await page.evaluate(async () => {
    const { apiReportMatch } = await import('/js/net.js');
    return apiReportMatch(window.__game.getProfile().token, { mode: 'online', won: true, maxStreak: 3 });
  });
  assert.ok(awarded > 0);
  // Daily rewards are local. The leaderboard reports server match points only.
  assert.ok(profile.points > awarded);
  assert.equal(profile.id, players[0].id);
  assert.equal(profile.games, players[0].games + 1);
  assert.equal(profile.wins, players[0].wins + 1);
  const [response] = await Promise.all([
    page.waitForResponse('**/api/leaderboard'),
    page.locator('#btn-leaderboard').click(),
  ]);
  const { leaderboard } = await response.json();
  assert.deepEqual(leaderboard.map(p => p.username), players.map(p => p.username));
  assert.equal(leaderboard[0].points, profile.points);
  assert.equal(leaderboard[0].rank, 1);
  const rows = page.locator('#leaderboard-rows tr');
  await rows.nth(1).waitFor();
  assert.ok(await page.locator('#leaderboard-modal').isVisible());
  assert.equal(await page.locator('#leaderboard-status').textContent(), '');
  assert.deepEqual(await rows.first().locator('td').allTextContents(), [
    '🥇', profile.avatar + ' ' + profile.nickname, profile.tier, String(profile.points), '100%', '0',
  ]);
  // The dialogs are mutually exclusive. Save their actual centered screenshots
  // side by side at native scale, without modifying the game's layout.
  const clip = { x: desktop.width / 4, y: 0, width: desktop.width / 2, height: desktop.height };
  const board = await page.screenshot({ clip });
  await page.locator('#btn-leaderboard-close').click();
  await page.locator('#btn-account').click();
  const account = await page.screenshot({ clip });
  const png = await page.evaluate(async images => {
    const canvas = document.createElement('canvas');
    canvas.width = innerWidth;
    canvas.height = innerHeight;
    for (const [i, src] of images.entries()) {
      const image = new Image();
      image.src = 'data:image/png;base64,' + src;
      await image.decode();
      canvas.getContext('2d').drawImage(image, i * image.width, 0);
    }
    return canvas.toDataURL().split(',')[1];
  }, [account, board].map(image => image.toString('base64')));
  fs.writeFileSync(path.join(import.meta.dirname, 'v6_account_leaderboard.png'), png, 'base64');
  console.log('Captured account_leaderboard');
}

async function checkOnline(host, guest, players) {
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

  const tabs = [host, guest];

  assert.notEqual(players[0].id, players[1].id);
  await host.bringToFront();
  await host.locator('#btn-online').click();
  await host.locator('#btn-create-room').click();
  await host.waitForFunction(() => window.__game.getOnlineState().role === 'player1', null, { polling: 50 });
  const code = await host.locator('#room-code').textContent();
  assert.match(code, /^[A-Z0-9]{4}$/);
  const invite = await host.locator('#room-url').inputValue();
  assert.equal(invite, `${baseUrl}?room=${code}`);
  // Keep the mobile player's login across the invite navigation. Exercise
  // both ends of the live game at the desktop viewport.
  await guest.setViewportSize(desktop);
  const [me] = await Promise.all([guest.waitForResponse('**/api/auth/me'), load(guest, invite)]);
  assert.ok(me.ok());
  assert.equal(await guest.evaluate(() => window.__game.getProfile().points), 50, 'No second daily bonus');
  await Promise.all(tabs.map(async (page, i) => {
    await page.waitForFunction(({ code, role }) => {
      const room = window.__game.getOnlineState();
      return room.connected && room.status === 'connected' && room.roomId === code &&
        room.role === role && room.activeTurn === 0 && !room.aiBackfill &&
        room.players.player1?.connected && room.players.player2?.connected &&
        window.__game.getState().currentPlayer === 1;
    }, { code, role: 'player' + (i + 1) }, { polling: 50 });
    // Controls pick up turn ownership on the first frame after room_state.
    await page.clock.fastForward(150);
    assert.equal(await page.locator('#btn-shoot').isDisabled(), i === 1);
    assert.ok(await page.locator('#room-pill').isVisible());
    assert.equal(await page.locator('#room-code').textContent(), code);
  }));
  for (const frames of [hostFrames, guestFrames]) {
    const state = frames.findLast(m => m.type === 'room_state' && m.roomId === code);
    for (const [i, profile] of players.entries()) {
      const { username, name, avatar, points, tier } = state.players['player' + (i + 1)];
      assert.deepEqual({ username, name, avatar, points, tier }, {
        username: profile.username, name: profile.nickname, avatar: profile.avatar,
        points: profile.points, tier: profile.tier.label,
      });
    }
  }
  console.log('Connected two players in room', code);
  await checkChat(host, guest, guestFrames);
  await checkLeaderboard(host, players);
  await host.locator('#btn-account-close').click();
  await Promise.all(tabs.map(page => page.clock.resume()));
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
  await Promise.all(tabs.map(page => page.close()));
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
  await startRelay();
  const host = await newPlayer('desktop', { viewport: desktop, permissions: ['clipboard-write'] });
  const alex = await checkDesktop(host);
  const guest = await newPlayer('mobile', { viewport: mobile, hasTouch: true, isMobile: true });
  const jo = await checkMobile(guest);
  await checkOnline(host, guest, [alex, jo]);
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
    if (accountsDir) fs.rmSync(accountsDir, { recursive: true, force: true });
  }
}
console.log(`ERRORS: ${errors.length}`);
for (const e of errors) console.error(e);
console.log(`WARNINGS: ${warnings.length}`);
for (const w of warnings) console.warn(w);
if (errors.length || warnings.length) process.exitCode = 1;
