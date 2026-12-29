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
  '.wasm': 'image/wasm',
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

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const baseUrl = `http://127.0.0.1:${server.address().port}/`;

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

function assert(cond, msg) {
  if (!cond) errors.push('ASSERTION FAILED: ' + msg);
}

function attachListeners(tag, page) {
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(tag + ' console.error: ' + m.text());
    else if (m.type() === 'warning') warnings.push(tag + ' console.warn: ' + m.text());
  });
  page.on('pageerror', (e) => errors.push(tag + ' pageerror: ' + e.message));
  page.on('requestfailed', (r) => errors.push(tag + ' requestfailed: ' + r.url() + ' (' + (r.failure()?.errorText || '') + ')'));
}

let movedCount = 0;

try {
  // --- 1. Desktop 1280x720 ---
  const dPage = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  attachListeners('desktop', dPage);
  await dPage.goto(baseUrl, { waitUntil: 'load' });
  await dPage.waitForFunction(() => window.__game && window.__game.ready === true, null, { timeout: 60000 });
  await dPage.waitForTimeout(500);

  const startState = await dPage.evaluate(() => window.__game.getState());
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

  for (let i = 0; i < 16; i++) {
    const a = startState.balls[i];
    const b = midBreakState.balls[i];
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    if (dist > 0.05 || b.pocketed || b.dropping) movedCount++;
  }
  console.log('MID-BREAK movedCount:', movedCount, 'moving:', midBreakState.moving);
  assert(movedCount >= 5, 'Expected at least 5 balls moved on break, got ' + movedCount);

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
    const afterAI = await dPage.evaluate(() => {
      window.__game.stepPhysics(2.5);
      for (let i = 0; i < 40; i++) {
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
    assert(afterAI.rules.shotCount > shotsBeforeAI,
      'AI turn did not execute a shot (shotCount stayed ' + afterAI.rules.shotCount + ')');
  }

  // --- 4. V3 Programmatic Feature Checks ---
  await dPage.evaluate(() => window.__game.reset('ai', '8ball'));
  await dPage.waitForTimeout(200);

  // Patron count >= 5
  const patronCount = await dPage.evaluate(() => window.__game.getPatronCount());
  assert(patronCount >= 5, 'Expected getPatronCount() >= 5, got ' + patronCount);

  // All 4 camera modes work
  for (const mode of ['fpv', 'aim', 'top', 'free']) {
    const ok = await dPage.evaluate((m) => window.__game.setCamera(m), mode);
    const actual = await dPage.evaluate(() => window.__game.getState().cameraMode);
    assert(ok && actual === mode, `Camera mode ${mode} failed (ok=${ok}, actual=${actual})`);
  }

  // All 4 AI difficulties work
  for (const diff of ['rookie', 'amateur', 'pro', 'master']) {
    const ok = await dPage.evaluate((d) => window.__game.setDifficulty(d), diff);
    const actual = await dPage.evaluate(() => window.__game.getState().difficulty);
    assert(ok && actual === diff, `Difficulty ${diff} failed (ok=${ok}, actual=${actual})`);
  }
  await dPage.evaluate(() => window.__game.setDifficulty('amateur'));

  // All 5 cues work
  for (const cueId of ['house', 'carbon_break', 'pro_maple', 'master_custom', 'ash_snooker']) {
    const ok = await dPage.evaluate((c) => window.__game.setCue(c), cueId);
    const actual = await dPage.evaluate(() => window.__game.getState().cueId);
    assert(ok && actual === cueId, `Cue ${cueId} failed (ok=${ok}, actual=${actual})`);
  }

  // Breathing sway changes over time & holding Shift / #btn-focus activates holdingBreath
  await dPage.evaluate(() => window.__game.setCamera('fpv'));
  await dPage.evaluate(() => window.__game.setCue('master_custom'));
  await dPage.waitForTimeout(900);

  const sway1 = await dPage.evaluate(() => window.__game.getState().aim.swayYaw);
  await dPage.evaluate(() => window.__game.stepPhysics(0.45));
  const sway2 = await dPage.evaluate(() => window.__game.getState().aim.swayYaw);
  assert(Math.abs(sway2 - sway1) > 1e-6, `Expected breathing sway to change over time (${sway1} vs ${sway2})`);

  await dPage.keyboard.down('ShiftLeft');
  await dPage.evaluate(() => window.__game.stepPhysics(0.1));
  const breathShiftOn = await dPage.evaluate(() => window.__game.getState().aim.holdingBreath);
  assert(breathShiftOn === true, 'Expected Shift to activate holdingBreath');
  await dPage.keyboard.up('ShiftLeft');
  await dPage.evaluate(() => window.__game.stepPhysics(0.1));
  const breathShiftOff = await dPage.evaluate(() => window.__game.getState().aim.holdingBreath);
  assert(breathShiftOff === false, 'Expected releasing Shift to deactivate holdingBreath');

  // Also test holding #btn-focus
  const focusBtn = dPage.locator('#btn-focus');
  const focusBox = await focusBtn.boundingBox();
  assert(!!focusBox, 'Expected #btn-focus boundingBox');
  if (focusBox) {
    await dPage.mouse.move(focusBox.x + focusBox.width / 2, focusBox.y + focusBox.height / 2);
    await dPage.mouse.down();
    await dPage.evaluate(() => window.__game.stepPhysics(0.1));
    const breathBtnOn = await dPage.evaluate(() => window.__game.getState().aim.holdingBreath);
    assert(breathBtnOn === true, 'Expected holding #btn-focus to activate holdingBreath');
    await dPage.mouse.up();
    await dPage.evaluate(() => window.__game.stepPhysics(0.1));
  }

  // --- Screenshot 1: v3_fpv.png ---
  await dPage.evaluate(() => {
    window.__game.setCamera('fpv');
    window.__game.setCue('master_custom');
  });
  await dPage.waitForTimeout(950);
  await dPage.screenshot({ path: path.join(root, 'verify/v3_fpv.png') });

  // --- Screenshot 2: v3_bar_crowd.png ---
  await dPage.evaluate(() => {
    window.__game.setCamera('free');
    window.__game.stepPhysics(1.0); // finish 650ms blend so OrbitControls is enabled
  });
  await dPage.mouse.move(640, 360);
  await dPage.mouse.wheel(0, 800);
  await dPage.mouse.move(640, 480);
  await dPage.mouse.down();
  await dPage.mouse.move(580, 140, { steps: 20 });
  await dPage.mouse.up();
  await dPage.evaluate(() => window.__game.stepPhysics(1.2)); // settle orbit damping & advance patron walk
  await dPage.waitForTimeout(300);
  await dPage.screenshot({ path: path.join(root, 'verify/v3_bar_crowd.png') });

  // --- Screenshot 4: v3_cues_hud.png ---
  await dPage.evaluate(() => window.__game.setCamera('aim'));
  await dPage.waitForTimeout(850);
  await dPage.click('#btn-cue');
  await dPage.waitForSelector('#cue-panel:not([hidden])');
  const cueChoicesCount = await dPage.locator('#cue-list .cue-choice').count();
  assert(cueChoicesCount === 5, 'Expected 5 cue choices in #cue-panel, got ' + cueChoicesCount);
  await dPage.waitForTimeout(200);
  await dPage.screenshot({ path: path.join(root, 'verify/v3_cues_hud.png') });
  await dPage.click('#btn-cue-close');
  await dPage.waitForSelector('#cue-panel[hidden]', { state: 'attached' });

  // --- Screenshot 3: v3_snooker.png ---
  const snookerOk = await dPage.evaluate(() => window.__game.setVariant('snooker'));
  assert(snookerOk === true, 'setVariant("snooker") returned false');
  await dPage.evaluate(() => window.__game.setCamera('aim'));
  await dPage.waitForTimeout(900);
  const snookerState = await dPage.evaluate(() => window.__game.getState());
  assert(snookerState.balls.length === 22, 'Expected 22 balls in Snooker, got ' + snookerState.balls.length);
  const snookerHudText = await dPage.evaluate(() => ({
    p1Group: document.getElementById('p1-group')?.textContent,
    p1BreakHidden: document.getElementById('p1-break')?.hidden,
    targetHidden: document.getElementById('target-badge')?.hidden,
    targetText: document.getElementById('target-badge')?.textContent,
    variantVal: document.getElementById('variant-select')?.value,
  }));
  assert(
    snookerHudText.variantVal === 'snooker' &&
    snookerHudText.p1BreakHidden === false &&
    snookerHudText.targetHidden === false &&
    snookerHudText.p1Group?.includes('分'),
    'Snooker HUD did not update properly: ' + JSON.stringify(snookerHudText)
  );
  await dPage.screenshot({ path: path.join(root, 'verify/v3_snooker.png') });

  // --- Screenshot 5: v3_replay.png ---
  await dPage.evaluate(() => {
    window.__game.setVariant('8ball');
    window.__game.setMode('practice', '8ball');
    window.__game.setCamera('aim');
  });
  await dPage.waitForTimeout(300);

  // Shoot a break first, then find a clean direct pot shot so a ball is pocketed quickly (t <= 1.8s)
  await dPage.evaluate(() => {
    window.__game.shoot(0.02, 0.96, 0, 0.15);
    for (let i = 0; i < 40; i++) {
      const s = window.__game.getState();
      if (!s.inFlight && !s.moving && !s.replaying) break;
      if (s.replaying) window.__game.skipReplay();
      window.__game.stepPhysics(0.5);
    }
    if (window.__game.isReplaying()) window.__game.skipReplay();
  });

  // If the break itself didn't pocket a ball quickly, shoot a direct ghost-ball pot shot
  const needPotShot = await dPage.evaluate(() => {
    const s = window.__game.getState();
    const pots = (s.pocketEvents || []).filter(e => e.ballId !== 0);
    return pots.length === 0 || pots[0].t > 1.8;
  });

  if (needPotShot) {
    const shotFound = await dPage.evaluate(() => {
      const POCKETS = [
        { x: -1.12, z: -0.56 }, { x: 0, z: -0.572 }, { x: 1.12, z: -0.56 },
        { x: -1.12, z: 0.56 },  { x: 0, z: 0.572 },  { x: 1.12, z: 0.56 },
      ];
      const R = 0.028575;
      const s = window.__game.getState();
      const cue = s.balls.find(b => b.id === 0);
      if (!cue || cue.pocketed) return false;
      let best = null;
      for (const b of s.balls) {
        if (b.id === 0 || b.pocketed) continue;
        for (const p of POCKETS) {
          const dx = p.x - b.x, dz = p.z - b.z;
          const dBP = Math.hypot(dx, dz);
          if (dBP < 0.05) continue;
          const gx = b.x - (dx / dBP) * 2 * R;
          const gz = b.z - (dz / dBP) * 2 * R;
          const cx = gx - cue.x, cz = gz - cue.z;
          const dCG = Math.hypot(cx, cz);
          const dot = (cx / dCG) * (dx / dBP) + (cz / dCG) * (dz / dBP);
          if (dot < 0.65) continue; // straight-ish cut
          // Check clear path from cue->ghost and ball->pocket
          let blocked = false;
          for (const o of s.balls) {
            if (o.id === 0 || o.id === b.id || o.pocketed) continue;
            // point-segment distance check
            const segDist = (x1, z1, x2, z2) => {
              const vx = x2 - x1, vz = z2 - z1, l2 = vx * vx + vz * vz;
              const t = Math.max(0, Math.min(1, ((o.x - x1) * vx + (o.z - z1) * vz) / l2));
              return Math.hypot(o.x - (x1 + t * vx), o.z - (z1 + t * vz));
            };
            if (segDist(cue.x, cue.z, gx, gz) < 2.05 * R || segDist(b.x, b.z, p.x, p.z) < 2.05 * R) {
              blocked = true;
              break;
            }
          }
          if (!blocked) {
            const score = dot * 2 - (dCG + dBP);
            if (!best || score > best.score) best = { score, angle: Math.atan2(cz, cx) };
          }
        }
      }
      if (!best) return false;
      window.__game.shoot(best.angle, 0.78, 0, 0);
      for (let i = 0; i < 40; i++) {
        if (window.__game.isReplaying()) window.__game.skipReplay();
        const st = window.__game.getState();
        if (!st.inFlight && !st.moving) break;
        window.__game.stepPhysics(0.5);
      }
      if (window.__game.isReplaying()) window.__game.skipReplay();
      return true;
    });
    assert(shotFound, 'Failed to find/execute clean pot shot for replay test');
  }

  const triggered = await dPage.evaluate(() => window.__game.triggerReplay());
  assert(triggered === true, 'triggerReplay() returned false');
  assert(await dPage.evaluate(() => window.__game.isReplaying()) === true, 'isReplaying() should be true');
  await dPage.waitForTimeout(300);
  // Advance slow-motion replay to just before the pocket drop so close-up framing & ball drop are visible
  await dPage.evaluate(() => {
    const s = window.__game.getState();
    const pots = (s.pocketEvents || []).filter(e => e.ballId !== 0);
    if (pots.length) {
      const targetT = Math.max(0.2, pots[0].t - 0.08);
      const closeStart = Math.max(0, pots[0].t - 1.8);
      const realWait = closeStart + (targetT - closeStart) / 0.35;
      if (realWait > 0.1) window.__game.stepPhysics(realWait);
    }
  });
  await dPage.waitForTimeout(100);
  const replayOverlayVisible = await dPage.evaluate(() => !document.getElementById('replay-overlay').hidden);
  assert(replayOverlayVisible, '#replay-overlay should be visible during replay');
  await dPage.screenshot({ path: path.join(root, 'verify/v3_replay.png') });

  const skipped = await dPage.evaluate(() => window.__game.skipReplay());
  assert(skipped === true, 'skipReplay() returned false');
  assert(await dPage.evaluate(() => window.__game.isReplaying()) === false, 'isReplaying() should be false after skipReplay()');
  const replayOverlayHidden = await dPage.evaluate(() => document.getElementById('replay-overlay').hidden === true);
  assert(replayOverlayHidden, '#replay-overlay should be hidden after skipReplay()');

  await dPage.close();

  // --- 5. Mobile 390x844 ---
  const mPage = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  attachListeners('mobile', mPage);
  await mPage.goto(baseUrl, { waitUntil: 'load' });
  await mPage.waitForFunction(() => window.__game && window.__game.ready === true, null, { timeout: 60000 });
  await mPage.waitForTimeout(500);
  await mPage.screenshot({ path: path.join(root, 'verify/v3_mobile.png') });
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
