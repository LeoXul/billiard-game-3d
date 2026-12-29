import {
  BALL_RADIUS as R, HALF_W, HALF_H, HEAD_STRING_X, POCKETS,
  SHOT_SPEED_MIN, SHOT_SPEED_MAX, getInitialRackPositions,
} from './config.js';

const FIXED_DT = 1 / 240;
const MAX_STEPS = 10;
const DROP_TIME = 0.35;
const MASS = 0.17;
const BALL_RESTITUTION = Math.sqrt(0.95);
const DIAMETER = 2 * R;
const clamp = (x, min, max) => Math.max(min, Math.min(max, x));

let ammoReady;
async function loadAmmo() {
  if (window.Ammo === undefined) {
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = './vendor/ammo.js';
      script.onload = resolve;
      script.onerror = () => reject(new Error('Could not load ./vendor/ammo.js'));
      document.head.appendChild(script);
    });
  }
  // Some UMD builds (including the bundled asm.js build) run the factory at load time.
  return typeof window.Ammo === 'function' ? await window.Ammo() : window.Ammo;
}

// Each cushion is a line segment at the nose of the rail. The boxes extend outward.
const rails = [];
for (const side of [-1, 1]) {
  const [left, middle, right] = POCKETS.filter(p => p.z * side > 0);
  const z = side * HALF_H;
  rails.push([left.x + left.captureR, z, middle.x - middle.captureR, z],
             [middle.x + middle.captureR, z, right.x - right.captureR, z]);
  const [top, bottom] = POCKETS.filter(p => p.x * side > 0);
  rails.push([top.x, top.z + top.captureR, bottom.x, bottom.z - bottom.captureR]);
}

function aim(balls, angle) {
  const cue = balls[0];
  if (cue.pocketed || cue.dropping) return null;
  const { x, z } = cue;
  const dx = Math.cos(angle), dz = Math.sin(angle);
  let distance = Infinity, hit = null;

  // Entry distance for a unit ray against a circle expanded by the cue radius.
  function entry(cx, cz, radius) {
    const rx = cx - x, rz = cz - z;
    const along = rx * dx + rz * dz;
    const cross = rx * dz - rz * dx;
    const d = radius * radius - cross * cross;
    return along > 0 && d >= -1e-12 ? Math.max(0, along - Math.sqrt(Math.max(0, d))) : Infinity;
  }

  for (const [ax, az, bx, bz] of rails) {
    const vertical = ax === bx;
    const edge = vertical ? ax : az;
    const v = vertical ? dx : dz;
    if (edge * v <= 0) continue;
    const t = (edge - Math.sign(edge) * R - (vertical ? x : z)) / v;
    const u = vertical ? z + dz * t : x + dx * t;
    if (vertical ? az <= u && u <= bz : ax <= u && u <= bx) {
      distance = Math.min(distance, Math.max(0, t));
    }
    distance = Math.min(distance, entry(ax, az, R), entry(bx, bz, R));
  }
  // The contract represents a guide ending in a pocket mouth as a non-ball hit.
  for (const p of POCKETS) distance = Math.min(distance, entry(p.x, p.z, p.captureR));
  for (const b of balls) {
    if (!b.id || b.pocketed || b.dropping) continue;
    const t = entry(b.x, b.z, DIAMETER);
    if (t < distance) { distance = t; hit = b; }
  }
  const contactX = x + distance * dx, contactZ = z + distance * dz;
  let objectDirX = null, objectDirZ = null, tangentDirX = null, tangentDirZ = null;
  if (hit) {
    const nx = hit.x - contactX, nz = hit.z - contactZ;
    const len = Math.hypot(nx, nz);
    objectDirX = nx / len;
    objectDirZ = nz / len;
    const cross = objectDirX * dz - objectDirZ * dx;
    if (Math.abs(cross) > 1e-7) {
      tangentDirX = -objectDirZ * Math.sign(cross);
      tangentDirZ = objectDirX * Math.sign(cross);
    }
  }
  return {
    hitType: hit ? 'ball' : 'cushion', cueX: x, cueZ: z, contactX, contactZ,
    cueDirX: dx, cueDirZ: dz, hitBallId: hit?.id ?? null,
    hitBallX: hit?.x ?? null, hitBallZ: hit?.z ?? null,
    objectDirX, objectDirZ, tangentDirX, tangentDirZ, distance,
  };
}

function newShot() {
  return { firstContactBallId: null, pocketedIds: [], cushionHit: false, cueScratched: false };
}

export async function createPhysicsWorld() {
  const A = await (ammoReady ??= loadAmmo().catch(error => {
    ammoReady = null;
    throw error;
  }));
  const config = new A.btDefaultCollisionConfiguration();
  const dispatcher = new A.btCollisionDispatcher(config);
  const world = new A.btDiscreteDynamicsWorld(dispatcher, new A.btDbvtBroadphase(),
    new A.btSequentialImpulseConstraintSolver(), config);
  const v = new A.btVector3(0, 0, 0);
  const tr = new A.btTransform();
  const inertia = new A.btVector3(0, 0, 0);
  const ids = new Map();
  // Constrain centers to the bed. Cloth forces are integrated explicitly below.
  world.setGravity(v);
  world.getSolverInfo().set_m_splitImpulse(true);
  world.getSolverInfo().set_m_splitImpulsePenetrationThreshold(0);

  function body(shape, mass, x, y, z, restitution, friction) {
    tr.setIdentity();
    v.setValue(x, y, z);
    tr.setOrigin(v);
    const motion = new A.btDefaultMotionState(tr);
    const info = new A.btRigidBodyConstructionInfo(mass, motion, shape, inertia);
    info.set_m_restitution(restitution);
    info.set_m_friction(friction);
    const result = new A.btRigidBody(info);
    A.destroy(info);
    return result;
  }

  function box(x, y, z, hx, hy, hz, id) {
    v.setValue(hx, hy, hz);
    const shape = new A.btBoxShape(v);
    shape.setMargin(0.001);
    const wall = body(shape, 0, x, y, z, 0.82 / BALL_RESTITUTION, 0.65);
    world.addRigidBody(wall);
    ids.set(A.getPointer(wall), id);
  }
  box(0, -0.05, 0, HALF_W, 0.05, HALF_H, -1);
  rails.forEach(([ax, az, bx, bz], i) => {
    const tx = ax === bx ? 0.04 : 0, tz = az === bz ? 0.04 : 0;
    box((ax + bx) / 2 + Math.sign(ax) * tx, R, (az + bz) / 2 + Math.sign(az) * tz,
        (bx - ax) / 2 + tx, 0.04, (bz - az) / 2 + tz, 16 + i);
  });

  const sphere = new A.btSphereShape(R);
  sphere.calculateLocalInertia(MASS, inertia);
  const balls = Array.from({ length: 16 }, (_, id) => {
    const rb = body(sphere, MASS, 0, R, 0, BALL_RESTITUTION, 0.16);
    v.setValue(1, 0, 1);
    rb.setLinearFactor(v);
    rb.setActivationState(4);
    ids.set(A.getPointer(rb), id);
    return { rb, state: { id, pocketed: true }, vx: 0, vz: 0 };
  });
  A.destroy(inertia);
  let accumulator, shot, nextBreak, breaking;
  const contacts = new Set();
  const states = balls.map(b => b.state);

  function place(b, x, z) {
    const { rb, state } = b;
    if (!state.pocketed && !state.dropping) world.removeRigidBody(rb);
    tr.setIdentity();
    v.setValue(x, R, z);
    tr.setOrigin(v);
    rb.setCenterOfMassTransform(tr);
    rb.getMotionState().setWorldTransform(tr);
    v.setValue(0, 0, 0);
    rb.setLinearVelocity(v);
    rb.setAngularVelocity(v);
    world.addRigidBody(rb);
    b.moving = false;
    b.vx = b.vz = 0;
    Object.assign(state, { x, y: R, z, qx: 0, qy: 0, qz: 0, qw: 1,
      pocketed: false, dropping: false, speed: 0 });
  }

  function resetRack() {
    for (const { id, x, z } of getInitialRackPositions()) place(balls[id], x, z);
    accumulator = 0;
    shot = newShot();
    nextBreak = true;
    breaking = false;
    contacts.clear();
  }

  const isMoving = () => balls.some(b => b.moving || b.state.dropping);
  function canPlaceCueBall(x, z, kitchenOnly = false) {
    if (!Number.isFinite(x) || !Number.isFinite(z) || Math.abs(x) > HALF_W - R ||
        Math.abs(z) > HALF_H - R || (kitchenOnly && x > HEAD_STRING_X)) return false;
    if (POCKETS.some(p => Math.hypot(p.x - x, p.z - z) <= p.captureR)) return false;
    return !balls.some(({ state: s }) => s.id && !s.pocketed && !s.dropping &&
      Math.hypot(s.x - x, s.z - z) < DIAMETER);
  }

  function placeCueBall(x, z) {
    if (isMoving() || !canPlaceCueBall(x, z)) return false;
    place(balls[0], x, z);
    return true;
  }

  function shootCueBall(angleRad, power01, spinX = 0, spinY = 0) {
    const cue = balls[0];
    if (isMoving() || cue.state.pocketed || !Number.isFinite(angleRad)) return { speed: 0 };
    const power = clamp(power01 || 0, 0.05, 1);
    const speed = SHOT_SPEED_MIN + power * (SHOT_SPEED_MAX - SHOT_SPEED_MIN);
    shot = newShot();
    breaking = nextBreak;
    nextBreak = false;
    contacts.clear();
    cue.vx = Math.cos(angleRad) * speed;
    cue.vz = Math.sin(angleRad) * speed;
    v.setValue(cue.vx, 0, cue.vz);
    cue.rb.setLinearVelocity(v);
    const roll = 1.45 * clamp(spinY || 0, -1, 1) / R;
    v.setValue(cue.vz * roll, clamp(spinX || 0, -1, 1) * speed / R, -cue.vx * roll);
    cue.rb.setAngularVelocity(v);
    cue.state.speed = speed;
    cue.moving = true;
    return { speed };
  }

  function readContacts(onEvent) {
    const touching = new Set();
    let railHit = false;
    for (let i = 0; i < dispatcher.getNumManifolds(); i++) {
      const m = dispatcher.getManifoldByIndexInternal(i);
      const a = ids.get(A.getPointer(m.getBody0()));
      const b = ids.get(A.getPointer(m.getBody1()));
      if (a === -1 || b === -1 || !m.getNumContacts()) continue;
      const pt = m.getContactPoint(0);
      const first = Math.min(a, b), second = Math.max(a, b);
      const key = first * 22 + second;
      const n = pt.get_m_normalWorldOnB();
      const speed = ((balls[b]?.vx ?? 0) - (balls[a]?.vx ?? 0)) * n.x()
                  + ((balls[b]?.vz ?? 0) - (balls[a]?.vz ?? 0)) * n.z();
      // Ammo may apply a predictive impulse across a small positive gap.
      if (pt.getDistance() > 0) {
        const va = balls[a]?.rb.getLinearVelocity(), vb = balls[b]?.rb.getLinearVelocity();
        const after = ((vb?.x() ?? 0) - (va?.x() ?? 0)) * n.x()
                    + ((vb?.z() ?? 0) - (va?.z() ?? 0)) * n.z();
        if (pt.getDistance() > speed * FIXED_DT || after >= speed - 1e-6) continue;
      }
      touching.add(key);
      if (contacts.has(key) || speed <= 0) continue;
      const rail = second >= 16;
      if (rail) railHit = true;
      else if (first === 0) shot.firstContactBallId ??= second;
      const p = pt.getPositionWorldOnA();
      onEvent?.({ type: rail ? 'cushion' : 'ball', intensity: Math.min(1, speed / 4),
        ballA: first, ballB: rail ? null : second, pocketId: null, x: p.x(), z: p.z() });
    }
    if (railHit && (breaking || shot.firstContactBallId !== null)) shot.cushionHit = true;
    contacts.clear();
    for (const key of touching) contacts.add(key);
  }

  function applyCloth(b) {
    const lv = b.rb.getLinearVelocity(), av = b.rb.getAngularVelocity();
    let x = lv.x(), z = lv.z(), wx = av.x(), wy = av.y(), wz = av.z();
    // Bottom-point slip = v + omega cross (0,-R,0). For I = 2mR²/5,
    // an impulse changing v by dv changes slip by 7dv/2. Never reverse slip.
    const sx = x + R * wz, sz = z - R * wx;
    const slip = Math.hypot(sx, sz);
    const k = Math.min(2 / 7, 1.85 * FIXED_DT / slip);
    x -= sx * k;
    z -= sz * k;
    wx += sz * k * 2.5 / R;
    wz -= sx * k * 2.5 / R;
    let speed = Math.hypot(x, z);
    if (k === 2 / 7 && speed > 0) {
      const scale = Math.max(0, 1 - (0.17 + 0.035 * speed * speed) * FIXED_DT / speed);
      x *= scale;
      z *= scale;
      speed *= scale;
      wx = z / R;
      wz = -x / R;
    }
    // Bullet's tangential contact impulses couple vertical-axis english into rail rebounds.
    wy = Math.sign(wy) * Math.max(0, Math.abs(wy) - (9 + 0.9 * Math.abs(wy)) * FIXED_DT);
    b.moving = !(speed < 0.014 && Math.hypot(wx, wy, wz) < 0.14);
    if (!b.moving) speed = x = z = wx = wy = wz = 0;
    b.vx = x;
    b.vz = z;
    b.state.speed = speed;
    v.setValue(x, 0, z);
    b.rb.setLinearVelocity(v);
    v.setValue(wx, wy, wz);
    b.rb.setAngularVelocity(v);
  }

  function updateBall(b, onEvent) {
    const s = b.state;
    if (s.pocketed) return;
    if (s.dropping) {
      const t = Math.min(1, ++b.frames * FIXED_DT / DROP_TIME);
      const pull = 1 - (1 - t) ** 3;
      s.x = b.startX + (b.pocket.x - b.startX) * pull;
      s.z = b.startZ + (b.pocket.z - b.startZ) * pull;
      s.y = R - (R + 0.085) * t * t;
      s.pocketed = t === 1;
      s.dropping = !s.pocketed;
      return;
    }
    const transform = b.rb.getWorldTransform();
    const p = transform.getOrigin(), q = transform.getRotation();
    // A fast cue can cross two rack contacts in one integration step. Stop at
    // the first surface so Bullet resolves that contact at the correct normal.
    if (s.id === 0 && shot.firstContactBallId === null) {
      const dx = p.x() - s.x, dz = p.z() - s.z;
      const length = Math.hypot(dx, dz);
      if (length > 0.001) {
        const guide = aim(states, Math.atan2(dz, dx));
        if (guide.hitBallId && guide.distance < length) {
          v.setValue(guide.contactX + 1e-6 * guide.cueDirX, R, guide.contactZ + 1e-6 * guide.cueDirZ);
          transform.setOrigin(v);
          b.rb.setCenterOfMassTransform(transform);
        }
      }
    }
    s.x = p.x();
    s.z = p.z();
    s.qx = q.x();
    s.qy = q.y();
    s.qz = q.z();
    s.qw = q.w();
    applyCloth(b);
    for (const pocket of POCKETS) {
      if ((s.x - pocket.x) ** 2 + (s.z - pocket.z) ** 2 > pocket.captureR ** 2) continue;
      world.removeRigidBody(b.rb);
      b.startX = s.x;
      b.startZ = s.z;
      b.frames = 0;
      b.pocket = pocket;
      b.moving = false;
      s.dropping = true;
      shot.pocketedIds.push(s.id);
      if (s.id === 0) shot.cueScratched = true;
      const intensity = Math.min(1, 0.25 + s.speed / 4);
      s.speed = 0;
      onEvent?.({ type: 'pocket', intensity, ballA: s.id, ballB: null,
        pocketId: pocket.id, x: s.x, z: s.z });
      break;
    }
  }

  function step(dt, onEvent) {
    if (!(dt > 0) || !isMoving()) return;
    accumulator += Math.min(dt, MAX_STEPS * FIXED_DT);
    while (accumulator >= FIXED_DT) {
      accumulator -= FIXED_DT;
      world.stepSimulation(FIXED_DT, 0);
      readContacts(onEvent);
      for (const b of balls) updateBall(b, onEvent);
      if (!isMoving()) { accumulator = 0; break; }
    }
  }

  resetRack();
  return {
    resetRack, shootCueBall, step, isMoving, canPlaceCueBall, placeCueBall,
    getBallStates: () => balls.map(b => ({ ...b.state })),
    getBall: id => balls[id] ? { ...balls[id].state } : null,
    getShotTelemetry: () => ({ ...shot, pocketedIds: [...shot.pocketedIds] }),
    raycastAim: angleRad => aim(states, angleRad),
  };
}
