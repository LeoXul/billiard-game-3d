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

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const baseUrl = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  args: [
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--autoplay-policy=no-user-gesture-required',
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

  // Trigger user interaction so AudioContext unlocks & decodes all local MP3 buffers
  await page.mouse.click(640, 360);
  await page.waitForFunction(() => {
    const st = window.__game.getAudioStatus && window.__game.getAudioStatus();
    return st && st.decodedCount >= 6;
  }, { timeout: 15000 }).catch(() => {});
  await waitFrames(page, 12);

  const audioStatus = await page.evaluate(() => window.__game.getAudioStatus());
  console.log('AUDIO STATUS:', JSON.stringify(audioStatus));
  assert(audioStatus && audioStatus.decodedCount >= 6, `Expected decodedCount >= 6, got ${JSON.stringify(audioStatus)}`);

  // Verify WPA 9ft default table spec
  const spec8 = await page.evaluate(() => window.__game.getTableSpec());
  assert(Math.abs(spec8.tableW - 2.54) < 0.01 && Math.abs(spec8.tableH - 1.27) < 0.01,
    `8ball spec mismatch: ${spec8.tableW}x${spec8.tableH}`);

  // Verify cue elevation 0..75 deg + BGM controls + capture v41_elevation_bgm.png
  await page.evaluate(() => {
    window.__game.setCamera('aim');
    window.__game.setElevation(45);
    window.__game.setBgmEnabled(true);
    window.__game.setBgmTrack(1);
  });
  await waitFrames(page, 16);
  const elevVal = await page.evaluate(() => window.__game.getElevation());
  assert(Math.abs(elevVal - 45) < 0.1, `Expected elevation 45, got ${elevVal}`);
  await page.screenshot({ path: path.join(root, 'verify/v41_elevation_bgm.png') });

  // Test keyboard Q/E shortcuts
  await page.keyboard.press('KeyE');
  const elevAfterE = await page.evaluate(() => window.__game.getElevation());
  assert(Math.abs(elevAfterE - 50) < 0.1, `Expected elevation 50 after E, got ${elevAfterE}`);
  await page.keyboard.press('KeyQ');
  const elevAfterQ = await page.evaluate(() => window.__game.getElevation());
  assert(Math.abs(elevAfterQ - 45) < 0.1, `Expected elevation 45 after Q, got ${elevAfterQ}`);

  // Verify snooker 12ft switch still works cleanly
  await page.evaluate(() => {
    window.__game.setVariant('snooker');
    window.__game.setElevation(0);
  });
  await waitFrames(page, 10);
  const specSnk = await page.evaluate(() => ({
    spec: window.__game.getTableSpec(),
    balls: window.__game.getState().balls.length,
  }));
  assert(Math.abs(specSnk.spec.tableW - 3.569) < 0.01 && specSnk.balls === 22, 'Snooker 12ft check failed');

  await page.close();

  // === 2. Mobile 390x844 ===
  const mPage = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  attachListeners('mobile', mPage);
  await mPage.goto(baseUrl, { waitUntil: 'load' });
  await mPage.waitForFunction(() => Boolean(window.__game && window.__game.ready), { timeout: 20000 });
  await mPage.evaluate(() => {
    window.__game.setElevation(35);
  });
  await waitFrames(mPage, 14);
  await mPage.screenshot({ path: path.join(root, 'verify/v41_mobile.png') });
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
