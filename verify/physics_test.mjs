import assert from 'node:assert/strict';
import * as config from '../js/config.js';
import { analyzeShotDeviation, computeAIShot, computeSpectatorAssistShot, createRulesEngine } from '../js/rules.js';
import { createPhysicsWorld } from '../js/physics.js';
import { createProfileManager } from '../js/profile.js';

const { BALL_RADIUS: R, HALF_W, HALF_H, POCKETS, HEAD_STRING_X } = config;

// Run the original CCD fixtures at their calibrated v2 cue speed.
const legacyCue = { maxSpeed: 7.6, squirt: 0 };
const standardCue = { maxSpeed: 6.2 };
const DT = 1 / 480;
const G = 9.81;
const deg = 180 / Math.PI;
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const cm = m => (100 * m).toFixed(2);
const near = (actual, expected, tolerance, label) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} vs ${expected} ± ${tolerance}`);

let passed = 0;
function pass(message) {
  console.log('PASS ' + String(++passed).padStart(2) + ' ' + message);
}

function checkTournamentSpecs() {
  const pool = config.getVariantSpec(), snooker = config.getVariantSpec('snooker');
  for (const [spec, expected] of [
    [pool, [2.54, 1.27, 1.27, 0.635, 0.028575, 0.170, 0.114, 0.127, 0.059, 0.063, 0.013,
      0.83, 0.76, 0.20, 0.014, 0.044, 0]],
    [snooker, [3.569, 1.778, 1.7845, 0.889, 0.02625, 0.142, 0.088, 0.094, 0.045, 0.047, 0.024,
      0.85, 0.79, 0.19, 0.010, 0.038, 0.0022]],
  ]) {
    assert.deepEqual([spec.tableW, spec.tableH, spec.halfW, spec.halfH, spec.ballRadius, spec.ballMass,
      spec.pocketMouthCorner, spec.pocketMouthSide, spec.pocketCaptureCorner, spec.pocketCaptureSide,
      spec.knuckleR, spec.cushionCorBase, spec.cushionCorFast, spec.muSlide, spec.muRoll,
      spec.muSpin, spec.napBias], expected);
    assert.equal(spec.pockets.length, 6);
    for (const [id, p] of spec.pockets.entries()) {
      const side = id % 3 === 1;
      assert.deepEqual([p.id, p.x, p.z, p.isSide, p.corner], [id, (id % 3 - 1) * spec.halfW,
        (id < 3 ? -1 : 1) * spec.halfH, side, !side]);
      assert.equal(p.mouth, side ? spec.pocketMouthSide : spec.pocketMouthCorner);
      assert.equal(p.captureR, side ? spec.pocketCaptureSide : spec.pocketCaptureCorner);
      assert.equal(p.knuckleR, spec.knuckleR);
      assert.ok(Number.isFinite(p.dropX) && Number.isFinite(p.dropZ));
    }
  }
  assert.deepEqual([config.TABLE_W, config.TABLE_H, HALF_W, HALF_H, R, HEAD_STRING_X],
    [2.54, 1.27, 1.27, 0.635, 0.028575, -0.635]);
  assert.deepEqual(POCKETS, pool.pockets);
  assert.deepEqual(config.CUE_START, { x: -0.635, z: 0 });
  assert.deepEqual(config.FOOT_SPOT, { x: 0.635, z: 0 });
  assert.equal(snooker.baulkX, -1.0475);
  assert.equal(snooker.dRadius, 0.292);
  const order = ['yellow', 'green', 'brown', 'blue', 'pink', 'black'];
  const spots = [[-1.0475, -0.292], [-1.0475, 0.292], [-1.0475, 0], [0, 0], [0.89225, 0], [1.4605, 0]];
  for (const [i, key] of order.entries()) {
    const spot = snooker.spots[key];
    near(spot.x, spots[i][0], 1e-12, key + ' x');
    near(spot.z, spots[i][1], 1e-12, key + ' z');
    assert.deepEqual(config.SNOOKER_BALL_INFO[16 + i].spot, spot);
  }
  assert.deepEqual(config.CUES.map(c => c.squirt), [0.042, 0.012, 0.024, 0.016, 0.018]);
  assert.ok(config.CUES.every(c => c.chalkRetention >= 0.85 && c.chalkRetention <= 1.15));
}

function checkChallengeCodes() {
  assert.deepEqual(config.CHALLENGE_PRESETS.map(p => p.id),
    ['rail_8ball_bank', 'snooker_escape', 'four_ball_clear', 'power_cluster_break']);
  for (const preset of config.CHALLENGE_PRESETS) {
    const { variant, balls, name } = preset, spec = config.getVariantSpec(variant);
    assert.ok(name && preset.description && balls.some(b => b.id === 0));
    for (const b of balls) {
      assert.ok(Math.abs(b.x) <= spec.halfW - spec.ballRadius && Math.abs(b.z) <= spec.halfH - spec.ballRadius);
      assert.ok(balls.every(other => b === other || distance(b, other) >= 2 * spec.ballRadius));
    }
    const payload = { v: 1, variant, balls, seed: 0, title: name + ' 🎱' };
    const code = config.encodeChallenge(payload);
    assert.match(code, /^[A-Za-z0-9_-]+$/);
    assert.deepEqual(config.decodeChallenge(code), payload);
  }
  for (const code of ['', '#!/=', 'e30', 'bnVsbA', btoa(JSON.stringify({ v: 2, variant: '8ball', balls: [] }))]) {
    assert.equal(config.decodeChallenge(code), null);
  }
}

function checkSeeds() {
  for (const variant of ['8ball', 'snooker']) {
    const rack = seed => config.getInitialRackPositions(variant, seed);
    const first = rack(0), second = rack('联赛');
    assert.deepEqual(first, rack(0));
    assert.deepEqual(second, rack('联赛'));
    assert.notDeepEqual(first, second);
    assert.notDeepEqual(first, rack(1));
    const spec = config.getVariantSpec(variant), diameter = 2 * spec.ballRadius;
    for (const layout of [first, second]) {
      assert.deepEqual(layout[0], { id: 0, ...spec.cueStart });
      assert.deepEqual(layout[1], rack()[1], 'fixed apex');
      for (const b of layout) {
        if (b.id > 15) assert.deepEqual(b, { id: b.id, ...config.SNOOKER_BALL_INFO[b.id].spot });
        const nearest = Math.min(...layout.filter(o => o !== b).map(o => distance(o, b)));
        assert.ok(nearest >= diameter - 1e-12, 'rack overlap');
        if (b.id > 0 && b.id <= 15) assert.ok(nearest <= diameter + 0.0006 + 1e-12);
      }
    }
  }
}

checkTournamentSpecs();
checkChallengeCodes();
checkSeeds();
pass('Equipment    Tournament specs, markings, cue profiles, seeded racks and challenge codes');

function checkState(b) {
  for (const key of ['x', 'y', 'z', 'vy', 'speed', 'qx', 'qy', 'qz', 'qw']) {
    assert.ok(Number.isFinite(b[key]), `ball ${b.id} has invalid ${key}`);
  }
  near(Math.hypot(b.qx, b.qy, b.qz, b.qw), 1, 1e-12, 'quaternion norm');
  assert.ok(b.speed >= 0);
  if (b.pocketed || b.dropping) {
    assert.notEqual(b.dropping, b.pocketed);
    const limit = b.y <= R - 0.012 ? 0.036 : 0.061;
    assert.ok(POCKETS.some(p => Math.hypot(b.x - p.dropX, b.z - p.dropZ) <= limit + 1e-8), 'outside pocket liner');
    assert.ok(b.y >= -0.085 && b.y <= R);
  } else {
    assert.equal(b.y, R);
    assert.ok(Math.abs(b.x) <= HALF_W + 0.005 && Math.abs(b.z) <= HALF_H + 0.005,
      `ball ${b.id} escaped at (${b.x}, ${b.z})`);
  }
}

function checkEvent(e) {
  assert.ok(['ball', 'cushion', 'pocket'].includes(e.type));
  assert.ok(e.intensity >= 0 && e.intensity <= 1);
  assert.ok(Number.isFinite(e.x) && Number.isFinite(e.z));
  assert.ok(Number.isInteger(e.ballA));
  if (e.type === 'cushion') {
    assert.equal(typeof e.jaw, 'boolean');
    assert.equal(e.id, e.ballA);
    assert.ok(Number.isFinite(e.speed) && e.speed >= 0);
  }
  if (e.type === 'ball') assert.ok(Number.isInteger(e.ballB));
  else assert.equal(e.ballB, null);
  if (e.type === 'pocket') assert.ok(POCKETS.some(p => p.id === e.pocketId));
  else assert.equal(e.pocketId, null);
}

// A soft, unobstructed centre hit has a closed-form slide and roll solution.
async function checkCloth() {
  const w = await createPhysicsWorld();
  const start = w.getBall(0);
  const { speed } = w.shootCueBall(0, 0.05, 0, 0, standardCue);
  near(speed, 0.45, 1e-12, 'minimum speed');
  const slideTime = speed / (3.5 * 0.20 * G);
  const rollSpeed = speed * 5 / 7;
  const slideDistance = (speed + rollSpeed) * slideTime / 2;
  const time = 0.25;
  w.step(time);
  const b = w.getBall(0);
  const rollTime = time - slideTime;
  const rollDistance = rollTime * (rollSpeed - 0.014 * G * rollTime / 2);
  near(b.x - start.x, slideDistance + rollDistance, 1e-10, 'slide to roll distance');
  near(b.speed, rollSpeed - 0.014 * G * rollTime, 1e-10, 'rolling drag');
  const angle = (rollSpeed * slideTime / 2 + rollDistance) / R;
  near(b.qz, -Math.sin(angle / 2), 1e-10, 'forward rotation about -Z');
  near(b.qw, Math.cos(angle / 2), 1e-10, 'rolling angle');
}

// Isolate the straight stroke from the break pattern and returning banks.
async function lineUpFive() {
  const w = await createPhysicsWorld();
  w.loadCustomState('8ball', [{ id: 0, x: 0, z: 0 }, { id: 5, x: -0.9, z: -0.265 }]);
  const target = w.getBall(5), pocket = POCKETS[0];
  const angle = Math.atan2(pocket.z - target.z, pocket.x - target.x);
  const dx = Math.cos(angle), dz = Math.sin(angle);
  assert.ok(w.placeCueBall(target.x - 0.45 * dx, target.z - 0.45 * dz));
  const guide = w.raycastAim(angle);
  assert.equal(guide.hitBallId, target.id);
  near(guide.distance, 0.45 - 2 * R, 1e-12, 'ghost distance');
  near(guide.objectDirX * dx + guide.objectDirZ * dz, 1, 1e-12, 'square hit');
  assert.equal(guide.tangentDirX, null);
  return { w, angle, dx, dz, guide, target };
}

async function straightShot(spinY) {
  const { w, angle, dx, dz, guide, target } = await lineUpFive();
  const { speed } = w.shootCueBall(angle, 0.5, 0, spinY, legacyCue);
  const before = Math.sqrt(speed ** 2 + (spinY > 0 ? 1 : -1) * 2 * 0.20 * G * guide.distance);
  let impact = null, min = Infinity, max = -Infinity, postTicks = 0;
  for (let tick = 0; tick < 2 / DT && w.isMoving(); tick++) {
    w.step(DT, e => {
      checkEvent(e);
      if (e.ballA !== 0) return;
      assert.equal(impact, null, 'another cue contact during measurement');
      assert.equal(e.type, 'ball');
      assert.equal(e.ballB, target.id);
      impact = w.getBall(0);
      near(impact.x, guide.contactX, 1e-7, 'ghost X');
      near(impact.z, guide.contactZ, 1e-7, 'ghost Z');
      near(w.getBall(target.id).speed, 0.97 * before, 1e-7, 'equal-mass restitution');
    });
    const cue = w.getBall(0);
    if (!impact) continue;
    const travel = (cue.x - impact.x) * dx + (cue.z - impact.z) * dz;
    min = Math.min(min, travel);
    max = Math.max(max, travel);
    if (++postTicks >= 0.5 / DT && spinY !== 0) break;
  }
  assert.ok(impact, 'missed the 5');
  assert.equal(w.getShotTelemetry().firstContactBallId, target.id);
  assert.deepEqual(w.getShotTelemetry().pocketedIds, [target.id]);
  if (spinY === 0) {
    assert.equal(w.isMoving(), false);
    assert.equal(w.getBall(0).speed, 0);
    assert.ok(min >= -1e-6 && max < 0.06, `stun drifted ${max} m`);
  } else {
    assert.equal(postTicks, 240);
    if (spinY < 0) assert.ok(min < -0.12, `draw reached ${min} m`);
    else assert.ok(max > 0.18, `follow reached ${max} m`);
  }
  return spinY < 0 ? min : max;
}

async function checkThrow(spinX) {
  const { w, angle, dx, dz, target } = await lineUpFive();
  w.shootCueBall(angle, 0.5, spinX, 0, legacyCue);
  w.step(0.14);
  const b = w.getBall(target.id);
  const x = b.x - target.x, z = b.z - target.z;
  const ratio = (dx * z - dz * x) / (dx * x + dz * z);
  assert.ok(ratio * spinX > 0 && Math.abs(ratio) <= 0.05, 'ball throw outside friction cone');
  return Math.atan(ratio) * deg;
}

async function english(spinX) {
  const w = await createPhysicsWorld();
  const angle = -Math.PI / 2, guide = w.raycastAim(angle);
  near(guide.contactZ, R - HALF_H, 1e-12, 'top rail nose');
  const { speed } = w.shootCueBall(angle, 0.5, spinX, 0, legacyCue);
  const incoming = Math.sqrt(speed ** 2 - 2 * 0.20 * G * guide.distance);
  const e = 0.83 - 0.07 * incoming / 5;
  let contact;
  for (let tick = 0; tick < 480 && !contact; tick++) {
    w.step(DT, event => {
      checkEvent(event);
      assert.equal(event.type, 'cushion');
      assert.equal(event.jaw, false);
      contact = w.getBall(0);
      near(contact.z, guide.contactZ, 1e-7, 'cushion TOI');
      near(contact.speed, incoming * Math.hypot(e, 0.16 * (1 + e)), 1e-7, 'K66 rebound');
    });
  }
  assert.ok(contact, 'no rail contact');
  assert.equal(w.getShotTelemetry().cushionHit, true);
  w.step(0.05);
  const b = w.getBall(0);
  assert.ok(b.z > contact.z && (b.x - contact.x) * spinX < 0, 'wrong english direction');
  w.step(10);
  assert.equal(w.isMoving(), false, 'residual english did not decay');
  return { angle: Math.atan2(b.x - contact.x, b.z - contact.z) * deg, x: b.x };
}

async function hardBreak() {
  const w = await createPhysicsWorld();
  const initial = w.getBallStates(), maxTravel = initial.map(() => 0);
  assert.equal(initial.length, 16);
  const cut = w.raycastAim(0.02);
  assert.equal(cut.hitBallId, 1);
  near(Math.hypot(cut.tangentDirX, cut.tangentDirZ), 1, 1e-12, 'unit tangent');
  near(cut.tangentDirX * cut.objectDirX + cut.tangentDirZ * cut.objectDirZ, 0, 1e-12, 'cut tangent');
  assert.ok(cut.cueDirX * cut.tangentDirX + cut.cueDirZ * cut.tangentDirZ > 0);
  assert.equal(w.raycastAim(0).hitBallId, 1);
  assert.equal(w.shootCueBall(0, 1, 0, 0, legacyCue).speed, 7.6);
  assert.equal(w.shootCueBall(0, 1, 0, 0, legacyCue).speed, 0);
  assert.equal(w.placeCueBall(0, 0), false);
  let ticks = 0, minGap = Infinity;
  const events = [];
  while (w.isMoving() && ticks < 15 / DT) {
    w.step(DT, e => { checkEvent(e); events.push(e); });
    ticks++;
    const states = w.getBallStates();
    for (const [i, b] of states.entries()) {
      assert.equal(b.id, i);
      checkState(b);
      maxTravel[i] = Math.max(maxTravel[i], distance(initial[i], b));
      if (b.pocketed || b.dropping) continue;
      for (let j = 0; j < i; j++) {
        const a = states[j];
        if (!a.pocketed && !a.dropping) minGap = Math.min(minGap, distance(a, b) - 2 * R);
      }
    }
  }
  assert.ok(minGap >= -1e-7, `overlap of ${-minGap} m`);
  const moved = maxTravel.filter(d => d > 0.05).length;
  assert.ok(moved >= 10, `only ${moved} moved over 5 cm`);
  assert.equal(w.isMoving(), false, 'still moving after 15 s');
  assert.ok(w.getBallStates().every(b => !b.dropping && b.speed === 0));
  assert.equal(events[0].ballB, 1);
  assert.equal(w.getShotTelemetry().firstContactBallId, 1);
  assert.ok(events.some(e => e.type === 'cushion') && w.getShotTelemetry().cushionHit);
  const atRest = w.getBallStates();
  w.step(1);
  assert.deepEqual(w.getBallStates(), atRest, 'rest jitter');
  w.resetRack();
  assert.deepEqual(w.getBallStates(), initial);
  w.shootCueBall(0, 1, 0, 0, legacyCue);
  for (let i = 0; i < 15 * 60 && w.isMoving(); i++) w.step(1 / 60);
  assert.deepEqual(w.getBallStates(), atRest, 'frame rate changed the break');
  return `${moved}/16 moved >5 cm, max overlap ${(1000 * Math.max(0, -minGap)).toFixed(6)} mm, rest in ${(ticks * DT).toFixed(3)} s`;
}

async function pockets() {
  const w = await createPhysicsWorld();
  const start = w.getBall(0), corner = POCKETS[0];
  const angle = Math.atan2(corner.z - start.z, corner.x - start.x);
  const guide = w.raycastAim(angle);
  near(guide.distance, distance(start, corner) - 0.88 * corner.captureR, 1e-10, 'pocket entry');
  w.shootCueBall(angle, 0.5, 0, 0, legacyCue);
  let entry = null, ticks = 0, lastY = R;
  for (; ticks < 480 && w.isMoving(); ticks++) {
    w.step(DT, e => {
      checkEvent(e);
      assert.equal(e.type, 'pocket', 'clean shot brushed the jaw');
      assert.equal(e.pocketId, corner.id);
      assert.equal(entry, null);
      entry = ticks;
      near(distance(e, corner), corner.captureR * 0.88, 1e-8, 'capture radius');
      assert.ok(w.getBall(0).dropping);
    });
    const b = w.getBall(0);
    checkState(b);
    if (b.dropping) {
      assert.ok(b.y < lastY);
      assert.equal(w.raycastAim(0), null);
      near(Math.sqrt(2 * (R - b.y) / G), (ticks - entry) * DT, DT, 'free fall time');
      lastY = b.y;
    }
  }
  const sunk = w.getBall(0), duration = (ticks - entry) * DT;
  assert.ok(sunk.pocketed && !sunk.dropping && sunk.y === -0.085);
  near(duration, Math.sqrt(2 * (R + 0.085) / G), 2 * DT, 'drop duration');
  assert.equal(w.raycastAim(0), null);
  const telemetry = w.getShotTelemetry();
  assert.deepEqual(telemetry.pocketedIds, [0]);
  assert.equal(telemetry.firstContactBallId, null);
  assert.equal(telemetry.cueScratched, true);
  assert.equal(telemetry.cushionHit, false);
  assert.equal(telemetry.cushionHitsBeforePot, 0);
  assert.equal(telemetry.pocketedDetails[0].pocketId, 0);
  near(telemetry.pocketedDetails[0].travelDist, guide.distance, 1e-8, 'scratch distance');
  assert.equal(w.canPlaceCueBall(0, 0, true), false);
  assert.equal(w.canPlaceCueBall(HEAD_STRING_X, 0, true), true);
  assert.ok(w.placeCueBall(start.x, start.z));

  // Strike the rounded long-rail jaw 5 degrees around its arc, then
  // verify the rebound reaches the short-rail jaw and comes back out.
  const k = 0.013, theta = 5 / deg;
  const mouth = 0.114 / Math.SQRT2, run = mouth - 0.022;
  const tip = { x: -HALF_W + mouth + k * 0.056 / (run + Math.hypot(run, 0.056)), z: -HALF_H - k };
  const x = tip.x - (R + k) * Math.sin(theta), z = tip.z + (R + k) * Math.cos(theta);
  const clip = Math.atan2(z - start.z, x - start.x), aim = w.raycastAim(clip);
  near(aim.contactX, x, 1e-10, 'knuckle X');
  near(aim.contactZ, z, 1e-10, 'knuckle Z');
  w.shootCueBall(clip, 0.3, 0, 0, legacyCue);
  const hits = [];
  for (let i = 0; i < 6 / DT && w.isMoving(); i++) {
    w.step(DT, e => {
      checkEvent(e);
      assert.equal(e.type, 'cushion');
      hits.push(e);
    });
    checkState(w.getBall(0));
  }
  assert.ok(hits.length >= 2 && hits[1].x < -HALF_W, 'did not rattle between jaws');
  assert.ok(hits[0].jaw && hits[1].jaw);
  near(distance(hits[0], tip), k, 1e-7, 'rounded jaw radius');
  assert.equal(w.getShotTelemetry().cushionHit, false, 'pre-contact rail credited on a non-break');
  assert.ok(!w.isMoving() && !w.getBall(0).pocketed && distance(w.getBall(0), corner) > 0.2);

  // Aim at a point 6.6 mm along the angled facing, just beyond the fillet.
  w.resetRack();
  const length = Math.hypot(run, 0.056);
  const face = { x: -HALF_W + mouth - 0.0066 * run / length, z: -HALF_H - 0.0066 * 0.056 / length };
  const facingAngle = Math.atan2(face.z + R * run / length - start.z, face.x - R * 0.056 / length - start.x);
  const facingGuide = w.raycastAim(facingAngle);
  near(Math.hypot(facingGuide.contactX - face.x, facingGuide.contactZ - face.z), R, 1e-9, 'facing guide');
  const facingHits = [];
  w.shootCueBall(facingAngle, 0.45, 0, 0, legacyCue);
  w.step(1, e => facingHits.push(e));
  assert.equal(facingHits[0].type, 'cushion');
  near(distance(facingHits[0], face), 0, 1e-7, 'angled facing contact');

  // A ball running exactly along either rail must clear its tangent knuckle.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    w.resetRack();
    assert.ok(w.placeCueBall(0.5 * sx, sz * (HALF_H - R)));
    const along = sx < 0 ? 0 : Math.PI;
    const sideGuide = w.raycastAim(along);
    const events = [];
    w.shootCueBall(along, 0.5, 0, 0, legacyCue);
    w.step(1, e => events.push(e));
    assert.deepEqual(events.map(e => [e.type, e.pocketId]), [['pocket', sz < 0 ? 1 : 4]]);
    near(events[0].x, sideGuide.contactX, 1e-8, 'side entry guide');
  }
  return `corner drop ${duration.toFixed(3)} s, jaw radius ${(distance(hits[0], tip) * 1000).toFixed(2)} mm, ${hits.length} rebounds, clean side entry`;
}

async function checkCustomWorld() {
  const w = await createPhysicsWorld();
  for (const { variant, balls } of config.CHALLENGE_PRESETS) {
    w.shootCueBall(0, 3, 1, 1);
    w.step(0.031);
    assert.ok(w.loadCustomState(variant, balls));
    assert.deepEqual(w.getTableSpec(), config.getVariantSpec(variant));
    assert.equal(w.isMoving(), false);
    assert.deepEqual(w.getRollingSpeedSum(), { speedSum: 0, napDir: 0 });
    assert.equal(w.getShotTelemetry().firstContactBallId, null);
    assert.ok(w.getBallStates().every(b => !b.dropping && b.speed === 0 && b.qw === 1));
    const layout = w.exportState();
    assert.deepEqual(layout.balls.filter(b => !b.pocketed), balls);
    assert.equal(layout.variant, variant);
    const payload = config.decodeChallenge(config.encodeChallenge({ ...layout, seed: 'match' }));
    w.resetRack();
    w.loadCustomState(payload.variant, payload.balls);
    assert.deepEqual(w.exportState(), layout);
    layout.balls[0].x = 42;
    assert.equal(w.getBall(0).x, balls[0].x);
    assert.equal(w.loadCustomState(variant, [balls[0], balls[0]]), false);
    assert.equal(w.getBall(0).x, balls[0].x, 'invalid load changed the world');
  }
  for (const variant of ['8ball', 'snooker']) {
    const run = seed => {
      w.resetRack(variant, seed);
      for (const ball of config.getInitialRackPositions(variant, seed)) {
        const b = w.getBall(ball.id);
        assert.deepEqual([b.x, b.z], [ball.x, ball.z]);
      }
      w.shootCueBall(0, 6);
      w.step(1);
      return w.exportState();
    };
    const first = run(5);
    assert.deepEqual(run(5), first);
    assert.notDeepEqual(run(6), first);
  }
}

async function checkNapAndRails() {
  const w = await createPhysicsWorld();
  for (const variant of ['8ball', 'snooker']) {
    const snooker = variant === 'snooker';
    const reset = () => w.loadCustomState(variant, [{ id: 0, x: 0, z: 0.1 }]);
    const travel = sign => {
      reset();
      const angle = sign === 1 ? 0 : Math.PI;
      // Pure roll from the first tick, with no sliding to mask the nap.
      w.shootCueBall(angle, 0.45, 0, 1 / 2.2);
      w.step(0.5);
      const { speedSum, napDir } = w.getRollingSpeedSum();
      near(speedSum, 0.45 - 0.5 * G * (snooker ? 0.010 - sign * 0.0022 : 0.014), 1e-9, 'rolling speed');
      near(napDir, snooker ? sign : 0, 1e-10, 'rolling sound direction');
      w.step(6);
      assert.equal(w.isMoving(), false);
      return Math.abs(w.getBall(0).x);
    };
    const forward = travel(1), backward = travel(-1);
    if (snooker) assert.ok(forward > backward + 0.4);
    else near(forward, backward, 1e-10, 'worsted cloth symmetry');
    reset();
    near(w.raycastAim(0).contactX, snooker ? 1.75825 : 1.241425, 1e-10, 'short rail');
    assert.equal(w.canPlaceCueBall(1.55, 0.75), snooker);
    for (const speed of [1, 6]) {
      const edge = snooker ? 1.75825 : 1.241425;
      assert.ok(w.loadCustomState(variant, [{ id: 0, x: edge, z: 0.1 }]));
      w.shootCueBall(0, speed);
      let cor;
      w.step(DT, e => {
        checkEvent(e);
        assert.equal(e.jaw, false);
        cor = -w.getBall(0).vx / speed;
      });
      near(cor, snooker ? (speed === 1 ? 0.838 : 0.79) : (speed === 1 ? 0.816 : 0.76), 1e-9, 'rail COR');
    }
  }
}

async function checkSquirtAndMiscue() {
  const w = await createPhysicsWorld();
  function stroke(speed, x, y, options) {
    w.resetRack();
    const result = w.shootCueBall(0.25, speed, x, y, options);
    assert.ok(result.ok);
    const b = w.getBall(0);
    near(Math.atan2(b.vz, b.vx), result.effectiveAngle, 1e-12, 'actual yaw');
    near(b.speed, result.speed, 1e-12, 'actual transfer');
    assert.equal(w.getShotTelemetry().miscue, result.miscue);
    return result;
  }
  for (const { id, squirt } of config.CUES) {
    near(stroke(5, 1, 0, { cueId: id }).effectiveAngle, 0.25 - squirt, 1e-12, id + ' cue selection');
    for (const speed of [0.8, 2.25, 4.5, 6]) for (const x of [-0.8, 0.8]) {
      const result = stroke(speed, x, 0, { cueId: id, squirt });
      assert.equal(result.miscue, false);
      assert.equal(result.speed, speed);
      near(result.effectiveAngle, 0.25 - x * squirt * Math.min(1, speed / 4.5), 1e-12, id);
    }
  }
  near(stroke(5, 1, 0, { cueId: 'house', squirt: 0 }).effectiveAngle, 0.25, 1e-12, 'explicit override');
  near(stroke(5, 1, 0).effectiveAngle, 0.23, 1e-12, 'default squirt');
  withRandom(0, () => {
    assert.ok(!stroke(3.1, 0.26, 0, { chalkLevel: 0 }).miscue);
    assert.ok(!stroke(6, 1, 1, { chalkLevel: 0.25 }).miscue);
    assert.ok(stroke(2, 0, -0.27, { chalkLevel: 0.24 }).miscue);
    assert.ok(stroke(3.11, 0, 0, { chalkLevel: 0.2 }).miscue);
  });
  assert.ok(!withRandom(0.999, () => stroke(4, 0.5, 0, { chalkLevel: 0.24 })).miscue);
  withRandom(0.01, () => {
    assert.ok(!stroke(4, 0.5, 0, { chalkLevel: 0.3 }).miscue);
    assert.ok(stroke(4, 0.5, 0, { chalkLevel: 0.3, elevationDeg: 60 }).miscue);
    assert.ok(!stroke(4, 0.5, 0, { chalkLevel: 0.35, elevationDeg: 25 }).miscue);
  });
  for (const roll of [0.1, 0.9]) {
    const miss = withRandom(roll, () => stroke(5, 0.5, 0.2, { chalkLevel: 0 }));
    assert.ok(miss.miscue && miss.speed >= 1.4 && miss.speed <= 2.25);
    const yaw = Math.abs(miss.effectiveAngle - 0.24);
    assert.ok(yaw >= 0.14 && yaw <= 0.28);
  }
  assert.ok(stroke(1, 0, 0, { forceMiscue: true }).miscue);
  const invalid = w.shootCueBall(0, 2);
  assert.equal(invalid.ok, false);
  assert.equal(invalid.speed, 0);
  assert.ok(w.getShotTelemetry().miscue, 'rejected shot overwrote telemetry');
  w.resetRack();
  assert.ok(!w.shootCueBall(NaN, 3).ok && !w.shootCueBall(0, 0).ok);
  assert.ok(!w.shootCueBall(0, 3, 1, 0, { squirt: NaN }).ok);
}

async function checkTightJaws() {
  const w = await createPhysicsWorld();
  // The same fast parallel offsets should fall on pool and rattle back
  // onto the bed on snooker. Check both sides of the rounded entrances.
  for (const variant of ['8ball', 'snooker']) {
    w.resetRack(variant);
    const { halfW, halfH } = w.getTableSpec();
    for (const side of [true, false]) for (const sign of [-1, 0, 1]) {
      const offset = sign * (side ? 0.038 : 0.029 / Math.SQRT2);
      const x = side ? offset : halfW - 0.35 + offset;
      const z = -halfH + 0.35 + (side ? 0 : offset);
      w.loadCustomState(variant, [{ id: 0, x, z }]);
      const events = [];
      w.shootCueBall(side ? -Math.PI / 2 : -Math.PI / 4, 5);
      w.step(0.35, e => { checkEvent(e); events.push(e); });
      if (variant === 'snooker' && sign) {
        assert.ok(events[0].jaw && events[0].speed > 0);
        assert.ok(events.every(e => e.type === 'cushion'));
        const cue = w.getBall(0);
        assert.ok(!cue.pocketed && !cue.dropping && cue.z > -halfH + 0.08);
      } else {
        assert.ok(w.getBall(0).pocketed);
        assert.equal(events.at(-1).pocketId, side ? 1 : 2);
        if (!sign) assert.equal(events.length, 1);
      }
    }
  }
}

await checkCloth();
await checkCustomWorld();
await checkNapAndRails();
await checkSquirtAndMiscue();
await checkTightJaws();
pass('Dynamics     Saved states, seeded breaks, nap, rails, jaw rejection, squirt and chalk risk');
pass(`Stun        +${cm(await straightShot(0))} cm at rest (slide and roll verified)`);
pass(`Draw         ${cm(await straightShot(-0.9))} cm in 0.5 s`);
pass(`Follow      +${cm(await straightShot(0.9))} cm in 0.5 s`);
const right = await english(0.9), left = await english(-0.9);
const spread = left.angle - right.angle;
assert.ok(spread > 8 && left.x > right.x);
near(left.angle, -right.angle, 1e-8, 'mirror rebound');
const spread80 = (await english(-0.8)).angle - (await english(0.8)).angle;
assert.ok(spread80 > 5, `80% english spread was only ${spread80} degrees`);
const throwAngle = await checkThrow(0.8);
near(throwAngle, -await checkThrow(-0.8), 1e-8, 'mirror throw');
pass(`English      ${right.angle.toFixed(2)}° / +${left.angle.toFixed(2)}°, spread ${spread.toFixed(2)}°, X separation ${cm(left.x - right.x)} cm, throw ±${throwAngle.toFixed(2)}°`);
pass(`Hard break   ${await hardBreak()}`);
pass(`Pockets      ${await pockets()}`);

function checkVariants() {
  assert.equal(config.CAMERA_MODES.FPV, 'fpv');
  assert.deepEqual(config.getInitialRackPositions(), config.getInitialRackPositions('8ball'));
  const rack = config.getInitialRackPositions('snooker');
  assert.equal(new Set(rack.map(b => b.id)).size, 22);
  const [cue, red] = rack;
  near(cue.x, -1.1675, 1e-12, 'D start');
  assert.equal(cue.z, 0.06);
  near(red.x, 0.94875, 1e-12, 'apex');
  assert.ok(config.isInsideSnookerD(cue.x, cue.z));
  assert.ok(config.isInsideSnookerD(-1.3395, 0));
  assert.ok(config.isInsideSnookerD(-1.0475, -0.292));
  assert.ok(!config.isInsideSnookerD(-1.0474, 0) && !config.isInsideSnookerD(-1.3395, 0.05));
  for (const ball of rack) {
    const info = config.SNOOKER_BALL_INFO[ball.id];
    assert.equal(info.points, ball.id > 15 ? ball.id - 14 : Number(ball.id !== 0));
    if (info.isColor) assert.deepEqual(ball, { id: ball.id, ...info.spot });
    for (const other of rack) {
      if (other !== ball) assert.ok(distance(other, ball) >= 0.0525 - 1e-12);
    }
  }
  assert.deepEqual(config.CUES.map(c => c.maxSpeed), [5.8, 7.8, 6.4, 6.9, 6.1]);
  for (const cue of config.CUES) {
    assert.equal(config.getCueById(cue.id), cue);
    assert.ok(cue.style.shaftColor && cue.aimLength > cue.deflectionLength && cue.deflectionLength > cue.tangentLength);
  }
  assert.equal(config.getCueById('unknown').id, 'pro_maple');
}
checkVariants();
pass('Variants     Snooker rack, D boundary, color spots and cue profiles');

async function checkWorlds() {
  const pool = await createPhysicsWorld();
  const w = await createPhysicsWorld('snooker');
  assert.equal(w.getBallStates().length, 22);
  assert.equal(w.getVariant(), 'snooker');
  assert.equal(w.getBallRadius(), 0.02625);
  assert.equal(w.getBall(22), null);
  for (const b of w.getBallStates()) {
    assert.equal(b.radius, 0.02625);
    assert.equal(b.y, b.radius);
    assert.equal(b.vx, 0);
    assert.equal(b.vz, 0);
  }
  assert.equal(pool.getBallRadius(), R);
  assert.equal(pool.getBall(16), null);
  assert.equal(pool.raycastAim(0).hitBallId, 1);
  const contact = pool.raycastAim(0).distance;
  assert.equal(pool.raycastAim(0, contact).hitBallId, 1, 'include contact exactly at the guide limit');
  const short = pool.raycastAim(0, 0.75);
  assert.equal(short.hitBallId, null);
  near(short.distance, 0.75, 1e-12, 'short cue guide');
  const full = pool.shootCueBall(0, 1, 0, 0, standardCue);
  assert.deepEqual(full, { ok: true, miscue: false, speed: 6.2, effectiveAngle: 0,
    elevationDeg: 0, isJump: false, isMasse: false });
  for (const cue of config.CUES) {
    w.resetRack();
    const shot = w.shootCueBall(0.12, 1, 0.4, -0.3, { maxSpeed: cue.maxSpeed, spinScale: cue.spinControl, squirt: cue.squirt });
    near(shot.speed, cue.maxSpeed, 1e-12, cue.id);
    near(w.getBall(0).vx, cue.maxSpeed * Math.cos(0.12 - 0.4 * cue.squirt), 1e-12, 'cue velocity');
  }
  w.resetRack();
  w.shootCueBall(0, 0.4, 1, -1, { spinScale: 0, squirt: 0 });
  w.step(0.05);
  const noSpin = w.getBall(0);
  w.resetRack();
  w.shootCueBall(0, 0.4);
  w.step(0.05);
  assert.deepEqual(w.getBall(0), noSpin);
  w.setVariant('8ball');
  assert.equal(w.isMoving(), false);
  assert.equal(w.getBallStates().length, 16);
  assert.equal(w.getVariant(), '8ball');
  assert.equal(w.getBallRadius(), R);
  assert.equal(pool.isMoving(), true);
  w.resetRack('snooker');
  assert.equal(w.getBall(21).x, 1.4605);
  assert.equal(w.canPlaceCueBall(-1.0475, 0, false, true), false); // occupied brown
  assert.equal(w.placeCueBall(-0.6, 0.1, false, true), false);
  assert.equal(w.placeCueBall(-1.34, 0, false, true), false);
  assert.ok(w.placeCueBall(-1.25, 0, false, true));
  assert.equal(w.placeCueBall(0.25, 0, true), false);
  assert.ok(w.placeCueBall(-1.20, -0.3045));
  const start = w.getBall(0);
  const corner = Math.atan2(-0.889 - start.z, -1.7845 - start.x);
  near(w.raycastAim(corner).distance, distance(start, { x: -1.7845, z: -0.889 }) + 0.024 - 0.88 * 0.045, 1e-10, 'snooker corner');
  w.shootCueBall(corner, 0.35, 0, 0, standardCue);
  w.step(10, checkEvent);
  assert.ok(w.getBall(0).pocketed && w.getShotTelemetry().cueScratched);
}

async function checkSnookerPot() {
  const w = await createPhysicsWorld('snooker');
  assert.ok(w.placeCueBall(0, 0.24));
  const angle = -Math.PI / 2;
  const guide = w.raycastAim(angle);
  assert.equal(guide.hitBallId, 19);
  near(guide.distance, 0.1875, 1e-10, 'snooker ghost');
  w.shootCueBall(angle, 0.28, 0, 0, standardCue);
  w.step(15, checkEvent);
  assert.ok(w.getBall(19).pocketed);
  const t = w.getShotTelemetry();
  assert.equal(t.firstContactBallId, 19);
  near(t.firstContactDistance, guide.distance, 1e-8, 'first contact');
  assert.equal(t.cueStartX, 0);
  assert.equal(t.cueStartZ, 0.24);
  assert.deepEqual(t.pocketedIds, [19]);
  const [p] = t.pocketedDetails;
  assert.equal(p.ballId, 19);
  assert.equal(p.pocketId, 1);
  near(p.cutAngleDeg, 0, 1e-5, 'straight blue');
  near(p.travelDist, 0.889 + 0.024 - 0.88 * 0.047, 1e-7, 'blue to side');
  assert.ok(!p.bankHit && !p.comboHit);
  p.ballId = 0;
  assert.equal(w.getShotTelemetry().pocketedDetails[0].ballId, 19);
  assert.ok(w.placeCueBall(-0.78, 0));
  assert.deepEqual(w.respotBall(19), { x: 0, z: 0 });
  assert.equal(w.getBall(19).pocketed, false);
  assert.equal(w.getBall(19).speed, 0);
}

await checkWorlds();
pass('Physics      Independent worlds, switching, cue speed and spin, D placement and corner drop');
await checkSnookerPot();
pass('Blue pot     Snooker side pocket, shot telemetry and respot');

async function checkRespotFallback() {
  const w = await createPhysicsWorld('snooker');
  // Clear black and blue, then leave white on the blue spot.
  const pockets = w.getTableSpec().pockets;
  for (const [id, pocket] of [[21, pockets[5]], [19, pockets[1]]]) {
    const b = w.getBall(id);
    const a = Math.atan2(pocket.z - b.z, pocket.x - b.x);
    assert.ok(w.placeCueBall(b.x - 0.24 * Math.cos(a), b.z - 0.24 * Math.sin(a)));
    w.shootCueBall(a, 0.28, 0, 0, standardCue);
    w.step(15);
    assert.deepEqual(w.getShotTelemetry().pocketedIds, [id]);
    assert.equal(w.getShotTelemetry().pocketedDetails[0].bankHit, false, 'a pocket jaw is not a bank');
  }
  assert.ok(w.placeCueBall(0, 0));
  assert.deepEqual(w.respotBall(19, config.SNOOKER_SPOTS.blue), { x: 1.4605, z: 0 });
  const pos = w.respotBall(21);
  assert.equal(pos.z, 0);
  assert.ok(pos.x > 1.513 && pos.x < 1.513001, 'black should be just clear of blue towards +X');
  assert.ok(distance(w.getBall(19), w.getBall(21)) > 0.0525);
  assert.equal(w.respotBall(1), null);
  assert.equal(w.isMoving(), false);
}

async function checkHighlights() {
  const w = await createPhysicsWorld('snooker');
  const guide = w.raycastAim(0);
  w.shootCueBall(0, 1, 0, 0, standardCue);
  let rails = 0, pots = 0;
  w.step(15, event => {
    checkEvent(event);
    if (event.type === 'pocket') pots++;
    if (!pots && event.type === 'cushion') rails++;
  });
  const t = w.getShotTelemetry();
  near(t.firstContactDistance, guide.distance, 1e-7, 'long break contact');
  assert.equal(t.firstContactBallId, 3);
  assert.equal(t.cushionHitsBeforePot, rails);
  assert.ok(t.pocketedDetails.some(p => p.ballId === 11 && p.comboHit && !p.bankHit));
  const rest = w.getBallStates();
  assert.ok(rest.every(b => !b.dropping && !b.speed));
  w.resetRack();
  w.shootCueBall(0, 1, 0, 0, standardCue);
  for (let i = 0; i < 900 && w.isMoving(); i++) w.step(1 / 60);
  assert.deepEqual(w.getBallStates(), rest);
  assert.deepEqual(w.getShotTelemetry(), t);

  w.resetRack();
  const cut = -35 / deg;
  assert.ok(w.placeCueBall(-0.20 * Math.cos(cut), 0.0525 - 0.20 * Math.sin(cut)));
  // Outside English offsets throw over the longer path to the 12 ft side.
  w.shootCueBall(cut, 0.35, -0.36, 0, { ...standardCue, squirt: 0 });
  w.step(15);
  const [thin] = w.getShotTelemetry().pocketedDetails;
  near(thin.cutAngleDeg, 55, 1e-5, 'thin cut');
  assert.ok(!thin.comboHit && !thin.bankHit);

  w.resetRack();
  const bank = -81 / deg;
  w.respotBall(19, { x: -0.45, z: 0.20 });
  assert.ok(w.placeCueBall(-0.45 - 0.2 * Math.cos(bank), 0.2 - 0.2 * Math.sin(bank)));
  w.shootCueBall(bank, 4);
  w.step(15);
  const [blue] = w.getShotTelemetry().pocketedDetails;
  assert.equal(blue.ballId, 19);
  assert.ok(blue.bankHit && !blue.comboHit && blue.travelDist > 1.8);
}
await checkRespotFallback();
pass('Respotting   Highest free spot, then nearest non-touching position towards top cushion');
await checkHighlights();
pass('Highlights   Repeatable Snooker break, combination, long pot, thin cut and bank');

function play(rules, first, pocketedIds = [], extra = {}) {
  return rules.evaluateShot({ firstContactBallId: first, pocketedIds, ...extra }).state;
}

function checkMaximum() {
  const rules = createRulesEngine('pvp', 'snooker', 'pro');
  for (let red = 1; red <= 15; red++) {
    const redState = play(rules, red, [red]);
    assert.equal(redState.snookerTarget, 'color');
    assert.equal(redState.redsRemaining, 15 - red);
    assert.deepEqual(redState.snookerTargetIds, [16, 17, 18, 19, 20, 21]);
    assert.deepEqual(redState.respotIds, []);
    const black = play(rules, 21, [21]);
    assert.equal(black.snookerTarget, red === 15 ? 'yellow' : 'red');
    assert.equal(black.currentBreak, red * 8);
    assert.equal(black.currentPlayer, 1);
    assert.deepEqual(black.respotIds, [21]);
    assert.ok(!black.gameOver);
  }
  const order = ['yellow', 'green', 'brown', 'blue', 'pink', 'black'];
  for (let i = 0; i < order.length; i++) {
    assert.equal(rules.getState().snookerTarget, order[i]);
    assert.deepEqual(rules.getState().snookerTargetIds, [i + 16]);
    const s = play(rules, i + 16, [i + 16]);
    assert.equal(s.colorsRemaining.length, 5 - i);
    assert.deepEqual(s.respotIds, []);
    assert.equal(s.gameOver, i === 5);
  }
  const end = rules.getState();
  assert.deepEqual(end.scores, { 1: 147, 2: 0 });
  assert.deepEqual(end.highBreak, { 1: 147, 2: 0 });
  assert.equal(end.shotCount, 36);
  assert.equal(end.winner, 1);
  assert.ok(end.winReason);
  assert.deepEqual(play(rules, null), end);
  end.scores[1] = 0;
  assert.equal(rules.getState().scores[1], 147);
  rules.reset();
  assert.equal(rules.getState().difficulty, 'pro');
  assert.equal(rules.getState().redsRemaining, 15);
  assert.equal(rules.getState().shotCount, 0);
}

function checkFouls() {
  for (const [first, sunk, penalty] of [[null, [], 4], [19, [], 5], [1, [20], 6], [19, [20, 21], 7]]) {
    const rules = createRulesEngine('pvp', 'snooker');
    const s = play(rules, first, sunk);
    assert.ok(s.foulMessage);
    assert.equal(s.currentPlayer, 2);
    assert.equal(s.scores[2], penalty);
    assert.equal(s.scores[1], 0);
    assert.equal(s.ballInHand, false);
    assert.deepEqual(s.respotIds, [...sunk].reverse());
  }
  const rules = createRulesEngine('ai', 'snooker');
  let s = play(rules, 1, [1, 3]);
  assert.equal(s.currentBreak, 2);
  assert.equal(s.redsRemaining, 13);
  s = play(rules, 21, [16]); // color on is inferred from first contact
  assert.deepEqual(s.scores, { 1: 2, 2: 7 });
  assert.deepEqual(s.respotIds, [16]);
  assert.equal(s.currentBreak, 0);
  assert.equal(s.highBreak[1], 2);
  assert.equal(s.snookerTarget, 'red');
  s = play(rules, 2, [2, 0]);
  assert.equal(s.scores[1], 6);
  assert.ok(!s.snookerTargetIds.includes(2));
  assert.ok(s.dZoneOnly && s.ballInHand && !s.kitchenOnly);
  rules.consumeBallInHand();
  assert.ok(!rules.getState().dZoneOnly && !rules.getState().ballInHand);
  s = play(rules, 4); // a legal safety needs no cushion
  assert.equal(s.currentPlayer, 2);
  assert.equal(s.foulMessage, '');
  assert.deepEqual(s.respotIds, []);
  s = play(rules, 4, Array.from({ length: 12 }, (_, i) => i + 4));
  assert.equal(s.redsRemaining, 0);
  s = play(rules, 20);
  assert.equal(s.snookerTarget, 'yellow');
  assert.equal(s.currentPlayer, 1);
  s = play(rules, 16, [16, 19]);
  assert.deepEqual(s.respotIds, [19, 16]);
  assert.equal(s.snookerTarget, 'yellow');
  assert.equal(s.scores[2], 24);
  assert.equal(s.colorsRemaining.length, 6);
  rules.reset('practice', 'snooker');
  assert.equal(play(rules, 1).currentPlayer, 1);
  assert.ok(play(rules, null, [], { cueScratched: true }).dZoneOnly);
}

function lastBlack() {
  const rules = createRulesEngine('pvp', 'snooker');
  play(rules, 1, Array.from({ length: 14 }, (_, i) => i + 1));
  play(rules, 19, [19]);
  play(rules, 15, [15]);
  play(rules, 21, [21]);
  play(rules, 16);
  for (let id = 16; id <= 20; id++) play(rules, id, [id]);
  assert.deepEqual(rules.getState().scores, { 1: 27, 2: 20 });
  return rules;
}

function checkBlack() {
  const rules = lastBlack();
  let s = play(rules, 21, [21]);
  assert.deepEqual(s.scores, { 1: 27, 2: 27 });
  assert.equal(s.gameOver, false);
  assert.ok(s.ballInHand && s.dZoneOnly);
  assert.deepEqual(s.respotIds, [21]);
  assert.deepEqual(s.snookerTargetIds, [21]);
  assert.equal(s.currentBreak, 0);
  rules.consumeBallInHand();
  const striker = s.currentPlayer;
  s = play(rules, 21);
  assert.ok(!s.gameOver && !s.ballInHand);
  assert.equal(s.currentPlayer, 3 - striker);
  s = play(rules, 21, [21]);
  assert.equal(s.winner, 3 - striker);
  assert.equal(s.scores[s.winner], 34);
  assert.ok(s.gameOver);
  const foul = play(lastBlack(), null);
  assert.equal(foul.winner, 1);
  assert.deepEqual(foul.scores, { 1: 34, 2: 20 });
  const tieByFoul = lastBlack();
  play(tieByFoul, 21);
  s = play(tieByFoul, null);
  assert.ok(!s.gameOver && s.dZoneOnly);
  assert.deepEqual(s.respotIds, [21]);
  const loss = play(tieByFoul, 21, [0, 21]);
  assert.ok(loss.gameOver && !loss.ballInHand);
  assert.deepEqual(loss.colorsRemaining, []);
  assert.equal(loss.winner, 3 - s.currentPlayer);
}

function checkEightBall() {
  const rules = createRulesEngine();
  let s = play(rules, 1, [0]);
  assert.ok(s.kitchenOnly && s.ballInHand && !s.dZoneOnly);
  rules.consumeBallInHand();
  s = play(rules, 9, [9]);
  assert.equal(rules.isClutchMoment().active, false);
  assert.deepEqual(s.groups, { 1: 'solid', 2: 'stripe' });
  assert.equal(s.currentPlayer, 2);
  s = play(rules, 10, [10, 11, 12, 13, 14, 15]);
  assert.deepEqual(s.legalTargets, [8]);
  assert.equal(rules.isClutchMoment().active, true);
  assert.equal(play(rules, 8, [8]).winner, 2);
  assert.equal(rules.isClutchMoment().active, false);
  rules.reset('pvp');
  play(rules, 1, [], { cushionHit: true });
  assert.equal(play(rules, 1, [8]).winner, 1);
}

function checkClutch() {
  const rules = createRulesEngine('pvp');
  const check = (expected, ids) => {
    const moment = rules.isClutchMoment(ids?.map(id => ({ id, pocketed: false })));
    assert.equal(moment.active, expected);
    assert.equal(typeof moment.reason, 'string');
    if (expected) assert.ok(moment.reason);
  };
  check(false);
  check(false, [0, 1, 8, 10]);
  check(true, [0, 8]);
  check(false, [0]);
  play(rules, 1, [1]);
  play(rules, 2, [2]);
  check(true, [0, 8, 10]);
  check(false, [0, 4, 8, 10]);
  rules.reset('pvp', 'snooker');
  check(false);
  check(false, [0, 1, 20, 21]);
  check(false, [0, 19, 20, 21]);
  check(true, [0, 20, 21]);
  check(true, [0, 21]);
  assert.ok(rules.isClutchMoment([{ id: 19, pocketed: true }, { id: 20, dropping: true }, { id: 21 }]).active);
  play(rules, 1, config.SNOOKER_RED_IDS);
  play(rules, 21, [21]);
  for (let id = 16; id <= 19; id++) play(rules, id, [id]);
  check(true);
  play(rules, 20, [20]);
  check(true);
  play(rules, 21, [21]);
  check(false);
}

checkClutch();
pass('Clutch       Open table, live groups, final colors and game over');
async function checkPresetPlay() {
  const w = await createPhysicsWorld();
  const rules = createRulesEngine('practice');
  for (const { id, variant, balls } of config.CHALLENGE_PRESETS) {
    rules.reset('practice', variant);
    assert.ok(w.loadCustomState(variant, balls));
    assert.equal(rules.isClutchMoment(w.getBallStates()).active, variant === '8ball');
    const plan = withRandom(0.5, () => rules.computeAIShot(w, 'master'));
    assert.equal(plan.targetBallId, variant === '8ball' ? 8 : 1);
    assert.notEqual(plan.shotType, 'break');
    const events = [];
    if (id === 'rail_8ball_bank') {
      const [cue, eight] = balls;
      const direct = Math.atan2(eight.z - cue.z, eight.x - cue.x);
      assert.equal(w.raycastAim(direct).hitBallId, 9);
      w.shootCueBall(-37.85 / deg, 3.8);
    } else if (id === 'snooker_escape') {
      assert.equal(w.raycastAim(0).hitBallId, 19);
      w.shootCueBall(56 / deg, 3);
    } else if (id === 'four_ball_clear') {
      w.shootCueBall(plan.angleRad, plan.speed, plan.spinX, plan.spinY, plan);
    } else {
      w.shootCueBall(-10 / deg, 3);
    }
    w.step(20, e => events.push(e));
    const shot = w.getShotTelemetry();
    const result = rules.evaluateShot(shot, w.getBallStates());
    assert.equal(result.isFoul, false, id);
    if (variant === '8ball') {
      assert.deepEqual(shot.pocketedIds, [8]);
      assert.equal(shot.pocketedDetails[0].pocketId, 5);
      assert.ok(result.gameOver);
      if (id === 'rail_8ball_bank') assert.ok(shot.pocketedDetails[0].bankHit);
      else near(shot.pocketedDetails[0].cutAngleDeg, 55, 1e-6, 'long cut challenge');
    } else if (id === 'snooker_escape') {
      assert.deepEqual(events.slice(0, 2).map(e => e.type), ['cushion', 'ball']);
      assert.equal(shot.firstContactBallId, 1);
    } else {
      assert.deepEqual(shot.pocketedIds, [1]);
      assert.deepEqual(result.state.legalTargets, [19, 20, 21]);
      assert.deepEqual(play(rules, 21, [21]).legalTargets, [19]);
      assert.deepEqual(play(rules, 19, [19]).legalTargets, [20]);
      assert.ok(rules.isClutchMoment().active);
      assert.deepEqual(play(rules, 20, [20]).legalTargets, [21]);
      assert.ok(play(rules, 21, [21]).gameOver);
    }
  }
}
await checkPresetPlay();
pass('Challenges   Bank, one-rail escape, partial color clearance and long 55° cut');
checkMaximum();
pass('Maximum      147, last red and color, six-color clearance and reset');
checkFouls();
pass('Fouls        4–7 penalties, multiple reds, illegal colors, scratch, safety and practice');
checkBlack();
pass('Black        Ties by pot and foul, D restart and sudden death');
checkEightBall();
pass('Pool rules   Kitchen, group assignment, clearance and early eight');

const tiers = ['rookie', 'amateur', 'pro', 'master'];
function withRandom(value, fn) {
  const random = Math.random;
  Math.random = typeof value === 'function' ? value : () => value;
  try { return fn(); } finally { Math.random = random; }
}

function checkPlan(plan) {
  assert.ok(Number.isFinite(plan.angleRad));
  assert.equal(plan.chalkLevel, 1);
  assert.ok(plan.speed >= 0.45 && plan.speed <= 6.2);
  assert.ok(plan.power01 >= 0.05 && plan.power01 <= 1);
  assert.ok(Math.hypot(plan.spinX, plan.spinY) <= 1);
  assert.ok(['break', 'pot', 'safety'].includes(plan.shotType));
}

function checkSkills(variant) {
  const id = variant === 'snooker' ? 19 : 1;
  const diameter = variant === 'snooker' ? 0.0525 : 0.05715;
  const state = { variant, legalTargets: [id], snookerTargetIds: [id], difficulty: 'rookie' };
  const balls = [{ id: 0, x: 0, z: 0.32 }, { id, x: 0, z: 0 }];
  const plan = (tier, roll) => withRandom(roll, () => computeAIShot(balls, state, null, tier));
  let aim = Infinity, power = Infinity;
  for (const tier of tiers) {
    const low = plan(tier, 0.1), high = plan(tier, 0.9);
    checkPlan(low);
    checkPlan(high);
    assert.equal(high.shotType, 'pot');
    assert.equal(high.pocketId, 1);
    assert.equal(high.targetBallId, id);
    assert.equal(high.placePos, null);
    const da = Math.abs(high.angleRad - low.angleRad);
    const dp = Math.abs(high.power01 - low.power01);
    assert.ok(da > 0 && da < aim, tier + ' aim precision');
    assert.ok(dp > 0 && dp < power, tier + ' power precision');
    aim = da;
    power = dp;
  }
  assert.deepEqual(plan(undefined, 0.4), plan('rookie', 0.4));
  // Block all but the top middle pocket. Each cut needs one more skill tier.
  for (const p of config.getVariantSpec(variant).pockets) {
    if (p.id !== 1) balls.push({ id: 9 + p.id, x: p.x * 0.88, z: p.z * 0.88 });
  }
  for (const [i, cut] of [20, 40, 56, 70].entries()) {
    balls[0].x = -0.28 * Math.sin(cut / deg);
    balls[0].z = diameter + 0.28 * Math.cos(cut / deg);
    for (const [j, tier] of tiers.entries()) {
      const p = plan(tier, 0.99);
      checkPlan(p);
      assert.equal(p.pocketId === 1, j >= i, variant + ' ' + tier + ' cut ' + cut);
      if (j === 0) assert.ok(!p.spinX && !p.spinY);
      if (j === 3 && i === 2) assert.ok(Math.abs(p.spinX) > 0.1, 'cut with outside English');
    }
  }
  assert.equal(plan('master', 0.01).shotType, 'safety');
  assert.equal(plan('master', 0.99).shotType, 'pot');

  // Keep the same straight pot, moving only the next ball across the table.
  const next = { id: variant === 'snooker' ? 19 : 4, x: 0.31, z: -0.32 };
  const layout = [{ id: 0, x: 0, z: 0.27 }, { id: 1, x: 0, z: 0 }, next];
  const on = { variant, snookerTarget: 'red', snookerTargetIds: [1], legalTargets: [1] };
  const leave = () => withRandom(0.5, () => computeAIShot(layout, on, null, 'master'));
  assert.ok(leave().spinY > 0, 'follow towards the next ball');
  next.z = 0.32;
  assert.ok(leave().spinY < 0, 'draw back towards the next ball');
}

async function checkAIWorlds(variant) {
  const w = await createPhysicsWorld(variant);
  const rules = createRulesEngine('ai', variant);
  // The near jaw leaves a clean line into the wider side mouth only.
  const top = -w.getTableSpec().halfH;
  w.loadCustomState(variant, [{ id: 0, x: 0.6, z: top + 0.38 }, { id: 1, x: 0.3, z: top + 0.19 }]);
  const shallow = withRandom(0.5, () => computeAIShot(w.getBallStates(), { legalTargets: [1] }, w, 'master'));
  assert.equal(shallow.shotType, variant === 'snooker' ? 'safety' : 'pot');
  w.shootCueBall(shallow.angleRad, shallow.speed, shallow.spinX, shallow.spinY, shallow);
  w.step(15);
  assert.equal(w.getShotTelemetry().firstContactBallId, 1);
  assert.equal(w.getBall(1).pocketed, variant === '8ball');
  for (const tier of tiers) {
    // Straight corner pot, with both centres on the far side of the old
    // pool bounds in snooker. The world supplies the variant to the planner.
    const { halfW, halfH } = w.getTableSpec();
    const layout = [{ id: 0, x: halfW - 0.46, z: halfH - 0.46 },
      { id: 1, x: halfW - 0.25, z: halfH - 0.25 }];
    w.loadCustomState(variant, layout);
    const pot = withRandom(0.5, () => computeAIShot(w.getBallStates(), { legalTargets: [1] }, w, tier));
    checkPlan(pot);
    assert.equal(pot.pocketId, 5);
    near(pot.angleRad, Math.PI / 4, 1e-10, 'corner line');
    const result = w.shootCueBall(pot.angleRad, pot.speed, pot.spinX, pot.spinY, pot);
    assert.ok(result.ok && !result.miscue);
    w.step(15);
    assert.ok(w.getBall(1).pocketed, tier + ' straight corner pot');
    rules.reset('ai', variant, tier);
    w.resetRack();
    const plan = withRandom(0.5, () => rules.computeAIShot(w));
    checkPlan(plan);
    assert.equal(plan.shotType, 'break');
    const hit = w.raycastAim(plan.angleRad - plan.spinX * 0.02 * Math.min(1, plan.speed / 4.5));
    assert.ok(rules.getState().legalTargets.includes(hit.hitBallId), tier + ' break hits a legal ball');
    w.shootCueBall(plan.angleRad, plan.speed, plan.spinX, plan.spinY, plan);
    w.step(20);
    assert.equal(w.isMoving(), false);
    assert.equal(hit.hitBallId, w.getShotTelemetry().firstContactBallId);
    rules.reset();
    w.resetRack();
    const state = play(rules, null, [0]);
    const placement = withRandom(0.5, () => computeAIShot(w.getBallStates(), state, w));
    checkPlan(placement);
    assert.ok(placement.placePos);
    const { x, z } = placement.placePos;
    assert.ok(w.placeCueBall(x, z, state.kitchenOnly, state.dZoneOnly));
    assert.ok(variant === 'snooker' ? config.isInsideSnookerD(x, z) : x <= HEAD_STRING_X);
    const actual = placement.angleRad - placement.spinX * 0.02 * Math.min(1, placement.speed / 4.5);
    assert.ok(state.legalTargets.includes(w.raycastAim(actual).hitBallId), tier + ' after scratch');
    rules.setDifficulty('master');
    assert.equal(rules.getState().difficulty, 'master');
    assert.equal(rules.getState().shotCount, 1);
  }
}

for (const variant of ['8ball', 'snooker']) {
  checkSkills(variant);
  await checkAIWorlds(variant);
  pass('AI ' + variant + '    Four tiers, pocket clearance, cut limits, noise, English, safeties, breaks and placement');
}

// Exercise the same order of operations as a game, using actual CCD outcomes.
// Seed the planner so a missed pot or a safety cannot make the test flaky.
async function playFrame(variant) {
  const w = await createPhysicsWorld(variant);
  const rules = createRulesEngine('pvp', variant, 'master');
  let seed = 63281, respots = 0;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  withRandom(random, () => {
    while (!rules.getState().gameOver && rules.getState().shotCount < 200) {
      const before = rules.getState();
      const plan = rules.computeAIShot(w);
      checkPlan(plan);
      if (before.ballInHand) {
        assert.ok(w.placeCueBall(plan.placePos.x, plan.placePos.z, before.kitchenOnly, before.dZoneOnly));
        rules.consumeBallInHand();
      }
      const shot = w.shootCueBall(plan.angleRad, plan.speed, plan.spinX, plan.spinY, plan);
      assert.ok(shot.speed > 0);
      w.step(25);
      assert.equal(w.isMoving(), false);
      const { state } = rules.evaluateShot(w.getShotTelemetry(), w.getBallStates());
      for (const id of state.respotIds) {
        assert.ok(w.respotBall(id, config.SNOOKER_BALL_INFO[id].spot));
        respots++;
      }
      const live = w.getBallStates().filter(b => b.id && !b.pocketed);
      assert.ok(state.legalTargets.every(id => live.some(b => b.id === id)));
      if (variant === 'snooker') assert.equal(live.length, state.redsRemaining + state.colorsRemaining.length);
    }
  });
  const end = rules.getState();
  assert.ok(end.gameOver && end.winner);
  if (variant === 'snooker') {
    assert.ok(respots > 0);
    assert.ok(end.scores[end.winner] > end.scores[3 - end.winner]);
  } else assert.ok(end.eightPocketed);
}
await playFrame('8ball');
await playFrame('snooker');
pass('Full games    AI, physics, scoring, legal targets and respots through frame end');

async function checkMasse() {
  const w = await createPhysicsWorld();
  const start = { id: 0, x: -0.9, z: 0 };
  const options = { elevationDeg: 35, speed: 3.2, spinX: 0.85, squirt: 0 };
  assert.equal(w.raycastAim(0, { ...options, elevationDeg: 5 }).isMasse, false);
  assert.equal(w.raycastAim(0, { ...options, spinX: 0.05 }).isMasse, false);
  const offsets = [];
  for (const spinX of [options.spinX, -options.spinX]) {
    assert.ok(w.loadCustomState('8ball', [start]));
    const guide = w.raycastAim(0, { ...options, spinX });
    const clipped = w.raycastAim(0, 1, { ...options, spinX });
    assert.equal(clipped.hitType, 'none');
    assert.ok(Math.abs(clipped.cueDirZ) < Math.abs(guide.cueDirZ), 'early guide bends less');
    const shot = w.shootCueBall(0, options.speed, spinX, 0, options);
    assert.ok(shot.ok && !shot.miscue);
    near(w.getBall(0).vz, 0, 1e-12, 'no initial lateral velocity');
    w.step(0.5, () => assert.fail('bank or impact during swerve'));
    const ball = w.getBall(0);
    assert.ok(Math.abs(ball.z) > 0.04, `only ${cm(ball.z)} cm of swerve`);
    offsets.push(ball.z);
    assert.equal(shot.elevationDeg, 35);
    assert.ok(shot.isMasse && guide.isMasse);
    assert.ok(guide.curvePoints.length > 2);
    assert.ok(guide.curvePoints.some(p => p.z * Math.sign(ball.z) > 0.04));
    let firstRail;
    w.step(1, event => {
      if (event.type === 'cushion') firstRail ??= w.getBall(0);
    });
    assert.ok(firstRail);
    near(firstRail.x, guide.contactX, 1e-6, 'curved guide rail x');
    near(firstRail.z, guide.contactZ, 1e-6, 'curved guide rail z');
  }
  near(offsets[0], -offsets[1], 1e-9, 'mirrored swerve');
  pass(`Massé         ${cm(Math.abs(offsets[0]))} cm of lateral curve in 0.5 s at 35°`);
}

async function checkJump() {
  const w = await createPhysicsWorld();
  const start = { id: 0, x: -0.9, z: 0 }, blocker = { id: 1, x: -0.65, z: 0 };
  const options = { elevationDeg: 50, speed: 4.5, spinY: -0.15 };
  for (const [elevationDeg, speed, spinY, expected, jumps] of [
    [-10, 4.5, 0, 0, false], [29, 4.5, 0, 29, false], [30, 2.59, 0, 30, false],
    [30, 2.6, 0.35, 30, true], [50, 4.5, 0.36, 50, false], [90, 4.5, 0, 75, true],
  ]) {
    w.resetRack();
    const result = w.shootCueBall(0, speed, 0, spinY, { elevationDeg });
    assert.deepEqual([result.elevationDeg, result.isJump, w.getBall(0).vy > 0], [expected, jumps, jumps]);
  }
  w.resetRack();
  assert.ok(w.shootCueBall(0, 0.42, 0, 0, { elevationDeg: 30, maxSpeed: 5.8 }).isJump);
  assert.ok(w.loadCustomState('8ball', [start, blocker]));
  assert.equal(w.raycastAim(0).hitBallId, 1);
  const guide = w.raycastAim(0, 1.5, options);
  const shot = w.shootCueBall(0, options.speed, 0, options.spinY, options);
  const launch = w.getBallStates()[0];
  assert.ok(shot.ok && shot.isJump && launch.vy > 0, 'cue ball must lift off');
  assert.ok(guide.isJump && !guide.isMasse && guide.hitBallId === null);
  assert.equal(guide.elevationDeg, 50);
  near(guide.distance, 1.5, 1e-12, 'jump guide length');
  let maxY = R, bounces = 0, cue = launch;
  for (let i = 1; i <= 480; i++) {
    const prev = cue;
    w.step(DT, () => assert.fail('unexpected impact before landing'));
    const states = w.getBallStates();
    cue = states[0];
    assert.ok(cue.y >= R);
    assert.deepEqual([states[1].x, states[1].z, states[1].vy], [blocker.x, blocker.z, 0]);
    maxY = Math.max(maxY, cue.y);
    if (prev.vy < 0 && cue.vy > 0) {
      bounces++;
      near(cue.vy, -0.36 * prev.vy, G * DT, 'damped slate bounce');
    }
    if (cue.y === R && cue.vy === 0) break;
    if (!bounces) {
      near(cue.vy, launch.vy - G * i * DT, 1e-9, 'gravity');
      near(cue.vx, launch.vx, 1e-12, 'no airborne drag');
    }
  }
  assert.ok(maxY > 0.06 && bounces > 0);
  assert.ok(cue.x > blocker.x + 2 * R && !cue.pocketed && !cue.dropping);
  assert.equal(w.getShotTelemetry().firstContactBallId, null);
  assert.deepEqual([cue.y, cue.vy], [R, 0]);

  // A second ball farther down the line catches the cue ball on descent.
  assert.ok(w.loadCustomState('8ball', [start, blocker, { id: 2, x: -0.3, z: 0 }]));
  const descent = w.raycastAim(0, options);
  assert.equal(descent.hitBallId, 2);
  w.shootCueBall(0, options.speed, 0, options.spinY, options);
  let contact;
  w.step(0.3, e => { if (e.type === 'ball') contact ??= w.getBall(0); });
  assert.equal(w.getShotTelemetry().firstContactBallId, 2);
  assert.ok(contact.vy < 0 && contact.y > R);
  near(contact.x, descent.contactX, 1e-6, 'descending cue ball contact');
  pass(`Jump          ${cm(maxY)} cm peak centre height, cleared 25 cm blocker and landed after ${bounces} bounces`);
}

await checkMasse();
await checkJump();

function checkBottleCodes() {
  const base = { variant: '8ball', balls: [{ id: 0, x: 0, z: 0 }] };
  const bottle = { id: 'amber', type: 'bottle', x: 0.2, z: 0, radius: 0.04, height: 0.24,
    clearHeight: 0.1, color: 'amber' };
  const roundTrip = payload => config.decodeChallenge(config.encodeChallenge(payload));
  assert.ok(!('obstacles' in roundTrip(base)), 'legacy codes omit obstacles');
  assert.deepEqual(roundTrip({ ...base, obstacles: [] }).obstacles, []);
  assert.deepEqual(roundTrip({ ...base, obstacles: [bottle] }).obstacles, [bottle]);
  for (const obstacles of ['invalid', [null], [bottle, bottle], [{ ...bottle, x: null }],
    [{ ...bottle, radius: -1 }], [{ ...bottle, clearHeight: 'high' }]]) {
    const payload = { v: 1, ...base, obstacles };
    assert.throws(() => config.encodeChallenge(payload), TypeError);
    assert.equal(config.decodeChallenge(btoa(JSON.stringify(payload)).replace(/=+$/, '')), null);
  }
  assert.deepEqual(config.BOTTLE_CHALLENGES.map(level => level.id),
    ['bottle_masse', 'bottle_jump', 'bottle_8ball_combo']);
  for (const level of config.BOTTLE_CHALLENGES) {
    assert.deepEqual(roundTrip(level).obstacles, level.obstacles);
    assert.equal(level.obstacles.length, level.id === 'bottle_jump' ? 1 : 2);
    for (const o of level.obstacles) {
      assert.deepEqual([o.type, o.radius, o.height], ['bottle', 0.036, 0.23]);
      assert.ok(level.balls.every(b => distance(b, o) > R + o.radius));
    }
  }
}
checkBottleCodes();
pass('Bottle codes  Legacy links, custom clearances, invalid geometry and three built-in layouts');

async function checkBottleImpact() {
  const w = await createPhysicsWorld();
  const bottle = { id: 'green', type: 'bottle', x: 0.25, z: 0.02 };
  w.loadCustomState('8ball', [{ id: 0, x: 0, z: 0 }]);
  w.setObstacles([bottle]);
  assert.equal(w.canPlaceCueBall(bottle.x, bottle.z), false);
  const [before] = w.getObstacles();
  assert.deepEqual([before.radius, before.height, before.knocked], [0.036, 0.23, false]);
  assert.deepEqual(w.exportState().obstacles, [before]);
  before.knocked = true;
  assert.equal(w.getObstacles()[0].knocked, false, 'caller mutated a live obstacle');
  const events = [];
  w.shootCueBall(0, 1.6, 0, 1 / 2.2); // pure roll
  w.step(15, e => {
    if (e.type !== 'bottle_hit') return;
    events.push(e);
    const cue = w.getBall(0);
    assert.ok(cue.vz < 0 && cue.speed < e.speed * 0.8 && cue.speed > e.speed * 0.6);
    near(distance(cue, bottle), R + 0.036, 1e-7, 'bottle contact');
    assert.equal(w.getShotTelemetry().cushionHitsBeforePot, 0);
  });
  const [after] = w.getObstacles();
  assert.ok(after.knocked && after.hitSpeed > 1.5 && after.hitSpeed < 1.6);
  assert.ok(after.fallDirX > 0 && after.fallDirZ > 0);
  near(Math.hypot(after.fallDirX, after.fallDirZ), 1, 1e-9, 'bottle fall direction');
  assert.deepEqual(events, [{ type: 'bottle_hit', obstacleId: 'green', ballId: 0,
    speed: after.hitSpeed, x: 0.25, z: 0.02 }]);
  assert.equal(bottle.knocked, undefined, 'input layout was mutated');
  assert.equal(w.getShotTelemetry().firstContactBallId, null);
  assert.ok(w.canPlaceCueBall(bottle.x, bottle.z));

  // An object ball can also cause a foul. A fallen bottle cannot be struck twice.
  w.loadCustomState('8ball', [{ id: 0, x: -0.35, z: 0 }, { id: 4, x: 0, z: 0 }]);
  w.setObstacles([{ ...bottle, z: 0 }]);
  w.shootCueBall(0, 3);
  const hits = [];
  w.step(15, e => { if (e.type === 'bottle_hit') hits.push(e.ballId); });
  assert.deepEqual(hits, [4]);
  w.resetRack();
  assert.deepEqual(w.getObstacles(), []);
  assert.ok(!('obstacles' in w.exportState()));
}

async function checkBottleClearance() {
  const w = await createPhysicsWorld();
  const start = { id: 0, x: 0, z: 0 };
  // With this impulse the centre peaks at 12.48 cm. The far cylinder
  // is entered above clearance, then crossed down through 8.2 cm.
  for (const [x, clearHeight, knocked] of [
    [0.3, undefined, false], [0.3, 0.14, true], [0.55, undefined, true], [0.55, 0.045, false],
    [0.67, R, false], // even the landing point is at or above this threshold
  ]) {
    assert.ok(w.loadCustomState('8ball', [start]));
    w.setObstacles([{ id: 'jump', type: 'bottle', x, z: 0, clearHeight }]);
    const stroke = w.shootCueBall(0, 4.5, 0, 0, { elevationDeg: 58 });
    assert.ok(stroke.isJump);
    let hit;
    w.step(0.32, e => {
      assert.equal(e.type, 'bottle_hit');
      hit = w.getBall(0);
    });
    assert.ok(w.getBall(0).x > x + R + config.BOTTLE_DEFAULT_RADIUS);
    assert.equal(w.getObstacles()[0].knocked, knocked);
    assert.equal(!!hit, knocked);
    if (hit && x === 0.55) {
      near(hit.y, 0.082, 1e-7, 'descent through bottle clearance');
      assert.ok(hit.vy < 0 && hit.vx < 2, 'landing on the bottle should slow the ball');
    }
  }
  // Exercise both ends of the intended jump range on the standard cue.
  const level = config.BOTTLE_CHALLENGES.find(l => l.id === 'bottle_jump');
  for (const elevationDeg of [55, 68]) {
    for (const power of [0.65, 0.9]) {
      w.loadCustomState(level.variant, level.balls);
      w.setObstacles(level.obstacles);
      w.shootCueBall(Math.PI / 4, power, 0, 0, { ...standardCue, elevationDeg });
      w.step(0.3, e => assert.notEqual(e.type, 'bottle_hit', elevationDeg + '° at ' + power));
      assert.ok(w.getBall(0).x > level.obstacles[0].x + R + config.BOTTLE_DEFAULT_RADIUS);
    }
  }
}

async function checkBottleGuide() {
  const w = await createPhysicsWorld();
  const level = config.BOTTLE_CHALLENGES.find(l => l.id === 'bottle_jump');
  w.loadCustomState(level.variant, level.balls);
  w.setObstacles(level.obstacles);
  const flat = w.raycastAim(Math.PI / 4);
  assert.equal(flat.hitType, 'bottle');
  assert.equal(flat.hitBallId, null);
  near(distance({ x: flat.contactX, z: flat.contactZ }, level.obstacles[0]), R + 0.036, 1e-7, 'guide');
  const jump = w.raycastAim(Math.PI / 4, { ...standardCue, power01: 0.75, elevationDeg: 58 });
  assert.equal(jump.hitBallId, 3);
  assert.equal(w.getObstacles()[0].knocked, false, 'preview knocked the bottle');
}

async function checkSuperCushion() {
  const w = await createPhysicsWorld();
  const edge = HALF_W - R;
  w.loadCustomState('8ball', [{ id: 0, x: edge, z: 0.1 }]);
  function rebound() {
    assert.ok(w.placeCueBall(edge, 0.1));
    w.shootCueBall(0, 1);
    let speed;
    w.step(12, e => {
      if (e.type === 'cushion') speed ??= -w.getBall(0).vx;
    });
    assert.ok(!w.isMoving());
    return speed;
  }
  const normal = rebound();
  w.setShotModifiers({ cushionCOR: 0.95 });
  const boosted = rebound();
  assert.ok(boosted > normal);
  near(boosted, 0.95, 1e-9, 'super cushion');
  near(rebound(), normal, 1e-9, 'modifier expires after one shot');
  w.setShotModifiers({ cushionCOR: 0.95 });
  w.setShotModifiers(null);
  near(rebound(), normal, 1e-9, 'explicit reset');
}

await checkBottleImpact();
pass('Bottle hit    Rolling and object balls, deflection, single knock, snapshots and rack reset');
await checkBottleClearance();
pass('Bottle jump   58° clearance, taller obstacle, mid-crossing descent and custom threshold');
await checkBottleGuide();
pass('Bottle guide  Flat aim stops at the bottle and jump aim reaches the target');
await checkSuperCushion();
pass('Super cushion 0.95 rebound, automatic expiry and explicit reset');

async function checkBottleChallenges() {
  const w = await createPhysicsWorld();
  const cue = config.getCueById('pro_maple');
  const shots = {
    bottle_masse: [0, 0.32, 1, 2],
    bottle_jump: [45, 0.75, 3, 5],
    bottle_8ball_combo: [135, 0.35, 8, 3],
  };
  for (const level of config.BOTTLE_CHALLENGES) {
    const { id, balls, obstacles, variant, recommendedElevation, recommendedSpinX } = level;
    const [degrees, power, target, pocket] = shots[id];
    const rules = createRulesEngine('pvp', variant);
    const load = () => {
      assert.ok(w.loadCustomState(variant, balls));
      w.setObstacles(obstacles);
    };
    load();
    assert.equal(rules.isClutchMoment(w.getBallStates()).active, target === 8);
    if (target !== 8) {
      // A straight, level attempt at the same target must knock down the blockers.
      const a = w.getBall(0), b = w.getBall(target);
      w.shootCueBall(Math.atan2(b.z - a.z, b.x - a.x), 2.5, 0, 1 / 2.2);
      w.step(15, e => { if (e.type === 'bottle_hit') rules.recordBottleHit(e.obstacleId); });
      assert.ok(w.getObstacles().every(o => o.knocked), id);
      const foul = rules.evaluateShot(w.getShotTelemetry(), w.getBallStates());
      assert.ok(foul.bottleHit && foul.foul && foul.isFoul, id);
      assert.equal(foul.state.foulReason, '撞倒酒瓶犯规！');
      assert.equal(foul.state.currentPlayer, 2);
      assert.ok(foul.state.ballInHand);
      rules.reset();
      load();
    }
    const shot = w.shootCueBall(degrees / deg, power, recommendedSpinX, 0, {
      elevationDeg: recommendedElevation, cueId: cue.id, maxSpeed: cue.maxSpeed, spinScale: cue.spinControl,
    });
    assert.ok(shot.ok && !shot.miscue);
    assert.equal(shot.isMasse, id === 'bottle_masse');
    assert.equal(shot.isJump, id === 'bottle_jump');
    w.step(15, e => assert.notEqual(e.type, 'bottle_hit', id));
    assert.ok(!w.isMoving() && w.getObstacles().every(o => !o.knocked));
    const telemetry = w.getShotTelemetry();
    assert.deepEqual(telemetry.pocketedIds, [target], id);
    assert.equal(telemetry.pocketedDetails[0].pocketId, pocket, id);
    const result = rules.evaluateShot(telemetry, w.getBallStates());
    assert.ok(!result.bottleHit && !result.isFoul, id);
    if (target === 8) assert.equal(result.state.winner, 1);
    else {
      assert.deepEqual(result.state.legalTargets, [8]);
      assert.ok(!w.getBall(8).pocketed, 'the player must be able to finish the rack');
    }
  }
}

function checkBottleFouls() {
  const rules = createRulesEngine('pvp');
  rules.recordBottleHit('first');
  rules.recordBottleHit('second');
  const foul = rules.evaluateShot({ firstContactBallId: 1, pocketedIds: [1] });
  assert.ok(foul.isFoul && foul.bottleHit && foul.state.ballInHand);
  assert.equal(foul.foulReason, '撞倒酒瓶犯规！');
  assert.ok(foul.message.startsWith('撞倒酒瓶犯规！玩家 2'));
  assert.equal(foul.state.currentPlayer, 2);
  rules.consumeBallInHand();
  const clean = rules.evaluateShot({ firstContactBallId: 2, pocketedIds: [2] });
  assert.ok(!clean.isFoul && !clean.bottleHit, 'foul leaked into the following shot');
  rules.reset();
  rules.recordBottleHit('last');
  const eight = rules.evaluateShot({ firstContactBallId: 8, pocketedIds: [8] }, [{ id: 0 }]);
  assert.ok(eight.gameOver && eight.bottleHit && eight.isFoul);
  assert.equal(eight.state.winner, 2);
  rules.reset('pvp', 'snooker');
  rules.recordBottleHit('red');
  const red = rules.evaluateShot({ firstContactBallId: 1, pocketedIds: [1] });
  assert.equal(red.state.foulReason, '撞倒酒瓶犯规！');
  assert.deepEqual(red.state.scores, { 1: 0, 2: 4 });
}
await checkBottleChallenges();
pass('Bottle levels Straight shots blocked, clean massé and jump pots, eight through the gap');
checkBottleFouls();
pass('Bottle fouls  Turn change, ball in hand, eight-ball loss, snooker penalty and no carryover');

function checkPartyCards() {
  const rules = createRulesEngine('pvp');
  assert.equal(rules.isPartyMode(), false);
  rules.setPartyMode(true);
  assert.equal(rules.isPartyMode(), true);
  assert.equal(rules.shotCounter, 0);
  const ids = ['blind_shot', 'tipsy_vision', 'golden_pocket', 'super_cushion', 'free_chalk'];
  assert.deepEqual(config.PARTY_CARDS.map(c => c.id), ids);
  for (const [i, id] of ids.entries()) {
    const card = withRandom((i + 0.5) / 5, () => rules.drawPartyCard());
    assert.equal(card.id, id);
    assert.ok(card.name && card.icon && card.desc);
    assert.deepEqual(rules.getActivePartyCard(), card);
    rules.clearActivePartyCard();
    assert.equal(rules.getActivePartyCard(), null);
    assert.equal(rules.drawPartyCard(id).id, id);
  }
  for (let i = 0; i < 6; i++) {
    const card = withRandom((i + 0.5) / 6, () => rules.drawPartyCard('golden_pocket'));
    assert.equal(card.goldenPocketIndex, i);
    card.goldenPocketIndex = -1;
    assert.equal(rules.getActivePartyCard().goldenPocketIndex, i);
  }
  rules.setPartyMode(false);
  assert.equal(rules.getActivePartyCard(), null);
  rules.setPartyMode(true);
  for (let i = 1; i <= 3; i++) {
    const { state } = rules.evaluateShot({ firstContactBallId: i, pocketedIds: [i] });
    assert.equal(rules.shotCounter, i);
    assert.equal(state.shotCounter, state.shotCount);
  }
  rules.drawPartyCard('blind_shot');
  rules.reset();
  assert.equal(rules.shotCounter, 0);
  assert.equal(rules.getActivePartyCard(), null);
}

async function checkGoldenPocket() {
  const rules = createRulesEngine('pvp');
  rules.setPartyMode(true);
  const gold = config.PARTY_CARDS.find(c => c.id === 'golden_pocket');
  // A shared two-ball drill has an omitted eight, not an early eight pot.
  const w = await createPhysicsWorld();
  w.loadCustomState('8ball', [{ id: 0, x: 0, z: 0.2 }, { id: 5, x: 0, z: -0.25 }]);
  rules.setActivePartyCard(gold, { goldenPocketIndex: 1 });
  w.shootCueBall(-Math.PI / 2, 1.5);
  w.step(10);
  const drill = rules.evaluateShot(w.getShotTelemetry(), w.getBallStates());
  assert.ok(drill.goldenPocketHit && !drill.gameOver && !drill.isFoul);
  rules.reset();
  const pot = (ballId, pocketId, extra = {}) => rules.evaluateShot({
    firstContactBallId: ballId, pocketedIds: [ballId], pocketedDetails: [{ ballId, pocketId }], ...extra,
  });
  rules.setActivePartyCard(gold, { goldenPocketIndex: 0 });
  const win = pot(1, 0);
  assert.ok(win.goldenPocketHit && win.bonusHype && !win.isFoul);
  assert.equal(win.state.currentPlayer, 1);
  assert.equal(rules.getActivePartyCard(), null);
  assert.ok(!pot(2, 0).goldenPocketHit, 'expired card');
  rules.setActivePartyCard(gold, { goldenPocketIndex: 3 });
  assert.ok(!pot(3, 4).goldenPocketHit, 'wrong pocket');
  rules.setActivePartyCard(gold, { goldenPocketIndex: 3 });
  const opponent = pot(9, 3, { firstContactBallId: 4 });
  assert.ok(!opponent.goldenPocketHit && !opponent.bonusHype);
  assert.equal(opponent.state.currentPlayer, 2);

  rules.reset('pvp', 'snooker');
  rules.setPartyMode(true);
  pot(1, 4);
  const card = rules.drawPartyCard('golden_pocket');
  const black = pot(21, card.goldenPocketIndex);
  assert.ok(black.goldenPocketHit);
  assert.deepEqual(black.state.scores, { 1: 15, 2: 0 });
  assert.equal(black.state.currentBreak, 15);
  assert.equal(black.state.highBreak[1], 15);
  assert.deepEqual(black.state.respotIds, [21]);
  rules.setActivePartyCard(gold, { goldenPocketIndex: 2 });
  rules.recordBottleHit('blocking');
  const foul = pot(2, 2);
  assert.ok(foul.bottleHit && foul.isFoul && !foul.goldenPocketHit);
  assert.deepEqual(foul.state.scores, { 1: 15, 2: 4 });
  assert.equal(foul.state.currentBreak, 0);
  assert.equal(rules.getActivePartyCard(), null);
}
checkPartyCards();
pass('Party cards   Five draws, all six golden pockets, shot counter, cancellation and reset');
await checkGoldenPocket();
pass('Golden pocket Legal pool bonus, wrong pocket, wrong group, double snooker points and foul');

async function checkSpectatorAssist() {
  const w = await createPhysicsWorld();
  w.loadCustomState('8ball', [{ id: 0, x: 0.08, z: 0.32 }, { id: 1, x: 0, z: 0 }]);
  const balls = w.getBallStates(), rules = createRulesEngine('pvp', '8ball', 'rookie').getState();
  const assist = persona => computeSpectatorAssistShot(balls, rules, w, persona);
  const master = withRandom(0.2, () => computeAIShot(balls, rules, w, 'master'));
  const pro = withRandom(0.2, () => assist('pro'));
  assert.deepEqual(pro, { persona: 'pro', name: '隐藏老球痞', angle: master.angleRad,
    power: master.power01, spinX: master.spinX, spinY: master.spinY,
    elevationDeg: 4, chalkLevel: 95, forceMiscue: false });
  const aim = Math.atan2(-0.32, -0.08);
  const sides = new Set();
  let miscues = 0, pros = 0, drunks = 0;
  // Sweep evenly spaced random inputs to catch changes to the cutoffs
  // without introducing a flaky statistical test.
  for (let i = 0; i < 100; i++) {
    const drunk = withRandom(i / 100, () => assist('drunk'));
    assert.equal(drunk.persona, 'drunk');
    assert.equal(drunk.name, '微醺酒鬼');
    const error = drunk.angle - aim;
    assert.ok(Math.abs(error) >= 0.18 - 1e-12 && Math.abs(error) <= 0.38 + 1e-12);
    sides.add(Math.sign(error));
    assert.ok(drunk.power >= 0.78 && drunk.power <= 1);
    const spin = Math.hypot(drunk.spinX, drunk.spinY);
    assert.ok(spin >= 0.8 && spin <= 1);
    assert.equal(drunk.chalkLevel, 12);
    assert.equal(drunk.elevationDeg, 8);
    if (drunk.forceMiscue) miscues++;
    const { persona } = withRandom(i / 100, () => assist());
    if (persona === 'pro') pros++;
    if (persona === 'drunk') drunks++;
  }
  assert.deepEqual([sides.size, miscues, pros, drunks], [2, 55, 70, 30]);
}
await checkSpectatorAssist();
pass('Assistance    Master aim, wild spin and power, 55% miscue roll and 70/30 personas');

function checkCareerConfig() {
  const tiers = [
    ['bronze', '青铜', 0], ['silver', '白银', 300], ['gold', '黄金', 700],
    ['platinum', '铂金', 1300], ['diamond', '钻石', 2100], ['master', '147宗师', 3200],
  ];
  assert.deepEqual(config.RANK_TIERS.map(t => [t.id, t.label, t.minPoints]), tiers);
  for (const [i, tier] of config.RANK_TIERS.entries()) {
    assert.ok(tier.icon && tier.color);
    assert.equal(config.getRankTier(tier.minPoints), tier);
    assert.equal(config.getRankTier(tier.minPoints - 1), config.RANK_TIERS[Math.max(0, i - 1)]);
  }
  assert.equal(config.getRankTier(10000).id, 'master');
  assert.deepEqual(config.ACHIEVEMENTS.map(a => [a.id, a.points]), [
    ['first_pot', 30], ['streak_3', 60], ['streak_5', 120], ['masse_bottle', 100],
    ['jump_bottle', 100], ['snooker_30', 80], ['snooker_50', 150], ['chalk_master', 40],
    ['spotlight_clutch', 120], ['online_first_win', 100], ['party_king', 70], ['challenge_clear', 90],
  ]);
  assert.ok(config.ACHIEVEMENTS.every(a => a.title && a.desc && a.icon));
  assert.deepEqual(config.QUICK_CHAT_PHRASES.map(p => p.text), ['好球！', '神仙解球', '手下留情', '再来一局', '漂亮！']);
  assert.equal(new Set(config.QUICK_CHAT_PHRASES.map(p => p.id)).size, 5);
  assert.deepEqual(config.AVATAR_OPTIONS, ['🎱', '🕶️', '👑', '🔥', '🍸', '🦊', '🐉', '💎']);
}
checkCareerConfig();
pass('Career        Six rank boundaries, twelve achievement rewards, quick chat and avatars');

function checkShotDeviation() {
  const cuePos = Object.freeze({ x: 0, z: -0.2 });
  const balls = Object.freeze([Object.freeze({ id: 0, ...cuePos }), Object.freeze({ id: 3, x: 0, z: 0 })]);
  const review = offset => analyzeShotDeviation({ cuePos, balls, variant: '8ball', angleRad: (90 + offset) / deg });
  // Both side pockets are collinear. Only the lower one is ahead of the object ball.
  const straight = review(0);
  assert.deepEqual([straight.targetBallId, straight.pocketId, straight.directionLabel], [3, 4, '偏准']);
  assert.deepEqual(straight.pocketPos, { x: 0, z: 0.635 });
  assert.deepEqual(straight.ghostPos, { x: 0, z: -0.05715 });
  near(straight.idealAngleRad, Math.PI / 2, 1e-12, 'straight aim');
  for (const [offset, label] of [[-2.1, '偏左'], [2.1, '偏右'], [0.79, '偏准'], [-0.8, '偏左'], [0.8, '偏右']]) {
    const result = review(offset);
    assert.equal(result.pocketId, 4);
    near(result.deltaDeg, offset, 1e-10, 'signed aim error');
    assert.equal(result.directionLabel, label);
    assert.ok(result.tipText.includes('偏差复盘') && result.tipText.includes(label));
  }
  assert.equal(review(90), null);
  const wrap = analyzeShotDeviation({ cuePos: { x: 0.55, z: 0.026 }, balls, angleRad: 179.9 / deg });
  assert.equal(wrap.pocketId, 0);
  near(wrap.deltaDeg, -0.1 - Math.atan((0.026 - 0.05715 / Math.sqrt(5)) /
    (0.55 - 2 * 0.05715 / Math.sqrt(5))) * deg, 1e-10, 'wrap at ±π');
}
checkShotDeviation();
pass('Shot review   Straight pot, signed left/right misses, accuracy threshold and angle wrap');

function checkSnookerDeviation() {
  // The cue-to-ghost line is a 3-4-5 triangle ending one snooker diameter below the blue.
  const cuePos = { x: -0.3, z: 0.4525 }, angleRad = Math.atan2(-4, 3);
  const balls = [{ id: 0, ...cuePos }, { id: 1, x: -0.15, z: 0.2525 },
    { id: 21, x: 0, z: 0, pocketed: true }, { id: 19, x: 0, z: 0 }];
  const review = legalIds => analyzeShotDeviation({ cuePos, angleRad, balls, variant: 'snooker', legalIds });
  const result = review(new Set([19, 21]));
  assert.deepEqual(result, review([19]));
  assert.deepEqual([result.targetBallId, result.pocketId, result.directionLabel], [19, 1, '偏准']);
  assert.deepEqual(result.ghostPos, { x: 0, z: 0.0525 });
  assert.deepEqual(result.pocketPos, { x: 0, z: -0.889 });
  near(result.idealAngleRad, angleRad, 1e-12, 'snooker cut');
  near(result.deltaDeg, 0, 1e-10, 'snooker aim error');
  assert.equal(review([0, 21]), null);
  assert.equal(review([]), null);
  assert.equal(review().targetBallId, 19);
}
checkSnookerDeviation();
pass('Shot review   Snooker diameter, pocket coordinates, closest legal ball and empty targets');

function profileStorage() {
  const data = new Map();
  return {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, String(value)),
  };
}

async function checkDailyBonus() {
  let now = new Date(2026, 11, 31, 23, 59);
  const options = { storage: profileStorage(), now: () => now };
  const first = createProfileManager(options);
  const initial = await first.init();
  assert.equal(initial.dailyBonusAwarded, true);
  assert.equal(initial.profile.points, 50);
  assert.equal((await first.init()).dailyBonusAwarded, false);
  const restored = createProfileManager(options);
  assert.deepEqual(await restored.init(), { profile: initial.profile, dailyBonusAwarded: false });
  now = new Date(2027, 0, 1, 0, 1);
  const next = await restored.init();
  assert.equal(next.dailyBonusAwarded, true);
  assert.equal(next.profile.points, 100);
  assert.equal((await createProfileManager(options).init()).dailyBonusAwarded, false);
}
await checkDailyBonus();
pass('Daily bonus   +50 once per local date across reloads and a midnight year change');

async function checkProfileAchievements() {
  const manager = createProfileManager();
  await manager.init();
  const updates = [];
  const unsubscribe = manager.onChange(profile => updates.push(profile.points));
  assert.equal(manager.unlockAchievement('unknown'), null);
  const pot = manager.unlockAchievement('first_pot');
  assert.deepEqual([pot.id, pot.points], ['first_pot', 30]);
  assert.equal(manager.unlockAchievement('first_pot'), null);
  assert.deepEqual(updates, [80]);
  unsubscribe();
  const shot = ctx => manager.evaluateShotAchievements(ctx).map(a => a.id);
  assert.deepEqual(shot({ legalPot: false, chalkLevel: 1, partyMode: true, spotlight: true }), []);
  assert.deepEqual(shot({ legalPot: true, streak: 3, chalkLevel: 1 }), ['streak_3', 'chalk_master']);
  assert.deepEqual(shot({ legalPot: true, streak: 5, partyMode: true }), ['streak_5', 'party_king']);
  const silver = manager.getProfile();
  assert.equal(silver.points, 370);
  assert.equal(silver.tier.id, 'silver');
  assert.equal(silver.nextTier.id, 'gold');
  near(silver.progressPct, 17.5, 0.5, 'tier progress');
  silver.achievements.length = 0;
  assert.deepEqual(shot({ legalPot: true, streak: 5, partyMode: true }), []);
  assert.deepEqual(shot({ variant: '8ball', legalPot: true, currentBreak: 50 }), []);
  assert.deepEqual(shot({ variant: 'snooker', legalPot: true, currentBreak: 50 }), ['snooker_30', 'snooker_50']);
  assert.deepEqual(shot({ legalPot: true, challengeId: 'bottle_masse' }), ['masse_bottle']);
  assert.deepEqual(shot({ legalPot: true, challengeId: 'bottle_jump' }), ['jump_bottle']);
  assert.deepEqual(shot({ legalPot: true, isClutchPot: true, challengeCleared: true }),
    ['spotlight_clutch', 'challenge_clear']);
  const expected = config.ACHIEVEMENTS.filter(a => a.id !== 'online_first_win');
  assert.deepEqual(new Set(manager.getProfile().achievements), new Set(expected.map(a => a.id)));
  assert.equal(manager.getProfile().points, expected.reduce((total, a) => total + a.points, 50));
  assert.deepEqual(updates, [80]);
}
await checkProfileAchievements();
pass('Achievements  Eleven shot rewards, duplicate prevention, tier progress and subscriptions');

async function checkGuestUpgrade() {
  const calls = [];
  const guest = { id: 'g1', username: 'guest_1', isGuest: true, points: 0, wins: 0, losses: 0, games: 0, bestBreak: 0 };
  const member = { ...guest, username: 'player1', nickname: '小林', avatar: '🦊', isGuest: false };
  const options = { storage: profileStorage(), api: {
    apiGuest: async data => ({ token: 'guest-token', profile: { ...guest, ...data } }),
    apiRegister: async data => {
      calls.push(['register', data.upgradeToken]);
      return { token: 'member-token', profile: member };
    },
    apiMe: async token => {
      calls.push(['me', token]);
      return { profile: member };
    },
    apiReportMatch: async () => { throw new Error('offline'); },
    apiLogin: async () => ({ token: 'new-token', profile: member }),
  } };
  const manager = createProfileManager(options);
  await manager.init();
  manager.unlockAchievement('first_pot');
  await manager.updateGuest({ nickname: '小林', avatar: '🦊' });
  const { profile: before } = await manager.recordMatchResult({ won: true, mode: 'ai', maxBreak: 8 });
  assert.equal(before.token, 'guest-token');
  assert.equal(before.points, 50 + 30 + 30 + 8 * 8);
  await manager.register({ username: 'player1', password: 'test-pass' });
  const upgraded = manager.getProfile();
  assert.deepEqual(upgraded, { ...before, isGuest: false, username: 'player1', token: 'member-token' });
  const restored = createProfileManager(options);
  assert.deepEqual(await restored.init(), { profile: upgraded, dailyBonusAwarded: false });
  assert.deepEqual(calls, [['register', 'guest-token'], ['me', 'member-token']]);
  restored.logout();
  const local = restored.getProfile();
  assert.ok(local.isGuest && !local.token && !local.points && !local.games && !local.achievements.length);
  await restored.login({ username: 'player1', password: 'test-pass' });
  assert.deepEqual(restored.getProfile(), { ...upgraded, token: 'new-token' });
}
await checkGuestUpgrade();
pass('Guest upgrade Guest token, offline progress, verification, logout and account restoration');

async function checkProfileRecovery() {
  const offline = () => { throw new Error('offline'); };
  const blocked = createProfileManager({ storage: { getItem: offline, setItem: offline } });
  await blocked.init();
  blocked.unlockAchievement('first_pot');
  assert.equal((await blocked.init()).profile.points, 80);

  const options = { storage: profileStorage(), api: {
    apiGuest: offline, apiMe: offline,
    apiRegister: async ({ username, nickname, avatar }) => ({ token: 'saved-token', profile: {
      id: 'member', username, nickname: nickname || username, avatar: avatar || '🎱', isGuest: false, points: 0,
    } }),
  } };
  const manager = createProfileManager(options);
  await manager.init();
  await manager.updateGuest({ nickname: '球手', avatar: '👑' });
  manager.unlockAchievement('first_pot');
  const registered = await manager.register({ username: 'player2', password: 'test-pass' });
  assert.deepEqual([registered.nickname, registered.avatar, registered.points], ['球手', '👑', 80]);
  const cached = await createProfileManager(options).init();
  assert.deepEqual(cached.profile, registered);
  options.api.apiMe = async () => { throw Object.assign(new Error('unauthorized'), { status: 401 }); };
  const { profile } = await createProfileManager(options).init();
  assert.ok(profile.isGuest && !profile.token && !profile.points && !profile.achievements.length);
}
await checkProfileRecovery();
pass('Recovery      Blocked storage, offline guest registration, cached session and expired token');

async function checkMatchResults() {
  let report, connected = true;
  const member = { id: 'p1', username: 'ace', nickname: 'Ace', avatar: '🔥', isGuest: false,
    points: 3100, wins: 8, losses: 2, games: 10, bestBreak: 30 };
  const leaderboard = [{ rank: 1, nickname: 'Ace', points: 3245 }];
  const manager = createProfileManager({ api: {
    apiLogin: async () => ({ token: 'session', profile: member }),
    apiReportMatch: async (token, payload) => {
      if (!connected) throw new Error('offline');
      report = { token, payload };
      return { awarded: 145, profile: { ...member, points: 3245, wins: 9, games: 11 } };
    },
    apiLeaderboard: async () => {
      if (!connected) throw new Error('offline');
      return { leaderboard };
    },
  } });
  await manager.init();
  await manager.login({ username: 'ace', password: 'test-pass' });
  const online = { won: true, variant: '8ball', mode: 'online', opponentType: 'human' };
  const win = await manager.recordMatchResult(online);
  assert.equal(report.token, 'session');
  assert.equal(report.payload.bonusPoints, 100);
  assert.equal(win.awarded, 145);
  assert.deepEqual(win.newAchievements.map(a => a.id), ['online_first_win']);
  assert.deepEqual([win.profile.points, win.profile.wins, win.profile.games], [3245, 9, 11]);
  assert.deepEqual([win.profile.tier.id, win.profile.nextTier, win.profile.progressPct], ['master', null, 100]);
  assert.deepEqual(await manager.fetchLeaderboard(), { leaderboard, offline: false });
  connected = false;
  const repeat = await manager.recordMatchResult(online);
  assert.deepEqual(repeat.newAchievements, []);
  assert.equal(repeat.awarded, 45);
  const loss = await manager.recordMatchResult({ won: false, mode: 'ai', variant: 'snooker', difficulty: 'master',
    maxStreak: 3, maxBreak: 42, trickShotId: 'masse_bottle' });
  assert.equal(loss.awarded, 10 + 30 + 120 + 25);
  const { points, wins, losses, games, bestBreak } = loss.profile;
  assert.deepEqual([points, wins, losses, games, bestBreak], [3245 + 45 + loss.awarded, 10, 3, 13, 42]);
  const fallback = await manager.fetchLeaderboard();
  assert.equal(fallback.offline, true);
  assert.equal(fallback.leaderboard.length, 1);
  assert.equal(fallback.leaderboard[0].points, points);
  assert.ok(!('token' in fallback.leaderboard[0]));
}
await checkMatchResults();
pass('Match results Server awards, one online win reward, offline scoring, stats and leaderboard');
