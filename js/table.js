// Photorealistic 3D Billiard Table (Dynamic WPA 9ft 8-Ball & WPBSA 12ft Snooker Rebuild),
// Aramith Phenolic Balls, Simonis 860 Worsted vs Strachan 6811 Directional Nap Baize,
// Physical Blue Chalk Cubes & Dust Motes, Dramatic Clutch Spotlight, Articulated 3D Hands,
// Selectable Custom 3D Cues, and Upscale Billiard Bar Lounge + Live Events Integration.

import * as THREE from 'three';
import * as CFG from './config.js';
import {
  createBallTexture,
  createSnookerBallTexture,
  createClothTextures,
  createMapleWoodTexture,
  createAshWoodTexture,
  createCarbonWeaveTexture,
  createWalnutWoodTextures,
  createStitchedLeatherTexture,
  createBrushedBronzeTexture,
  createCueButtTexture,
  createContactShadowTexture,
  createBilliardStudioEnv,
  createClubBackdropTexture,
  createChalkCubeTextures,
  createChalkDustTexture,
  createChalkSmudgeTexture,
  createBeerLabelTexture,
  createSparkleTexture,
} from './textures.js';
import { createPlayerHands } from './hands.js';
import { createBarScene } from './bar_scene.js';
import { createBarEvents } from './events.js';

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;

// Safe contract fallback matching CONTRACT.md Section 1 (WPA 9ft vs WPBSA 12ft)
function resolveVariantSpec(variant = '8ball') {
  const key = variant === 'snooker' ? 'snooker' : '8ball';
  if (typeof CFG.getVariantSpec === 'function') {
    const spec = CFG.getVariantSpec(key);
    if (spec) return spec;
  }
  const isSnooker = key === 'snooker';
  const tableW = isSnooker ? 3.569 : 2.54;
  const tableH = isSnooker ? 1.778 : 1.27;
  const halfW = tableW / 2;
  const halfH = tableH / 2;
  const pocketMouthCorner = isSnooker ? 0.088 : 0.114;
  const pocketMouthSide = isSnooker ? 0.094 : 0.127;
  const pocketCaptureCorner = isSnooker ? 0.045 : 0.059;
  const pocketCaptureSide = isSnooker ? 0.047 : 0.063;
  const knuckleR = isSnooker ? 0.024 : 0.013;
  const pockets = Array.from({ length: 6 }, (_, id) => {
    const sx = (id % 3) - 1;
    const sz = id < 3 ? -1 : 1;
    const isSide = sx === 0;
    const x = sx * halfW;
    const z = sz * halfH;
    const shelf = isSnooker ? knuckleR : (isSide ? 0.012 : 0);
    const offset = isSide ? shelf : shelf / Math.SQRT2;
    return {
      id,
      x,
      z,
      isSide,
      corner: !isSide,
      mouth: isSide ? pocketMouthSide : pocketMouthCorner,
      captureR: isSide ? pocketCaptureSide : pocketCaptureCorner,
      knuckleR,
      dropX: x + sx * offset,
      dropZ: z + sz * offset,
    };
  });
  if (isSnooker) {
    const baulkX = -halfW + 0.737;
    const dRadius = 0.292;
    return {
      variant: 'snooker',
      tableW,
      tableH,
      halfW,
      halfH,
      ballCount: 22,
      ballRadius: 0.02625,
      ballMass: 0.142,
      pocketMouthCorner,
      pocketMouthSide,
      pocketCaptureCorner,
      pocketCaptureSide,
      knuckleR,
      cornerMouth: pocketMouthCorner / Math.SQRT2,
      sideMouthHalf: pocketMouthSide / 2,
      headStringX: baulkX,
      baulkX,
      dRadius,
      spots: {
        yellow: { x: baulkX, z: -dRadius },
        brown:  { x: baulkX, z:  0 },
        green:  { x: baulkX, z:  dRadius },
        blue:   { x: 0,      z:  0 },
        pink:   { x: halfW * 0.5, z: 0 },
        black:  { x: halfW - 0.324, z: 0 },
      },
      cueStart: { x: baulkX - 0.12, z: 0.06 },
      footSpot: { x: halfW * 0.5, z: 0 },
      pockets,
    };
  }
  return {
    variant: '8ball',
    tableW,
    tableH,
    halfW,
    halfH,
    ballCount: 16,
    ballRadius: 0.028575,
    ballMass: 0.170,
    pocketMouthCorner,
    pocketMouthSide,
    pocketCaptureCorner,
    pocketCaptureSide,
    knuckleR,
    cornerMouth: pocketMouthCorner / Math.SQRT2,
    sideMouthHalf: pocketMouthSide / 2,
    headStringX: -0.635,
    baulkX: null,
    dRadius: 0,
    spots: {},
    cueStart: { x: -0.635, z: 0 },
    footSpot: { x: 0.635, z: 0 },
    pockets,
  };
}

const POOL_SPEC = resolveVariantSpec('8ball');
const SNOOKER_SPEC = resolveVariantSpec('snooker');
const POOL_BALL_RADIUS = POOL_SPEC.ballRadius;
const SNOOKER_BALL_RADIUS = SNOOKER_SPEC.ballRadius;

const FALLBACK_CUE_MAP = {
  house: {
    id: 'house', name: '酒吧公杆', tag: '均衡入门',
    maxSpeed: 5.8, aimLength: 0.75, deflectionLength: 0.22, tangentLength: 0.12,
    spinControl: 0.72, swayFactor: 1.25, squirt: 0.042, chalkRetention: 0.85,
    style: { buttColor: '#5b341c', shaftColor: '#e7d3ad', wrapColor: '#1d1d22', ringColor: '#c89d54', tipColor: '#3b6aa0', metallic: 0.18 },
  },
  carbon_break: {
    id: 'carbon_break', name: '碳纤维冲球杆', tag: '暴力开球',
    maxSpeed: 7.8, aimLength: 0.95, deflectionLength: 0.26, tangentLength: 0.16,
    spinControl: 0.80, swayFactor: 1.05, squirt: 0.012, chalkRetention: 0.90,
    style: { buttColor: '#14171d', shaftColor: '#222730', wrapColor: '#0c0e12', ringColor: '#38bdf8', tipColor: '#64748b', metallic: 0.55 },
  },
  pro_maple: {
    id: 'pro_maple', name: '职业枫木杆', tag: '精准加塞',
    maxSpeed: 6.4, aimLength: 1.55, deflectionLength: 0.48, tangentLength: 0.28,
    spinControl: 1.00, swayFactor: 0.72, squirt: 0.024, chalkRetention: 1.00,
    style: { buttColor: '#2d1810', shaftColor: '#f2dfbc', wrapColor: '#27211d', ringColor: '#e5c158', tipColor: '#2563eb', metallic: 0.32 },
  },
  master_custom: {
    id: 'master_custom', name: '大师定制杆', tag: '超长瞄准',
    maxSpeed: 6.9, aimLength: 2.40, deflectionLength: 0.78, tangentLength: 0.44,
    spinControl: 1.15, swayFactor: 0.45, squirt: 0.016, chalkRetention: 1.15,
    style: { buttColor: '#1a1118', shaftColor: '#f6e7c8', wrapColor: '#3b1d2a', ringColor: '#f5d061', tipColor: '#0ea5e9', metallic: 0.48 },
  },
  ash_snooker: {
    id: 'ash_snooker', name: '斯诺克白蜡杆', tag: '斯诺克专精',
    maxSpeed: 6.1, aimLength: 2.10, deflectionLength: 0.65, tangentLength: 0.36,
    spinControl: 1.10, swayFactor: 0.52, squirt: 0.018, chalkRetention: 1.10,
    style: { buttColor: '#181512', shaftColor: '#efe1bf', wrapColor: '#4a2512', ringColor: '#d4af37', tipColor: '#1d4ed8', metallic: 0.38 },
  },
};

function resolveCue(cueId) {
  if (typeof CFG.getCueById === 'function') {
    const found = CFG.getCueById(cueId);
    if (found) return found;
  }
  const map = CFG.CUE_MAP || FALLBACK_CUE_MAP;
  return map[cueId] || FALLBACK_CUE_MAP[cueId] || map.pro_maple || FALLBACK_CUE_MAP.pro_maple;
}

function getSafeInitialRack(variant = '8ball') {
  if (typeof CFG.getInitialRackPositions === 'function') {
    const res = CFG.getInitialRackPositions(variant);
    if (Array.isArray(res) && ((variant === 'snooker' && res.length === 22) || (variant !== 'snooker' && res.length >= 16))) {
      return res;
    }
  }
  const spec = resolveVariantSpec(variant);
  return [{ id: 0, x: spec.cueStart.x, z: spec.cueStart.z }];
}

// Rail & cushion architectural constants
const CUSH_D = 0.046;
const RAIL_W = 0.088;
const RAIL_TOP_Y = 0.046;
const RAIL_BOT_Y = -0.016;
const FLOOR_Y = -0.80;
const CEILING_Y = 2.75;
const LAMP_Y = 2.12;

// Derive visual pocket wells millimeter-for-millimeter from spec.pockets
function computeVisualPockets(spec) {
  const isSnooker = spec.variant === 'snooker';
  return spec.pockets.map((pk) => {
    const isCorner = pk.corner ?? !pk.isSide;
    if (isCorner) {
      const sx = Math.sign(pk.x);
      const sz = Math.sign(pk.z);
      const vx = isSnooker ? pk.dropX : sx * (spec.halfW + 0.012);
      const vz = isSnooker ? pk.dropZ : sz * (spec.halfH + 0.012);
      const holeR = isSnooker ? 0.0455 : 0.0560;
      const shieldR = isSnooker ? 0.0492 : 0.0588;
      const castR = isSnooker ? 0.0512 : 0.0608;
      return { ...pk, corner: true, vx, vz, holeR, shieldR, castR };
    }
    const sz = Math.sign(pk.z);
    const vx = 0;
    const vz = sz * (spec.halfH + (isSnooker ? 0.030 : 0.026));
    const holeR = isSnooker ? 0.0445 : 0.0522;
    const shieldR = isSnooker ? 0.0482 : 0.0575;
    const castR = isSnooker ? 0.0502 : 0.0595;
    return { ...pk, corner: false, vx, vz, holeR, shieldR, castR };
  });
}

// ---------------------------------------------------------------------------
// Parametric Geometry Builders (Supporting Both WPA 9ft & WPBSA 12ft Specs)
// ---------------------------------------------------------------------------
function createChamferedRailGeo(length, width = RAIL_W, topY = RAIL_TOP_Y, botY = RAIL_BOT_Y) {
  const hw = width * 0.5;
  const h = topY - botY;
  const shape = new THREE.Shape();

  shape.moveTo(-hw, 0);
  shape.lineTo(hw - 0.006, 0);
  shape.lineTo(hw, 0.008);
  shape.lineTo(hw, h - 0.011);
  shape.lineTo(hw - 0.011, h);
  shape.lineTo(-hw + 0.006, h);
  shape.lineTo(-hw, h - 0.005);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: length,
    bevelEnabled: false,
    curveSegments: 4,
  });
  geo.translate(0, botY, -length * 0.5);
  geo.rotateY(Math.PI / 2);

  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    uv.setXY(i, x * 0.72, (z + y * 0.65) * 1.85);
  }
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function buildFilletedFrontPolyline(B0, A0, A1, B1, radius, arcSegs = 12) {
  function filletCorner(Pprev, A, Pnext) {
    const tInX = A[0] - Pprev[0];
    const tInZ = A[1] - Pprev[1];
    const lenIn = Math.hypot(tInX, tInZ);
    const uxIn = tInX / lenIn;
    const uzIn = tInZ / lenIn;
    const nInX = -uzIn;
    const nInZ = uxIn;

    const tOutX = Pnext[0] - A[0];
    const tOutZ = Pnext[1] - A[1];
    const lenOut = Math.hypot(tOutX, tOutZ);
    const uxOut = tOutX / lenOut;
    const uzOut = tOutZ / lenOut;
    const nOutX = -uzOut;
    const nOutZ = uxOut;

    const dot = Math.max(-0.999, Math.min(0.999, nInX * nOutX + nInZ * nOutZ));
    const phi = Math.acos(dot);
    const maxD = Math.min(lenIn, lenOut) * 0.48;
    const d = Math.min(radius * Math.tan(phi * 0.5), maxD);
    const effR = d / Math.max(1e-4, Math.tan(phi * 0.5));

    const s1x = A[0] - uxIn * d;
    const s1z = A[1] - uzIn * d;
    const cx = s1x - nInX * effR;
    const cz = s1z - nInZ * effR;

    const aStart = Math.atan2(nInZ, nInX);
    const aEnd = Math.atan2(nOutZ, nOutX);
    let delta = aEnd - aStart;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;

    const arc = [];
    for (let k = 0; k <= arcSegs; k++) {
      const f = k / arcSegs;
      const ang = aStart + delta * f;
      const nx = Math.cos(ang);
      const nz = Math.sin(ang);
      arc.push({ x: cx + nx * effR, z: cz + nz * effR, nx, nz });
    }
    return { arc, nIn: [nInX, nInZ], nOut: [nOutX, nOutZ] };
  }

  const c0 = filletCorner(B0, A0, A1);
  const c1 = filletCorner(A0, A1, B1);

  const pts = [];
  pts.push({ x: B0[0], z: B0[1], nx: c0.nIn[0], nz: c0.nIn[1] });
  for (const p of c0.arc) pts.push(p);
  for (const p of c1.arc) pts.push(p);
  pts.push({ x: B1[0], z: B1[1], nx: c1.nOut[0], nz: c1.nOut[1] });
  return pts;
}

function createSweptCushionMesh(B0, A0, A1, B1, backAxis, backCoord, knuckleR, cushH, material) {
  const curve = buildFilletedFrontPolyline(B0, A0, A1, B1, knuckleR, knuckleR > 0.018 ? 14 : 10);

  const noseRatio = cushH / 0.041;
  const profile = [
    [0.0102, 0.0000],
    [0.0072, 0.0115 * noseRatio],
    [0.0012, 0.0315 * noseRatio],
    [0.0000, 0.0355 * noseRatio],
    [0.0016, 0.0386 * noseRatio],
    [0.0085, cushH],
  ];

  const nCurve = curve.length;
  const nProf = profile.length;

  const arcLen = new Float32Array(nCurve);
  for (let i = 1; i < nCurve; i++) {
    arcLen[i] = arcLen[i - 1] + Math.hypot(curve[i].x - curve[i - 1].x, curve[i].z - curve[i - 1].z);
  }

  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i < nCurve; i++) {
    const p = curve[i];
    for (let j = 0; j < nProf; j++) {
      const [rec, y] = profile[j];
      const vx = p.x - p.nx * rec;
      const vz = p.z - p.nz * rec;
      positions.push(vx, y, vz);
      uvs.push(arcLen[i] * 2.1, j / (nProf - 1));
    }
  }

  for (let i = 0; i < nCurve - 1; i++) {
    for (let j = 0; j < nProf - 1; j++) {
      const a = i * nProf + j;
      const b = (i + 1) * nProf + j;
      const c = (i + 1) * nProf + (j + 1);
      const d = i * nProf + (j + 1);
      indices.push(a, b, c, a, c, d);
    }
  }

  const frontGeo = new THREE.BufferGeometry();
  frontGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  frontGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  frontGeo.setIndex(indices);
  frontGeo.computeVertexNormals();

  const topRec = profile[nProf - 1][0];
  const crownPts = curve.map((p) => [p.x - p.nx * topRec, p.z - p.nz * topRec]);

  const firstC = crownPts[0];
  const lastC = crownPts[crownPts.length - 1];
  const backSign = Math.sign(backCoord);

  let backEnd0;
  let backEnd1;
  if (backAxis === 'z') {
    const bz0 = backSign > 0 ? Math.max(backCoord, firstC[1] + 0.004) : Math.min(backCoord, firstC[1] - 0.004);
    const bz1 = backSign > 0 ? Math.max(backCoord, lastC[1] + 0.004) : Math.min(backCoord, lastC[1] - 0.004);
    backEnd0 = [firstC[0], bz0];
    backEnd1 = [lastC[0], bz1];
  } else {
    const bx0 = backSign > 0 ? Math.max(backCoord, firstC[0] + 0.004) : Math.min(backCoord, firstC[0] - 0.004);
    const bx1 = backSign > 0 ? Math.max(backCoord, lastC[0] + 0.004) : Math.min(backCoord, lastC[0] - 0.004);
    backEnd0 = [bx0, firstC[1]];
    backEnd1 = [bx1, lastC[1]];
  }

  const topShape = new THREE.Shape();
  topShape.moveTo(crownPts[0][0], -crownPts[0][1]);
  for (let i = 1; i < crownPts.length; i++) {
    topShape.lineTo(crownPts[i][0], -crownPts[i][1]);
  }
  topShape.lineTo(backEnd1[0], -backEnd1[1]);
  topShape.lineTo(backEnd0[0], -backEnd0[1]);
  topShape.closePath();

  const topGeo = new THREE.ShapeGeometry(topShape, 1);
  topGeo.rotateX(-Math.PI / 2);
  topGeo.translate(0, cushH, 0);

  const tPos = topGeo.attributes.position;
  const tUv = topGeo.attributes.uv;
  for (let i = 0; i < tPos.count; i++) {
    tUv.setXY(i, tPos.getX(i) * 2.1, tPos.getZ(i) * 2.1);
  }
  tUv.needsUpdate = true;
  topGeo.computeVertexNormals();

  const group = new THREE.Group();
  const frontMesh = new THREE.Mesh(frontGeo, material);
  frontMesh.castShadow = true;
  frontMesh.receiveShadow = true;

  const topMesh = new THREE.Mesh(topGeo, material);
  topMesh.castShadow = true;
  topMesh.receiveShadow = true;

  group.add(frontMesh, topMesh);
  return group;
}

function createJawFacingLiner(A, B, nx, nz, cushH, material, startFrac = 0.34) {
  const dx = B[0] - A[0];
  const dz = B[1] - A[1];
  const totalLen = Math.hypot(dx, dz);
  const ux = dx / totalLen;
  const uz = dz / totalLen;

  const linerLen = totalLen * (1.0 - startFrac) + 0.002;
  const midFrac = (startFrac + 1.0) * 0.5;
  const mx = A[0] + dx * midFrac;
  const mz = A[1] + dz * midFrac;

  const thickness = 0.0038;
  const height = cushH - 0.0015;

  const shape = new THREE.Shape();
  shape.moveTo(-thickness * 0.5, 0.002);
  shape.lineTo(thickness * 0.5, 0.009);
  shape.lineTo(thickness * 0.5, height * 0.88);
  shape.lineTo(thickness * 0.2, height);
  shape.lineTo(-thickness * 0.5, height);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: linerLen,
    bevelEnabled: true,
    bevelThickness: 0.001,
    bevelSize: 0.0008,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -linerLen * 0.5);

  const mesh = new THREE.Mesh(geo, material);
  const basis = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(nx, 0, nz),
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(ux, 0, uz)
  );
  mesh.quaternion.setFromRotationMatrix(basis);
  mesh.position.set(mx + nx * 0.0004, 0, mz + nz * 0.0004);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function createCornerCastingMesh(sx, sz, spec, cornerPk, uStart, vStart, material) {
  const halfW = spec.halfW;
  const halfH = spec.halfH;
  const uIn = halfW + CUSH_D;
  const uOut = halfW + CUSH_D + RAIL_W;
  const vIn = halfH + CUSH_D;
  const vOut = halfH + CUSH_D + RAIL_W;
  const cornerR = spec.variant === 'snooker' ? 0.052 : 0.042;

  const pCx = Math.abs(cornerPk.vx);
  const pCz = Math.abs(cornerPk.vz);
  const cutR = cornerPk.castR;

  const aLong = Math.atan2(vIn - pCz, uStart - pCx);
  const aShort = Math.atan2(vStart - pCz, uIn - pCx);

  const pts = [];
  pts.push([uStart, vIn]);
  pts.push([uStart, vOut]);
  pts.push([uOut - cornerR, vOut]);

  const outerSegs = 14;
  for (let i = 1; i <= outerSegs; i++) {
    const ang = Math.PI * 0.5 - (i / outerSegs) * (Math.PI * 0.5);
    pts.push([
      uOut - cornerR + Math.cos(ang) * cornerR,
      vOut - cornerR + Math.sin(ang) * cornerR,
    ]);
  }
  pts.push([uOut, vStart]);
  pts.push([uIn, vStart]);

  const innerSegs = 22;
  for (let i = 1; i < innerSegs; i++) {
    const ang = aShort + (i / innerSegs) * (aLong - aShort);
    pts.push([pCx + Math.cos(ang) * cutR, pCz + Math.sin(ang) * cutR]);
  }

  const shapePts = pts.map(([u, v]) => [sx * u, -sz * v]);
  let area2 = 0;
  for (let i = 0; i < shapePts.length; i++) {
    const [x0, y0] = shapePts[i];
    const [x1, y1] = shapePts[(i + 1) % shapePts.length];
    area2 += x0 * y1 - x1 * y0;
  }
  if (area2 < 0) shapePts.reverse();

  const shape = new THREE.Shape();
  shape.moveTo(shapePts[0][0], shapePts[0][1]);
  for (let i = 1; i < shapePts.length; i++) {
    shape.lineTo(shapePts[i][0], shapePts[i][1]);
  }
  shape.closePath();

  const castHeight = (RAIL_TOP_Y + 0.0024) - RAIL_BOT_Y;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: castHeight - 0.005,
    bevelEnabled: true,
    bevelThickness: 0.0028,
    bevelSize: 0.0024,
    bevelSegments: 3,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, RAIL_BOT_Y + 0.0024, 0);
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function createSidePocketIronMesh(sz, spec, sidePk, sideHalfSpan, material) {
  const halfH = spec.halfH;
  const vIn = halfH + CUSH_D;
  const vOut = halfH + CUSH_D + RAIL_W;

  const pCz = Math.abs(sidePk.vz);
  const cutR = sidePk.castR;
  const dxHit = Math.sqrt(Math.max(0.0001, cutR * cutR - (vIn - pCz) * (vIn - pCz)));
  const aRight = Math.atan2(vIn - pCz, dxHit);
  const aLeft = Math.atan2(vIn - pCz, -dxHit);

  const pts = [
    [-sideHalfSpan, vIn],
    [-sideHalfSpan, vOut],
    [ sideHalfSpan, vOut],
    [ sideHalfSpan, vIn],
    [ dxHit, vIn],
  ];

  const arcSegs = 22;
  for (let i = 1; i < arcSegs; i++) {
    const ang = aRight + (i / arcSegs) * (aLeft - aRight);
    pts.push([Math.cos(ang) * cutR, pCz + Math.sin(ang) * cutR]);
  }
  pts.push([-dxHit, vIn]);

  const shapePts = pts.map(([x, v]) => [x, -sz * v]);
  let area2 = 0;
  for (let i = 0; i < shapePts.length; i++) {
    const [x0, y0] = shapePts[i];
    const [x1, y1] = shapePts[(i + 1) % shapePts.length];
    area2 += x0 * y1 - x1 * y0;
  }
  if (area2 < 0) shapePts.reverse();

  const shape = new THREE.Shape();
  shape.moveTo(shapePts[0][0], shapePts[0][1]);
  for (let i = 1; i < shapePts.length; i++) {
    shape.lineTo(shapePts[i][0], shapePts[i][1]);
  }
  shape.closePath();

  const castHeight = (RAIL_TOP_Y + 0.0024) - RAIL_BOT_Y;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: castHeight - 0.005,
    bevelEnabled: true,
    bevelThickness: 0.0026,
    bevelSize: 0.0022,
    bevelSegments: 3,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, RAIL_BOT_Y + 0.0024, 0);
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function createFeltBedWithPocketHoles(spec, visualPockets) {
  const pad = 0.086;
  const hw = spec.halfW + pad;
  const hh = spec.halfH + pad;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw, hh);
  shape.lineTo(-hw, hh);
  shape.closePath();

  for (const pk of visualPockets) {
    const hole = new THREE.Path();
    hole.absarc(pk.vx, -pk.vz, pk.holeR, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.036,
    bevelEnabled: false,
    curveSegments: 32,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -0.036, 0);

  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i);
    const wz = pos.getZ(i);
    uv.setXY(i, (wx + spec.halfW) / spec.tableW, (wz + spec.halfH) / spec.tableH);
  }
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function createDiamondSightGeo(rx = 0.0074, rz = 0.0040, depth = 0.0012) {
  const s = new THREE.Shape();
  s.moveTo(0, rz);
  s.lineTo(rx, 0);
  s.lineTo(0, -rz);
  s.lineTo(-rx, 0);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: false,
  });
  geo.rotateX(-Math.PI / 2);
  geo.center();
  return geo;
}

// Turned mahogany Snooker leg profile (authentic Victorian/WPBSA 12ft tournament leg)
function createTurnedSnookerLegGeo() {
  const pts = [
    new THREE.Vector2(0.044, 0.00),
    new THREE.Vector2(0.056, 0.025),
    new THREE.Vector2(0.052, 0.055),
    new THREE.Vector2(0.042, 0.095),
    new THREE.Vector2(0.062, 0.195),
    new THREE.Vector2(0.072, 0.305),
    new THREE.Vector2(0.060, 0.420),
    new THREE.Vector2(0.074, 0.495),
    new THREE.Vector2(0.064, 0.545),
    new THREE.Vector2(0.078, 0.620),
  ];
  const geo = new THREE.LatheGeometry(pts, 20);
  geo.computeVertexNormals();
  return geo;
}

function clampRayToTable(ox, oz, dx, dz, maxLen, halfW, halfH) {
  const minX = -halfW + 0.006;
  const maxX = halfW - 0.006;
  const minZ = -halfH + 0.006;
  const maxZ = halfH - 0.006;
  let tMax = maxLen;

  if (Math.abs(dx) > 1e-6) {
    const tx = dx > 0 ? (maxX - ox) / dx : (minX - ox) / dx;
    if (tx >= 0 && tx < tMax) tMax = tx;
  }
  if (Math.abs(dz) > 1e-6) {
    const tz = dz > 0 ? (maxZ - oz) / dz : (minZ - oz) / dz;
    if (tz >= 0 && tz < tMax) tMax = tz;
  }
  return Math.max(0.01, tMax);
}

// Cleanly dispose geometries inside a rebuilt container without touching shared materials
function disposeGroupGeometries(rootGroup) {
  const seen = new Set();
  rootGroup.traverse((obj) => {
    if (obj.geometry && !seen.has(obj.geometry)) {
      seen.add(obj.geometry);
      obj.geometry.dispose();
    }
  });
  while (rootGroup.children.length > 0) {
    rootGroup.remove(rootGroup.children[0]);
  }
}

export const CUE_GEOMETRY = Object.freeze({
  tipRadius: 0.00425,           // ~31% slimmer than 0.00615m (refined pro tip)
  leatherRadius: 0.00432,       // ~30.5% slimmer than 0.00622m
  ferruleRadius: 0.00446,       // ~30.5% slimmer than 0.00642m
  frontShaftMidRadius: 0.00480, // ~30% slimmer than 0.00685m
  frontShaftEndRadius: 0.00545, // ~29.5% slimmer than 0.007725m
  midShaftEndRadius: 0.00940,   // smooth transition into proportional butt
  buttEndRadius: 0.01445,       // refined proportional pro butt radius
});

// ---------------------------------------------------------------------------
// Custom Tapered Cue Stick with Live Material Styling (setCueStyle)
// Tip apex at local (0, 0, 0), shaft extending cleanly along -X
// ---------------------------------------------------------------------------
function buildCueStick(mapleWoodTex, cueButtTex) {
  const cueGroup = new THREE.Group();
  cueGroup.name = 'CueStick';
  cueGroup.rotation.order = 'YXZ';

  // 2-joint elastic shaft rig: seamless rest alignment with cueGroup origin at tip (0,0,0)
  const cueRearGroup = new THREE.Group();
  cueRearGroup.name = 'CueRear';
  cueRearGroup.position.set(-0.770, 0, 0);

  const cueMidShaftGroup = new THREE.Group();
  cueMidShaftGroup.name = 'CueMidShaft';
  cueMidShaftGroup.position.set(-0.770, 0, 0);

  const cueTipShaftGroup = new THREE.Group();
  cueTipShaftGroup.name = 'CueTipShaft';
  cueTipShaftGroup.position.set(0.390, 0, 0);

  cueMidShaftGroup.add(cueTipShaftGroup);
  cueGroup.add(cueRearGroup, cueMidShaftGroup);

  const cueMeshes = [];

  function latheSegment(pts, mat, segs = 32, shiftX = 0) {
    const geo = new THREE.LatheGeometry(pts, segs);
    geo.rotateZ(Math.PI / 2);
    if (shiftX) geo.translate(shiftX, 0, 0);
    mat.transparent = true;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    cueMeshes.push(mesh);
    return mesh;
  }

  const tipMat = new THREE.MeshStandardMaterial({
    color: 0x2563eb,
    roughness: 0.90,
    metalness: 0.0,
  });
  const leatherBaseMat = new THREE.MeshStandardMaterial({
    color: 0x2e1e15,
    roughness: 0.82,
    metalness: 0.0,
  });
  const ferruleMat = new THREE.MeshPhysicalMaterial({
    color: 0xf4efe3,
    roughness: 0.18,
    metalness: 0.0,
    clearcoat: 0.72,
    clearcoatRoughness: 0.12,
  });
  const shaftMat = new THREE.MeshPhysicalMaterial({
    map: mapleWoodTex,
    color: 0xf2dfbc,
    roughness: 0.28,
    metalness: 0.0,
    clearcoat: 0.38,
    clearcoatRoughness: 0.22,
  });
  const buttMat = new THREE.MeshPhysicalMaterial({
    color: 0x2d1810,
    roughness: 0.14,
    metalness: 0.06,
    clearcoat: 0.95,
    clearcoatRoughness: 0.08,
  });
  const ringMat = new THREE.MeshStandardMaterial({
    color: 0xe5c158,
    roughness: 0.24,
    metalness: 0.86,
  });
  const silverRingMat = new THREE.MeshStandardMaterial({
    color: 0xd8dce0,
    roughness: 0.22,
    metalness: 0.88,
  });
  const ivoryRingMat = new THREE.MeshPhysicalMaterial({
    color: 0xf2ead7,
    roughness: 0.16,
    clearcoat: 0.85,
  });
  const forearmMat = new THREE.MeshPhysicalMaterial({
    map: cueButtTex,
    color: 0xffffff,
    roughness: 0.14,
    metalness: 0.06,
    clearcoat: 0.95,
    clearcoatRoughness: 0.08,
  });
  const wrapMat = new THREE.MeshStandardMaterial({
    color: 0x27211d,
    roughness: 0.90,
    metalness: 0.0,
  });
  const bumperMat = new THREE.MeshStandardMaterial({
    color: 0x0b0b0c,
    roughness: 0.92,
    metalness: 0.0,
  });

  cueTipShaftGroup.add(latheSegment([
    new THREE.Vector2(0.0001, 0.0000),
    new THREE.Vector2(0.0020, 0.0004),
    new THREE.Vector2(0.00345, 0.0015),
    new THREE.Vector2(0.00415, 0.0032),
    new THREE.Vector2(CUE_GEOMETRY.tipRadius, 0.0048),
  ], tipMat, 32, 0.380));
  cueTipShaftGroup.add(latheSegment([
    new THREE.Vector2(CUE_GEOMETRY.tipRadius, 0.0048),
    new THREE.Vector2(CUE_GEOMETRY.leatherRadius, 0.0082),
  ], leatherBaseMat, 32, 0.380));
  cueTipShaftGroup.add(latheSegment([
    new THREE.Vector2(CUE_GEOMETRY.leatherRadius, 0.0082),
    new THREE.Vector2(CUE_GEOMETRY.ferruleRadius, 0.030),
  ], ferruleMat, 32, 0.380));
  cueTipShaftGroup.add(latheSegment([
    new THREE.Vector2(CUE_GEOMETRY.ferruleRadius, 0.030),
    new THREE.Vector2(CUE_GEOMETRY.frontShaftMidRadius, 0.24),
    new THREE.Vector2(CUE_GEOMETRY.frontShaftEndRadius, 0.380),
    new THREE.Vector2(CUE_GEOMETRY.frontShaftEndRadius + 0.00002, 0.3825),
  ], shaftMat, 32, 0.380));
  cueMidShaftGroup.add(latheSegment([
    new THREE.Vector2(CUE_GEOMETRY.frontShaftEndRadius, 0.380),
    new THREE.Vector2(0.00685, 0.52),
    new THREE.Vector2(CUE_GEOMETRY.midShaftEndRadius, 0.770),
    new THREE.Vector2(CUE_GEOMETRY.midShaftEndRadius + 0.00002, 0.7725),
  ], shaftMat, 32, 0.770));
  cueRearGroup.add(latheSegment([
    new THREE.Vector2(CUE_GEOMETRY.midShaftEndRadius, 0.770),
    new THREE.Vector2(0.00955, 0.784),
  ], buttMat, 32, 0.770));
  cueRearGroup.add(latheSegment([
    new THREE.Vector2(0.00955, 0.784),
    new THREE.Vector2(0.00962, 0.790),
  ], ringMat, 32, 0.770));
  cueRearGroup.add(latheSegment([
    new THREE.Vector2(0.00962, 0.790),
    new THREE.Vector2(0.00970, 0.798),
  ], silverRingMat, 32, 0.770));
  cueRearGroup.add(latheSegment([
    new THREE.Vector2(0.00970, 0.798),
    new THREE.Vector2(0.00976, 0.804),
  ], ringMat, 32, 0.770));
  cueRearGroup.add(latheSegment([
    new THREE.Vector2(0.00976, 0.804),
    new THREE.Vector2(0.00988, 0.816),
  ], buttMat, 32, 0.770));
  cueRearGroup.add(latheSegment([
    new THREE.Vector2(0.00988, 0.816),
    new THREE.Vector2(0.00994, 0.822),
  ], ivoryRingMat, 32, 0.770));
  cueRearGroup.add(latheSegment([
    new THREE.Vector2(0.00994, 0.822),
    new THREE.Vector2(0.01145, 1.010),
  ], forearmMat, 32, 0.770));
  cueRearGroup.add(latheSegment([
    new THREE.Vector2(0.01145, 1.010),
    new THREE.Vector2(0.01155, 1.019),
  ], ringMat, 32, 0.770));
  cueRearGroup.add(latheSegment([
    new THREE.Vector2(0.01155, 1.019),
    new THREE.Vector2(0.01335, 1.275),
  ], wrapMat, 32, 0.770));
  cueRearGroup.add(latheSegment([
    new THREE.Vector2(0.01335, 1.275),
    new THREE.Vector2(0.01344, 1.284),
  ], ringMat, 32, 0.770));
  cueRearGroup.add(latheSegment([
    new THREE.Vector2(0.01344, 1.284),
    new THREE.Vector2(0.01350, 1.290),
  ], ivoryRingMat, 32, 0.770));
  cueRearGroup.add(latheSegment([
    new THREE.Vector2(0.01350, 1.290),
    new THREE.Vector2(0.01425, 1.402),
  ], buttMat, 32, 0.770));
  cueRearGroup.add(latheSegment([
    new THREE.Vector2(0.01425, 1.402),
    new THREE.Vector2(0.01432, 1.410),
  ], ringMat, 32, 0.770));
  cueRearGroup.add(latheSegment([
    new THREE.Vector2(0.01432, 1.410),
    new THREE.Vector2(CUE_GEOMETRY.buttEndRadius, 1.430),
  ], ivoryRingMat, 32, 0.770));
  cueRearGroup.add(latheSegment([
    new THREE.Vector2(CUE_GEOMETRY.buttEndRadius, 1.430),
    new THREE.Vector2(0.0132,  1.445),
    new THREE.Vector2(0.0001,  1.448),
  ], bumperMat, 24, 0.770));

  return {
    cueGroup,
    cueRearGroup,
    cueMidShaftGroup,
    cueTipShaftGroup,
    cueMeshes,
    materials: {
      tipMat,
      ferruleMat,
      shaftMat,
      buttMat,
      forearmMat,
      wrapMat,
      ringMat,
      silverRingMat,
    },
  };
}

// ---------------------------------------------------------------------------
// Broadcast-Style Aiming Guide (Supports Cue-Scaled Length, Curve & Jump Arc)
// ---------------------------------------------------------------------------
const MAX_AIM_CURVE_PTS = 128;

function createDynamicLineGeo(maxPts = MAX_AIM_CURVE_PTS) {
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array(maxPts * 3);
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setDrawRange(0, 2);
  return geo;
}

function buildAimGuide() {
  const aimGroup = new THREE.Group();
  aimGroup.name = 'AimGuide';
  aimGroup.visible = false;

  const cueLineGeo = createDynamicLineGeo(MAX_AIM_CURVE_PTS);
  const cueLineMat = new THREE.LineDashedMaterial({
    color: 0xf5f0e3,
    dashSize: 0.026,
    gapSize: 0.017,
    transparent: true,
    opacity: 0.80,
    depthWrite: false,
  });
  const cueLine = new THREE.Line(cueLineGeo, cueLineMat);
  cueLine.frustumCulled = false;
  cueLine.renderOrder = 6;

  const cueGlowGeo = createDynamicLineGeo(MAX_AIM_CURVE_PTS);
  const cueGlowMat = new THREE.LineBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
  });
  const cueGlowLine = new THREE.Line(cueGlowGeo, cueGlowMat);
  cueGlowLine.frustumCulled = false;
  cueGlowLine.renderOrder = 5;

  const ghostGroup = new THREE.Group();
  const ghostSphere = new THREE.Mesh(
    new THREE.SphereGeometry(POOL_BALL_RADIUS * 0.99, 28, 20),
    new THREE.MeshPhysicalMaterial({
      color: 0xfbf8f0,
      transparent: true,
      opacity: 0.17,
      roughness: 0.12,
      metalness: 0.0,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08,
      depthWrite: false,
    })
  );
  ghostSphere.renderOrder = 7;

  const ghostRingGeo = new THREE.RingGeometry(POOL_BALL_RADIUS * 0.92, POOL_BALL_RADIUS * 1.03, 48);
  ghostRingGeo.rotateX(-Math.PI / 2);
  const ghostRing = new THREE.Mesh(
    ghostRingGeo,
    new THREE.MeshBasicMaterial({
      color: 0xf6f1e4,
      transparent: true,
      opacity: 0.74,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  ghostRing.position.y = -POOL_BALL_RADIUS + 0.0018;
  ghostRing.renderOrder = 6;

  const ghostCenterGeo = new THREE.CircleGeometry(0.0032, 16);
  ghostCenterGeo.rotateX(-Math.PI / 2);
  const ghostCenter = new THREE.Mesh(
    ghostCenterGeo,
    new THREE.MeshBasicMaterial({
      color: 0xf6f1e4,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    })
  );
  ghostCenter.position.y = -POOL_BALL_RADIUS + 0.0019;
  ghostCenter.renderOrder = 6;

  ghostGroup.add(ghostSphere, ghostRing, ghostCenter);

  const objLineGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(),
    new THREE.Vector3(0.3, 0, 0),
  ]);
  const objLineMat = new THREE.LineBasicMaterial({
    color: 0xeed9a6,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
  });
  const objLine = new THREE.Line(objLineGeo, objLineMat);
  objLine.renderOrder = 7;

  const objTipGeo = new THREE.RingGeometry(0.0032, 0.0068, 24);
  objTipGeo.rotateX(-Math.PI / 2);
  const objTip = new THREE.Mesh(
    objTipGeo,
    new THREE.MeshBasicMaterial({
      color: 0xf5e5bc,
      transparent: true,
      opacity: 0.76,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  objTip.renderOrder = 7;

  const tanLineGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(),
    new THREE.Vector3(0.2, 0, 0),
  ]);
  const tanLineMat = new THREE.LineDashedMaterial({
    color: 0xdce4e0,
    dashSize: 0.015,
    gapSize: 0.014,
    transparent: true,
    opacity: 0.46,
    depthWrite: false,
  });
  const tanLine = new THREE.Line(tanLineGeo, tanLineMat);
  tanLine.renderOrder = 6;

  aimGroup.add(cueGlowLine, cueLine, ghostGroup, objLine, objTip, tanLine);

  return {
    aimGroup,
    cueLine,
    cueGlowLine,
    ghostGroup,
    ghostSphere,
    ghostRing,
    ghostCenter,
    objLine,
    objTip,
    tanLine,
  };
}

// ---------------------------------------------------------------------------
// Main Export: createBilliardScene(scene, renderer, initialVariant = '8ball')
// ---------------------------------------------------------------------------
export function createBilliardScene(scene, renderer, initialVariant = '8ball') {
  // 1. Warm upscale billiards bar atmosphere & 3-shade overhead lamp PMREM reflections
  const normalBgColor = new THREE.Color(0x0b0806);
  const clutchBgColor = new THREE.Color(0x040303);
  scene.background = normalBgColor.clone();
  scene.fog = new THREE.Fog(0x0c0907, 9.5, 24.0);

  if (renderer) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    scene.environment = createBilliardStudioEnv(renderer);
  }

  // Base lighting rig (smoothly modulated during dramatic clutch spotlight mode!)
  const BASE_HEMI = 0.48;
  const BASE_KEY = 1.58;
  const BASE_SHADE = 2.45;
  const BASE_RIM = 0.38;
  const BASE_COOL = 0.24;

  const hemiLight = new THREE.HemisphereLight(0xf2e4d0, 0x16120d, BASE_HEMI);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfff3df, BASE_KEY);
  keyLight.position.set(0.05, 3.15, 0.16);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.near = 1.2;
  keyLight.shadow.camera.far = 5.6;
  keyLight.shadow.bias = -0.0003;
  keyLight.shadow.normalBias = 0.010;
  scene.add(keyLight);

  const shadeSpots = [];
  for (let i = 0; i < 3; i++) {
    const shadeSpot = new THREE.SpotLight(0xfff1db, BASE_SHADE, 5.2, Math.PI * 0.36, 0.72, 1.40);
    shadeSpot.position.set((i - 1) * 0.72, 1.62, 0.0);
    shadeSpot.target.position.set((i - 1) * 0.65, 0.0, 0.0);
    scene.add(shadeSpot);
    scene.add(shadeSpot.target);
    shadeSpots.push(shadeSpot);
  }

  const warmRim = new THREE.DirectionalLight(0xffd7ad, BASE_RIM);
  warmRim.position.set(2.2, 1.35, 2.1);
  scene.add(warmRim);

  const coolFill = new THREE.DirectionalLight(0xc8dcf2, BASE_COOL);
  coolFill.position.set(-2.3, 1.65, -1.9);
  scene.add(coolFill);

  // Dramatic Clutch Spotlight (focused warm tournament beam + subtle volumetric cone)
  const clutchSpot = new THREE.SpotLight(0xffe6b6, 0.0, 6.2, Math.PI * 0.22, 0.74, 1.15);
  clutchSpot.position.set(0, 2.35, 0);
  clutchSpot.target.position.set(0, 0, 0);
  scene.add(clutchSpot);
  scene.add(clutchSpot.target);

  const clutchConeGeo = new THREE.ConeGeometry(0.92, 2.42, 32, 1, true);
  clutchConeGeo.translate(0, -1.21, 0);
  const clutchConeMat = new THREE.MeshBasicMaterial({
    color: 0xffe4aa,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const clutchCone = new THREE.Mesh(clutchConeGeo, clutchConeMat);
  clutchCone.name = 'ClutchSpotlightCone';
  clutchCone.position.set(0, 2.35, 0);
  clutchCone.visible = false;
  clutchCone.renderOrder = 9;
  scene.add(clutchCone);

  let spotlightActive = false;
  let spotlightBlend = 0;
  const spotlightTargetGoal = new THREE.Vector3(0, 0, 0);
  const spotlightTargetCurr = new THREE.Vector3(0, 0, 0);
  const coneAimVec = new THREE.Vector3();
  const negYAxis = new THREE.Vector3(0, -1, 0);

  // Outer fallback backdrop dome far behind the bar walls
  const clubTex = createClubBackdropTexture();
  const roomDome = new THREE.Mesh(
    new THREE.SphereGeometry(34, 32, 16),
    new THREE.MeshBasicMaterial({ map: clubTex, side: THREE.BackSide, fog: false, depthWrite: false })
  );
  scene.add(roomDome);

  // Initialize Upscale Billiard Bar Lounge + Live Events Engine
  const barScene = createBarScene(scene);
  const barEvents = createBarEvents(barScene, scene);

  // 2. Procedural textures (pre-cache both '8ball' 9ft Simonis & 'snooker' 12ft Strachan sets)
  const clothTexByVariant = {
    '8ball': createClothTextures('8ball'),
    snooker: createClothTextures('snooker'),
  };
  const walnutTex = createWalnutWoodTextures();
  const mapleWoodTex = createMapleWoodTexture();
  const ashWoodTex = createAshWoodTexture();
  const carbonWeaveTex = createCarbonWeaveTexture();
  const leatherTex = createStitchedLeatherTexture();
  const brushedBronzeTex = createBrushedBronzeTexture();
  const defaultCueButtTex = createCueButtTexture();
  const contactShadowTex = createContactShadowTexture();
  const chalkCubeTex = createChalkCubeTextures();
  const chalkDustTex = createChalkDustTexture();
  const chalkSmudgeTex = createChalkSmudgeTexture();
  const beerLabelGreenTex = createBeerLabelTexture('green');
  const beerLabelAmberTex = createBeerLabelTexture('amber');
  const sparkleTex = createSparkleTexture();

  const initialCloth = clothTexByVariant[initialVariant === 'snooker' ? 'snooker' : '8ball'];

  // Shared PBR Materials
  const mats = {
    feltBed: new THREE.MeshPhysicalMaterial({
      map: initialCloth.bedMap,
      normalMap: initialCloth.normalMap,
      normalScale: new THREE.Vector2(0.62, 0.62),
      bumpMap: initialCloth.bumpMap,
      bumpScale: 0.0030,
      roughnessMap: initialCloth.roughnessMap,
      roughness: 0.94,
      metalness: 0.0,
      sheen: 0.62,
      sheenRoughness: 0.84,
      sheenColor: new THREE.Color(0x6ee7a8),
      envMapIntensity: 0.28,
      color: new THREE.Color(0xffffff),
    }),
    feltCushion: new THREE.MeshPhysicalMaterial({
      map: initialCloth.map,
      normalMap: initialCloth.normalMap,
      normalScale: new THREE.Vector2(0.48, 0.48),
      bumpMap: initialCloth.bumpMap,
      bumpScale: 0.0020,
      roughnessMap: initialCloth.roughnessMap,
      roughness: 0.93,
      metalness: 0.0,
      sheen: 0.58,
      sheenRoughness: 0.82,
      sheenColor: new THREE.Color(0x68e0a0),
      envMapIntensity: 0.30,
      color: new THREE.Color(0xebf5ee),
    }),
    jawFacingRubber: new THREE.MeshStandardMaterial({
      color: new THREE.Color(0x161413),
      roughness: 0.74,
      metalness: 0.04,
      envMapIntensity: 0.45,
    }),
    frameWood: new THREE.MeshPhysicalMaterial({
      map: walnutTex.map,
      bumpMap: walnutTex.bumpMap,
      bumpScale: 0.0018,
      roughnessMap: walnutTex.roughnessMap,
      color: new THREE.Color(0xdfb99c),
      roughness: 0.44,
      metalness: 0.03,
      clearcoat: 0.56,
      clearcoatRoughness: 0.26,
      reflectivity: 0.75,
      envMapIntensity: 0.62,
    }),
    mahoganyFrame: new THREE.MeshPhysicalMaterial({
      map: walnutTex.map,
      bumpMap: walnutTex.bumpMap,
      bumpScale: 0.0018,
      roughnessMap: walnutTex.roughnessMap,
      color: new THREE.Color(0xb66a54),
      roughness: 0.34,
      metalness: 0.04,
      clearcoat: 0.74,
      clearcoatRoughness: 0.18,
      reflectivity: 0.82,
      envMapIntensity: 0.72,
    }),
    apronWood: new THREE.MeshPhysicalMaterial({
      map: walnutTex.map,
      bumpMap: walnutTex.bumpMap,
      bumpScale: 0.0020,
      color: new THREE.Color(0x916c52),
      roughness: 0.40,
      metalness: 0.04,
      clearcoat: 0.58,
      clearcoatRoughness: 0.24,
      envMapIntensity: 0.80,
    }),
    mahoganyApron: new THREE.MeshPhysicalMaterial({
      map: walnutTex.map,
      bumpMap: walnutTex.bumpMap,
      bumpScale: 0.0020,
      color: new THREE.Color(0x7c3e2e),
      roughness: 0.32,
      metalness: 0.05,
      clearcoat: 0.72,
      clearcoatRoughness: 0.18,
      envMapIntensity: 0.86,
    }),
    revealDark: new THREE.MeshStandardMaterial({
      color: new THREE.Color(0x140e0b),
      roughness: 0.65,
      metalness: 0.08,
    }),
    legDark: new THREE.MeshPhysicalMaterial({
      map: walnutTex.map,
      color: new THREE.Color(0x4b3324),
      roughness: 0.38,
      metalness: 0.06,
      clearcoat: 0.42,
      clearcoatRoughness: 0.28,
    }),
    mahoganyLeg: new THREE.MeshPhysicalMaterial({
      map: walnutTex.map,
      color: new THREE.Color(0x5b281c),
      roughness: 0.30,
      metalness: 0.06,
      clearcoat: 0.65,
      clearcoatRoughness: 0.20,
    }),
    bronzeCasting: new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0x5c5042),
      roughnessMap: brushedBronzeTex,
      bumpMap: brushedBronzeTex,
      bumpScale: 0.0014,
      roughness: 0.34,
      metalness: 0.84,
      clearcoat: 0.22,
      clearcoatRoughness: 0.32,
      envMapIntensity: 1.10,
    }),
    brassTrim: new THREE.MeshStandardMaterial({
      color: new THREE.Color(0xc8a45a),
      roughnessMap: brushedBronzeTex,
      roughness: 0.28,
      metalness: 0.90,
      envMapIntensity: 1.20,
    }),
    snookerBrassJaw: new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0xdab664),
      roughnessMap: brushedBronzeTex,
      bumpMap: brushedBronzeTex,
      bumpScale: 0.0010,
      roughness: 0.24,
      metalness: 0.92,
      clearcoat: 0.32,
      clearcoatRoughness: 0.20,
      envMapIntensity: 1.32,
    }),
    pocketBlack: new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x010102),
      side: THREE.DoubleSide,
    }),
    pocketLeather: new THREE.MeshPhysicalMaterial({
      map: leatherTex.map,
      bumpMap: leatherTex.bumpMap,
      bumpScale: 0.0024,
      color: new THREE.Color(0xffffff),
      roughness: 0.56,
      metalness: 0.05,
      clearcoat: 0.22,
      clearcoatRoughness: 0.42,
      envMapIntensity: 0.72,
      side: THREE.DoubleSide,
    }),
    snookerCottonNet: new THREE.MeshStandardMaterial({
      color: new THREE.Color(0xdad1bc),
      roughness: 0.88,
      metalness: 0.0,
      wireframe: true,
    }),
    sightPearl: new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0xf2ecdc),
      roughness: 0.12,
      metalness: 0.10,
      clearcoat: 0.95,
      clearcoatRoughness: 0.06,
      iridescence: 0.55,
      iridescenceIOR: 1.35,
      envMapIntensity: 1.25,
    }),
    markingsOverlay: new THREE.MeshBasicMaterial({
      color: 0xe6f4ec,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
    lampShadeOuter: new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0x0d4f2b),
      roughness: 0.24,
      metalness: 0.18,
      clearcoat: 0.82,
      clearcoatRoughness: 0.14,
      side: THREE.FrontSide,
    }),
    lampShadeInner: new THREE.MeshStandardMaterial({
      color: new THREE.Color(0xfaf4e4),
      emissive: new THREE.Color(0xffdfa8),
      emissiveIntensity: 0.85,
      roughness: 0.45,
      side: THREE.BackSide,
    }),
    lampBulb: new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xfff4dd),
    }),
    chalkSide: new THREE.MeshStandardMaterial({
      map: chalkCubeTex.sideMap,
      roughness: 0.82,
      metalness: 0.0,
    }),
    chalkTop: new THREE.MeshStandardMaterial({
      map: chalkCubeTex.topMap,
      roughness: 0.94,
      metalness: 0.0,
    }),
    chalkBottom: new THREE.MeshStandardMaterial({
      color: new THREE.Color(0x14448c),
      roughness: 0.86,
      metalness: 0.0,
    }),
    chalkSmudge: new THREE.MeshBasicMaterial({
      map: chalkSmudgeTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
  };

  // 3. Dynamic Table Group + Overhead 3-Shade Lamp Group
  const tableGroup = new THREE.Group();
  tableGroup.name = 'BilliardTable';
  scene.add(tableGroup);

  const tableStructureGroup = new THREE.Group();
  tableStructureGroup.name = 'TableStructure';
  tableGroup.add(tableStructureGroup);

  const overheadLampGroup = new THREE.Group();
  overheadLampGroup.name = 'OverheadThreeShadeLamp';
  scene.add(overheadLampGroup);

  let currentSpec = resolveVariantSpec(initialVariant);
  let visualPockets = computeVisualPockets(currentSpec);

  // Build / Rebuild Complete 9ft WPA or 12ft WPBSA Tournament Table + Scaled 3-Shade Lamp
  function rebuildTableForSpec(spec) {
    disposeGroupGeometries(tableStructureGroup);
    disposeGroupGeometries(overheadLampGroup);

    const isSnooker = spec.variant === 'snooker';
    const halfW = spec.halfW;
    const halfH = spec.halfH;
    const cornerMouth = spec.cornerMouth ?? (spec.pocketMouthCorner / Math.SQRT2);
    const sideMouthHalf = spec.sideMouthHalf ?? (spec.pocketMouthSide / 2);
    const knuckleR = spec.knuckleR ?? (isSnooker ? 0.024 : 0.013);
    const cushH = isSnooker ? 0.0385 : 0.041;

    visualPockets = computeVisualPockets(spec);

    const outerHalfW = halfW + CUSH_D + RAIL_W;
    const outerHalfH = halfH + CUSH_D + RAIL_W;
    const outerW = outerHalfW * 2;
    const outerH = outerHalfH * 2;

    const railWoodMat = isSnooker ? mats.mahoganyFrame : mats.frameWood;
    const apronMat = isSnooker ? mats.mahoganyApron : mats.apronWood;
    const castingMat = isSnooker ? mats.snookerBrassJaw : mats.bronzeCasting;

    // 3a. Legs: 4 Solid Walnut Pedestal Legs (9ft WPA) vs 8 Turned Mahogany Legs (12ft WPBSA)
    if (isSnooker) {
      const turnedLegGeo = createTurnedSnookerLegGeo();
      const brassCapGeo = new THREE.CylinderGeometry(0.050, 0.056, 0.036, 20);
      const legXs = [-outerW * 0.43, -outerW * 0.145, outerW * 0.145, outerW * 0.43];
      const legZs = [-outerH * 0.37, outerH * 0.37];
      for (const lx of legXs) {
        for (const lz of legZs) {
          const leg = new THREE.Mesh(turnedLegGeo, mats.mahoganyLeg);
          leg.position.set(lx, FLOOR_Y + 0.032, lz);
          leg.castShadow = true;
          leg.receiveShadow = true;
          tableStructureGroup.add(leg);

          const foot = new THREE.Mesh(brassCapGeo, mats.brassTrim);
          foot.position.set(lx, FLOOR_Y + 0.018, lz);
          tableStructureGroup.add(foot);
        }
      }
    } else {
      const legGeo = new THREE.BoxGeometry(0.138, 0.62, 0.138);
      const legCollarGeo = new THREE.BoxGeometry(0.146, 0.014, 0.146);
      const footGeo = new THREE.CylinderGeometry(0.058, 0.066, 0.042, 24);
      const legOffsets = [
        [-outerW * 0.40, -0.47, -outerH * 0.36],
        [ outerW * 0.40, -0.47, -outerH * 0.36],
        [-outerW * 0.40, -0.47,  outerH * 0.36],
        [ outerW * 0.40, -0.47,  outerH * 0.36],
      ];
      for (const [lx, ly, lz] of legOffsets) {
        const leg = new THREE.Mesh(legGeo, mats.legDark);
        leg.position.set(lx, ly, lz);
        leg.castShadow = true;
        leg.receiveShadow = true;
        tableStructureGroup.add(leg);

        const collar = new THREE.Mesh(legCollarGeo, mats.brassTrim);
        collar.position.set(lx, -0.74, lz);
        tableStructureGroup.add(collar);

        const foot = new THREE.Mesh(footGeo, mats.brassTrim);
        foot.position.set(lx, -0.78, lz);
        tableStructureGroup.add(foot);
      }
    }

    // 3b. Slate & Baize Bed with 6 Exact Pocket Openings (y = 0)
    const bed = new THREE.Mesh(createFeltBedWithPocketHoles(spec, visualPockets), mats.feltBed);
    bed.receiveShadow = true;
    tableStructureGroup.add(bed);

    // 3c. Millimeter-Accurate Variant Markings Overlay (WPBSA D-zone + 6 spots vs WPA headstring)
    if (isSnooker) {
      const baulkLineGeo = new THREE.PlaneGeometry(0.0020, spec.tableH - 0.016);
      baulkLineGeo.rotateX(-Math.PI / 2);
      const baulkLine = new THREE.Mesh(baulkLineGeo, mats.markingsOverlay);
      baulkLine.position.set(spec.baulkX, 0.00045, 0);
      baulkLine.renderOrder = 1;
      tableStructureGroup.add(baulkLine);

      // Semi-circle D-zone extending into x <= baulkX (radius = 0.292m)
      const dRingGeo = new THREE.RingGeometry(spec.dRadius - 0.0011, spec.dRadius + 0.0011, 48, 1, Math.PI * 0.5, Math.PI);
      dRingGeo.rotateX(-Math.PI / 2);
      const dRing = new THREE.Mesh(dRingGeo, mats.markingsOverlay);
      dRing.position.set(spec.baulkX, 0.00046, 0);
      dRing.renderOrder = 1;
      tableStructureGroup.add(dRing);

      // 6 official WPBSA color spots
      const spotGeo = new THREE.RingGeometry(0.0030, 0.0048, 20);
      spotGeo.rotateX(-Math.PI / 2);
      for (const sp of Object.values(spec.spots || {})) {
        if (!sp) continue;
        const sm = new THREE.Mesh(spotGeo, mats.markingsOverlay);
        sm.position.set(sp.x, 0.00048, sp.z);
        sm.renderOrder = 1;
        tableStructureGroup.add(sm);
      }
    } else {
      const headLineGeo = new THREE.PlaneGeometry(0.0018, spec.tableH - 0.016);
      headLineGeo.rotateX(-Math.PI / 2);
      const headLine = new THREE.Mesh(headLineGeo, mats.markingsOverlay);
      headLine.position.set(spec.headStringX, 0.00042, 0);
      headLine.renderOrder = 1;
      tableStructureGroup.add(headLine);
    }

    // 3d. Under-cabinet Apron, Brass Trim & Perimeter Shadow Reveal
    const revealH = 0.135;
    const revealY = -0.084;
    const revealLongGeo = new THREE.BoxGeometry(outerW - 0.04, revealH, 0.022);
    const revealShortGeo = new THREE.BoxGeometry(0.022, revealH, outerH - 0.08);
    for (const sz of [-1, 1]) {
      const rb = new THREE.Mesh(revealLongGeo, mats.revealDark);
      rb.position.set(0, revealY, sz * (outerHalfH - 0.022));
      tableStructureGroup.add(rb);
    }
    for (const sx of [-1, 1]) {
      const rb = new THREE.Mesh(revealShortGeo, mats.revealDark);
      rb.position.set(sx * (outerHalfW - 0.022), revealY, 0);
      tableStructureGroup.add(rb);
    }

    const apronH = isSnooker ? 0.185 : 0.15;
    const apronY = isSnooker ? -0.244 : -0.228;
    const apron = new THREE.Mesh(
      new THREE.BoxGeometry(outerW - 0.06, apronH, outerH - 0.06),
      apronMat
    );
    apron.position.set(0, apronY, 0);
    apron.castShadow = true;
    apron.receiveShadow = true;
    tableStructureGroup.add(apron);

    const apronTrim = new THREE.Mesh(
      new THREE.BoxGeometry(outerW - 0.052, 0.011, outerH - 0.052),
      mats.brassTrim
    );
    apronTrim.position.set(0, apronY - apronH * 0.5 + 0.010, 0);
    tableStructureGroup.add(apronTrim);

    if (isSnooker) {
      // Upper mahogany cabinet molding trim band
      const upperTrim = new THREE.Mesh(
        new THREE.BoxGeometry(outerW - 0.050, 0.008, outerH - 0.050),
        mats.brassTrim
      );
      upperTrim.position.set(0, apronY + apronH * 0.5 - 0.012, 0);
      tableStructureGroup.add(upperTrim);
    }

    // 3e. Parametric Corner Castings, Side Pocket Irons & Segmented Chamfered Outer Rails
    const cornerPkRef = visualPockets.find((p) => p.corner);
    const sidePkRef = visualPockets.find((p) => !p.corner);

    const uIn = halfW + CUSH_D;
    const vIn = halfH + CUSH_D;
    const pCx = Math.abs(cornerPkRef.vx);
    const pCz = Math.abs(cornerPkRef.vz);
    const cCutR = cornerPkRef.castR;
    const dxCornerCut = Math.sqrt(Math.max(0.0001, cCutR * cCutR - (vIn - pCz) * (vIn - pCz)));
    const dyCornerCut = Math.sqrt(Math.max(0.0001, cCutR * cCutR - (uIn - pCx) * (uIn - pCx)));
    const uStart = pCx - dxCornerCut - 0.022;
    const vStart = pCz - dyCornerCut - 0.022;

    const sCutR = sidePkRef.castR;
    const pCzSide = Math.abs(sidePkRef.vz);
    const dxSideCut = Math.sqrt(Math.max(0.0001, sCutR * sCutR - (vIn - pCzSide) * (vIn - pCzSide)));
    const sideHalfSpan = dxSideCut + 0.024;

    const longRailLen = Math.max(0.2, (uStart - sideHalfSpan) + 0.006);
    const longRailMidX = (uStart + sideHalfSpan) * 0.5;
    const longRailCenterZ = halfH + CUSH_D + RAIL_W * 0.5;
    const longRailGeo = createChamferedRailGeo(longRailLen, RAIL_W, RAIL_TOP_Y, RAIL_BOT_Y);

    const longRailDefs = [
      { pos: [-longRailMidX, 0, -longRailCenterZ], rotY: Math.PI },
      { pos: [ longRailMidX, 0, -longRailCenterZ], rotY: Math.PI },
      { pos: [-longRailMidX, 0,  longRailCenterZ], rotY: 0 },
      { pos: [ longRailMidX, 0,  longRailCenterZ], rotY: 0 },
    ];
    for (const rd of longRailDefs) {
      const m = new THREE.Mesh(longRailGeo, railWoodMat);
      m.position.set(...rd.pos);
      m.rotation.y = rd.rotY;
      m.castShadow = true;
      m.receiveShadow = true;
      tableStructureGroup.add(m);
    }

    const shortRailLen = Math.max(0.2, vStart * 2 + 0.006);
    const shortRailCenterX = halfW + CUSH_D + RAIL_W * 0.5;
    const shortRailGeo = createChamferedRailGeo(shortRailLen, RAIL_W, RAIL_TOP_Y, RAIL_BOT_Y);

    const shortRailDefs = [
      { pos: [-shortRailCenterX, 0, 0], rotY: -Math.PI / 2 },
      { pos: [ shortRailCenterX, 0, 0], rotY:  Math.PI / 2 },
    ];
    for (const rd of shortRailDefs) {
      const m = new THREE.Mesh(shortRailGeo, railWoodMat);
      m.position.set(...rd.pos);
      m.rotation.y = rd.rotY;
      m.castShadow = true;
      m.receiveShadow = true;
      tableStructureGroup.add(m);
    }

    // 3f. Six Cushions & 12 Jaws (Exact Physics Alignment: K66 Beveled Pool vs L77 Rounded Snooker)
    const cornerLongA = halfW - cornerMouth;
    const cornerLongB = halfW - 0.022;
    const cornerJawOutZ = halfH + 0.056;

    const cornerShortA = halfH - cornerMouth;
    const cornerShortB = halfH - 0.022;
    const cornerJawOutX = halfW + 0.056;

    const sideA = sideMouthHalf;
    const sideB = sideMouthHalf - 0.012;
    const sideJawOutZ = halfH + 0.058;

    const longBackZ = halfH + CUSH_D + 0.002;
    const shortBackX = halfW + CUSH_D + 0.002;

    const cushionSpecs = [
      {
        B0: [-cornerLongB, -cornerJawOutZ],
        A0: [-cornerLongA, -halfH],
        A1: [-sideA,       -halfH],
        B1: [-sideB,       -sideJawOutZ],
        axis: 'z',
        back: -longBackZ,
      },
      {
        B0: [ sideB,       -sideJawOutZ],
        A0: [ sideA,       -halfH],
        A1: [ cornerLongA, -halfH],
        B1: [ cornerLongB, -cornerJawOutZ],
        axis: 'z',
        back: -longBackZ,
      },
      {
        B0: [ cornerLongB,  cornerJawOutZ],
        A0: [ cornerLongA,  halfH],
        A1: [ sideA,        halfH],
        B1: [ sideB,        sideJawOutZ],
        axis: 'z',
        back:  longBackZ,
      },
      {
        B0: [-sideB,        sideJawOutZ],
        A0: [-sideA,        halfH],
        A1: [-cornerLongA,  halfH],
        B1: [-cornerLongB,  cornerJawOutZ],
        axis: 'z',
        back:  longBackZ,
      },
      {
        B0: [-cornerJawOutX,  cornerShortB],
        A0: [-halfW,          cornerShortA],
        A1: [-halfW,         -cornerShortA],
        B1: [-cornerJawOutX, -cornerShortB],
        axis: 'x',
        back: -shortBackX,
      },
      {
        B0: [ cornerJawOutX, -cornerShortB],
        A0: [ halfW,         -cornerShortA],
        A1: [ halfW,          cornerShortA],
        B1: [ cornerJawOutX,  cornerShortB],
        axis: 'x',
        back:  shortBackX,
      },
    ];

    const jawLinerMat = isSnooker ? mats.snookerBrassJaw : mats.jawFacingRubber;
    const jawStartFrac = isSnooker ? 0.56 : 0.34;
    for (const cs of cushionSpecs) {
      tableStructureGroup.add(
        createSweptCushionMesh(cs.B0, cs.A0, cs.A1, cs.B1, cs.axis, cs.back, knuckleR, cushH, mats.feltCushion)
      );

      const dx0 = cs.A0[0] - cs.B0[0];
      const dz0 = cs.A0[1] - cs.B0[1];
      const l0 = Math.hypot(dx0, dz0);
      tableStructureGroup.add(createJawFacingLiner(cs.A0, cs.B0, -dz0 / l0, dx0 / l0, cushH, jawLinerMat, jawStartFrac));

      const dx1 = cs.B1[0] - cs.A1[0];
      const dz1 = cs.B1[1] - cs.A1[1];
      const l1 = Math.hypot(dx1, dz1);
      tableStructureGroup.add(createJawFacingLiner(cs.A1, cs.B1, -dz1 / l1, dx1 / l1, cushH, jawLinerMat, jawStartFrac));
    }

    // 3g. Six Pocket Assemblies (Beveled Pool Drop Wells vs Rounded Brass Snooker Jaws + Net)
    const pocketDepth = 0.148;
    for (const pk of visualPockets) {
      const g = new THREE.Group();
      const r = pk.holeR;

      const well = new THREE.Mesh(
        new THREE.CylinderGeometry(r * 1.005, r * 0.90, pocketDepth, 32, 1, true),
        mats.pocketBlack
      );
      well.position.y = -pocketDepth * 0.5 + 0.0005;

      const bottomGeo = new THREE.CircleGeometry(r * 0.94, 28);
      bottomGeo.rotateX(-Math.PI / 2);
      const bottom = new THREE.Mesh(bottomGeo, mats.pocketBlack);
      bottom.position.y = -pocketDepth + 0.002;

      const lipGeo = new THREE.RingGeometry(r * 0.97, r * 1.05, 32);
      lipGeo.rotateX(-Math.PI / 2);
      const lip = new THREE.Mesh(lipGeo, isSnooker ? mats.snookerBrassJaw : mats.jawFacingRubber);
      lip.position.y = 0.0006;

      const shieldH = isSnooker ? 0.052 : 0.056;
      const shieldArc = pk.corner ? Math.PI * 1.08 : Math.PI * 0.96;
      const shield = new THREE.Mesh(
        new THREE.CylinderGeometry(pk.shieldR, pk.shieldR * 0.985, shieldH, 28, 1, true, 0, shieldArc),
        mats.pocketLeather
      );
      shield.position.y = shieldH * 0.5 - 0.003;
      shield.castShadow = true;
      shield.receiveShadow = true;

      const rimGeo = new THREE.TorusGeometry(pk.shieldR, isSnooker ? 0.0048 : 0.0042, 10, 28, shieldArc);
      rimGeo.rotateX(Math.PI / 2);
      const rim = new THREE.Mesh(rimGeo, isSnooker ? mats.snookerBrassJaw : mats.pocketLeather);
      rim.position.y = shieldH - 0.003;
      rim.castShadow = true;

      if (pk.corner) {
        const sx = Math.sign(pk.x);
        const sz = Math.sign(pk.z);
        shield.rotation.y = Math.atan2(sx, sz) - shieldArc * 0.5;
        rim.rotation.y = shieldArc * 0.5 - Math.atan2(sz, sx);
        tableStructureGroup.add(createCornerCastingMesh(sx, sz, spec, pk, uStart, vStart, castingMat));
      } else {
        const sz = Math.sign(pk.z);
        shield.rotation.y = (sz > 0 ? 0 : Math.PI) - shieldArc * 0.5;
        rim.rotation.y = shieldArc * 0.5 - Math.atan2(sz, 0);
        tableStructureGroup.add(createSidePocketIronMesh(sz, spec, pk, sideHalfSpan, castingMat));
      }

      if (isSnooker) {
        // Rounded brass inner jaw collar + traditional hanging Snooker pocket net basket
        const brassInnerTorusGeo = new THREE.TorusGeometry(r + 0.0022, 0.0028, 10, 28);
        brassInnerTorusGeo.rotateX(Math.PI / 2);
        const brassInnerTorus = new THREE.Mesh(brassInnerTorusGeo, mats.snookerBrassJaw);
        brassInnerTorus.position.y = 0.0014;
        g.add(brassInnerTorus);

        const netGeo = new THREE.CylinderGeometry(r * 0.94, r * 0.72, 0.14, 14, 5, true);
        const netMesh = new THREE.Mesh(netGeo, mats.snookerCottonNet);
        netMesh.position.y = -0.145;
        g.add(netMesh);
      }

      g.add(well, bottom, lip, shield, rim);
      g.position.set(pk.vx, 0, pk.vz);
      tableStructureGroup.add(g);
    }

    // 3h. Rail Sights (18 Mother-of-Pearl Diamonds on WPA 9ft Pool vs Brass Studs on WPBSA 12ft Snooker)
    const sightY = RAIL_TOP_Y + 0.0004;
    if (!isSnooker) {
      const bezelGeoLong = createDiamondSightGeo(0.0104, 0.0056, 0.0010);
      const pearlGeoLong = createDiamondSightGeo(0.0080, 0.0042, 0.0014);
      const bezelGeoShort = createDiamondSightGeo(0.0104, 0.0056, 0.0010);
      const pearlGeoShort = createDiamondSightGeo(0.0080, 0.0042, 0.0014);
      bezelGeoShort.rotateY(Math.PI / 2);
      pearlGeoShort.rotateY(Math.PI / 2);

      const longSightXs = [
        -halfW * 0.75, -halfW * 0.5, -halfW * 0.25,
         halfW * 0.25,  halfW * 0.5,  halfW * 0.75,
      ];
      const shortSightZs = [-halfH * 0.5, 0, halfH * 0.5];

      for (const sx of longSightXs) {
        for (const sz of [-longRailCenterZ, longRailCenterZ]) {
          const b = new THREE.Mesh(bezelGeoLong, mats.brassTrim);
          b.position.set(sx, sightY, sz);
          const p = new THREE.Mesh(pearlGeoLong, mats.sightPearl);
          p.position.set(sx, sightY + 0.00025, sz);
          tableStructureGroup.add(b, p);
        }
      }
      for (const sz of shortSightZs) {
        for (const sx of [-shortRailCenterX, shortRailCenterX]) {
          const b = new THREE.Mesh(bezelGeoShort, mats.brassTrim);
          b.position.set(sx, sightY, sz);
          const p = new THREE.Mesh(pearlGeoShort, mats.sightPearl);
          p.position.set(sx, sightY + 0.00025, sz);
          tableStructureGroup.add(b, p);
        }
      }
    } else {
      // Subtle classic brass medallion pins along WPBSA Snooker mahogany rails
      const studGeo = new THREE.CylinderGeometry(0.0038, 0.0038, 0.0012, 16);
      for (const sx of [-halfW * 0.66, -halfW * 0.33, halfW * 0.33, halfW * 0.66]) {
        for (const sz of [-longRailCenterZ, longRailCenterZ]) {
          const stud = new THREE.Mesh(studGeo, mats.brassTrim);
          stud.position.set(sx, sightY, sz);
          tableStructureGroup.add(stud);
        }
      }
    }

    // 3i. Physical 3D Blue Chalk Cubes on Opposite Table Rail Corners + Powdery Chalk Smudges
    const chalkSize = 0.0235;
    const chalkGeo = new THREE.BoxGeometry(chalkSize, chalkSize, chalkSize);
    const smudgeGeo = new THREE.PlaneGeometry(0.068, 0.068);
    smudgeGeo.rotateX(-Math.PI / 2);

    const chalkMats = [
      mats.chalkSide,
      mats.chalkSide,
      mats.chalkTop,
      mats.chalkBottom,
      mats.chalkSide,
      mats.chalkSide,
    ];

    const chalkPlacements = [
      { x: -(uStart - 0.10), z:  longRailCenterZ + 0.004, rotY:  0.34 },
      { x:  (uStart - 0.12), z: -longRailCenterZ - 0.004, rotY: -0.46 },
    ];
    for (const cp of chalkPlacements) {
      const cube = new THREE.Mesh(chalkGeo, chalkMats);
      cube.name = 'RailChalkCube';
      cube.position.set(cp.x, RAIL_TOP_Y + chalkSize * 0.5, cp.z);
      cube.rotation.y = cp.rotY;
      cube.castShadow = true;
      cube.receiveShadow = true;
      tableStructureGroup.add(cube);

      const smudge = new THREE.Mesh(smudgeGeo, mats.chalkSmudge);
      smudge.position.set(cp.x + 0.004, RAIL_TOP_Y + 0.00055, cp.z - 0.003);
      smudge.rotation.y = cp.rotY * 1.4;
      smudge.renderOrder = 2;
      tableStructureGroup.add(smudge);
    }

    // 3j. 3-Shade Overhead Tournament Lamp Fixture Scaled Dynamically to 9ft vs 12ft
    const shadeSpan = halfW * 0.58;
    const barLen = shadeSpan * 2.26;
    const rodLen = Math.max(0.25, CEILING_Y - LAMP_Y);
    const rodSpan = shadeSpan * 0.72;

    // Horizontal brass spreader bar
    const barGeo = new THREE.CylinderGeometry(0.014, 0.014, barLen, 16);
    barGeo.rotateZ(Math.PI * 0.5);
    const barMesh = new THREE.Mesh(barGeo, mats.brassTrim);
    barMesh.position.set(0, LAMP_Y + 0.14, 0);
    overheadLampGroup.add(barMesh);

    // Decorative brass end finials on spreader bar
    const finialGeo = new THREE.SphereGeometry(0.022, 14, 12);
    for (const sx of [-1, 1]) {
      const fin = new THREE.Mesh(finialGeo, mats.brassTrim);
      fin.position.set(sx * (barLen * 0.5 + 0.012), LAMP_Y + 0.14, 0);
      overheadLampGroup.add(fin);
    }

    // Two vertical suspension rods + ceiling canopy plates
    const suspRodGeo = new THREE.CylinderGeometry(0.009, 0.009, rodLen, 12);
    const canopyGeo = new THREE.CylinderGeometry(0.068, 0.052, 0.032, 18);
    for (const sx of [-1, 1]) {
      const rx = sx * rodSpan;
      const rod = new THREE.Mesh(suspRodGeo, mats.brassTrim);
      rod.position.set(rx, LAMP_Y + 0.14 + rodLen * 0.5, 0);
      overheadLampGroup.add(rod);

      const canopy = new THREE.Mesh(canopyGeo, mats.brassTrim);
      canopy.position.set(rx, CEILING_Y - 0.016, 0);
      overheadLampGroup.add(canopy);
    }

    // Three fluted emerald-green & brass billiard lamp shades scaled gently for 9ft vs 12ft
    const shadeScale = isSnooker ? 1.18 : 1.0;
    const shadeOuterGeo = new THREE.ConeGeometry(0.22 * shadeScale, 0.16 * shadeScale, 28, 1, true);
    const shadeInnerGeo = new THREE.ConeGeometry(0.214 * shadeScale, 0.156 * shadeScale, 28, 1, true);
    const shadeCrownGeo = new THREE.CylinderGeometry(0.032 * shadeScale, 0.048 * shadeScale, 0.045, 18);
    const shadeRimGeo = new THREE.TorusGeometry(0.22 * shadeScale, 0.007, 10, 32);
    shadeRimGeo.rotateX(Math.PI * 0.5);
    const bulbGeo = new THREE.SphereGeometry(0.048 * shadeScale, 16, 12);

    const shadeXs = [-shadeSpan, 0, shadeSpan];
    for (let i = 0; i < 3; i++) {
      const sx = shadeXs[i];
      const sg = new THREE.Group();
      sg.position.set(sx, LAMP_Y, 0);

      const outer = new THREE.Mesh(shadeOuterGeo, mats.lampShadeOuter);
      const inner = new THREE.Mesh(shadeInnerGeo, mats.lampShadeInner);
      const crown = new THREE.Mesh(shadeCrownGeo, mats.brassTrim);
      crown.position.y = 0.095 * shadeScale;
      const rim = new THREE.Mesh(shadeRimGeo, mats.brassTrim);
      rim.position.y = -0.078 * shadeScale;
      const bulb = new THREE.Mesh(bulbGeo, mats.lampBulb);
      bulb.position.y = -0.025 * shadeScale;

      sg.add(outer, inner, crown, rim, bulb);
      overheadLampGroup.add(sg);

      // Keep the 3 SpotLights aligned directly with the 3 lamp shades!
      const spot = shadeSpots[i];
      spot.position.set(sx, isSnooker ? 1.78 : 1.60, 0.0);
      spot.target.position.set(sx * 0.88, 0.0, 0.0);
      spot.distance = isSnooker ? 6.4 : 5.0;
      spot.angle = isSnooker ? Math.PI * 0.40 : Math.PI * 0.35;
      spot.target.updateMatrixWorld();
    }

    // Scale keyLight shadow frustum so crisp shadows span full 9ft or 12ft playing surface
    keyLight.shadow.camera.left = -(halfW + 0.36);
    keyLight.shadow.camera.right = halfW + 0.36;
    keyLight.shadow.camera.top = halfH + 0.36;
    keyLight.shadow.camera.bottom = -(halfH + 0.36);
    keyLight.shadow.camera.updateProjectionMatrix();

    // Update clutch spotlight height & cone scale slightly for 9ft vs 12ft
    clutchSpot.position.y = isSnooker ? 2.55 : 2.35;
    clutchCone.position.y = clutchSpot.position.y;
  }

  // 4. Dual Variant Ball Pools (16 WPA 9ft Pool + 22 WPBSA 12ft Snooker Balls)
  function buildBallPool(variantName, count, radius, texFactory) {
    const geo = new THREE.SphereGeometry(radius, 48, 36);
    const shGeo = new THREE.PlaneGeometry(radius * 2.62, radius * 2.62);
    shGeo.rotateX(-Math.PI / 2);

    const meshes = new Array(count);
    const shadows = new Array(count);
    const ballsGrp = new THREE.Group();
    ballsGrp.name = `BilliardBalls_${variantName}`;
    const shadowsGrp = new THREE.Group();
    shadowsGrp.name = `BallContactShadows_${variantName}`;

    const initPositions = getSafeInitialRack(variantName);
    const initById = new Map(initPositions.map((p) => [p.id, p]));

    for (let id = 0; id < count; id++) {
      const tex = texFactory(id);
      const isCueBall = id === 0;
      const isBlackBall = (variantName === '8ball' && id === 8) || (variantName === 'snooker' && id === 21);
      const mat = new THREE.MeshPhysicalMaterial({
        map: tex,
        roughness: 0.11,
        metalness: 0.0,
        clearcoat: 1.0,
        clearcoatRoughness: 0.038,
        ior: 1.58,
        reflectivity: 0.95,
        envMapIntensity: isCueBall ? 1.42 : (isBlackBall ? 1.52 : 1.48),
      });

      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.ballId = id;

      const p = initById.get(id) || { x: 0, z: 0 };
      mesh.position.set(p.x, radius, p.z);
      if (variantName === '8ball' && id === 8) {
        mesh.rotation.set(-0.35, -Math.PI * 0.5, 0);
      }
      ballsGrp.add(mesh);
      meshes[id] = mesh;

      const shMesh = new THREE.Mesh(
        shGeo,
        new THREE.MeshBasicMaterial({
          map: contactShadowTex,
          transparent: true,
          opacity: 0.96,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -1,
        })
      );
      shMesh.position.set(p.x, 0.0006, p.z);
      shMesh.renderOrder = 2;
      shadowsGrp.add(shMesh);
      shadows[id] = shMesh;
    }

    scene.add(shadowsGrp);
    scene.add(ballsGrp);

    return { meshes, shadows, ballsGrp, shadowsGrp, radius, count };
  }

  const ballPools = {
    '8ball': buildBallPool('8ball', 16, POOL_BALL_RADIUS, createBallTexture),
    snooker: buildBallPool('snooker', 22, SNOOKER_BALL_RADIUS, createSnookerBallTexture),
  };

  let currentVariant = '8ball';
  let currentRadius = POOL_BALL_RADIUS;
  let activePool = ballPools['8ball'];

  // 5. Custom Tapered Cue Stick + Per-Cue Butt Texture Cache
  const cueParts = buildCueStick(mapleWoodTex, defaultCueButtTex);
  const { cueGroup, cueRearGroup, cueMidShaftGroup, cueTipShaftGroup, cueMeshes, materials: cueMats } = cueParts;
  cueGroup.visible = false;
  scene.add(cueGroup);

  // 5b. Articulated 3D Player Hands (Left Bridge Hand + Right Grip Hand)
  const playerHands = createPlayerHands();
  scene.add(playerHands.group);

  // 5c. Blue Chalk Dust Particle System (Pooled floating powder motes)
  const chalkDustGroup = new THREE.Group();
  chalkDustGroup.name = 'ChalkDustParticles';
  scene.add(chalkDustGroup);

  const MAX_CHALK_MOTES = 64;
  const chalkMotes = [];
  for (let i = 0; i < MAX_CHALK_MOTES; i++) {
    const sMat = new THREE.SpriteMaterial({
      map: chalkDustTex,
      color: new THREE.Color(0x9ed4ff),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    const sprite = new THREE.Sprite(sMat);
    sprite.visible = false;
    sprite.renderOrder = 8;
    chalkDustGroup.add(sprite);
    chalkMotes.push({
      sprite,
      active: false,
      age: 0,
      life: 1,
      vx: 0,
      vy: 0,
      vz: 0,
      startScale: 0.01,
      endScale: 0.04,
      baseOpacity: 0.65,
      swirlSeed: i * 1.73,
    });
  }
  let nextMoteCursor = 0;

  function triggerChalkDust(worldPos, intensity = 1) {
    const amp = clamp(Number.isFinite(intensity) ? intensity : 1, 0.25, 2.5);
    const ox = Number.isFinite(worldPos?.x) ? worldPos.x : (cueGroup.position.x || 0);
    const oy = Number.isFinite(worldPos?.y) ? worldPos.y : (cueGroup.position.y || 0.04);
    const oz = Number.isFinite(worldPos?.z) ? worldPos.z : (cueGroup.position.z || 0);

    const count = Math.min(MAX_CHALK_MOTES, Math.round(24 * amp));
    for (let i = 0; i < count; i++) {
      const m = chalkMotes[nextMoteCursor];
      nextMoteCursor = (nextMoteCursor + 1) % MAX_CHALK_MOTES;

      const theta = Math.random() * Math.PI * 2;
      const phi = (Math.random() - 0.35) * Math.PI * 0.65;
      const speed = (0.045 + Math.random() * 0.145) * (0.7 + 0.45 * amp);

      m.active = true;
      m.age = 0;
      m.life = 0.85 + Math.random() * 0.85;
      m.vx = Math.cos(theta) * Math.cos(phi) * speed;
      m.vy = (0.035 + Math.sin(phi) * 0.065 + Math.random() * 0.05) * (0.75 + 0.35 * amp);
      m.vz = Math.sin(theta) * Math.cos(phi) * speed;
      m.startScale = 0.008 + Math.random() * 0.010;
      m.endScale = (0.032 + Math.random() * 0.036) * (0.85 + 0.25 * amp);
      m.baseOpacity = clamp((0.42 + Math.random() * 0.34) * Math.min(1.25, amp), 0.2, 0.85);

      m.sprite.position.set(
        ox + (Math.random() - 0.5) * 0.018,
        oy + (Math.random() - 0.5) * 0.014,
        oz + (Math.random() - 0.5) * 0.018
      );
      m.sprite.scale.setScalar(m.startScale);
      m.sprite.material.opacity = m.baseOpacity;
      m.sprite.visible = true;
    }
  }

  function updateChalkDust(dt) {
    if (dt <= 0) return;
    const drag = Math.exp(-dt * 2.6);
    for (let i = 0; i < MAX_CHALK_MOTES; i++) {
      const m = chalkMotes[i];
      if (!m.active) continue;
      m.age += dt;
      if (m.age >= m.life) {
        m.active = false;
        m.sprite.visible = false;
        continue;
      }
      const t = m.age / m.life;
      m.vx *= drag;
      m.vz *= drag;
      m.vy = m.vy * drag - 0.022 * dt; // delicate chalk powder settling

      const swirl = Math.sin(m.age * 3.8 + m.swirlSeed) * 0.014 * dt;
      m.sprite.position.x += m.vx * dt + swirl;
      m.sprite.position.y = Math.max(0.004, m.sprite.position.y + m.vy * dt);
      m.sprite.position.z += m.vz * dt - swirl * 0.7;

      const scale = lerp(m.startScale, m.endScale, 1 - Math.pow(1 - t, 2.2));
      m.sprite.scale.setScalar(scale);

      const fadeIn = Math.min(1, t * 7.5);
      const fadeOut = Math.pow(1 - t, 1.55);
      m.sprite.material.opacity = m.baseOpacity * fadeIn * fadeOut;
    }
  }

  // 5d. Dramatic Clutch Spotlight Controller
  function setSpotlightMode(active, targetPos = null) {
    spotlightActive = Boolean(active);
    if (targetPos && Number.isFinite(targetPos.x) && Number.isFinite(targetPos.z)) {
      spotlightTargetGoal.set(
        clamp(targetPos.x, -currentSpec.halfW, currentSpec.halfW),
        Number.isFinite(targetPos.y) ? targetPos.y : 0,
        clamp(targetPos.z, -currentSpec.halfH, currentSpec.halfH)
      );
    } else if (!spotlightActive) {
      spotlightTargetGoal.set(0, 0, 0);
    }
  }

  function updateSpotlightRig(dt) {
    const step = dt > 0 ? (1 - Math.exp(-dt * 3.6)) : 1;
    spotlightBlend = lerp(spotlightBlend, spotlightActive ? 1 : 0, step);
    spotlightTargetCurr.lerp(spotlightTargetGoal, dt > 0 ? (1 - Math.exp(-dt * 4.5)) : 1);

    const b = spotlightBlend;
    hemiLight.intensity = lerp(BASE_HEMI, 0.13, b);
    keyLight.intensity = lerp(BASE_KEY, 1.18, b);
    warmRim.intensity = lerp(BASE_RIM, 0.09, b);
    coolFill.intensity = lerp(BASE_COOL, 0.05, b);

    const shadeInt = lerp(BASE_SHADE, 1.05, b);
    for (let i = 0; i < shadeSpots.length; i++) {
      shadeSpots[i].intensity = shadeInt;
    }

    scene.background.lerpColors(normalBgColor, clutchBgColor, b);
    if (scene.fog) {
      scene.fog.color.copy(scene.background);
    }

    // Focus warm overhead clutch beam & soft volumetric light cone onto target
    clutchSpot.intensity = b * 6.2;
    clutchSpot.target.position.copy(spotlightTargetCurr);
    clutchSpot.target.updateMatrixWorld();

    if (b > 0.01) {
      clutchCone.visible = true;
      clutchConeMat.opacity = b * 0.048;
      coneAimVec.subVectors(spotlightTargetCurr, clutchCone.position);
      const dist = Math.max(0.5, coneAimVec.length());
      clutchCone.scale.set(1, dist / 2.42, 1);
      clutchCone.quaternion.setFromUnitVectors(negYAxis, coneAimVec.normalize());
    } else {
      clutchCone.visible = false;
      clutchConeMat.opacity = 0;
    }

    barScene.setSpotlightDim?.(b);
  }

  // 5e. 3D Beer Bottle Obstacles (setObstacles & knockBottle) + Golden Pocket Halo (setGoldenPocket)
  const obstaclesGroup = new THREE.Group();
  obstaclesGroup.name = 'TableObstacles';
  scene.add(obstaclesGroup);

  const obstacleMap = new Map();
  let obstacleList = [];

  // Shared materials for realistic green/amber glass beer bottles
  const bottleMats = {
    greenGlass: new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0x136a30),
      roughness: 0.08,
      metalness: 0.02,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      ior: 1.52,
      reflectivity: 0.96,
      transparent: true,
      opacity: 0.84,
      envMapIntensity: 1.55,
    }),
    amberGlass: new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0x7c360d),
      roughness: 0.09,
      metalness: 0.02,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      ior: 1.52,
      reflectivity: 0.94,
      transparent: true,
      opacity: 0.86,
      envMapIntensity: 1.50,
    }),
    greenLiquid: new THREE.MeshStandardMaterial({
      color: new THREE.Color(0xd99b26),
      roughness: 0.25,
      metalness: 0.0,
      emissive: new THREE.Color(0x4a2c04),
      emissiveIntensity: 0.22,
    }),
    amberLiquid: new THREE.MeshStandardMaterial({
      color: new THREE.Color(0x521d08),
      roughness: 0.28,
      metalness: 0.0,
      emissive: new THREE.Color(0x2e0e02),
      emissiveIntensity: 0.20,
    }),
    foam: new THREE.MeshStandardMaterial({
      color: new THREE.Color(0xf6ecd3),
      roughness: 0.85,
      metalness: 0.0,
    }),
    greenLabel: new THREE.MeshStandardMaterial({
      map: beerLabelGreenTex,
      roughness: 0.56,
      metalness: 0.06,
      envMapIntensity: 0.55,
    }),
    amberLabel: new THREE.MeshStandardMaterial({
      map: beerLabelAmberTex,
      roughness: 0.56,
      metalness: 0.06,
      envMapIntensity: 0.55,
    }),
    goldCap: new THREE.MeshStandardMaterial({
      color: new THREE.Color(0xd9b355),
      roughness: 0.24,
      metalness: 0.92,
      envMapIntensity: 1.25,
    }),
    copperCap: new THREE.MeshStandardMaterial({
      color: new THREE.Color(0xb84a2a),
      roughness: 0.26,
      metalness: 0.88,
      envMapIntensity: 1.20,
    }),
  };

  function createBeerBottleProfile(radius, height) {
    const r = radius;
    const h = height;
    const neckR = r * 0.34;
    return [
      new THREE.Vector2(0.0001, 0.003),
      new THREE.Vector2(r * 0.62, 0.002),
      new THREE.Vector2(r * 0.94, 0.000),
      new THREE.Vector2(r * 1.00, 0.008),
      new THREE.Vector2(r * 1.00, h * 0.50),
      new THREE.Vector2(r * 0.96, h * 0.57),
      new THREE.Vector2(r * 0.78, h * 0.65),
      new THREE.Vector2(r * 0.52, h * 0.73),
      new THREE.Vector2(neckR * 1.16, h * 0.80),
      new THREE.Vector2(neckR * 1.02, h * 0.92),
      new THREE.Vector2(neckR * 1.14, h * 0.955),
      new THREE.Vector2(neckR * 1.06, h * 0.972),
      new THREE.Vector2(neckR * 0.96, h * 0.972),
    ];
  }

  function buildBeerBottleObstacle(obs) {
    const r = Number.isFinite(obs.radius) && obs.radius > 0 ? obs.radius : (CFG.BOTTLE_DEFAULT_RADIUS ?? 0.036);
    const h = Number.isFinite(obs.height) && obs.height > 0 ? obs.height : (CFG.BOTTLE_DEFAULT_HEIGHT ?? 0.23);
    const isAmber = typeof obs.color === 'string' && /amber|brown|copper|red|ale/i.test(obs.color);

    const root = new THREE.Group();
    root.name = `BeerBottle_${obs.id}`;
    const x = Number.isFinite(obs.x) ? obs.x : 0;
    const z = Number.isFinite(obs.z) ? obs.z : 0;
    root.position.set(x, 0, z);

    // Contact shadow plane on the felt (stretches along fall axis when knocked over)
    const shadowMat = new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(r * 3.1, r * 3.1).rotateX(-Math.PI / 2),
      shadowMat
    );
    shadow.position.set(0, 0.0007, 0);
    shadow.renderOrder = 2;
    root.add(shadow);

    // Articulated tumble/roll hierarchy: yawPivot (fall dir) -> tiltPivot (topple) -> spinPivot (axial roll)
    const yawPivot = new THREE.Group();
    const tiltPivot = new THREE.Group();
    const spinPivot = new THREE.Group();
    yawPivot.add(tiltPivot);
    tiltPivot.add(spinPivot);
    root.add(yawPivot);

    // 1. Lathed glass bottle body + tapered neck
    const glassGeo = new THREE.LatheGeometry(createBeerBottleProfile(r, h), 28);
    glassGeo.computeVertexNormals();
    const glassMesh = new THREE.Mesh(glassGeo, isAmber ? bottleMats.amberGlass : bottleMats.greenGlass);
    glassMesh.castShadow = true;
    glassMesh.receiveShadow = true;
    spinPivot.add(glassMesh);

    // 2. Inner beer liquid & foam meniscus
    const liquidH = h * 0.56;
    const liquidGeo = new THREE.CylinderGeometry(r * 0.88, r * 0.89, liquidH, 20);
    const liquidMesh = new THREE.Mesh(liquidGeo, isAmber ? bottleMats.amberLiquid : bottleMats.greenLiquid);
    liquidMesh.position.y = liquidH * 0.5 + 0.006;
    spinPivot.add(liquidMesh);

    const foamGeo = new THREE.CylinderGeometry(r * 0.84, r * 0.88, 0.009, 20);
    const foamMesh = new THREE.Mesh(foamGeo, bottleMats.foam);
    foamMesh.position.y = liquidH + 0.009;
    spinPivot.add(foamMesh);

    // 3. Printed craft beer label wrapped around cylindrical lower body
    const labelH = h * 0.34;
    const labelGeo = new THREE.CylinderGeometry(r * 1.012, r * 1.012, labelH, 28, 1, true);
    const labelMesh = new THREE.Mesh(labelGeo, isAmber ? bottleMats.amberLabel : bottleMats.greenLabel);
    labelMesh.position.y = h * 0.27;
    labelMesh.castShadow = true;
    spinPivot.add(labelMesh);

    // 4. Metallic neck foil collar + fluted crown cap
    const neckR = r * 0.34;
    const foilGeo = new THREE.CylinderGeometry(neckR * 1.06, neckR * 1.16, h * 0.12, 20, 1, true);
    const foilMesh = new THREE.Mesh(foilGeo, isAmber ? bottleMats.copperCap : bottleMats.goldCap);
    foilMesh.position.y = h * 0.87;
    spinPivot.add(foilMesh);

    const capGeo = new THREE.CylinderGeometry(neckR * 1.15, neckR * 1.24, h * 0.044, 18);
    const capMesh = new THREE.Mesh(capGeo, isAmber ? bottleMats.copperCap : bottleMats.goldCap);
    capMesh.position.y = h * 0.985;
    capMesh.castShadow = true;
    spinPivot.add(capMesh);

    const entry = {
      id: obs.id,
      x,
      z,
      radius: r,
      height: h,
      root,
      shadow,
      shadowMat,
      yawPivot,
      tiltPivot,
      spinPivot,
      knocked: Boolean(obs.knocked),
      fallDirX: Number.isFinite(obs.fallDirX) ? obs.fallDirX : 0,
      fallDirZ: Number.isFinite(obs.fallDirZ) ? obs.fallDirZ : 1,
      tiltAngle: obs.knocked ? Math.PI * 0.5 : 0,
      tiltVel: 0,
      vx: 0,
      vz: 0,
      spinAngle: 0,
      spinVel: 0,
      bounced: Boolean(obs.knocked),
      settled: Boolean(obs.knocked),
    };

    if (entry.knocked) {
      const fLen = Math.hypot(entry.fallDirX, entry.fallDirZ) || 1;
      const fx = entry.fallDirX / fLen;
      const fz = entry.fallDirZ / fLen;
      entry.yawPivot.rotation.y = Math.atan2(fx, fz);
      entry.tiltPivot.rotation.x = Math.PI * 0.5;
      entry.tiltPivot.position.y = r;
      entry.shadow.rotation.y = Math.atan2(fx, fz);
      entry.shadow.position.set(fx * h * 0.44, 0.0007, fz * h * 0.44);
      entry.shadow.scale.set(0.85, 1, 2.35);
    }

    obstaclesGroup.add(root);
    return entry;
  }

  function clearObstacles() {
    for (const entry of obstacleList) {
      entry.shadowMat?.dispose?.();
    }
    disposeGroupGeometries(obstaclesGroup);
    obstacleMap.clear();
    obstacleList = [];
  }

  function setObstacles(obstacles = []) {
    clearObstacles();
    if (!Array.isArray(obstacles) || obstacles.length === 0) return;
    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i];
      if (!obs || !obs.id) continue;
      const entry = buildBeerBottleObstacle(obs);
      obstacleMap.set(obs.id, entry);
      obstacleList.push(entry);
    }
  }

  function knockBottle(obstacleId, dirX = 0, dirZ = 1, speed = 1.6) {
    const entry = obstacleMap.get(obstacleId);
    if (!entry) return false;

    const rawDx = Number.isFinite(dirX) ? dirX : 0;
    const rawDz = Number.isFinite(dirZ) ? dirZ : 1;
    const dLen = Math.hypot(rawDx, rawDz);
    const nx = dLen > 1e-4 ? rawDx / dLen : 0;
    const nz = dLen > 1e-4 ? rawDz / dLen : 1;
    const spd = clamp(Number.isFinite(speed) ? speed : 1.6, 0.45, 7.0);

    entry.knocked = true;
    entry.settled = false;
    entry.bounced = false;
    entry.fallDirX = nx;
    entry.fallDirZ = nz;
    entry.yawPivot.rotation.y = Math.atan2(nx, nz);

    // Initial angular topple kick + sliding/rolling linear velocity
    entry.tiltVel = Math.max(entry.tiltVel, 3.6 + spd * 1.45);
    const push = 0.24 + spd * 0.20;
    entry.vx = nx * push;
    entry.vz = nz * push;
    entry.spinVel = (Math.random() < 0.5 ? 1 : -1) * (2.6 + spd * 1.8);
    return true;
  }

  function updateObstacles(dt) {
    if (dt <= 0 || obstacleList.length === 0) return;
    const maxX = currentSpec.halfW - 0.045;
    const maxZ = currentSpec.halfH - 0.045;

    for (let i = 0; i < obstacleList.length; i++) {
      const o = obstacleList[i];
      if (!o.knocked || o.settled) continue;

      // 1. Gravity-accelerated tip over onto the felt with one realistic glass bounce
      if (o.tiltAngle < Math.PI * 0.5 || Math.abs(o.tiltVel) > 0.05) {
        const gravityTorque = 18.5 * Math.sin(Math.max(0.14, o.tiltAngle));
        o.tiltVel += gravityTorque * dt;
        o.tiltAngle += o.tiltVel * dt;

        if (o.tiltAngle >= Math.PI * 0.5) {
          o.tiltAngle = Math.PI * 0.5;
          if (!o.bounced && o.tiltVel > 1.8) {
            o.tiltVel = -o.tiltVel * 0.26;
            o.bounced = true;
          } else {
            o.tiltVel = 0;
          }
        }
      }

      // 2. Linear slide & roll across the baize, bouncing softly off table cushions
      const friction = o.tiltAngle >= Math.PI * 0.46 ? Math.exp(-dt * 2.4) : Math.exp(-dt * 1.3);
      o.vx *= friction;
      o.vz *= friction;
      o.x += o.vx * dt;
      o.z += o.vz * dt;

      if (o.x > maxX) {
        o.x = maxX;
        o.vx = -Math.abs(o.vx) * 0.45;
      } else if (o.x < -maxX) {
        o.x = -maxX;
        o.vx = Math.abs(o.vx) * 0.45;
      }
      if (o.z > maxZ) {
        o.z = maxZ;
        o.vz = -Math.abs(o.vz) * 0.45;
      } else if (o.z < -maxZ) {
        o.z = -maxZ;
        o.vz = Math.abs(o.vz) * 0.45;
      }

      // 3. Axial spin & slight lateral roll curve once lying on the felt
      o.spinVel *= Math.exp(-dt * 2.2);
      o.spinAngle += o.spinVel * dt;
      if (o.tiltAngle >= Math.PI * 0.45) {
        const perpX = -o.fallDirZ;
        const perpZ = o.fallDirX;
        const rollStep = o.spinVel * o.radius * 0.45 * dt;
        o.x = clamp(o.x + perpX * rollStep, -maxX, maxX);
        o.z = clamp(o.z + perpZ * rollStep, -maxZ, maxZ);
      }

      // 4. Apply transforms & dynamically elongate contact shadow
      const sinT = Math.sin(clamp(o.tiltAngle, 0, Math.PI * 0.5));
      o.root.position.set(o.x, 0, o.z);
      o.tiltPivot.rotation.x = clamp(o.tiltAngle, 0, Math.PI * 0.5);
      o.tiltPivot.position.y = o.radius * sinT;
      o.spinPivot.rotation.y = o.spinAngle;

      const yaw = Math.atan2(o.fallDirX, o.fallDirZ);
      o.shadow.rotation.y = yaw;
      o.shadow.position.set(o.fallDirX * o.height * 0.44 * sinT, 0.0007, o.fallDirZ * o.height * 0.44 * sinT);
      o.shadow.scale.set(lerp(1.0, 0.85, sinT), 1, lerp(1.0, 2.35, sinT));
      o.shadowMat.opacity = lerp(0.88, 0.72, sinT);

      if (
        o.tiltAngle >= Math.PI * 0.499 &&
        Math.abs(o.tiltVel) < 0.04 &&
        Math.hypot(o.vx, o.vz) < 0.012 &&
        Math.abs(o.spinVel) < 0.08
      ) {
        o.tiltAngle = Math.PI * 0.5;
        o.tiltVel = 0;
        o.vx = 0;
        o.vz = 0;
        o.spinVel = 0;
        o.settled = true;
      }
    }
  }

  // Golden Lucky Pocket Halo + Rising Gold Shimmer (Party Twist Card)
  const goldenPocketGroup = new THREE.Group();
  goldenPocketGroup.name = 'GoldenLuckyPocketHalo';
  goldenPocketGroup.visible = false;
  scene.add(goldenPocketGroup);

  const goldenHaloMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xffe066),
    emissive: new THREE.Color(0xffb703),
    emissiveIntensity: 1.9,
    roughness: 0.22,
    metalness: 0.85,
    transparent: true,
    opacity: 0.96,
  });
  const goldenHaloRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.064, 0.0055, 12, 36).rotateX(Math.PI * 0.5),
    goldenHaloMat
  );
  goldenHaloRing.position.y = 0.008;
  goldenHaloRing.renderOrder = 6;
  goldenPocketGroup.add(goldenHaloRing);

  const goldenPulseMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xffd447),
    transparent: true,
    opacity: 0.52,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const goldenPulseRing = new THREE.Mesh(
    new THREE.RingGeometry(0.062, 0.088, 36).rotateX(-Math.PI * 0.5),
    goldenPulseMat
  );
  goldenPulseRing.position.y = 0.003;
  goldenPulseRing.renderOrder = 5;
  goldenPocketGroup.add(goldenPulseRing);

  const goldenColumnMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xffcf40),
    transparent: true,
    opacity: 0.14,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const goldenColumn = new THREE.Mesh(
    new THREE.CylinderGeometry(0.068, 0.056, 0.18, 24, 1, true),
    goldenColumnMat
  );
  goldenColumn.position.y = 0.095;
  goldenColumn.renderOrder = 5;
  goldenPocketGroup.add(goldenColumn);

  const goldenLight = new THREE.PointLight(0xffcb3d, 0.0, 0.85, 2.0);
  goldenLight.position.set(0, 0.12, 0);
  goldenPocketGroup.add(goldenLight);

  const GOLDEN_SPARKLE_COUNT = 14;
  const goldenSparkles = [];
  for (let i = 0; i < GOLDEN_SPARKLE_COUNT; i++) {
    const sMat = new THREE.SpriteMaterial({
      map: sparkleTex,
      color: i % 3 === 0 ? 0xfff5cc : 0xffd24d,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sp = new THREE.Sprite(sMat);
    sp.renderOrder = 8;
    goldenPocketGroup.add(sp);
    goldenSparkles.push({
      sprite: sp,
      phase: (i / GOLDEN_SPARKLE_COUNT),
      angleOffset: (i / GOLDEN_SPARKLE_COUNT) * Math.PI * 2,
      radiusScale: 0.72 + (i % 4) * 0.12,
      speed: 0.55 + (i % 3) * 0.18,
    });
  }

  let activeGoldenPocket = -1;
  let goldenClock = 0;

  function applyGoldenPocketPlacement() {
    if (activeGoldenPocket < 0 || activeGoldenPocket >= visualPockets.length) {
      goldenPocketGroup.visible = false;
      goldenLight.intensity = 0;
      return;
    }
    const pk = visualPockets[activeGoldenPocket];
    if (!pk) {
      goldenPocketGroup.visible = false;
      goldenLight.intensity = 0;
      return;
    }
    const scale = pk.holeR / 0.056;
    goldenPocketGroup.position.set(pk.vx, 0, pk.vz);
    goldenHaloRing.scale.setScalar(scale);
    goldenPulseRing.scale.setScalar(scale);
    goldenColumn.scale.set(scale, 1, scale);
    goldenPocketGroup.visible = true;
    goldenLight.intensity = 1.65;
  }

  function setGoldenPocket(pocketIndex) {
    if (
      pocketIndex === null ||
      pocketIndex === undefined ||
      !Number.isInteger(pocketIndex) ||
      pocketIndex < 0 ||
      pocketIndex >= visualPockets.length
    ) {
      activeGoldenPocket = -1;
      goldenPocketGroup.visible = false;
      goldenLight.intensity = 0;
      return -1;
    }
    activeGoldenPocket = pocketIndex;
    applyGoldenPocketPlacement();
    return activeGoldenPocket;
  }

  function updateGoldenPocket(dt) {
    if (activeGoldenPocket < 0 || !goldenPocketGroup.visible) return;
    goldenClock += Math.max(0, dt || 0);

    const pk = visualPockets[activeGoldenPocket];
    const baseScale = pk ? pk.holeR / 0.056 : 1;
    const breath = 0.5 + 0.5 * Math.sin(goldenClock * 4.2);

    goldenHaloRing.position.y = 0.008 + Math.sin(goldenClock * 3.6) * 0.003;
    goldenHaloRing.rotation.y = goldenClock * 0.85;
    goldenHaloMat.emissiveIntensity = 1.55 + breath * 0.85;

    const ringScale = baseScale * (1.0 + breath * 0.16);
    goldenPulseRing.scale.set(ringScale, 1, ringScale);
    goldenPulseMat.opacity = 0.28 + (1 - breath) * 0.36;

    goldenColumnMat.opacity = 0.09 + breath * 0.08;
    goldenLight.intensity = 1.35 + breath * 0.65;

    const ringR = (pk ? pk.holeR : 0.056) * 1.05;
    for (let i = 0; i < GOLDEN_SPARKLE_COUNT; i++) {
      const gs = goldenSparkles[i];
      const u = (gs.phase + goldenClock * gs.speed) % 1.0;
      const ang = gs.angleOffset + goldenClock * 1.45;
      const rad = ringR * gs.radiusScale * (1 - u * 0.22);
      gs.sprite.position.set(
        Math.cos(ang) * rad,
        0.012 + u * 0.22,
        Math.sin(ang) * rad
      );
      const fade = u < 0.18 ? (u / 0.18) : Math.pow(Math.max(0, 1 - (u - 0.18) / 0.82), 1.3);
      const sz = (0.022 + 0.018 * Math.sin(u * Math.PI)) * baseScale;
      gs.sprite.scale.setScalar(sz);
      gs.sprite.material.opacity = fade * 0.92;
    }
  }

  const cueButtTexCache = new Map();
  let activeCue = resolveCue('pro_maple');

  function setCueStyle(cueId) {
    const cue = resolveCue(cueId);
    activeCue = cue;
    const style = cue.style || FALLBACK_CUE_MAP.pro_maple.style;
    const isCarbon = cue.id === 'carbon_break';
    const isAsh = cue.id === 'ash_snooker';
    const metallic = Number.isFinite(style.metallic) ? style.metallic : 0.32;

    cueMats.tipMat.color.set(style.tipColor || '#2563eb');

    if (isAsh) {
      cueMats.ferruleMat.color.set('#d4af37');
      cueMats.ferruleMat.metalness = 0.85;
      cueMats.ferruleMat.roughness = 0.24;
    } else if (isCarbon) {
      cueMats.ferruleMat.color.set('#2b323d');
      cueMats.ferruleMat.metalness = 0.55;
      cueMats.ferruleMat.roughness = 0.26;
    } else {
      cueMats.ferruleMat.color.set('#f4efe3');
      cueMats.ferruleMat.metalness = 0.0;
      cueMats.ferruleMat.roughness = 0.18;
    }

    if (isCarbon) {
      cueMats.shaftMat.map = carbonWeaveTex;
      cueMats.shaftMat.color.set('#a8b6c8');
      cueMats.shaftMat.metalness = 0.38;
      cueMats.shaftMat.roughness = 0.26;
      cueMats.shaftMat.clearcoat = 0.72;
    } else if (isAsh) {
      cueMats.shaftMat.map = ashWoodTex;
      cueMats.shaftMat.color.set(style.shaftColor || '#efe1bf');
      cueMats.shaftMat.metalness = 0.0;
      cueMats.shaftMat.roughness = 0.30;
      cueMats.shaftMat.clearcoat = 0.32;
    } else {
      cueMats.shaftMat.map = mapleWoodTex;
      cueMats.shaftMat.color.set(style.shaftColor || '#f2dfbc');
      cueMats.shaftMat.metalness = 0.0;
      cueMats.shaftMat.roughness = 0.28;
      cueMats.shaftMat.clearcoat = 0.42;
    }
    cueMats.shaftMat.needsUpdate = true;

    cueMats.buttMat.color.set(style.buttColor || '#2d1810');
    cueMats.buttMat.metalness = metallic * 0.35;
    cueMats.buttMat.roughness = isCarbon ? 0.22 : 0.14;

    if (isCarbon) {
      cueMats.forearmMat.map = carbonWeaveTex;
      cueMats.forearmMat.color.set('#8096b0');
      cueMats.forearmMat.metalness = 0.45;
    } else {
      let buttTex = cueButtTexCache.get(cue.id);
      if (!buttTex) {
        buttTex = createCueButtTexture({
          buttColor: style.buttColor,
          ringColor: style.ringColor,
          inlayColor: style.shaftColor || '#efe1bf',
        });
        cueButtTexCache.set(cue.id, buttTex);
      }
      cueMats.forearmMat.map = buttTex;
      cueMats.forearmMat.color.set('#ffffff');
      cueMats.forearmMat.metalness = metallic * 0.20;
    }
    cueMats.forearmMat.needsUpdate = true;

    cueMats.wrapMat.color.set(style.wrapColor || '#27211d');
    cueMats.wrapMat.roughness = isCarbon ? 0.65 : 0.90;

    cueMats.ringMat.color.set(style.ringColor || '#e5c158');
    cueMats.ringMat.metalness = Math.max(0.45, Math.min(0.95, 0.50 + metallic * 0.8));
    cueMats.ringMat.roughness = Math.max(0.14, 0.34 - metallic * 0.22);

    cueMats.silverRingMat.color.set(isCarbon ? (style.ringColor || '#38bdf8') : '#d8dce0');
  }

  // 6. Sleek Translucent 3D Aiming Guide
  const aimParts = buildAimGuide();
  const { aimGroup } = aimParts;
  scene.add(aimGroup);

  // 7. Ball-in-Hand Placement Ring on y = 0.002
  const ringGeo = new THREE.RingGeometry(POOL_BALL_RADIUS * 1.15, POOL_BALL_RADIUS * 1.44, 48);
  ringGeo.rotateX(-Math.PI / 2);
  const placementRingMat = new THREE.MeshBasicMaterial({
    color: 0xd9f2e3,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const placementRing = new THREE.Mesh(ringGeo, placementRingMat);
  placementRing.name = 'PlacementRing';
  placementRing.position.set(POOL_SPEC.cueStart.x, 0.002, POOL_SPEC.cueStart.z);
  placementRing.visible = false;
  placementRing.renderOrder = 5;

  const innerFillGeo = new THREE.CircleGeometry(POOL_BALL_RADIUS * 1.13, 36);
  innerFillGeo.rotateX(-Math.PI / 2);
  const innerFillMat = new THREE.MeshBasicMaterial({
    color: 0xd9f2e3,
    transparent: true,
    opacity: 0.14,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const innerFill = new THREE.Mesh(innerFillGeo, innerFillMat);
  innerFill.position.y = -0.0001;
  placementRing.add(innerFill);
  scene.add(placementRing);

  // -------------------------------------------------------------------------
  // Dynamic 9ft WPA vs 12ft WPBSA Variant Switcher: setVariant('8ball' | 'snooker')
  // -------------------------------------------------------------------------
  function setVariant(variant = '8ball') {
    const next = variant === 'snooker' ? 'snooker' : '8ball';
    const isSnooker = next === 'snooker';
    currentVariant = next;
    currentSpec = resolveVariantSpec(next);
    activePool = ballPools[next];
    currentRadius = currentSpec.ballRadius;

    // 1. Swap cloth textures (Simonis 860 worsted vs Strachan 6811 directional wool nap)
    const cloth = clothTexByVariant[next];
    mats.feltBed.map = cloth.bedMap;
    mats.feltBed.normalMap = cloth.normalMap;
    mats.feltBed.normalScale.set(isSnooker ? 0.72 : 0.60, isSnooker ? 0.72 : 0.60);
    mats.feltBed.bumpMap = cloth.bumpMap;
    mats.feltBed.bumpScale = isSnooker ? 0.0034 : 0.0026;
    mats.feltBed.roughnessMap = cloth.roughnessMap;
    mats.feltBed.sheen = isSnooker ? 0.66 : 0.58;
    mats.feltBed.sheenColor.setHex(isSnooker ? 0x76eea8 : 0x6ee7a8);
    mats.feltBed.needsUpdate = true;

    mats.feltCushion.map = cloth.map;
    mats.feltCushion.normalMap = cloth.normalMap;
    mats.feltCushion.bumpMap = cloth.bumpMap;
    mats.feltCushion.roughnessMap = cloth.roughnessMap;
    mats.feltCushion.needsUpdate = true;

    // 2. Dynamically rebuild table slate, cushions, 12 jaws, rails, aprons, legs, chalks & 3-shade lamp
    rebuildTableForSpec(currentSpec);

    // 3. Notify bar scene of new 9ft vs 12ft table clearance footprint
    barScene.setTableBounds?.(currentSpec.halfW, currentSpec.halfH);

    // 4. Toggle active ball pool (16 pool balls vs 22 snooker balls)
    ballPools['8ball'].ballsGrp.visible = !isSnooker;
    ballPools['8ball'].shadowsGrp.visible = !isSnooker;
    ballPools.snooker.ballsGrp.visible = isSnooker;
    ballPools.snooker.shadowsGrp.visible = isSnooker;

    // 5. Scale ghost ball & placement ring cleanly to match active variant ball radius
    const radiusScale = currentRadius / POOL_BALL_RADIUS;
    aimParts.ghostGroup.scale.setScalar(radiusScale);
    placementRing.userData.baseScale = radiusScale;

    // 6. Keep golden pocket halo aligned to updated 9ft/12ft pocket coordinates
    applyGoldenPocketPlacement();

    return currentVariant;
  }

  // Initialize starting variant & default cue finish
  setVariant(initialVariant);
  setCueStyle(initialVariant === 'snooker' ? 'ash_snooker' : 'pro_maple');

  // -------------------------------------------------------------------------
  // Runtime Update API
  // -------------------------------------------------------------------------
  function updateBalls(ballStates) {
    if (!Array.isArray(ballStates)) return;

    if (ballStates.length > 16 && currentVariant !== 'snooker') {
      setVariant('snooker');
    }

    const { meshes, shadows, count, radius } = activePool;

    for (let i = 0; i < ballStates.length; i++) {
      const b = ballStates[i];
      if (!b || b.id < 0 || b.id >= count) continue;
      const mesh = meshes[b.id];
      const sh = shadows[b.id];
      if (!mesh || !sh) continue;

      if (b.pocketed) {
        mesh.visible = false;
        sh.visible = false;
        continue;
      }

      mesh.visible = true;
      const bRadius = Number.isFinite(b.radius) ? b.radius : radius;
      const trueY = Number.isFinite(b.y) ? b.y : bRadius;
      mesh.position.set(b.x, trueY, b.z);
      if (
        Number.isFinite(b.qx) &&
        Number.isFinite(b.qy) &&
        Number.isFinite(b.qz) &&
        Number.isFinite(b.qw)
      ) {
        mesh.quaternion.set(b.qx, b.qy, b.qz, b.qw);
      }

      const dy = trueY - bRadius;
      if (dy < -0.008 || dy > 0.45) {
        sh.visible = false;
        continue;
      }

      let overHole = false;
      for (let p = 0; p < visualPockets.length; p++) {
        const pk = visualPockets[p];
        if (Math.hypot(b.x - pk.vx, b.z - pk.vz) < pk.holeR * 0.98) {
          overHole = true;
          break;
        }
      }
      if (overHole && (b.dropping || dy < -0.0008 || dy > 0.002)) {
        sh.visible = false;
        continue;
      }

      const airT = dy >= 0 ? clamp(dy / 0.45, 0, 1) : 0;
      const heightFade = dy >= 0
        ? Math.pow(1 - airT, 1.55)
        : Math.max(0, 1 + dy / 0.008);
      const shadowScale = dy >= 0
        ? lerp(1.0, 0.38, Math.pow(airT, 0.85))
        : 1.0;

      sh.visible = heightFade > 0.005;
      sh.position.set(b.x, 0.0006, b.z);
      sh.scale.setScalar(shadowScale);
      sh.material.opacity = 0.96 * heightFade;
    }
  }

  function updateCue(arg0, arg1, arg2, arg3, arg4, arg5, arg6) {
    let visible = false;
    let cueX;
    let cueZ;
    let angleRad = 0;
    let pullback = 0;
    let spinX = 0;
    let spinY = 0;
    let opacity;
    let swayOffset = null;
    let elevationDeg = 0;

    const isPositional =
      arguments.length >= 2 ||
      (arg0 && typeof arg0 === 'object' && 'x' in arg0 && !('cueX' in arg0));

    if (isPositional) {
      const cueBallPos = arg0;
      cueX = cueBallPos?.x;
      cueZ = cueBallPos?.z;
      angleRad = arg1 ?? 0;
      pullback = arg2 ?? 0;
      visible = arg3 ?? true;
      opacity = arg4;
      swayOffset = arg5 || null;
      spinX = cueBallPos?.spinX ?? 0;
      spinY = cueBallPos?.spinY ?? 0;
      if (Number.isFinite(arg6)) elevationDeg = arg6;
      else if (Number.isFinite(arg6?.elevationDeg)) elevationDeg = arg6.elevationDeg;
      else if (Number.isFinite(swayOffset?.elevationDeg)) elevationDeg = swayOffset.elevationDeg;
      else if (Number.isFinite(cueBallPos?.elevationDeg)) elevationDeg = cueBallPos.elevationDeg;
    } else if (arg0 && typeof arg0 === 'object') {
      visible = !!arg0.visible;
      cueX = arg0.cueX ?? arg0.x;
      cueZ = arg0.cueZ ?? arg0.z;
      angleRad = arg0.angleRad ?? 0;
      pullback = arg0.pullback ?? 0;
      spinX = arg0.spinX ?? 0;
      spinY = arg0.spinY ?? 0;
      opacity = arg0.opacity;
      swayOffset = arg0.swayOffset || null;
      if (Number.isFinite(arg0.elevationDeg)) elevationDeg = arg0.elevationDeg;
      else if (Number.isFinite(swayOffset?.elevationDeg)) elevationDeg = swayOffset.elevationDeg;
    }

    if (!visible || !Number.isFinite(cueX) || !Number.isFinite(cueZ) || !Number.isFinite(angleRad)) {
      cueGroup.visible = false;
      return;
    }

    const swayYaw = Number.isFinite(swayOffset?.yaw) ? swayOffset.yaw : 0;
    const swayPitch = Number.isFinite(swayOffset?.pitch) ? swayOffset.pitch : 0;
    const handX = Number.isFinite(swayOffset?.handX)
      ? Math.max(-0.02, Math.min(0.02, swayOffset.handX))
      : 0;
    const handY = Number.isFinite(swayOffset?.handY)
      ? Math.max(-0.015, Math.min(0.015, swayOffset.handY))
      : 0;

    const clampedElevDeg = clamp(Number.isFinite(elevationDeg) ? elevationDeg : 0, 0, 75);
    const elevRad = (clampedElevDeg * Math.PI) / 180;
    const basePitch = 0.058;

    const effectiveAngle = angleRad + swayYaw;
    const dirX = Math.cos(effectiveAngle);
    const dirZ = Math.sin(effectiveAngle);
    const rightX = -dirZ;
    const rightZ = dirX;

    const r = currentRadius;
    const maxSpinOffset = r * 0.56;
    const latOffset = Math.max(-1, Math.min(1, spinX || 0)) * maxSpinOffset + handX;
    const vertOffset = Math.max(-1, Math.min(1, spinY || 0)) * maxSpinOffset + handY;

    // Pitch upward cleanly around cue-ball contact point (never dipping below slate)
    const cuePitch = clamp(-(basePitch + elevRad) + swayPitch, -1.42, -0.015);
    const cosE = Math.cos(elevRad);
    const sinE = Math.sin(elevRad);

    const flexYaw = clamp(Number.isFinite(swayOffset?.flexYaw) ? swayOffset.flexYaw : 0, -0.12, 0.12);
    const flexPitch = clamp(Number.isFinite(swayOffset?.flexPitch) ? swayOffset.flexPitch : 0, -0.12, 0.12);
    const vibSide = clamp(Number.isFinite(swayOffset?.vibSide) ? swayOffset.vibSide : 0, -0.025, 0.025);
    const vibUp = clamp(Number.isFinite(swayOffset?.vibUp) ? swayOffset.vibUp : 0, -0.025, 0.025);
    const minTipDist = (pullback || 0) < 0 ? r * 0.25 : r * 0.92;
    const tipDist = Math.max(minTipDist, r + 0.014 + (pullback || 0));
    const tipX = cueX - dirX * (cosE * tipDist) + rightX * latOffset + dirX * (sinE * vertOffset);
    const tipZ = cueZ - dirZ * (cosE * tipDist) + rightZ * latOffset + dirZ * (sinE * vertOffset);
    const tipY = Math.max(0.010, r + sinE * tipDist + cosE * vertOffset);

    cueGroup.visible = true;
    cueGroup.position.set(tipX, tipY, tipZ);
    cueGroup.rotation.set(0, -effectiveAngle, cuePitch);
    cueRearGroup.position.set(-0.770, vibUp, vibSide);
    cueMidShaftGroup.position.set(-0.770, vibUp, vibSide);
    // Negative Y rotation swings +X shaft vertices toward +Z, matching vibSide sign constructively.
    cueRearGroup.rotation.set(0, flexYaw * 0.18, -flexPitch * 0.18);
    cueMidShaftGroup.rotation.set(0, -flexYaw * 0.42, flexPitch * 0.42);
    cueTipShaftGroup.rotation.set(0, -flexYaw * 0.58, flexPitch * 0.58);
    cueGroup.userData.elevationDeg = clampedElevDeg;
    cueGroup.userData.pitchRad = -cuePitch;
    cueGroup.userData.flexYaw = flexYaw;
    cueGroup.userData.flexPitch = flexPitch;
    cueGroup.userData.vibSide = vibSide;
    cueGroup.userData.vibUp = vibUp;

    if (Number.isFinite(opacity)) {
      const clampedOp = Math.max(0, Math.min(1, opacity));
      for (let i = 0; i < cueMeshes.length; i++) {
        cueMeshes[i].material.opacity = clampedOp;
        cueMeshes[i].castShadow = clampedOp > 0.5;
      }
    }
  }

  function updateHands(params) {
    playerHands.update(params);
  }

  function setLineEndpoints(line, x0, y0, z0, x1, y1, z1, dashed = false) {
    const pos = line.geometry.attributes.position;
    pos.setXYZ(0, x0, y0, z0);
    pos.setXYZ(1, x1, y1, z1);
    pos.needsUpdate = true;
    line.geometry.setDrawRange(0, 2);
    if (line.frustumCulled) {
      line.geometry.computeBoundingSphere();
    }
    if (dashed) {
      line.computeLineDistances();
    }
  }

  function setLinePolyline(line, points, count, dashed = false) {
    const n = Math.min(count, MAX_AIM_CURVE_PTS);
    if (n < 2) {
      line.geometry.setDrawRange(0, 0);
      return;
    }
    const pos = line.geometry.attributes.position;
    for (let i = 0; i < n; i++) {
      const p = points[i];
      pos.setXYZ(i, p.x, p.y, p.z);
    }
    pos.needsUpdate = true;
    line.geometry.setDrawRange(0, n);
    if (dashed) {
      line.computeLineDistances();
    }
  }

  const aimCurveScratch = Array.from({ length: MAX_AIM_CURVE_PTS }, () => ({ x: 0, y: 0, z: 0 }));
  const aimGlowScratch = Array.from({ length: MAX_AIM_CURVE_PTS }, () => ({ x: 0, y: 0, z: 0 }));

  function updateAim(aimData, visible, cueStats = null) {
    if (!visible || !aimData) {
      aimGroup.visible = false;
      return;
    }

    const {
      hitType,
      cueDirX,
      cueDirZ,
      hitBallX,
      hitBallZ,
      objectDirX,
      objectDirZ,
      tangentDirX,
      tangentDirZ,
      distance,
      curvePoints,
      isJump,
    } = aimData;

    const rawCurve = Array.isArray(curvePoints) && curvePoints.length >= 2 ? curvePoints : null;

    let contactX = aimData.contactX;
    let contactZ = aimData.contactZ;
    if ((!Number.isFinite(contactX) || !Number.isFinite(contactZ)) && rawCurve) {
      const lastPt = rawCurve[rawCurve.length - 1];
      if (Number.isFinite(lastPt?.x) && Number.isFinite(lastPt?.z)) {
        contactX = lastPt.x;
        contactZ = lastPt.z;
      }
    }

    let cueX = aimData.cueX;
    let cueZ = aimData.cueZ;
    if (!Number.isFinite(cueX) || !Number.isFinite(cueZ)) {
      if (rawCurve && Number.isFinite(rawCurve[0]?.x) && Number.isFinite(rawCurve[0]?.z)) {
        cueX = rawCurve[0].x;
        cueZ = rawCurve[0].z;
      } else if (
        Number.isFinite(contactX) && Number.isFinite(contactZ) &&
        Number.isFinite(cueDirX) && Number.isFinite(cueDirZ) && Number.isFinite(distance)
      ) {
        cueX = contactX - cueDirX * distance;
        cueZ = contactZ - cueDirZ * distance;
      } else {
        const cueMesh = activePool.meshes[0];
        cueX = cueMesh ? cueMesh.position.x : currentSpec.cueStart.x;
        cueZ = cueMesh ? cueMesh.position.z : currentSpec.cueStart.z;
      }
    }

    if (
      !Number.isFinite(cueX) ||
      !Number.isFinite(cueZ) ||
      !Number.isFinite(contactX) ||
      !Number.isFinite(contactZ)
    ) {
      aimGroup.visible = false;
      return;
    }

    const stats = cueStats || activeCue || FALLBACK_CUE_MAP.pro_maple;
    const maxAimLen = Number.isFinite(stats.aimLength) ? Math.max(0.2, stats.aimLength) : 1.55;
    const maxDeflectLen = Number.isFinite(stats.deflectionLength) ? Math.max(0.05, stats.deflectionLength) : 0.48;
    const maxTangentLen = Number.isFinite(stats.tangentLength) ? Math.max(0.04, stats.tangentLength) : 0.28;

    aimGroup.visible = true;
    const r = currentRadius;
    const lineY = r * 0.44;
    const glowY = lineY - 0.0004;
    const halfW = currentSpec.halfW;
    const halfH = currentSpec.halfH;
    const jumpArc = Boolean(isJump);

    // Subtle amber/gold tint for jump shots, crisp classic ivory otherwise
    aimParts.cueLine.material.color.setHex(jumpArc ? 0xf5b942 : 0xf5f0e3);
    aimParts.cueGlowLine.material.color.setHex(jumpArc ? 0xffcf66 : 0xffffff);
    aimParts.cueGlowLine.material.opacity = jumpArc ? 0.28 : 0.14;
    aimParts.ghostRing.material.color.setHex(jumpArc ? 0xf6c95e : 0xf6f1e4);
    aimParts.ghostSphere.material.color.setHex(jumpArc ? 0xffe49e : 0xfbf8f0);
    if (aimParts.ghostCenter) {
      aimParts.ghostCenter.material.color.setHex(jumpArc ? 0xf6c95e : 0xf6f1e4);
    }

    let withinReach = true;

    if (rawCurve) {
      // Build clipped curved path into scratch buffers (respecting maxAimLen)
      let count = 0;
      let accumLen = 0;
      let prevX = cueX;
      let prevZ = cueZ;

      const first = rawCurve[0];
      const startFromCue = !Number.isFinite(first?.x) || !Number.isFinite(first?.z) ||
        Math.hypot(first.x - cueX, first.z - cueZ) > 0.002;

      if (startFromCue) {
        aimCurveScratch[count].x = cueX;
        aimCurveScratch[count].y = lineY;
        aimCurveScratch[count].z = cueZ;
        aimGlowScratch[count].x = cueX;
        aimGlowScratch[count].y = glowY;
        aimGlowScratch[count].z = cueZ;
        count++;
      }

      const stepStride = rawCurve.length > MAX_AIM_CURVE_PTS - 2
        ? Math.ceil(rawCurve.length / (MAX_AIM_CURVE_PTS - 2))
        : 1;

      for (let i = 0; i < rawCurve.length && count < MAX_AIM_CURVE_PTS; i += stepStride) {
        const pt = rawCurve[i];
        if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.z)) continue;
        if (count === 0) {
          prevX = pt.x;
          prevZ = pt.z;
          const ptY = Number.isFinite(pt.y) ? Math.max(lineY, pt.y) : lineY;
          aimCurveScratch[count].x = pt.x;
          aimCurveScratch[count].y = ptY;
          aimCurveScratch[count].z = pt.z;
          aimGlowScratch[count].x = pt.x;
          aimGlowScratch[count].y = glowY;
          aimGlowScratch[count].z = pt.z;
          count++;
          continue;
        }
        const segLen = Math.hypot(pt.x - prevX, pt.z - prevZ);
        if (segLen < 1e-5) continue;

        if (accumLen + segLen > maxAimLen + 0.002) {
          const frac = clamp((maxAimLen - accumLen) / segLen, 0, 1);
          const cx = lerp(prevX, pt.x, frac);
          const cz = lerp(prevZ, pt.z, frac);
          const ptY = Number.isFinite(pt.y) ? Math.max(lineY, lerp(aimCurveScratch[count - 1].y, pt.y, frac)) : lineY;
          aimCurveScratch[count].x = cx;
          aimCurveScratch[count].y = ptY;
          aimCurveScratch[count].z = cz;
          aimGlowScratch[count].x = cx;
          aimGlowScratch[count].y = glowY;
          aimGlowScratch[count].z = cz;
          count++;
          withinReach = false;
          break;
        }

        accumLen += segLen;
        prevX = pt.x;
        prevZ = pt.z;
        const ptY = Number.isFinite(pt.y) ? Math.max(lineY, pt.y) : lineY;
        aimCurveScratch[count].x = pt.x;
        aimCurveScratch[count].y = ptY;
        aimCurveScratch[count].z = pt.z;
        aimGlowScratch[count].x = pt.x;
        aimGlowScratch[count].y = glowY;
        aimGlowScratch[count].z = pt.z;
        count++;
      }

      // Ensure final point of rawCurve is included when strided and still within reach
      if (withinReach && stepStride > 1 && count < MAX_AIM_CURVE_PTS) {
        const lastPt = rawCurve[rawCurve.length - 1];
        if (lastPt && Number.isFinite(lastPt.x) && Number.isFinite(lastPt.z)) {
          const segLen = Math.hypot(lastPt.x - prevX, lastPt.z - prevZ);
          if (segLen > 1e-4 && accumLen + segLen <= maxAimLen + 0.002) {
            const ptY = Number.isFinite(lastPt.y) ? Math.max(lineY, lastPt.y) : lineY;
            aimCurveScratch[count].x = lastPt.x;
            aimCurveScratch[count].y = ptY;
            aimCurveScratch[count].z = lastPt.z;
            aimGlowScratch[count].x = lastPt.x;
            aimGlowScratch[count].y = glowY;
            aimGlowScratch[count].z = lastPt.z;
            count++;
          }
        }
      }

      // If jump shot with flat 2D curvePoints, add a subtle parabolic arc lift on main cueLine
      if (jumpArc && count >= 3) {
        const hasExplicitY = rawCurve.some((p) => Number.isFinite(p?.y) && p.y > lineY + 0.004);
        if (!hasExplicitY) {
          const arcPeak = Math.min(0.068, Math.max(0.022, accumLen * 0.16));
          for (let i = 0; i < count; i++) {
            const u = i / (count - 1);
            aimCurveScratch[i].y = lineY + Math.sin(u * Math.PI) * arcPeak;
          }
        }
      }

      if (count >= 2) {
        setLinePolyline(aimParts.cueLine, aimCurveScratch, count, true);
        setLinePolyline(aimParts.cueGlowLine, aimGlowScratch, count, false);
      } else {
        setLineEndpoints(aimParts.cueLine, cueX, lineY, cueZ, contactX, lineY, contactZ, true);
        setLineEndpoints(aimParts.cueGlowLine, cueX, glowY, cueZ, contactX, glowY, contactZ, false);
      }
    } else {
      const rayDx = contactX - cueX;
      const rayDz = contactZ - cueZ;
      const fullDist = Math.hypot(rayDx, rayDz);
      withinReach = fullDist <= maxAimLen + 0.002;
      const drawnDist = Math.min(fullDist, maxAimLen);
      const dirX = fullDist > 1e-5 ? rayDx / fullDist : (cueDirX ?? 1);
      const dirZ = fullDist > 1e-5 ? rayDz / fullDist : (cueDirZ ?? 0);
      const endX = withinReach ? contactX : cueX + dirX * drawnDist;
      const endZ = withinReach ? contactZ : cueZ + dirZ * drawnDist;

      if (jumpArc && drawnDist > 0.04) {
        // Subtle 3D jump arc on main dashed line + ground projection on glow line
        const segs = 24;
        const arcPeak = Math.min(0.068, Math.max(0.022, drawnDist * 0.16));
        for (let i = 0; i <= segs; i++) {
          const u = i / segs;
          aimCurveScratch[i].x = lerp(cueX, endX, u);
          aimCurveScratch[i].y = lineY + Math.sin(u * Math.PI) * arcPeak;
          aimCurveScratch[i].z = lerp(cueZ, endZ, u);
        }
        setLinePolyline(aimParts.cueLine, aimCurveScratch, segs + 1, true);
        setLineEndpoints(aimParts.cueGlowLine, cueX, glowY, cueZ, endX, glowY, endZ, false);
      } else {
        setLineEndpoints(aimParts.cueLine, cueX, lineY, cueZ, endX, lineY, endZ, true);
        setLineEndpoints(aimParts.cueGlowLine, cueX, glowY, cueZ, endX, glowY, endZ, false);
      }
    }

    aimParts.cueLine.material.opacity = withinReach ? (jumpArc ? 0.88 : 0.80) : 0.64;

    const isBallHit = hitType === 'ball';
    if (withinReach) {
      aimParts.ghostGroup.visible = true;
      aimParts.ghostGroup.position.set(contactX, r, contactZ);
      aimParts.ghostSphere.material.opacity = isBallHit ? 0.17 : 0.10;
      aimParts.ghostRing.material.opacity = isBallHit ? 0.76 : 0.42;
    } else {
      aimParts.ghostGroup.visible = false;
    }

    if (withinReach && isBallHit && Number.isFinite(objectDirX) && Number.isFinite(objectDirZ)) {
      const oLen = Math.hypot(objectDirX, objectDirZ);
      if (oLen > 1e-4) {
        const odx = objectDirX / oLen;
        const odz = objectDirZ / oLen;
        const ox = Number.isFinite(hitBallX) ? hitBallX : contactX + odx * r * 2;
        const oz = Number.isFinite(hitBallZ) ? hitBallZ : contactZ + odz * r * 2;
        const segLen = clampRayToTable(ox, oz, odx, odz, maxDeflectLen, halfW, halfH);
        const ex = ox + odx * segLen;
        const ez = oz + odz * segLen;

        aimParts.objLine.visible = true;
        aimParts.objTip.visible = true;
        setLineEndpoints(aimParts.objLine, ox, lineY, oz, ex, lineY, ez, false);
        aimParts.objTip.position.set(ex, 0.0022, ez);
      } else {
        aimParts.objLine.visible = false;
        aimParts.objTip.visible = false;
      }
    } else {
      aimParts.objLine.visible = false;
      aimParts.objTip.visible = false;
    }

    if (withinReach && isBallHit && Number.isFinite(tangentDirX) && Number.isFinite(tangentDirZ)) {
      const tLen = Math.hypot(tangentDirX, tangentDirZ);
      if (tLen > 1e-4) {
        const tdx = tangentDirX / tLen;
        const tdz = tangentDirZ / tLen;
        const segLen = clampRayToTable(contactX, contactZ, tdx, tdz, maxTangentLen, halfW, halfH);
        aimParts.tanLine.visible = true;
        setLineEndpoints(
          aimParts.tanLine,
          contactX,
          lineY,
          contactZ,
          contactX + tdx * segLen,
          lineY,
          contactZ + tdz * segLen,
          true
        );
      } else {
        aimParts.tanLine.visible = false;
      }
    } else {
      aimParts.tanLine.visible = false;
    }
  }

  function updatePlacementRing(x, z, valid, visible) {
    if (!visible || !Number.isFinite(x) || !Number.isFinite(z)) {
      placementRing.visible = false;
      return;
    }
    placementRing.visible = true;
    placementRing.position.set(x, 0.002, z);

    const colorHex = valid ? 0xd9f2e3 : 0xe06c6c;
    placementRingMat.color.setHex(colorHex);
    innerFillMat.color.setHex(colorHex);

    const baseScale = placementRing.userData.baseScale || 1.0;
    const pulse = baseScale * (1 + 0.035 * Math.sin(performance.now() * 0.0065));
    placementRing.scale.set(pulse, 1, pulse);
  }

  function updateEnvironment(dt, cameraPos, eventContext = null) {
    const safeDt = Math.min(Math.max(dt || 0, 0), 0.1);

    // Hide overhead 3-shade chandelier cleanly when camera is high above table (TOP view)
    if (cameraPos && Number.isFinite(cameraPos.y)) {
      const overheadRatio = Math.hypot(
        cameraPos.x / (currentSpec.halfW + 0.65),
        cameraPos.z / (currentSpec.halfH + 0.85)
      );
      overheadLampGroup.visible = !(cameraPos.y > LAMP_Y - 0.14 && overheadRatio < 1.15);
    } else {
      overheadLampGroup.visible = true;
    }

    updateSpotlightRig(safeDt);
    updateChalkDust(safeDt);
    updateObstacles(safeDt);
    updateGoldenPocket(safeDt);
    barScene.update(safeDt, cameraPos);
    barEvents?.update?.(safeDt, eventContext);
  }

  function update(dt) {
    const safeDt = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.1);
    updateObstacles(safeDt);
    updateGoldenPocket(safeDt);
    updateChalkDust(safeDt);
  }

  function triggerWomanCelebration(mode = 'kiss', targetPos = { x: 0, z: 0 }) {
    return barScene.triggerWomanCelebration?.(mode, targetPos) ?? false;
  }

  function triggerSightlineWalkPast(cuePos, aimDir) {
    return barScene.triggerSightlineWalkPast?.(cuePos, aimDir) ?? false;
  }

  function triggerSpotlightSweep() {
    return barScene.triggerSpotlightSweep?.() ?? false;
  }

  function triggerPatronAssistWalk(cuePos, aimAngle, persona = 'pro') {
    return barScene.triggerPatronAssistWalk?.(cuePos, aimAngle, persona) ?? false;
  }

  function getCelebrationFocus() {
    return barScene.getCelebrationFocus?.() ?? null;
  }

  function getPatronCount() {
    return barScene.getPatronCount();
  }

  function getBallRadius() {
    return currentRadius;
  }

  function getTableSpec() {
    return currentSpec;
  }

  return {
    tableGroup,
    get ballMeshes() {
      return activePool.meshes;
    },
    get shadowMeshes() {
      return activePool.shadows;
    },
    cueGroup,
    aimGroup,
    placementRing,
    barScene,
    barEvents,
    playerHands,
    updateBalls,
    updateCue,
    updateHands,
    updateAim,
    updatePlacementRing,
    triggerChalkDust,
    setSpotlightMode,
    setVariant,
    setCueStyle,
    setObstacles,
    knockBottle,
    setGoldenPocket,
    triggerWomanCelebration,
    triggerSightlineWalkPast,
    triggerSpotlightSweep,
    triggerPatronAssistWalk,
    getCelebrationFocus,
    update,
    updateEnvironment,
    getPatronCount,
    getBallRadius,
    getTableSpec,
  };
}
