import assert from 'node:assert/strict';
import { createPhysicsWorld } from '../js/physics.js';
import { BALL_RADIUS as R, HALF_W, HALF_H, POCKETS, HEAD_STRING_X } from '../js/config.js';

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
  w.shootCueBall(0, 0.65);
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
  const { speed } = w.shootCueBall(angle, 0.5, 0, spinY);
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
  w.shootCueBall(angle, 0.5, spinX);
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
  const { speed } = w.shootCueBall(angle, 0.5, spinX);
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
  assert.equal(w.shootCueBall(0, 1).speed, 7.6);
  assert.equal(w.shootCueBall(0, 1).speed, 0);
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
  w.shootCueBall(0, 1);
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
  w.shootCueBall(angle, 0.5);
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
  assert.deepEqual(w.getShotTelemetry(), {
    firstContactBallId: null, pocketedIds: [0], cueScratched: true, cushionHit: false,
  });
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
  w.shootCueBall(clip, 0.3);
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
  w.shootCueBall(facingAngle, 0.45);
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
    w.shootCueBall(along, 0.5);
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
