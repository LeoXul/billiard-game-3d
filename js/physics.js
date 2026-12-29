import {
  BALL_RADIUS as R, HALF_W, HALF_H, HEAD_STRING_X, POCKETS,
  SHOT_SPEED_MIN, getInitialRackPositions,
} from './config.js';

const DT = 1 / 480;
const G = 9.81;
const MASS = 0.17;
const INERTIA = 2 * MASS * R * R / 5;
const DIAMETER = 2 * R;
const SPIN_PER_SPEED = MASS * R / INERTIA;
const SLIDE = 0.20 * G;
const ROLL = 0.015 * G;
const SPIN_DECAY = 0.044 * G / R;
const SPIN_DAMPING = 0.55;   // s⁻¹ at high angular speed
const BALL_FRICTION = 0.05;
const TANGENTIAL_RESTITUTION = 0.35;
const CUSHION_FRICTION = 0.16;
const BREAK_SPEED = 7.6;
const GAP = 1e-8;       // Separation after impact, in metres
const TIME_EPS = 1e-11;
const clamp = (v, low, high) => Math.max(low, Math.min(high, v));

const CORNER_MOUTH = 0.084;
const SIDE_MOUTH_HALF = 0.066;
const KNUCKLE_R = 0.012;
const WELL_R = 0.036;
const DROP_Y = -0.085;
const segments = [];
const knuckles = [];

function segment(a, b, nx, nz, jaw) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const length = Math.hypot(dx, dz);
  segments.push({ ...a, nx, nz, tx: dx / length, tz: dz / length, length, jaw });
}

// Round the intersection of the nose and facing with a circle tangent to
// both. Trim each straight section to its tangency point. The round never
// protrudes into the path of a ball frozen to a straight rail.
function facing(x, z, endX, endZ, railX, railZ) {
  const length = Math.hypot(endX - x, endZ - z);
  let nx = (z - endZ) / length, nz = (endX - x) / length;
  if (nx * railX + nz * railZ < 0) { nx = -nx; nz = -nz; }
  const offset = KNUCKLE_R / (1 + nx * railX + nz * railZ);
  const cx = x - offset * (nx + railX), cz = z - offset * (nz + railZ);
  knuckles.push({ x: cx, z: cz });
  segment({ x: cx + KNUCKLE_R * nx, z: cz + KNUCKLE_R * nz },
          { x: endX, z: endZ }, nx, nz, true);
  return { x: cx + KNUCKLE_R * railX, z: cz + KNUCKLE_R * railZ };
}

for (const sx of [-1, 1]) {
  const ends = [];
  for (const sz of [-1, 1]) {
    const x = sx * HALF_W, z = sz * HALF_H;
    const side = facing(sx * SIDE_MOUTH_HALF, z, sx * 0.054, z + sz * 0.058, 0, -sz);
    const corner = facing(x - sx * CORNER_MOUTH, z, x - sx * 0.022, z + sz * 0.056, 0, -sz);
    segment(side, corner, 0, -sz, false);
    ends.push(facing(x, z - sz * CORNER_MOUTH, x + sx * 0.056, z - sz * 0.022, -sx, 0));
  }
  segment(ends[0], ends[1], -sx, 0, false);
}

const position = (x, v, a, t) => x + (v + 0.5 * a * t) * t;

// Earliest inward crossing of gap + v*t + a*t²/2 = 0.
function planeTime(gap, v, a) {
  // Ignore roundoff from e.g. sin(pi) when frozen to a rail.
  if (Math.abs(v) < 1e-13) v = 0;
  if (Math.abs(a) < 1e-13) a = 0;
  if (gap <= 0 && (v < 0 || (v === 0 && a < 0))) return 0;
  if (a >= 0 && v >= 0) return Infinity;
  const discriminant = v * v - 2 * a * Math.max(0, gap);
  if (discriminant <= 0) return Infinity;
  const root = Math.sqrt(discriminant);
  return v < 0 ? 2 * gap / (root - v) : -(root + v) / a;
}

// Squared separation on a constant-acceleration arc is a quartic. Its five
// Bernstein coefficients bound the entire curve, even on a grazing pass
// where both endpoints are outside. Bisect only intervals that can enter.
function firstEntry(a, b, c, d, e, span) {
  if (Math.min(a, b, c, d, e) >= -1e-16) return Infinity;
  if (span <= TIME_EPS || (a <= 0 && b < a)) return 0;
  const ab = (a + b) / 2, bc = (b + c) / 2, cd = (c + d) / 2, de = (d + e) / 2;
  const abc = (ab + bc) / 2, bcd = (bc + cd) / 2, cde = (cd + de) / 2;
  const left = (abc + bcd) / 2, right = (bcd + cde) / 2, mid = (left + right) / 2;
  const half = span / 2;
  const earlier = firstEntry(a, ab, abc, left, mid, half);
  return earlier < Infinity ? earlier : half + firstEntry(mid, right, cde, de, e, half);
}

function circleTime(x, z, vx, vz, ax, az, radius, span) {
  if (Math.abs(x) > radius + span * (Math.abs(vx) + 0.5 * span * Math.abs(ax)) ||
      Math.abs(z) > radius + span * (Math.abs(vz) + 0.5 * span * Math.abs(az))) return Infinity;
  const gap = Math.max(0, x * x + z * z - radius * radius);
  const dot = x * vx + z * vz;
  const speed2 = vx * vx + vz * vz;
  if (ax === 0 && az === 0) {
    const cross = x * vz - z * vx;
    const det = speed2 * radius * radius - cross * cross;
    if (dot >= 0 || det <= 1e-16 * speed2) return Infinity;
    const t = gap / (Math.sqrt(det) - dot);
    return t <= span ? t : Infinity;
  }
  const t2 = span * span;
  const c1 = 2 * dot * span;
  const c2 = (speed2 + x * ax + z * az) * t2;
  const c3 = (vx * ax + vz * az) * t2 * span;
  const c4 = 0.25 * (ax * ax + az * az) * t2 * t2;
  return firstEntry(gap, gap + c1 / 4, gap + c1 / 2 + c2 / 6,
    gap + 0.75 * c1 + c2 / 2 + c3 / 4, gap + c1 + c2 + c3 + c4, span);
}

// Used for live motion and for a unit-speed aim ray. All surfaces are
// expanded by the moving ball's radius, so the hit is the ghost's centre.
function traceTable(ball, span) {
  const { x, z, vx, vz, ax, az } = ball;
  if (Math.abs(x) + span * (Math.abs(vx) + span * Math.abs(ax) / 2) < HALF_W - CORNER_MOUTH &&
      Math.abs(z) + span * (Math.abs(vz) + span * Math.abs(az) / 2) < HALF_H - CORNER_MOUTH) return null;
  let hit = null;
  for (const s of segments) {
    const dx = x - s.x, dz = z - s.z;
    const t = planeTime(dx * s.nx + dz * s.nz - R, vx * s.nx + vz * s.nz, ax * s.nx + az * s.nz);
    if (t > span) continue;
    const along = position(dx, vx, ax, t) * s.tx + position(dz, vz, az, t) * s.tz;
    if (along < 0 || along > s.length) continue;
    span = t;
    hit = { t, nx: s.nx, nz: s.nz, jaw: s.jaw };
  }
  for (const k of knuckles) {
    const t = circleTime(x - k.x, z - k.z, vx, vz, ax, az, R + KNUCKLE_R, span);
    if (t === Infinity) continue;
    const dx = position(x - k.x, vx, ax, t), dz = position(z - k.z, vz, az, t);
    const length = Math.hypot(dx, dz);
    span = t;
    hit = { t, nx: dx / length, nz: dz / length, jaw: true };
  }
  for (const p of POCKETS) {
    let t = circleTime(x - p.x, z - p.z, vx, vz, ax, az, 0.88 * p.captureR, span);
    // A centre that clears the lip at a shallow angle can miss the inner circle.
    const sx = Math.sign(p.x), sz = Math.sign(p.z);
    const tz = planeTime(HALF_H + 0.005 - sz * z, -sz * vz, -sz * az);
    if (tz <= span && Math.abs(position(x, vx, ax, tz) - p.x) <= CORNER_MOUTH) t = Math.min(t, tz);
    if (p.corner) {
      const tx = planeTime(HALF_W + 0.005 - sx * x, -sx * vx, -sx * ax);
      if (tx <= span && Math.abs(position(z, vz, az, tx) - p.z) <= CORNER_MOUTH) t = Math.min(t, tx);
    }
    if (t === Infinity) continue;
    span = t;
    hit = { t, pocket: p };
  }
  return hit;
}

function aim(balls, angle) {
  const cue = balls[0];
  if (cue.pocketed || cue.dropping || !Number.isFinite(angle)) return null;
  const { x, z } = cue;
  const dx = Math.cos(angle), dz = Math.sin(angle);
  const rail = traceTable({ x, z, vx: dx, vz: dz, ax: 0, az: 0 }, 2 * (HALF_W + HALF_H));
  let distance = rail?.t ?? Infinity, hit = null;
  for (const b of balls) {
    if (!b.id || b.pocketed || b.dropping) continue;
    const t = circleTime(x - b.x, z - b.z, dx, dz, 0, 0, DIAMETER, distance);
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

// Left-multiply by the world-space rotation over this interval. Using the
// exponential at the midpoint keeps fast spins accurate even on a break.
function rotate(b, wx, wy, wz, dt) {
  const magnitude = Math.hypot(wx, wy, wz);
  if (!magnitude) return;
  const half = 0.5 * dt * magnitude, scale = Math.sin(half) / magnitude;
  const x = wx * scale, y = wy * scale, z = wz * scale, w = Math.cos(half);
  const { qx, qy, qz, qw } = b;
  b.qx = w * qx + x * qw + y * qz - z * qy;
  b.qy = w * qy + y * qw + z * qx - x * qz;
  b.qz = w * qz + z * qw + x * qy - y * qx;
  b.qw = w * qw - x * qx - y * qy - z * qz;
  const norm = Math.hypot(b.qx, b.qy, b.qz, b.qw);
  b.qx /= norm;
  b.qy /= norm;
  b.qz /= norm;
  b.qw /= norm;
}

function stop(b) {
  b.vx = b.vy = b.vz = b.wx = b.wy = b.wz = b.ax = b.az = 0;
  b.moving = false;
}

// v + omega cross (0,-R,0). Slip changes by 7/2 times the change
// in linear velocity, so both the acceleration and its end time are known.
function clothPhase(b) {
  const sx = b.vx + R * b.wz, sz = b.vz - R * b.wx;
  const slip = Math.hypot(sx, sz);
  b.sliding = slip > 1e-4;
  if (b.sliding) {
    b.ax = -SLIDE * sx / slip;
    b.az = -SLIDE * sz / slip;
    return slip / (3.5 * SLIDE);
  }
  b.wx = b.vz / R;
  b.wz = -b.vx / R;
  const speed = Math.hypot(b.vx, b.vz);
  b.ax = speed ? -ROLL * b.vx / speed : 0;
  b.az = speed ? -ROLL * b.vz / speed : 0;
  return speed ? speed / ROLL : Infinity;
}

function advanceCloth(b, dt) {
  b.x = position(b.x, b.vx, b.ax, dt);
  b.z = position(b.z, b.vz, b.az, dt);
  b.vx += b.ax * dt;
  b.vz += b.az * dt;
  const { wx, wy, wz } = b;
  if (b.sliding) {
    b.wx -= SPIN_PER_SPEED * b.az * dt;
    b.wz += SPIN_PER_SPEED * b.ax * dt;
  } else {
    if (dt >= b.phaseEnd) b.vx = b.vz = 0;
    b.wx = b.vz / R;
    b.wz = -b.vx / R;
  }
  // Exponential damping at high spin, constant cloth torque near rest.
  const spin = Math.abs(wy);
  b.wy = Math.sign(wy) * Math.max(0, Math.min(spin - SPIN_DECAY * dt, spin * Math.exp(-SPIN_DAMPING * dt)));
  rotate(b, (wx + b.wx) / 2, (wy + b.wy) / 2, (wz + b.wz) / 2, dt);
}

function advanceDrop(b, dt) {
  b.y = position(b.y, b.vy, -G, dt);
  b.vy -= G * dt;
  const { x, z } = b.pocket;
  b.vx -= (90 * (b.x - x) + 7 * b.vx) * dt;
  b.vz -= (90 * (b.z - z) + 7 * b.vz) * dt;
  b.x += b.vx * dt;
  b.z += b.vz * dt;
  // Taper the entrance to the liner over the first 12 mm of free fall.
  const limit = WELL_R + b.lip * Math.max(0, 1 - (R - b.y) / 0.012);
  const dx = b.x - x, dz = b.z - z, dist = Math.hypot(dx, dz);
  if (dist > limit) {
    const nx = dx / dist, nz = dz / dist;
    const outward = Math.max(0, b.vx * nx + b.vz * nz);
    b.x = x + nx * limit;
    b.z = z + nz * limit;
    b.vx -= 1.32 * outward * nx;
    b.vz -= 1.32 * outward * nz;
  }
  rotate(b, b.wx, b.wy, b.wz, dt);
  if (b.y <= DROP_Y) {
    b.y = DROP_Y;
    b.pocketed = true;
    b.dropping = false;
    stop(b);
  }
}

// The normal points from the other body into A. Impulses are stored per
// unit mass. A K66 nose contacts above the equator, at about 63% of 2R.
const NOSE_HEIGHT = 0.0355 - R;
const NOSE_ARM = Math.sqrt(R * R - NOSE_HEIGHT * NOSE_HEIGHT);

function prepareContact(c) {
  const { a, b } = c;
  if (b) {
    const dx = a.x - b.x, dz = a.z - b.z;
    const distance = Math.hypot(dx, dz);
    c.nx = dx / distance;
    c.nz = dz / distance;
    const correction = 0.5 * (Math.max(0, DIAMETER - distance) + GAP);
    a.x += correction * c.nx;
    a.z += correction * c.nz;
    b.x -= correction * c.nx;
    b.z -= correction * c.nz;
    b.moving = true;
  } else {
    a.x += GAP * c.nx;
    a.z += GAP * c.nz;
  }
  a.moving = true;
  c.speed = Math.max(0, ((b?.vx ?? 0) - a.vx) * c.nx + ((b?.vz ?? 0) - a.vz) * c.nz);
  const restitution = b ? 0.94 : c.jaw ? 0.70 : clamp(0.84 - 0.015 * c.speed, 0.75, 0.85);
  c.target = restitution * c.speed;
  if (b) {
    // A gripping phenolic contact returns some of its elastic shear.
    // Sliding contacts are still limited by the total friction impulse.
    const tx = -c.nz, tz = c.nx;
    c.targetT = -TANGENTIAL_RESTITUTION *
      ((a.vx - b.vx) * tx + (a.vz - b.vz) * tz + R * (a.wy + b.wy));
    c.targetY = TANGENTIAL_RESTITUTION * R * ((a.wx + b.wx) * tx + (a.wz + b.wz) * tz);
  }
  c.normal = c.tangent = c.vertical = 0;
}

// Project accumulated impulses onto the Coulomb cone. Iterating only for
// simultaneous contacts lets a symmetric rack split a hit across both balls.
function impulse(c) {
  const { a, b, nx, nz } = c;
  const tx = -nz, tz = nx;
  const vx = a.vx - (b?.vx ?? 0), vz = a.vz - (b?.vz ?? 0);
  const vn = vx * nx + vz * nz, vt = vx * tx + vz * tz;
  const normal = Math.max(0, c.normal + (c.target - vn) / (b ? 2 : 1));
  let tangent, vertical = 0;
  if (b) {
    // Each sphere contributes 1 + mR²/I to horizontal surface compliance.
    // The bed constrains vertical translation, leaving the two spin terms.
    const slipT = vt + R * (a.wy + b.wy);
    const slipY = -R * ((a.wx + b.wx) * tx + (a.wz + b.wz) * tz);
    tangent = c.tangent + (c.targetT - slipT) / 7;
    vertical = c.vertical + (c.targetY - slipY) / 5;
    const length = Math.hypot(tangent, vertical);
    const limit = BALL_FRICTION * normal;
    if (length > limit) {
      tangent *= limit / length;
      vertical *= limit / length;
    }
  } else {
    const slip = vt + NOSE_ARM * a.wy + NOSE_HEIGHT * (a.wx * nx + a.wz * nz);
    const limit = CUSHION_FRICTION * normal;
    tangent = clamp(c.tangent - slip / 3.5, -limit, limit);
  }
  const dn = normal - c.normal, dt = tangent - c.tangent, dy = vertical - c.vertical;
  c.normal = normal;
  c.tangent = tangent;
  c.vertical = vertical;
  const ix = dn * nx + dt * tx, iz = dn * nz + dt * tz;
  a.vx += ix;
  a.vz += iz;
  if (b) {
    b.vx -= ix;
    b.vz -= iz;
    for (const ball of [a, b]) {
      ball.wy += SPIN_PER_SPEED * dt;
      ball.wx -= SPIN_PER_SPEED * dy * tx;
      ball.wz -= SPIN_PER_SPEED * dy * tz;
    }
  } else {
    const torque = dt * MASS / INERTIA;
    a.wy += torque * NOSE_ARM;
    a.wx += torque * NOSE_HEIGHT * nx;
    a.wz += torque * NOSE_HEIGHT * nz;
  }
  return Math.abs(dn) + Math.abs(dt) + Math.abs(dy);
}

function findContacts(balls, span, contacts) {
  contacts.length = 0;
  const horizon = span;
  function add(c) {
    if (c.t > span + TIME_EPS) return;
    if (c.t < span - TIME_EPS) contacts.length = 0;
    span = Math.min(span, c.t);
    contacts.push(c);
  }
  for (const a of balls) {
    if (a.pocketed || a.dropping) continue;
    if (a.moving) {
      const hit = traceTable(a, horizon);
      if (hit) add({ ...hit, a });
    }
    for (let j = a.id + 1; j < balls.length; j++) {
      const b = balls[j];
      if ((!a.moving && !b.moving) || b.pocketed || b.dropping) continue;
      const t = circleTime(a.x - b.x, a.z - b.z, a.vx - b.vx, a.vz - b.vz,
                           a.ax - b.ax, a.az - b.az, DIAMETER, horizon);
      if (t !== Infinity) add({ a, b, t });
    }
  }
  return span;
}

function newShot() {
  return { firstContactBallId: null, pocketedIds: [], cushionHit: false, cueScratched: false };
}

function state(b) {
  const { id, x, y, z, qx, qy, qz, qw, pocketed, dropping } = b;
  return { id, x, y, z, qx, qy, qz, qw, pocketed, dropping,
    speed: Math.hypot(b.vx, b.vy, b.vz) };
}

export async function createPhysicsWorld() {
  const balls = Array.from({ length: 16 }, (_, id) => ({ id }));
  const contacts = [];
  let accumulator, shot, nextBreak, breaking;

  function place(b, x, z) {
    stop(b);
    Object.assign(b, { x, y: R, z, qx: 0, qy: 0, qz: 0, qw: 1,
      pocketed: false, dropping: false, pocket: null });
  }

  function resetRack() {
    // Close the display spacing in the configured triangle. A tight rack
    // sends the compression wave into the interior as well as the edge rows.
    const [cue, ...rack] = getInitialRackPositions();
    const [apex, next] = rack;
    const scale = DIAMETER / Math.hypot(next.x - apex.x, next.z - apex.z);
    place(balls[0], cue.x, cue.z);
    for (const { id, x, z } of rack) {
      place(balls[id], apex.x + (x - apex.x) * scale, apex.z + (z - apex.z) * scale);
    }
    accumulator = 0;
    shot = newShot();
    nextBreak = true;
    breaking = false;
  }

  const isMoving = () => balls.some(b => b.moving || b.dropping);
  function canPlaceCueBall(x, z, kitchenOnly = false) {
    if (!Number.isFinite(x) || !Number.isFinite(z) || Math.abs(x) > HALF_W - R ||
        Math.abs(z) > HALF_H - R || (kitchenOnly && x > HEAD_STRING_X)) return false;
    if (POCKETS.some(p => Math.hypot(p.x - x, p.z - z) <= p.captureR)) return false;
    return !balls.some(b => b.id && !b.pocketed && !b.dropping &&
      Math.hypot(b.x - x, b.z - z) < DIAMETER);
  }

  function placeCueBall(x, z) {
    if (isMoving() || !canPlaceCueBall(x, z)) return false;
    place(balls[0], x, z);
    return true;
  }

  function shootCueBall(angleRad, power01, spinX = 0, spinY = 0) {
    const cue = balls[0];
    if (isMoving() || cue.pocketed || !Number.isFinite(angleRad)) return { speed: 0 };
    const power = (clamp(power01 || 0, 0.05, 1) - 0.05) / 0.95;
    const speed = SHOT_SPEED_MIN + (BREAK_SPEED - SHOT_SPEED_MIN) * power * (0.85 + 0.15 * power);
    shot = newShot();
    breaking = nextBreak;
    nextBreak = false;
    cue.vx = Math.cos(angleRad) * speed;
    cue.vz = Math.sin(angleRad) * speed;
    const roll = clamp(spinY || 0, -1, 1) * (spinY < 0 ? 2.4 : 2.2) / R;
    cue.wx = cue.vz * roll;
    cue.wz = -cue.vx * roll;
    cue.wy = -clamp(spinX || 0, -1, 1) * 2.2 * speed / R;
    cue.moving = true;
    return { speed };
  }

  function capture(b, pocket, onEvent) {
    b.dropping = true;
    b.moving = false;
    b.pocket = pocket;
    b.lip = Math.max(0, Math.hypot(b.x - pocket.x, b.z - pocket.z) - WELL_R);
    shot.pocketedIds.push(b.id);
    if (b.id === 0) shot.cueScratched = true;
    const intensity = Math.min(1, 0.25 + Math.hypot(b.vx, b.vz) / 4);
    b.vx *= 0.55;
    b.vz *= 0.55;
    onEvent?.({ type: 'pocket', intensity, ballA: b.id, ballB: null,
      pocketId: pocket.id, x: b.x, z: b.z });
  }

  function resolve(onEvent) {
    for (const c of contacts) {
      if (c.pocket) capture(c.a, c.pocket, onEvent);
    }
    const impacts = contacts.filter(c => !c.a.dropping && !c.b?.dropping);
    for (const c of impacts) {
      prepareContact(c);
      if (c.b && c.a.id === 0) shot.firstContactBallId ??= c.b.id;
    }
    for (let pass = 0; pass < 20; pass++) {
      let change = 0;
      for (const c of impacts) change = Math.max(change, impulse(c));
      if (impacts.length <= 1 || change < 1e-10) break;
    }
    for (const { a, b, nx, nz, speed } of impacts) {
      if (!b && (breaking || shot.firstContactBallId !== null)) shot.cushionHit = true;
      onEvent?.({ type: b ? 'ball' : 'cushion', intensity: 1 - Math.exp(-speed / 2),
        ballA: a.id, ballB: b?.id ?? null, pocketId: null, x: a.x - R * nx, z: a.z - R * nz });
    }
  }

  function tick(onEvent) {
    let remaining = DT;
    while (remaining > TIME_EPS) {
      // No acceleration changes until the earliest impact or cloth transition.
      let span = remaining;
      for (const b of balls) {
        if (!b.moving) continue;
        b.phaseEnd = clothPhase(b);
        span = Math.min(span, b.phaseEnd);
      }
      const dt = findContacts(balls, span, contacts);
      for (const b of balls) {
        if (b.dropping) advanceDrop(b, dt);
        else if (b.moving) advanceCloth(b, dt);
      }
      if (contacts.length) resolve(onEvent);
      remaining -= dt;
    }
    // Finish transmitting impulses through touching balls before sleeping.
    for (const b of balls) {
      if (b.moving && Math.hypot(b.vx, b.vz) < 0.008 && Math.hypot(b.wx, b.wy, b.wz) < 0.12) stop(b);
    }
  }

  function step(dt, onEvent) {
    if (!Number.isFinite(dt) || dt <= 0 || !isMoving()) return;
    accumulator += dt;
    while (accumulator + TIME_EPS >= DT) {
      accumulator -= DT;
      tick(onEvent);
      if (!isMoving()) { accumulator = 0; break; }
    }
  }

  resetRack();
  return {
    resetRack, shootCueBall, step, isMoving, canPlaceCueBall, placeCueBall,
    getBallStates: () => balls.map(state),
    getBall: id => balls[id] ? state(balls[id]) : null,
    getShotTelemetry: () => ({ ...shot, pocketedIds: [...shot.pocketedIds] }),
    raycastAim: angleRad => aim(balls, angleRad),
  };
}
