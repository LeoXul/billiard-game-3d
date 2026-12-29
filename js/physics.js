import {
  BOTTLE_DEFAULT_HEIGHT, BOTTLE_DEFAULT_RADIUS, CUE_MAP, ELEVATION_LIMITS, isValidBallList, speedFromPower,
  SNOOKER_BALL_INFO, SNOOKER_COLOR_IDS, isInsideSnookerD, getInitialRackPositions, getVariantSpec,
} from './config.js';

const DT = 1 / 480;
const G = 9.81;
const SLATE_RESTITUTION = 0.36;
const SPIN_DAMPING = 0.55;   // s⁻¹ at high angular speed
const BALL_FRICTION = 0.05;
const TANGENTIAL_RESTITUTION = 0.35;
const CUSHION_FRICTION = 0.16;
const GAP = 1e-8;       // Separation after impact, in metres
const TIME_EPS = 1e-11;
const clamp = (v, low, high) => Math.max(low, Math.min(high, v));

const WELL_R = 0.036;
const DROP_Y = -0.085;
// All geometry and radius-dependent coefficients belong to one table.
function buildTable(spec) {
  const { ballRadius: R, ballMass: MASS, halfW: HALF_W, halfH: HALF_H, knuckleR: KNUCKLE_R,
    cornerMouth: CORNER_MOUTH, sideMouthHalf: SIDE_MOUTH_HALF } = spec;
  const inertia = 2 * MASS * R * R / 5;
  const noseHeight = R * 0.26;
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
      const side = facing(sx * SIDE_MOUTH_HALF, z, sx * (SIDE_MOUTH_HALF - 0.012), z + sz * 0.058, 0, -sz);
      const corner = facing(x - sx * CORNER_MOUTH, z, x - sx * 0.022, z + sz * 0.056, 0, -sz);
      segment(side, corner, 0, -sz, false);
      ends.push(facing(x, z - sz * CORNER_MOUTH, x + sx * 0.056, z - sz * 0.022, -sx, 0));
    }
    segment(ends[0], ends[1], -sx, 0, false);
  }

  return { ...spec, segments, knuckles, inertia, noseHeight,
    noseArm: Math.sqrt(R * R - noseHeight * noseHeight), spinPerSpeed: MASS * R / inertia,
    spinDecay: spec.muSpin * G / R };
}

const position = (x, v, a, t) => x + (v + 0.5 * a * t) * t;
const airborne = b => b.y > b.radius || b.vy > 0;

function elevationDegrees(value) {
  const { min, max, defaultDeg } = ELEVATION_LIMITS;
  return Number.isFinite(value) ? clamp(value, min, max) : defaultDeg;
}

// Both the live stroke and the guide start from the same post-slate impulse.
function launch(cue, angle, speed, spinX, spinY, elevationDeg, power01, spinScale) {
  const pitch = elevationDeg * Math.PI / 180;
  const cos = Math.cos(pitch), sin = Math.sin(pitch);
  const dx = Math.cos(angle), dz = Math.sin(angle);
  const isJump = elevationDeg >= ELEVATION_LIMITS.jumpThresholdDeg && spinY <= 0.35 &&
    (speed >= 2.6 || power01 >= 0.42);
  const isMasse = elevationDeg > ELEVATION_LIMITS.masseThresholdDeg && Math.abs(spinX) > 0.05;
  cue.vx = dx * speed * cos;
  cue.vz = dz * speed * cos;
  cue.vy = isJump ? speed * sin * SLATE_RESTITUTION : 0;

  // Tilting the side-spin axis towards the line of aim creates transverse
  // slip at the contact patch. Cloth friction then bends the path.
  const scale = Number.isFinite(spinScale) ? Math.max(0, spinScale) : 1;
  const roll = spinY * scale * (spinY < 0 ? 2.4 : 2.2) / cue.radius;
  const side = -spinX * scale * 2.2 * speed / cue.radius;
  const tilt = isMasse ? side * sin : 0;
  cue.wx = cue.vz * roll + dx * tilt;
  cue.wz = -cue.vx * roll + dz * tilt;
  cue.wy = isMasse ? side * cos : side;
  return { elevationDeg, isJump, isMasse };
}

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

// Only the cue ball can launch, and it is always first in a collision pair.
// Test height at the projected contact, not at the start of the time step.
function ballTime(a, b, span) {
  const x = a.x - b.x, z = a.z - b.z, vx = a.vx - b.vx, vz = a.vz - b.vz;
  const ax = a.ax - b.ax, az = a.az - b.az, diameter = 2 * a.radius;
  const t = circleTime(x, z, vx, vz, ax, az, diameter, span);
  if (t === Infinity || !airborne(a)) return t;
  const height = position(a.y, a.vy, -G, t) - b.y;
  const clearance = 1.85 * a.radius;
  if (Math.abs(height) <= clearance) return t;
  // A short jump can come back below clearance while still approaching.
  const descent = t + planeTime(height - clearance, a.vy - G * t, -G);
  if (descent > span) return Infinity;
  const dx = position(x, vx, ax, descent), dz = position(z, vz, az, descent);
  return dx * (vx + ax * descent) + dz * (vz + az * descent) < 0 &&
    Math.hypot(dx, dz) <= diameter ? descent : Infinity;
}

// y is the centre height above the felt (R at rest). The playable clearance
// is 8.2 cm by default, independent of the full 23 cm decorative bottle.
function bottleTime(ball, obstacle, span) {
  const clearance = obstacle.clearHeight ?? 0.082;
  if (obstacle.knocked || clearance <= ball.radius) return Infinity;
  const x = ball.x - obstacle.x, z = ball.z - obstacle.z;
  const radius = ball.radius + obstacle.radius;
  const t = x * x + z * z < radius * radius ? 0 :
    circleTime(x, z, ball.vx, ball.vz, ball.ax, ball.az, radius, span);
  if (t === Infinity || !airborne(ball)) return t;
  const height = position(ball.y, ball.vy, -G, t);
  if (height < clearance) return t;
  // A jump that clears the near side may still land inside the cylinder.
  const descent = t + planeTime(height - clearance, ball.vy - G * t, -G);
  if (descent > span) return Infinity;
  return Math.hypot(x + ball.vx * descent, z + ball.vz * descent) < radius ? descent : Infinity;
}

// Used for live motion and for a unit-speed aim ray. All surfaces are
// expanded by the moving ball's radius, so the hit is the ghost's centre.
function traceTable(ball, span, table) {
  const { ballRadius: R, halfW: HALF_W, halfH: HALF_H, knuckleR: KNUCKLE_R,
    cornerMouth: CORNER_MOUTH, segments, knuckles, pockets } = table;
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
  for (const p of pockets) {
    let t = circleTime(x - p.dropX, z - p.dropZ, vx, vz, ax, az, 0.88 * p.captureR, span);
    // A centre that clears the lip at a shallow angle can miss the inner circle.
    const sx = Math.sign(p.x), sz = Math.sign(p.z);
    const tz = planeTime(HALF_H + 0.005 - sz * z, -sz * vz, -sz * az);
    if (tz <= span && Math.abs(position(x, vx, ax, tz) - p.x) <= (p.isSide ? table.sideMouthHalf : CORNER_MOUTH)) t = Math.min(t, tz);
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

// The controls supply the guide angle (including any squirt compensation).
// Cast one continuous arc per hop or slide, then a straight ray for roll.
function aim(balls, angle, table, maxLength = Infinity, options = {}) {
  const cue = balls[0];
  if (cue.pocketed || cue.dropping || !Number.isFinite(angle)) return null;
  if (maxLength && typeof maxLength === 'object') {
    options = maxLength;
    maxLength = options.maxLength ?? Infinity;
  }
  maxLength = Math.max(0, maxLength);
  const { x, z } = cue;
  const ray = { ...cue, travelDist: 0 };
  const { power01, maxSpeed, spinScale, spinX = 0, spinY = 0 } = options;
  const speed = options.speed > 0 ? options.speed : speedFromPower(power01 ?? 0.5, maxSpeed);
  const stroke = launch(ray, angle, speed, clamp(spinX, -1, 1), clamp(spinY, -1, 1),
    elevationDegrees(options.elevationDeg), power01, spinScale);
  const curvePoints = stroke.isMasse ? [{ x, z }] : undefined;
  let dx = Math.cos(angle), dz = Math.sin(angle), contactX = x, contactZ = z;
  let distance = 0, hit = null, hitType = 'none';
  for (;;) {
    const flight = airborne(ray);
    if (flight || stroke.isMasse) ray.phaseEnd = motionPhase(ray, table);
    const sliding = !flight && stroke.isMasse && ray.sliding;
    const straight = !flight && !sliding;
    if (straight) {
      ray.vx = dx;
      ray.vz = dz;
      ray.ax = ray.az = 0;
    }
    const span = straight ? Math.min(maxLength - distance, 2 * (table.halfW + table.halfH)) : ray.phaseEnd;
    const rail = traceTable(ray, span, table);
    let end = rail?.t ?? span;
    for (const b of balls) {
      if (!b.id || b.pocketed || b.dropping) continue;
      const t = ballTime(ray, b, end);
      if (t !== Infinity) { end = t; hit = b; }
    }
    hitType = hit ? 'ball' : rail ? 'cushion' : 'none';
    for (const obstacle of table.obstacles) {
      const t = bottleTime(ray, obstacle, end);
      if (t !== Infinity) { end = t; hit = null; hitType = 'bottle'; }
    }

    // Samples are only for rendering and clipping. Collision times above
    // use the same continuous trajectories as the live shot.
    const count = sliding ? 32 : 1;
    for (let i = 1; i <= count; i++) {
      const t = end * i / count;
      const px = position(ray.x, ray.vx, ray.ax, t), pz = position(ray.z, ray.vz, ray.az, t);
      const length = straight ? end : Math.hypot(px - contactX, pz - contactZ);
      if (length > maxLength - distance) {
        const fraction = (maxLength - distance) / length;
        end *= (i - 1 + fraction) / count;
        contactX += (px - contactX) * fraction;
        contactZ += (pz - contactZ) * fraction;
        distance = maxLength;
        hit = null;
        hitType = 'none';
        curvePoints?.push({ x: contactX, z: contactZ });
        break;
      }
      contactX = px;
      contactZ = pz;
      distance += length;
      curvePoints?.push({ x: px, z: pz });
    }
    if (sliding) {
      const vx = ray.vx + ray.ax * end, vz = ray.vz + ray.az * end;
      const magnitude = Math.hypot(vx, vz);
      dx = vx / magnitude;
      dz = vz / magnitude;
    }
    if (straight || hitType !== 'none' || distance >= maxLength) break;
    advanceMotion(ray, end, table);
  }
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
    ...stroke, curvePoints, hitType, cueX: x, cueZ: z, contactX, contactZ,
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

function motionPhase(b, table) {
  if (!airborne(b)) return clothPhase(b, table);
  b.ax = b.az = 0;
  // Split the step exactly at impact, even on the last short hop.
  return planeTime(b.y - b.radius, b.vy, -G);
}

function advanceMotion(b, dt, table) {
  if (!airborne(b)) return advanceCloth(b, dt, table);
  b.x += b.vx * dt;
  b.z += b.vz * dt;
  b.travelDist += Math.hypot(b.vx, b.vz) * dt;
  b.y = position(b.y, b.vy, -G, dt);
  b.vy -= G * dt;
  rotate(b, b.wx, b.wy, b.wz, dt);
  if (dt >= b.phaseEnd || (b.y <= b.radius && b.vy < 0)) {
    b.y = b.radius;
    b.vy = Math.abs(b.vy) > 0.35 ? -b.vy * SLATE_RESTITUTION : 0;
  }
}

// v + omega cross (0,-R,0). Slip changes by 7/2 times the change
// in linear velocity, so both the acceleration and its end time are known.
function clothPhase(b, table) {
  const R = b.radius;
  const sx = b.vx + R * b.wz, sz = b.vz - R * b.wx;
  const slip = Math.hypot(sx, sz);
  b.sliding = slip > 1e-4;
  if (b.sliding) {
    const SLIDE = G * (table.muSlide - table.napBias * sx / slip);
    b.ax = -SLIDE * sx / slip;
    b.az = -SLIDE * sz / slip;
    return slip / (3.5 * SLIDE);
  }
  b.wx = b.vz / R;
  b.wz = -b.vx / R;
  const speed = Math.hypot(b.vx, b.vz);
  // Down the nap (+X) the ball runs farther. Projecting on the direction
  // of travel leaves cross-table shots symmetric and never accelerates a ball.
  const ROLL = G * (table.muRoll - (speed ? table.napBias * b.vx / speed : 0));
  b.ax = speed ? -ROLL * b.vx / speed : 0;
  b.az = speed ? -ROLL * b.vz / speed : 0;
  return speed ? speed / ROLL : Infinity;
}

function advanceCloth(b, dt, table) {
  const { ballRadius: R, spinDecay: SPIN_DECAY, spinPerSpeed: SPIN_PER_SPEED } = table;
  const x = b.x, z = b.z;
  b.x = position(b.x, b.vx, b.ax, dt);
  b.z = position(b.z, b.vz, b.az, dt);
  b.travelDist += Math.hypot(b.x - x, b.z - z);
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
  const R = b.radius;
  b.y = position(b.y, b.vy, -G, dt);
  b.vy -= G * dt;
  const { dropX: x, dropZ: z } = b.pocket;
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
function prepareContact(c, table) {
  const { a, b } = c;
  const R = a.radius;
  if (b) {
    const dx = a.x - b.x, dz = a.z - b.z;
    const distance = Math.hypot(dx, dz);
    c.nx = dx / distance;
    c.nz = dz / distance;
    // Projected circles can overlap while the cue ball is still in the air.
    const overlap = airborne(a) ? 0 : Math.max(0, 2 * R - distance);
    const correction = 0.5 * (overlap + GAP);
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
  // Interpolate to the fast-rail COR at 5 m/s of normal impact speed.
  const railCor = table.cushionCOR ??
    (table.cushionCorBase + (table.cushionCorFast - table.cushionCorBase) * Math.min(1, c.speed / 5));
  const restitution = b ? 0.94 : c.jaw ? railCor * 0.88 : railCor;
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
function impulse(c, table) {
  const { ballRadius: R, noseHeight: NOSE_HEIGHT, noseArm: NOSE_ARM,
    inertia: INERTIA, spinPerSpeed: SPIN_PER_SPEED } = table;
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
    const torque = dt * table.ballMass / INERTIA;
    a.wy += torque * NOSE_ARM;
    a.wx += torque * NOSE_HEIGHT * nx;
    a.wz += torque * NOSE_HEIGHT * nz;
  }
  return Math.abs(dn) + Math.abs(dt) + Math.abs(dy);
}

function findContacts(balls, span, contacts, table) {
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
      const hit = traceTable(a, horizon, table);
      if (hit) add({ ...hit, a });
      for (const obstacle of table.obstacles) {
        const t = bottleTime(a, obstacle, horizon);
        if (t !== Infinity) add({ a, obstacle, t });
      }
    }
    for (let j = a.id + 1; j < balls.length; j++) {
      const b = balls[j];
      if ((!a.moving && !b.moving) || b.pocketed || b.dropping) continue;
      const t = ballTime(a, b, horizon);
      if (t !== Infinity) add({ a, b, t });
    }
  }
  return span;
}

function newShot(balls) {
  for (const b of balls) {
    b.travelDist = 0;
    b.bankHit = b.comboHit = false;
    b.cutAngleDeg = null;
  }
  return { firstContactBallId: null, pocketedIds: [], cushionHit: false, cueScratched: false,
    firstContactDistance: 0, cueStartX: balls[0].x, cueStartZ: balls[0].z,
    cushionHitsBeforePot: 0, pocketedDetails: [], miscue: false };
}

function state(b) {
  const { id, x, y, z, vx, vy, vz, qx, qy, qz, qw, pocketed, dropping, radius } = b;
  return { id, x, y, z, vx, vy, vz, qx, qy, qz, qw, pocketed, dropping, radius,
    speed: Math.hypot(vx, vy, vz) };
}

export async function createPhysicsWorld(initialVariant = '8ball') {
  let table, balls, R;
  const contacts = [];
  let accumulator, shot, nextBreak, breaking;

  function setObstacles(list = []) {
    table.obstacles = list.map(o => ({
      type: 'bottle', knocked: false, hitSpeed: 0, fallAngle: 0, fallDirX: 0, fallDirZ: 1,
      ...o, radius: o.radius ?? BOTTLE_DEFAULT_RADIUS, height: o.height ?? BOTTLE_DEFAULT_HEIGHT,
    }));
  }

  function getObstacles() {
    return table.obstacles.map(o => ({ ...o }));
  }

  function setShotModifiers(mods = null) {
    table.cushionCOR = Number.isFinite(mods?.cushionCOR) ? clamp(mods.cushionCOR, 0, 1) : null;
  }

  function place(b, x, z) {
    stop(b);
    Object.assign(b, { x, y: R, z, qx: 0, qy: 0, qz: 0, qw: 1,
      pocketed: false, dropping: false, pocket: null });
  }

  function setLayout(variant, layout, isBreak) {
    if (variant !== table?.variant) {
      table = buildTable(getVariantSpec(variant));
      R = table.ballRadius;
      balls = Array.from({ length: table.ballCount }, (_, id) => ({ id, radius: R }));
    }
    // Keep dense IDs for collision pairs and rendering. Omitted challenge
    // balls stay off the bed, including after a mid-shot layout change.
    const byId = new Map(layout.map(b => [b.id, b]));
    for (const b of balls) {
      const entry = byId.get(b.id);
      place(b, entry?.x ?? 0, entry?.z ?? 0);
      if (!entry || entry.pocketed) {
        b.pocketed = true;
        b.y = DROP_Y;
      }
    }
    accumulator = 0;
    contacts.length = 0;
    setObstacles();
    setShotModifiers();
    shot = newShot(balls);
    nextBreak = isBreak;
    breaking = false;
  }

  function resetRack(variant = table?.variant ?? initialVariant, seed = null) {
    setLayout(variant, getInitialRackPositions(variant, seed), true);
  }

  function loadCustomState(variant, ballList) {
    if (!isValidBallList(variant, ballList)) return false;
    setLayout(variant, ballList, false);
    return true;
  }

  function exportState() {
    return { variant: table.variant, ...(table.obstacles.length ? { obstacles: getObstacles() } : {}),
      balls: balls.map(({ id, x, z, pocketed, dropping }) =>
        ({ id, x, z, pocketed: pocketed || dropping })) };
  }

  function getRollingSpeedSum() {
    let speedSum = 0, alongNap = 0;
    for (const b of balls) {
      if (!b.moving || b.dropping || airborne(b)) continue;
      speedSum += Math.hypot(b.vx, b.vz);
      alongNap += b.vx;
    }
    return { speedSum, napDir: table.napBias && speedSum ? alongNap / speedSum : 0 };
  }

  const isMoving = () => balls.some(b => b.moving || b.dropping);

  function freePosition(x, z, id) {
    if (!Number.isFinite(x) || !Number.isFinite(z) || Math.abs(x) > table.halfW - R ||
        Math.abs(z) > table.halfH - R) return false;
    if (table.pockets.some(p => Math.hypot(p.x - x, p.z - z) <= p.captureR)) return false;
    if (table.obstacles.some(o => !o.knocked && Math.hypot(o.x - x, o.z - z) <= R + o.radius)) return false;
    return !balls.some(b => b.id !== id && !b.pocketed && !b.dropping &&
      Math.hypot(b.x - x, b.z - z) <= 2 * R);
  }

  function canPlaceCueBall(x, z, kitchenOnly = false, dZoneOnly = false) {
    return (!kitchenOnly || x <= table.headStringX) && (!dZoneOnly || isInsideSnookerD(x, z)) &&
      freePosition(x, z, 0);
  }

  function placeCueBall(x, z, kitchenOnly = false, dZoneOnly = false) {
    if (isMoving() || !canPlaceCueBall(x, z, kitchenOnly, dZoneOnly)) return false;
    place(balls[0], x, z);
    return true;
  }

  function respotBall(id, preferredSpot = SNOOKER_BALL_INFO[id]?.spot) {
    if (table.variant !== 'snooker' || !SNOOKER_COLOR_IDS.includes(id) || isMoving()) return null;
    const own = preferredSpot ?? SNOOKER_BALL_INFO[id].spot;
    function spot(x, z) {
      place(balls[id], x, z);
      return { x, z };
    }
    if (freePosition(own.x, own.z, id)) return spot(own.x, own.z);
    for (let i = SNOOKER_COLOR_IDS.length - 1; i >= 0; i--) {
      const { x, z } = SNOOKER_BALL_INFO[SNOOKER_COLOR_IDS[i]].spot;
      if (freePosition(x, z, id)) return spot(x, z);
    }

    // Each ball blocks an interval along the spotting line. Jump to the
    // first free endpoint, leaving a microscopic gap to avoid touching.
    const intervals = [];
    for (const b of balls) {
      if (b.id === id || b.pocketed || Math.abs(b.z - own.z) > 2 * R) continue;
      const half = Math.sqrt((2 * R) ** 2 - (b.z - own.z) ** 2) + GAP;
      intervals.push([b.x - half, b.x + half]);
    }
    intervals.sort((a, b) => a[0] - b[0]);
    let x = own.x;
    for (const [lo, hi] of intervals) {
      if (lo <= x && x <= hi) x = hi;
    }
    if (freePosition(x, own.z, id)) return spot(x, own.z);
    // Pink or black can be completely blocked up to the top cushion.
    x = own.x;
    for (const [lo, hi] of intervals.reverse()) {
      if (lo <= x && x <= hi) x = lo;
    }
    return freePosition(x, own.z, id) ? spot(x, own.z) : null;
  }

  function shootCueBall(angleRad, speed, spinX = 0, spinY = 0, options = {}) {
    const cue = balls[0];
    const { chalkLevel = 1, cueId = 'maple', squirt = CUE_MAP[cueId]?.squirt ?? 0.02, forceMiscue = false } = options;
    const elevationDeg = elevationDegrees(options.elevationDeg);
    if (isMoving() || cue.pocketed || speed <= 0 || ![angleRad, speed, spinX, spinY, squirt].every(Number.isFinite)) {
      return { ok: false, miscue: false, effectiveAngle: Number.isFinite(angleRad) ? angleRad : 0, speed: 0,
        elevationDeg, isJump: false, isMasse: false };
    }
    // The existing controls supply normalized power together with a cue's
    // maxSpeed. Direct simulation calls supply metres per second.
    const normalized = Number.isFinite(options.maxSpeed) && speed <= 1;
    const power01 = normalized ? speed : options.power01;
    if (normalized) speed = speedFromPower(speed, options.maxSpeed);
    spinX = clamp(spinX, -1, 1);
    spinY = clamp(spinY, -1, 1);
    let effectiveAngle = angleRad - spinX * squirt * Math.min(1, speed / 4.5);
    const baseRisk = Math.hypot(spinX, spinY) > 0.26 || speed > 3.1 ? Math.max(0, 1 - 4 * chalkLevel) : 0;
    const pitchRisk = 0.12 * elevationDeg / ELEVATION_LIMITS.max * clamp((0.35 - chalkLevel) / 0.1, 0, 1);
    const risk = baseRisk + pitchRisk;
    const miscue = Boolean(forceMiscue) || (risk > 0 && Math.random() < risk);
    if (miscue) {
      speed *= 0.28 + Math.random() * 0.17;
      effectiveAngle += (Math.random() < 0.5 ? -1 : 1) * (0.14 + Math.random() * 0.14);
      spinX = Math.random() - 0.5;
      spinY = Math.random() - 0.5;
    }
    shot = newShot(balls);
    shot.miscue = miscue;
    breaking = nextBreak;
    nextBreak = false;
    const stroke = launch(cue, effectiveAngle, speed, spinX, spinY, elevationDeg,
      miscue ? 0 : power01, options.spinScale);
    cue.moving = true;
    return { ok: true, miscue, effectiveAngle, speed: elevationDeg ? Math.hypot(cue.vx, cue.vy, cue.vz) : speed,
      ...stroke };
  }

  function capture(b, pocket, onEvent) {
    b.dropping = true;
    b.moving = false;
    b.pocket = pocket;
    b.lip = Math.max(0, Math.hypot(b.x - pocket.dropX, b.z - pocket.dropZ) - WELL_R);
    shot.pocketedIds.push(b.id);
    shot.pocketedDetails.push({ ballId: b.id, pocketId: pocket.id, cutAngleDeg: b.cutAngleDeg ?? 0,
      travelDist: b.travelDist, bankHit: b.bankHit, comboHit: b.comboHit });
    if (b.id === 0) shot.cueScratched = true;
    const intensity = Math.min(1, 0.25 + Math.hypot(b.vx, b.vz) / 4);
    b.vx *= 0.55;
    b.vz *= 0.55;
    onEvent?.({ type: 'pocket', intensity, ballA: b.id, ballB: null,
      pocketId: pocket.id, x: b.x, z: b.z });
  }

  function knockBottle(ball, obstacle, onEvent) {
    if (obstacle.knocked) return;
    let dx = obstacle.x - ball.x, dz = obstacle.z - ball.z;
    // Descending onto the far half of a bottle tips it in the direction of travel.
    if (dx * ball.vx + dz * ball.vz <= 0) { dx = ball.vx; dz = ball.vz; }
    const dist = Math.hypot(dx, dz), speed = Math.hypot(ball.vx, ball.vz);
    const nx = dist ? dx / dist : 0, nz = dist ? dz / dist : 1;
    obstacle.knocked = true;
    obstacle.hitSpeed = speed;
    obstacle.fallDirX = nx;
    obstacle.fallDirZ = nz;
    // The bottle gives way. Preserve tangential velocity on glancing hits
    // and transfer 35% of the incoming normal component to the bottle.
    const impulse = 0.35 * Math.max(0, ball.vx * nx + ball.vz * nz);
    ball.vx -= impulse * nx;
    ball.vz -= impulse * nz;
    onEvent?.({ type: 'bottle_hit', obstacleId: obstacle.id, ballId: ball.id, speed,
      x: obstacle.x, z: obstacle.z });
  }

  function resolve(onEvent) {
    for (const c of contacts) {
      if (c.pocket) capture(c.a, c.pocket, onEvent);
      else if (c.obstacle) knockBottle(c.a, c.obstacle, onEvent);
    }
    const impacts = contacts.filter(c => !c.obstacle && !c.a.dropping && !c.b?.dropping);
    for (const c of impacts) {
      prepareContact(c, table);
      const { a, b, nx, nz } = c;
      if (!b) {
        if (!c.jaw) a.bankHit = true;
        if (!shot.pocketedIds.length) shot.cushionHitsBeforePot++;
        continue;
      }
      if (a.id === 0 && shot.firstContactBallId === null) {
        shot.firstContactBallId = b.id;
        shot.firstContactDistance = a.travelDist;
      }
      // Record how the object was set in motion, before impulses change
      // the incident velocity. Ball array order need not match shot order.
      const fromA = -(a.vx * nx + a.vz * nz) >= b.vx * nx + b.vz * nz;
      const striker = fromA ? a : b, object = fromA ? b : a;
      if (object.id && object.cutAngleDeg === null) {
        const speed = Math.hypot(striker.vx, striker.vz);
        const normal = (fromA ? -1 : 1) * (striker.vx * nx + striker.vz * nz);
        object.cutAngleDeg = speed ? Math.acos(clamp(normal / speed, 0, 1)) * 180 / Math.PI : 0;
        object.comboHit = striker.id !== 0;
      }
    }
    for (let pass = 0; pass < 20; pass++) {
      let change = 0;
      for (const c of impacts) change = Math.max(change, impulse(c, table));
      if (impacts.length <= 1 || change < 1e-10) break;
    }
    for (const { a, b, nx, nz, speed, jaw } of impacts) {
      if (!b && (breaking || shot.firstContactBallId !== null)) shot.cushionHit = true;
      onEvent?.({ type: b ? 'ball' : 'cushion', speed, id: a.id, jaw: Boolean(jaw), intensity: 1 - Math.exp(-speed / 2),
        ballA: a.id, ballB: b?.id ?? null, pocketId: null, x: a.x - R * nx, z: a.z - R * nz });
    }
  }

  function tick(onEvent) {
    let remaining = DT;
    while (remaining > TIME_EPS) {
      // Acceleration is constant up to the next impact, landing or cloth transition.
      let span = remaining;
      for (const b of balls) {
        if (!b.moving) continue;
        b.phaseEnd = motionPhase(b, table);
        span = Math.min(span, b.phaseEnd);
      }
      const dt = findContacts(balls, span, contacts, table);
      for (const b of balls) {
        if (b.dropping) advanceDrop(b, dt);
        else if (b.moving) advanceMotion(b, dt, table);
      }
      if (contacts.length) resolve(onEvent);
      remaining -= dt;
    }
    // Finish transmitting impulses through touching balls before sleeping.
    for (const b of balls) {
      if (b.moving && !airborne(b) && Math.hypot(b.vx, b.vz) < 0.008 && Math.hypot(b.wx, b.wy, b.wz) < 0.12) stop(b);
    }
  }

  function step(dt, onEvent) {
    if (!Number.isFinite(dt) || dt <= 0 || !isMoving()) return;
    accumulator += dt;
    while (accumulator + TIME_EPS >= DT) {
      accumulator -= DT;
      tick(onEvent);
      if (!isMoving()) { accumulator = 0; setShotModifiers(); break; }
    }
  }

  resetRack();
  return {
    resetRack, setVariant: resetRack, getVariant: () => table.variant, getBallRadius: () => R,
    shootCueBall, step, isMoving, canPlaceCueBall, placeCueBall, respotBall,
    setObstacles, getObstacles, setShotModifiers,
    loadCustomState, exportState, getTableSpec: () => getVariantSpec(table.variant), getRollingSpeedSum,
    getBallStates: () => balls.map(state),
    getBall: id => Number.isInteger(id) && balls[id] ? state(balls[id]) : null,
    getShotTelemetry: () => ({ ...shot, pocketedIds: [...shot.pocketedIds],
      pocketedDetails: shot.pocketedDetails.map(p => ({ ...p })) }),
    raycastAim: (angleRad, maxLength, options) => aim(balls, angleRad, table, maxLength, options),
  };
}
