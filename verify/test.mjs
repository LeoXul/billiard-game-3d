import { chromium } from '/workspace/know-your-schedule-upgrade/05_应用程序/node_modules/playwright/index.mjs';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const root = '/workspace/billiard-game-3d';
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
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

await new Promise((resolve) => server.listen(18796, '127.0.0.1', resolve));

const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  args: [
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
  ],
});

const errors = [];
const warnings = [];

function attachListeners(tag, page) {
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(tag + ' console.error: ' + m.text());
    else if (m.type() === 'warning') warnings.push(tag + ' console.warn: ' + m.text());
  });
  page.on('pageerror', (e) => errors.push(tag + ' pageerror: ' + e.message));
  page.on('requestfailed', (r) => errors.push(tag + ' requestfailed: ' + r.url() + ' (' + (r.failure()?.errorText || '') + ')'));
}

try {
  // --- 1. Desktop 1280x720 ---
  const dPage = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  attachListeners('desktop', dPage);
  await dPage.goto('http://127.0.0.1:18796/', { waitUntil: 'load' });
  await dPage.waitForFunction(() => window.__game && window.__game.ready === true, null, { timeout: 60000 });
  await dPage.waitForTimeout(500);

  const startState = await dPage.evaluate(() => window.__game.getState());
  await dPage.screenshot({ path: path.join(root, 'verify/desktop_start.png') });
  console.log('START STATE:', JSON.stringify({
    mode: startState.rules.mode,
    currentPlayer: startState.rules.currentPlayer,
    isBreakShot: startState.rules.isBreakShot,
    ballCount: startState.balls.length,
    cameraMode: startState.cameraMode,
  }));

  // --- 2. Real Break Shot ---
  await dPage.evaluate(() => {
    window.__game.shoot(0.015, 0.94, 0, 0.15);
    window.__game.stepPhysics(0.85);
  });
  await dPage.waitForTimeout(250);
  const midBreakState = await dPage.evaluate(() => window.__game.getState());
  await dPage.screenshot({ path: path.join(root, 'verify/desktop_break.png') });

  let movedCount = 0;
  for (let i = 0; i < 16; i++) {
    const a = startState.balls[i];
    const b = midBreakState.balls[i];
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    if (dist > 0.05 || b.pocketed || b.dropping) movedCount++;
  }
  console.log('MID-BREAK movedCount:', movedCount, 'moving:', midBreakState.moving);

  // Settle break shot
  const postBreak = await dPage.evaluate(() => {
    for (let i = 0; i < 40; i++) {
      if (!window.__game.getState().inFlight && !window.__game.getState().moving) break;
      window.__game.stepPhysics(0.5);
    }
    return window.__game.getState();
  });
  console.log('POST-BREAK:', JSON.stringify({
    moving: postBreak.moving,
    shotCount: postBreak.rules.shotCount,
    currentPlayer: postBreak.rules.currentPlayer,
    ballInHand: postBreak.rules.ballInHand,
    turnMessage: postBreak.rules.turnMessage,
    pocketedCount: 16 - postBreak.balls.filter(b => !b.pocketed).length,
  }));

  // --- 3. Verify AI Turn in 'ai' mode ---
  let st = postBreak;
  if (st.rules.currentPlayer === 1 && !st.rules.gameOver) {
    st = await dPage.evaluate(() => {
      window.__game.shoot(Math.PI, 0.25, 0, 0);
      for (let i = 0; i < 30; i++) {
        const s = window.__game.getState();
        if (!s.inFlight && !s.moving) break;
        window.__game.stepPhysics(0.5);
      }
      return window.__game.getState();
    });
  }

  const shotsBeforeAI = st.rules.shotCount;
  console.log('BEFORE AI TURN:', JSON.stringify({
    currentPlayer: st.rules.currentPlayer,
    ballInHand: st.rules.ballInHand,
    shotCount: shotsBeforeAI,
  }));

  if (st.rules.currentPlayer === 2 && !st.rules.gameOver) {
    // Advance simulated time through AI aim (1.48s) + cue strike anim (~0.3s) + ball physics
    const afterAI = await dPage.evaluate(() => {
      window.__game.stepPhysics(2.5);
      for (let i = 0; i < 40; i++) {
        const s = window.__game.getState();
        if (!s.inFlight && !s.moving && s.rules.shotCount > 0) {
          // check if shotCount incremented
        }
        window.__game.stepPhysics(0.5);
        const s2 = window.__game.getState();
        if (!s2.inFlight && !s2.moving && !s2.aim.striking && s2.rules.shotCount > 2) break;
      }
      return window.__game.getState();
    });
    console.log('AFTER AI TURN:', JSON.stringify({
      currentPlayer: afterAI.rules.currentPlayer,
      shotCount: afterAI.rules.shotCount,
      moving: afterAI.moving,
      ballInHand: afterAI.rules.ballInHand,
      turnMessage: afterAI.rules.turnMessage,
      gameOver: afterAI.rules.gameOver,
    }));
    if (afterAI.rules.shotCount <= shotsBeforeAI) {
      errors.push('AI turn did not execute a shot (shotCount stayed ' + afterAI.rules.shotCount + ')');
    }
  }

  // Test camera switch
  await dPage.evaluate(() => window.__game.setCamera('top'));
  await dPage.waitForTimeout(300);
  await dPage.evaluate(() => window.__game.setCamera('free'));
  await dPage.waitForTimeout(200);
  await dPage.evaluate(() => window.__game.setCamera('aim'));
  await dPage.waitForTimeout(200);
  await dPage.close();

  // --- 4. Mobile 390x844 ---
  const mPage = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  attachListeners('mobile', mPage);
  await mPage.goto('http://127.0.0.1:18796/', { waitUntil: 'load' });
  await mPage.waitForFunction(() => window.__game && window.__game.ready === true, null, { timeout: 60000 });
  await mPage.waitForTimeout(500);
  await mPage.screenshot({ path: path.join(root, 'verify/mobile.png') });
  await mPage.close();

  console.log('WARNINGS:', warnings.length);
  for (const w of warnings) console.log('  WARN:', w);
  console.log('ERRORS:', errors.length);
  for (const e of errors) console.log('  ERR:', e);
  if (errors.length > 0 || movedCount < 5) {
    process.exitCode = 1;
  }
} finally {
  await browser.close();
  server.close();
}
