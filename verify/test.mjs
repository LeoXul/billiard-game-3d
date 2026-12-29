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

async function waitFrames(page, n = 8) {
  await page.evaluate(async (count) => {
    for (let i = 0; i < count; i++) {
      await new Promise((r) => requestAnimationFrame(r));
    }
  }, n);
}

try {
  // === 1. Desktop 1280x720 ===
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  attachListeners('desktop', page);
  await page.goto(baseUrl, { waitUntil: 'load' });
  await page.waitForFunction(() => Boolean(window.__game && window.__game.ready), { timeout: 20000 });
  await waitFrames(page, 12);

  // Verify WPA 9ft default table spec
  const spec8 = await page.evaluate(() => window.__game.getTableSpec());
  assert(Math.abs(spec8.tableW - 2.54) < 0.01 && Math.abs(spec8.tableH - 1.27) < 0.01,
    `8ball spec mismatch: ${spec8.tableW}x${spec8.tableH}`);

  // Verify physiological bio state & chalk state
  const bio = await page.evaluate(() => window.__game.getBioState());
  assert(bio && bio.bpm >= 60 && bio.bpm <= 130, `Invalid BPM: ${JSON.stringify(bio)}`);
  const chalk0 = await page.evaluate(() => window.__game.getChalkLevel());
  assert(chalk0 >= 0.95 && chalk0 <= 1.01, `Expected initial chalk ~1.0, got ${chalk0}`);
  const patronCount = await page.evaluate(() => window.__game.getPatronCount());
  assert(patronCount >= 5, `Expected >=5 bar patrons, got ${patronCount}`);

  // Screenshot 1: FPV showing 3D bridge/grip hands, cue, chalk HUD, breath/BPM gauge
  await page.evaluate(() => {
    window.__game.setCamera('fpv');
  });
  await waitFrames(page, 16);
  await page.screenshot({ path: path.join(root, 'verify/v4_fpv_hands.png') });

  // Screenshot 2: True 12ft WPBSA Snooker table with 22 balls, D-zone, tighter pockets
  await page.evaluate(() => {
    window.__game.setVariant('snooker');
    window.__game.setCamera('free');
  });
  await waitFrames(page, 16);
  const specSnk = await page.evaluate(() => ({
    spec: window.__game.getTableSpec(),
    balls: window.__game.getState().balls.length,
  }));
  assert(Math.abs(specSnk.spec.tableW - 3.569) < 0.01 && Math.abs(specSnk.spec.tableH - 1.778) < 0.01,
    `Snooker spec mismatch: ${specSnk.spec.tableW}x${specSnk.spec.tableH}`);
  assert(specSnk.balls === 22, `Expected 22 snooker balls, got ${specSnk.balls}`);
  await page.screenshot({ path: path.join(root, 'verify/v4_snooker_12ft.png') });

  // Screenshot 3: Wide lounge view showing patrons celebrating / woman dancing / opponent distraction
  await page.evaluate(() => {
    window.__game.setVariant('8ball');
    window.__game.setCamera('free');
    window.__game.triggerDance();
    window.__game.triggerDistraction();
    window.__game.triggerEmote('fire');
  });
  await waitFrames(page, 20);
  await page.screenshot({ path: path.join(root, 'verify/v4_bar_events.png') });

  // Screenshot 4: Chalking / Miscue + HUD feedback + Challenge preset & URL
  const challengeUrl = await page.evaluate(() => window.__game.getChallengeUrl());
  assert(typeof challengeUrl === 'string' && challengeUrl.includes('challenge='), 'Challenge URL missing');
  await page.evaluate(() => {
    window.__game.loadChallengePreset('rail_8ball_bank');
    window.__game.setCamera('aim');
    window.__game.setChalkLevel(0.10);
    window.__game.chalkCue();
  });
  await waitFrames(page, 12);
  await page.screenshot({ path: path.join(root, 'verify/v4_miscue_chalk.png') });
  await waitFrames(page, 40);

  // Verify miscue when chalk is low & high spin shot is taken
  const shotRes = await page.evaluate(() => {
    window.__game.setChalkLevel(0.05);
    return window.__game.shoot(0.05, 0.85, 0.65, 0.35);
  });
  assert(shotRes !== false, 'Shoot returned false');
  await page.evaluate(() => window.__game.stepPhysics(1.0));
  await waitFrames(page, 8);

  await page.close();

  // Verify ?challenge=... URL loading cleanly
  const cPage = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  attachListeners('challenge', cPage);
  await cPage.goto(challengeUrl, { waitUntil: 'load' });
  await cPage.waitForFunction(() => Boolean(window.__game && window.__game.ready), { timeout: 25000 });
  await waitFrames(cPage, 8);
  await cPage.close();

  // === 2. Mobile 390x844 ===
  const mPage = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  attachListeners('mobile', mPage);
  await mPage.goto(baseUrl, { waitUntil: 'load' });
  await mPage.waitForFunction(() => Boolean(window.__game && window.__game.ready), { timeout: 20000 });
  await waitFrames(mPage, 12);
  await mPage.screenshot({ path: path.join(root, 'verify/v4_mobile.png') });
  await mPage.close();

  console.log(`ERRORS: ${errors.length}`);
  for (const e of errors) console.log('  ERR:', e);
  console.log(`WARNINGS: ${warnings.length}`);
  for (const w of warnings) console.log('  WARN:', w);

  if (errors.length > 0) process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
