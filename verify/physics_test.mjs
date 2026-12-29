import assert from 'node:assert/strict';
import * as config from '../js/config.js';
import { computeAIShot, createRulesEngine } from '../js/rules.js';
import { createPhysicsWorld } from '../js/physics.js';

const { BALL_RADIUS: R, HALF_W, HALF_H, POCKETS, HEAD_STRING_X } = config;

// Run the original CCD fixtures at their calibrated v2 cue speed.
const legacyCue = { maxSpeed: 7.6 };
const DT = 1 / 480;
const G = 9.81;
const deg = 180 / Math.PI;
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const cm = m => (100 * m).toFixed(2);
const near = (actual, expected, tolerance, label) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} vs ${expected} ± ${tolerance}`);

function checkState(b) {
  for (const key of ['x', 'y', 'z', 'speed', 'qx', 'qy', 'qz', 'qw']) {
    assert.ok(Number.isFinite(b[key]), `ball ${b.id} has invalid ${key}`);
  }
  near(Math.hypot(b.qx, b.qy, b.qz, b.qw), 1, 1e-12, 'quaternion norm');
  assert.ok(b.speed >= 0);
  if (b.pocketed || b.dropping) {
    assert.notEqual(b.dropping, b.pocketed);
    const limit = b.y <= R - 0.012 ? 0.036 : 0.061;
    assert.ok(POCKETS.some(p => distance(b, p) <= limit + 1e-8), 'outside pocket liner');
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
  if (e.type === 'ball') assert.ok(Number.isInteger(e.ballB));
  else assert.equal(e.ballB, null);
  if (e.type === 'pocket') assert.ok(POCKETS.some(p => p.id === e.pocketId));
  else assert.equal(e.pocketId, null);
}

// A soft, unobstructed centre hit has a closed-form slide and roll solution.
async function checkCloth() {
  const w = await createPhysicsWorld();
  const start = w.getBall(0);
  const { speed } = w.shootCueBall(0, 0.05);
  near(speed, 0.45, 1e-12, 'minimum speed');
  const slideTime = speed / (3.5 * 0.20 * G);
  const rollSpeed = speed * 5 / 7;
  const slideDistance = (speed + rollSpeed) * slideTime / 2;
  const time = 0.25;
  w.step(time);
  const b = w.getBall(0);
  const rollTime = time - slideTime;
  const rollDistance = rollTime * (rollSpeed - 0.015 * G * rollTime / 2);
  near(b.x - start.x, slideDistance + rollDistance, 1e-10, 'slide to roll distance');
  near(b.speed, rollSpeed - 0.015 * G * rollTime, 1e-10, 'rolling drag');
  const angle = (rollSpeed * slideTime / 2 + rollDistance) / R;
  near(b.qz, -Math.sin(angle / 2), 1e-10, 'forward rotation about -Z');
  near(b.qw, Math.cos(angle / 2), 1e-10, 'rolling angle');
}

// Free the 5 with a setup break. This uses only the gameplay API and keeps
// the measured collision clear of the rest of the rack and returning banks.
async function lineUpFive() {
  const w = await createPhysicsWorld();
  w.shootCueBall(0, 0.65, 0, 0, legacyCue);
  w.step(10);
  assert.equal(w.isMoving(), false);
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
  const e = 0.84 - 0.015 * incoming;
  let contact;
  for (let tick = 0; tick < 480 && !contact; tick++) {
    w.step(DT, event => {
      checkEvent(event);
      assert.equal(event.type, 'cushion');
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
  const k = 0.012, theta = 5 / deg;
  const tip = { x: -HALF_W + 0.084 + k * 0.056 / (0.062 + Math.hypot(0.062, 0.056)), z: -HALF_H - k };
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
  near(distance(hits[0], tip), k, 1e-7, 'rounded jaw radius');
  assert.equal(w.getShotTelemetry().cushionHit, false, 'pre-contact rail credited on a non-break');
  assert.ok(!w.isMoving() && !w.getBall(0).pocketed && distance(w.getBall(0), corner) > 0.2);

  // Aim at a point 6.6 mm along the angled facing, just beyond the fillet.
  w.resetRack();
  const length = Math.hypot(0.062, 0.056);
  const face = { x: -HALF_W + 0.084 - 0.0066 * 0.062 / length, z: -HALF_H - 0.0066 * 0.056 / length };
  const facingAngle = Math.atan2(face.z + R * 0.062 / length - start.z, face.x - R * 0.056 / length - start.x);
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

await checkCloth();
console.log(`PASS 1  Stun        +${cm(await straightShot(0))} cm at rest (slide and roll verified)`);
console.log(`PASS 2  Draw         ${cm(await straightShot(-0.9))} cm in 0.5 s`);
console.log(`PASS 3  Follow      +${cm(await straightShot(0.9))} cm in 0.5 s`);
const right = await english(0.9), left = await english(-0.9);
const spread = left.angle - right.angle;
assert.ok(spread > 8 && left.x > right.x);
near(left.angle, -right.angle, 1e-8, 'mirror rebound');
const spread80 = (await english(-0.8)).angle - (await english(0.8)).angle;
assert.ok(spread80 > 5, `80% english spread was only ${spread80} degrees`);
const throwAngle = await checkThrow(0.8);
near(throwAngle, -await checkThrow(-0.8), 1e-8, 'mirror throw');
console.log(`PASS 4  English      ${right.angle.toFixed(2)}° / +${left.angle.toFixed(2)}°, spread ${spread.toFixed(2)}°, X separation ${cm(left.x - right.x)} cm, throw ±${throwAngle.toFixed(2)}°`);
console.log(`PASS 5  Hard break   ${await hardBreak()}`);
console.log(`PASS 6  Pockets      ${await pockets()}`);

function checkVariants() {
  assert.equal(config.CAMERA_MODES.FPV, 'fpv');
  assert.deepEqual(config.getInitialRackPositions(), config.getInitialRackPositions('8ball'));
  const rack = config.getInitialRackPositions('snooker');
  assert.equal(new Set(rack.map(b => b.id)).size, 22);
  const [cue, red] = rack;
  near(cue.x, -0.72, 1e-12, 'D start');
  assert.equal(cue.z, 0.06);
  near(red.x, 0.5765, 1e-12, 'apex');
  assert.ok(config.isInsideSnookerD(cue.x, cue.z));
  assert.ok(config.isInsideSnookerD(-0.825, 0));
  assert.ok(config.isInsideSnookerD(-0.64, -0.185));
  assert.ok(!config.isInsideSnookerD(-0.639, 0) && !config.isInsideSnookerD(-0.82, 0.05));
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
console.log('PASS 7  Variants     Snooker rack, D boundary, color spots and cue profiles');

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
  const full = pool.shootCueBall(0, 1);
  assert.deepEqual(full, { speed: 6.2, angleRad: 0, power01: 1 });
  for (const cue of config.CUES) {
    w.resetRack();
    const shot = w.shootCueBall(0.12, 1, 0.4, -0.3, { maxSpeed: cue.maxSpeed, spinScale: cue.spinControl });
    near(shot.speed, cue.maxSpeed, 1e-12, cue.id);
    near(w.getBall(0).vx, cue.maxSpeed * Math.cos(0.12), 1e-12, 'cue velocity');
  }
  w.resetRack();
  w.shootCueBall(0, 0.4, 1, -1, { spinScale: 0 });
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
  assert.equal(w.getBall(21).x, 0.92);
  assert.equal(w.canPlaceCueBall(-0.64, 0, false, true), false); // occupied brown
  assert.equal(w.placeCueBall(-0.6, 0.1, false, true), false);
  assert.equal(w.placeCueBall(-0.9, 0, false, true), false);
  assert.ok(w.placeCueBall(-0.78, 0, false, true));
  assert.equal(w.placeCueBall(0.25, 0, true), false);
  assert.ok(w.placeCueBall(-0.8, -0.2));
  const start = w.getBall(0);
  const corner = Math.atan2(-HALF_H - start.z, -HALF_W - start.x);
  near(w.raycastAim(corner).distance, distance(start, POCKETS[0]) - 0.88 * 0.056, 1e-10, 'snooker corner');
  w.shootCueBall(corner, 0.35);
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
  w.shootCueBall(angle, 0.28);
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
  near(p.travelDist, 0.572 - 0.88 * 0.050, 1e-7, 'blue to side');
  assert.ok(!p.bankHit && !p.comboHit);
  p.ballId = 0;
  assert.equal(w.getShotTelemetry().pocketedDetails[0].ballId, 19);
  assert.ok(w.placeCueBall(-0.78, 0));
  assert.deepEqual(w.respotBall(19), { x: 0, z: 0 });
  assert.equal(w.getBall(19).pocketed, false);
  assert.equal(w.getBall(19).speed, 0);
}

await checkWorlds();
console.log('PASS 8  Physics      Independent worlds, switching, cue speed and spin, D placement and corner drop');
await checkSnookerPot();
console.log('PASS 9  Blue pot     Snooker side pocket, shot telemetry and respot');

async function checkRespotFallback() {
  const w = await createPhysicsWorld('snooker');
  // Clear black and blue, then leave white on the blue spot.
  for (const [id, pocket] of [[21, POCKETS[5]], [19, POCKETS[1]]]) {
    const b = w.getBall(id);
    const a = Math.atan2(pocket.z - b.z, pocket.x - b.x);
    assert.ok(w.placeCueBall(b.x - 0.24 * Math.cos(a), b.z - 0.24 * Math.sin(a)));
    w.shootCueBall(a, 0.28);
    w.step(15);
    assert.deepEqual(w.getShotTelemetry().pocketedIds, [id]);
    assert.equal(w.getShotTelemetry().pocketedDetails[0].bankHit, false, 'a pocket jaw is not a bank');
  }
  assert.ok(w.placeCueBall(0, 0));
  assert.deepEqual(w.respotBall(19, config.SNOOKER_SPOTS.blue), { x: 0.92, z: 0 });
  const pos = w.respotBall(21);
  assert.equal(pos.z, 0);
  assert.ok(pos.x > 0.9725 && pos.x < 0.972501, 'black should be just clear of blue towards +X');
  assert.ok(distance(w.getBall(19), w.getBall(21)) > 0.0525);
  assert.equal(w.respotBall(1), null);
  assert.equal(w.isMoving(), false);
}

async function checkHighlights() {
  const w = await createPhysicsWorld('snooker');
  const guide = w.raycastAim(0);
  w.shootCueBall(0, 1);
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
  w.shootCueBall(0, 1);
  for (let i = 0; i < 900 && w.isMoving(); i++) w.step(1 / 60);
  assert.deepEqual(w.getBallStates(), rest);
  assert.deepEqual(w.getShotTelemetry(), t);

  w.resetRack();
  const cut = -35 / deg;
  assert.ok(w.placeCueBall(-0.20 * Math.cos(cut), 0.0525 - 0.20 * Math.sin(cut)));
  w.shootCueBall(cut, 0.35);
  w.step(15);
  const [thin] = w.getShotTelemetry().pocketedDetails;
  near(thin.cutAngleDeg, 55, 1e-5, 'thin cut');
  assert.ok(!thin.comboHit && !thin.bankHit);

  w.resetRack();
  const bank = -80 / deg;
  w.respotBall(19, { x: -0.45, z: 0.20 });
  assert.ok(w.placeCueBall(-0.45 - 0.2 * Math.cos(bank), 0.2 - 0.2 * Math.sin(bank)));
  w.shootCueBall(bank, 0.44);
  w.step(15);
  const [blue] = w.getShotTelemetry().pocketedDetails;
  assert.equal(blue.ballId, 19);
  assert.ok(blue.bankHit && !blue.comboHit && blue.travelDist > 1.8);
}
await checkRespotFallback();
console.log('PASS 10 Respotting   Highest free spot, then nearest non-touching position towards top cushion');
await checkHighlights();
console.log('PASS 11 Highlights   Repeatable Snooker break, combination, long pot, thin cut and bank');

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
  assert.deepEqual(s.groups, { 1: 'solid', 2: 'stripe' });
  assert.equal(s.currentPlayer, 2);
  s = play(rules, 10, [10, 11, 12, 13, 14, 15]);
  assert.deepEqual(s.legalTargets, [8]);
  assert.equal(play(rules, 8, [8]).winner, 2);
  rules.reset('pvp');
  play(rules, 1, [], { cushionHit: true });
  assert.equal(play(rules, 1, [8]).winner, 1);
}

checkMaximum();
console.log('PASS 12 Maximum      147, last red and color, six-color clearance and reset');
checkFouls();
console.log('PASS 13 Fouls        4–7 penalties, multiple reds, illegal colors, scratch, safety and practice');
checkBlack();
console.log('PASS 14 Black        Ties by pot and foul, D restart and sudden death');
checkEightBall();
console.log('PASS 15 Pool rules   Kitchen, group assignment, clearance and early eight');

const tiers = ['rookie', 'amateur', 'pro', 'master'];
function withRandom(value, fn) {
  const random = Math.random;
  Math.random = typeof value === 'function' ? value : () => value;
  try { return fn(); } finally { Math.random = random; }
}

function checkPlan(plan) {
  assert.ok(Number.isFinite(plan.angleRad));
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
  for (const p of POCKETS) {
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
  for (const tier of tiers) {
    rules.reset('ai', variant, tier);
    w.resetRack();
    const plan = withRandom(0.5, () => rules.computeAIShot(w));
    checkPlan(plan);
    assert.equal(plan.shotType, 'break');
    const hit = w.raycastAim(plan.angleRad);
    assert.ok(rules.getState().legalTargets.includes(hit.hitBallId), tier + ' break hits a legal ball');
    w.shootCueBall(plan.angleRad, plan.power01, plan.spinX, plan.spinY);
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
    assert.ok(state.legalTargets.includes(w.raycastAim(placement.angleRad).hitBallId), tier + ' after scratch');
    rules.setDifficulty('master');
    assert.equal(rules.getState().difficulty, 'master');
    assert.equal(rules.getState().shotCount, 1);
  }
}

for (const [i, variant] of ['8ball', 'snooker'].entries()) {
  checkSkills(variant);
  await checkAIWorlds(variant);
  console.log('PASS ' + (16 + i) + ' AI ' + variant + '    Four tiers, cut limits, noise, English, safeties, breaks and placement');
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
      const shot = w.shootCueBall(plan.angleRad, plan.power01, plan.spinX, plan.spinY);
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
console.log('PASS 18 Full games    AI, physics, scoring, legal targets and respots through frame end');
