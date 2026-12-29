// Photorealistic 3D Billiard Table (American 8-Ball & Snooker), Aramith Phenolic Balls,
// Plush Tactile Worsted-Wool Baize, Selectable Custom 3D Cues, Sway-Aware Cue Rig,
// Cue-Scaled Aiming Guide, and Upscale Billiard Bar Lounge with Animated Patrons.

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
} from './textures.js';
import { createBarScene } from './bar_scene.js';

// Safe contract constants with exact CONTRACT.md Section 1 fallbacks
const BALL_RADIUS = CFG.BALL_RADIUS ?? 0.028575;
const SNOOKER_BALL_RADIUS = CFG.SNOOKER_BALL_RADIUS ?? 0.02625;
const TABLE_W = CFG.TABLE_W ?? 2.24;
const TABLE_H = CFG.TABLE_H ?? 1.12;
const HALF_W = CFG.HALF_W ?? TABLE_W / 2;
const HALF_H = CFG.HALF_H ?? TABLE_H / 2;
const HEAD_STRING_X = CFG.HEAD_STRING_X ?? -0.56;
const CUE_START = CFG.CUE_START ?? { x: -0.56, z: 0 };
const FOOT_SPOT = CFG.FOOT_SPOT ?? { x: 0.56, z: 0 };
const SNOOKER_BAULK_X = CFG.SNOOKER_BAULK_X ?? -0.64;
const SNOOKER_D_RADIUS = CFG.SNOOKER_D_RADIUS ?? 0.185;
const SNOOKER_SPOTS = CFG.SNOOKER_SPOTS ?? {
  yellow: { x: SNOOKER_BAULK_X, z:  SNOOKER_D_RADIUS },
  green:  { x: SNOOKER_BAULK_X, z: -SNOOKER_D_RADIUS },
  brown:  { x: SNOOKER_BAULK_X, z:  0 },
  blue:   { x: 0,               z:  0 },
  pink:   { x: 0.52,            z:  0 },
  black:  { x: 0.92,            z:  0 },
};

const POCKETS = CFG.POCKETS ?? [
  { id: 0, x: -HALF_W, z: -HALF_H,         corner: true,  captureR: 0.068 },
  { id: 1, x: 0,       z: -HALF_H - 0.012, corner: false, captureR: 0.060 },
  { id: 2, x: HALF_W,  z: -HALF_H,         corner: true,  captureR: 0.068 },
  { id: 3, x: -HALF_W, z: HALF_H,          corner: true,  captureR: 0.068 },
  { id: 4, x: 0,       z: HALF_H + 0.012,  corner: false, captureR: 0.060 },
  { id: 5, x: HALF_W,  z: HALF_H,          corner: true,  captureR: 0.068 },
];

const FALLBACK_CUE_MAP = {
  house: {
    id: 'house', name: '酒吧公杆', tag: '均衡入门',
    maxSpeed: 5.8, aimLength: 0.75, deflectionLength: 0.22, tangentLength: 0.12,
    spinControl: 0.72, swayFactor: 1.25,
    style: { buttColor: '#5b341c', shaftColor: '#e7d3ad', wrapColor: '#1d1d22', ringColor: '#c89d54', tipColor: '#3b6aa0', metallic: 0.18 },
  },
  carbon_break: {
    id: 'carbon_break', name: '碳纤维冲球杆', tag: '暴力开球',
    maxSpeed: 7.8, aimLength: 0.95, deflectionLength: 0.26, tangentLength: 0.16,
    spinControl: 0.80, swayFactor: 1.05,
    style: { buttColor: '#14171d', shaftColor: '#222730', wrapColor: '#0c0e12', ringColor: '#38bdf8', tipColor: '#64748b', metallic: 0.55 },
  },
  pro_maple: {
    id: 'pro_maple', name: '职业枫木杆', tag: '精准加塞',
    maxSpeed: 6.4, aimLength: 1.55, deflectionLength: 0.48, tangentLength: 0.28,
    spinControl: 1.00, swayFactor: 0.72,
    style: { buttColor: '#2d1810', shaftColor: '#f2dfbc', wrapColor: '#27211d', ringColor: '#e5c158', tipColor: '#2563eb', metallic: 0.32 },
  },
  master_custom: {
    id: 'master_custom', name: '大师定制杆', tag: '超长瞄准',
    maxSpeed: 6.9, aimLength: 2.40, deflectionLength: 0.78, tangentLength: 0.44,
    spinControl: 1.15, swayFactor: 0.45,
    style: { buttColor: '#1a1118', shaftColor: '#f6e7c8', wrapColor: '#3b1d2a', ringColor: '#f5d061', tipColor: '#0ea5e9', metallic: 0.48 },
  },
  ash_snooker: {
    id: 'ash_snooker', name: '斯诺克白蜡杆', tag: '斯诺克专精',
    maxSpeed: 6.1, aimLength: 2.10, deflectionLength: 0.65, tangentLength: 0.36,
    spinControl: 1.10, swayFactor: 0.52,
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
  if (variant === 'snooker') {
    const r = SNOOKER_BALL_RADIUS;
    const positions = [{ id: 0, x: SNOOKER_BAULK_X - 0.08, z: 0.06 }];
    const spacing = r * 2.012;
    const dx = spacing * Math.sqrt(3) / 2;
    const apexX = SNOOKER_SPOTS.pink.x + 2 * r + 0.004;
    let redId = 1;
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col <= row; col++) {
        positions.push({ id: redId++, x: apexX + row * dx, z: (col - row / 2) * spacing });
      }
    }
    positions.push(
      { id: 16, x: SNOOKER_SPOTS.yellow.x, z: SNOOKER_SPOTS.yellow.z },
      { id: 17, x: SNOOKER_SPOTS.green.x,  z: SNOOKER_SPOTS.green.z },
      { id: 18, x: SNOOKER_SPOTS.brown.x,  z: SNOOKER_SPOTS.brown.z },
      { id: 19, x: SNOOKER_SPOTS.blue.x,   z: SNOOKER_SPOTS.blue.z },
      { id: 20, x: SNOOKER_SPOTS.pink.x,   z: SNOOKER_SPOTS.pink.z },
      { id: 21, x: SNOOKER_SPOTS.black.x,  z: SNOOKER_SPOTS.black.z }
    );
    return positions;
  }
  return CFG.getInitialRackPositions ? CFG.getInitialRackPositions() : [{ id: 0, x: CUE_START.x, z: CUE_START.z }];
}

// Exact table & pocket jaw dimensions aligned with physics geometry
const CORNER_MOUTH = 0.084;
const SIDE_MOUTH_HALF = 0.066;
const KNUCKLE_R = 0.012;

const CUSH_H = 0.041;
const CUSH_D = 0.046;
const RAIL_W = 0.088;
const RAIL_TOP_Y = 0.046;
const RAIL_BOT_Y = -0.016;

// Visual pocket well centers & radii (aligned to angled jaws & physics drop trajectories)
const VISUAL_POCKETS = POCKETS.map((pk) => {
  if (pk.corner) {
    const sx = Math.sign(pk.x);
    const sz = Math.sign(pk.z);
    return {
      ...pk,
      vx: sx * (HALF_W + 0.012),
      vz: sz * (HALF_H + 0.012),
      holeR: 0.0558,
      snookerHoleR: 0.0472,
      shieldR: 0.0582,
      castR: 0.060,
    };
  }
  const sz = Math.sign(pk.z);
  return {
    ...pk,
    vx: 0,
    vz: sz * (HALF_H + 0.026),
    holeR: 0.0522,
    snookerHoleR: 0.0442,
    shieldR: 0.0575,
    castR: 0.0595,
  };
});

// ---------------------------------------------------------------------------
// Geometry Builders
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

function buildFilletedFrontPolyline(B0, A0, A1, B1, radius = KNUCKLE_R, arcSegs = 10) {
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
    const d = radius * Math.tan(phi * 0.5);

    const s1x = A[0] - uxIn * d;
    const s1z = A[1] - uzIn * d;
    const cx = s1x - nInX * radius;
    const cz = s1z - nInZ * radius;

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
      arc.push({ x: cx + nx * radius, z: cz + nz * radius, nx, nz });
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

function createSweptK66CushionMesh(B0, A0, A1, B1, backAxis, backCoord, material) {
  const curve = buildFilletedFrontPolyline(B0, A0, A1, B1, KNUCKLE_R, 10);

  const profile = [
    [0.0102, 0.0000],
    [0.0072, 0.0115],
    [0.0012, 0.0315],
    [0.0000, 0.0355],
    [0.0016, 0.0386],
    [0.0085, CUSH_H],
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
  topGeo.translate(0, CUSH_H, 0);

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

function createJawFacingLiner(A, B, nx, nz, material) {
  const dx = B[0] - A[0];
  const dz = B[1] - A[1];
  const totalLen = Math.hypot(dx, dz);
  const ux = dx / totalLen;
  const uz = dz / totalLen;

  const startFrac = 0.34;
  const linerLen = totalLen * (1.0 - startFrac) + 0.002;
  const midFrac = (startFrac + 1.0) * 0.5;
  const mx = A[0] + dx * midFrac;
  const mz = A[1] + dz * midFrac;

  const thickness = 0.0038;
  const height = CUSH_H - 0.0015;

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

function createCornerCastingMesh(sx, sz, material) {
  const uIn = HALF_W + CUSH_D;
  const uOut = HALF_W + CUSH_D + RAIL_W;
  const vIn = HALF_H + CUSH_D;
  const vOut = HALF_H + CUSH_D + RAIL_W;
  const cornerR = 0.042;

  const pCx = HALF_W + 0.012;
  const pCz = HALF_H + 0.012;
  const cutR = 0.0598;

  const uStart = 1.082;
  const vStart = 0.522;
  const aLong = Math.atan2(vIn - pCz, uStart - pCx);
  const aShort = Math.atan2(vStart - pCz, uIn - pCx);

  const pts = [];
  pts.push([uStart, vIn]);
  pts.push([uStart, vOut]);
  pts.push([uOut - cornerR, vOut]);

  const outerSegs = 12;
  for (let i = 1; i <= outerSegs; i++) {
    const ang = Math.PI * 0.5 - (i / outerSegs) * (Math.PI * 0.5);
    pts.push([
      uOut - cornerR + Math.cos(ang) * cornerR,
      vOut - cornerR + Math.sin(ang) * cornerR,
    ]);
  }
  pts.push([uOut, vStart]);
  pts.push([uIn, vStart]);

  const innerSegs = 20;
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

function createSidePocketIronMesh(sz, material) {
  const vIn = HALF_H + CUSH_D;
  const vOut = HALF_H + CUSH_D + RAIL_W;
  const halfSpan = 0.078;

  const pCz = HALF_H + 0.026;
  const cutR = 0.0595;
  const dxHit = Math.sqrt(Math.max(0.0001, cutR * cutR - (vIn - pCz) * (vIn - pCz)));
  const aRight = Math.atan2(vIn - pCz, dxHit);
  const aLeft = Math.atan2(vIn - pCz, -dxHit);

  const pts = [
    [-halfSpan, vIn],
    [-halfSpan, vOut],
    [ halfSpan, vOut],
    [ halfSpan, vIn],
    [ dxHit, vIn],
  ];

  const arcSegs = 20;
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

function createFeltBedWithPocketHoles() {
  const pad = 0.084;
  const hw = HALF_W + pad;
  const hh = HALF_H + pad;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw, hh);
  shape.lineTo(-hw, hh);
  shape.closePath();

  for (const pk of VISUAL_POCKETS) {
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
    uv.setXY(i, (wx + HALF_W) / TABLE_W, (wz + HALF_H) / TABLE_H);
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

function clampRayToTable(ox, oz, dx, dz, maxLen) {
  const minX = -HALF_W + 0.006;
  const maxX = HALF_W - 0.006;
  const minZ = -HALF_H + 0.006;
  const maxZ = HALF_H - 0.006;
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

// ---------------------------------------------------------------------------
// Custom Tapered Cue Stick with Live Material Styling (setCueStyle)
// Tip apex at local (0, 0, 0), shaft extending cleanly along -X
// ---------------------------------------------------------------------------
function buildCueStick(mapleWoodTex, cueButtTex) {
  const cueGroup = new THREE.Group();
  cueGroup.name = 'CueStick';
  cueGroup.rotation.order = 'YXZ';

  const cueMeshes = [];

  function latheSegment(pts, mat, segs = 32) {
    const geo = new THREE.LatheGeometry(pts, segs);
    geo.rotateZ(Math.PI / 2);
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

  // 1a. Chalked leather tip crown
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.0001, 0.0000),
    new THREE.Vector2(0.0029, 0.0005),
    new THREE.Vector2(0.0050, 0.0018),
    new THREE.Vector2(0.0060, 0.0036),
    new THREE.Vector2(0.00615, 0.0052),
  ], tipMat));

  // 1b. Layered leather tip base
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.00615, 0.0052),
    new THREE.Vector2(0.00622, 0.0088),
  ], leatherBaseMat));

  // 2. White phenolic / brass ferrule
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.00622, 0.0088),
    new THREE.Vector2(0.00642, 0.032),
  ], ferruleMat));

  // 3. Pro-taper shaft
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.00642, 0.032),
    new THREE.Vector2(0.00685, 0.24),
    new THREE.Vector2(0.0086,  0.52),
    new THREE.Vector2(0.0108,  0.770),
  ], shaftMat));

  // 4. Joint collar & metallic ringwork
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.0108, 0.770),
    new THREE.Vector2(0.01095, 0.784),
  ], buttMat));
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.01095, 0.784),
    new THREE.Vector2(0.0110,  0.790),
  ], ringMat));
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.0110,  0.790),
    new THREE.Vector2(0.01108, 0.798),
  ], silverRingMat));
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.01108, 0.798),
    new THREE.Vector2(0.01112, 0.804),
  ], ringMat));
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.01112, 0.804),
    new THREE.Vector2(0.01125, 0.816),
  ], buttMat));
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.01125, 0.816),
    new THREE.Vector2(0.01130, 0.822),
  ], ivoryRingMat));

  // 5. Inlaid forearm
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.01130, 0.822),
    new THREE.Vector2(0.01275, 1.010),
  ], forearmMat));

  // Upper wrap decorative accent ring
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.01275, 1.010),
    new THREE.Vector2(0.01284, 1.019),
  ], ringMat));

  // 6. Grip wrap
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.01284, 1.019),
    new THREE.Vector2(0.01455, 1.275),
  ], wrapMat));

  // Lower wrap decorative accent rings
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.01455, 1.275),
    new THREE.Vector2(0.01464, 1.284),
  ], ringMat));
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.01464, 1.284),
    new THREE.Vector2(0.01470, 1.290),
  ], ivoryRingMat));

  // 7. High-gloss butt sleeve
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.01470, 1.290),
    new THREE.Vector2(0.01545, 1.402),
  ], buttMat));

  // 8. Decorative butt ring + butt cap
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.01545, 1.402),
    new THREE.Vector2(0.01552, 1.410),
  ], ringMat));
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.01552, 1.410),
    new THREE.Vector2(0.01565, 1.430),
  ], ivoryRingMat));

  // 9. Contoured rubber bumper
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.01565, 1.430),
    new THREE.Vector2(0.0144,  1.445),
    new THREE.Vector2(0.0001,  1.448),
  ], bumperMat, 24));

  return {
    cueGroup,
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
// Broadcast-Style Aiming Guide (Supports Cue-Scaled Length & Variant Radius)
// ---------------------------------------------------------------------------
function buildAimGuide() {
  const aimGroup = new THREE.Group();
  aimGroup.name = 'AimGuide';
  aimGroup.visible = false;

  const cueLineGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(),
    new THREE.Vector3(0.5, 0, 0),
  ]);
  const cueLineMat = new THREE.LineDashedMaterial({
    color: 0xf5f0e3,
    dashSize: 0.026,
    gapSize: 0.017,
    transparent: true,
    opacity: 0.80,
    depthWrite: false,
  });
  const cueLine = new THREE.Line(cueLineGeo, cueLineMat);
  cueLine.renderOrder = 6;

  const cueGlowGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(),
    new THREE.Vector3(0.5, 0, 0),
  ]);
  const cueGlowMat = new THREE.LineBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
  });
  const cueGlowLine = new THREE.Line(cueGlowGeo, cueGlowMat);
  cueGlowLine.renderOrder = 5;

  // Translucent ghost ball silhouette + crisp contact ring (scales dynamically per variant)
  const ghostGroup = new THREE.Group();
  const ghostSphere = new THREE.Mesh(
    new THREE.SphereGeometry(BALL_RADIUS * 0.99, 28, 20),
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

  const ghostRingGeo = new THREE.RingGeometry(BALL_RADIUS * 0.92, BALL_RADIUS * 1.03, 48);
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
  ghostRing.position.y = -BALL_RADIUS + 0.0018;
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
  ghostCenter.position.y = -BALL_RADIUS + 0.0019;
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
  scene.background = new THREE.Color(0x0b0806);
  scene.fog = new THREE.Fog(0x0c0907, 9.5, 24.0);

  if (renderer) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    scene.environment = createBilliardStudioEnv(renderer);
  }

  // Lighting: 3-shade overhead 4200K billiard light rig + subtle grazing rim light
  // that reveals the plush worsted-wool felt nap & glossy phenolic ball clearcoat
  const hemiLight = new THREE.HemisphereLight(0xf2e4d0, 0x16120d, 0.48);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfff3df, 1.58);
  keyLight.position.set(0.05, 3.15, 0.16);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.near = 1.2;
  keyLight.shadow.camera.far = 5.2;
  keyLight.shadow.camera.left = -1.55;
  keyLight.shadow.camera.right = 1.55;
  keyLight.shadow.camera.top = 0.95;
  keyLight.shadow.camera.bottom = -0.95;
  keyLight.shadow.bias = -0.0003;
  keyLight.shadow.normalBias = 0.010;
  scene.add(keyLight);

  const shadePositions = [-0.72, 0.0, 0.72];
  for (const sx of shadePositions) {
    const shadeSpot = new THREE.SpotLight(0xfff1db, 2.45, 4.6, Math.PI * 0.35, 0.72, 1.45);
    shadeSpot.position.set(sx, 1.58, 0.0);
    shadeSpot.target.position.set(sx * 0.85, 0.0, 0.0);
    scene.add(shadeSpot);
    scene.add(shadeSpot.target);
  }

  // Subtle warm grazing rim + cool fill to accentuate phenolic balls & plush wool nap sheen
  const warmRim = new THREE.DirectionalLight(0xffd7ad, 0.38);
  warmRim.position.set(2.2, 1.35, 2.1);
  scene.add(warmRim);

  const coolFill = new THREE.DirectionalLight(0xc8dcf2, 0.24);
  coolFill.position.set(-2.3, 1.65, -1.9);
  scene.add(coolFill);

  // Outer fallback backdrop dome far behind the bar walls
  const clubTex = createClubBackdropTexture();
  const roomDome = new THREE.Mesh(
    new THREE.SphereGeometry(34, 32, 16),
    new THREE.MeshBasicMaterial({ map: clubTex, side: THREE.BackSide, fog: false, depthWrite: false })
  );
  scene.add(roomDome);

  // Initialize Upscale Billiard Bar & Lounge + Animated Walking Patrons
  const barScene = createBarScene(scene);

  // 2. Procedural textures (pre-cache both '8ball' and 'snooker' plush wool baize sets)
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

  const initialCloth = clothTexByVariant[initialVariant === 'snooker' ? 'snooker' : '8ball'];

  // UPGRADED Felt Material: MeshPhysicalMaterial with tactile worsted-wool fuzz/nap
  const mats = {
    feltBed: new THREE.MeshPhysicalMaterial({
      map: initialCloth.bedMap,
      normalMap: initialCloth.normalMap,
      normalScale: new THREE.Vector2(0.58, 0.58),
      bumpMap: initialCloth.bumpMap,
      bumpScale: 0.0026,
      roughnessMap: initialCloth.roughnessMap,
      roughness: 0.92,
      metalness: 0.0,
      sheen: 0.55,
      sheenRoughness: 0.72,
      sheenColor: new THREE.Color(0x6ee7a8),
      envMapIntensity: 0.44,
      color: new THREE.Color(0xffffff),
    }),
    feltCushion: new THREE.MeshPhysicalMaterial({
      map: initialCloth.map,
      normalMap: initialCloth.normalMap,
      normalScale: new THREE.Vector2(0.48, 0.48),
      bumpMap: initialCloth.bumpMap,
      bumpScale: 0.0020,
      roughnessMap: initialCloth.roughnessMap,
      roughness: 0.90,
      metalness: 0.0,
      sheen: 0.52,
      sheenRoughness: 0.72,
      sheenColor: new THREE.Color(0x68e0a0),
      envMapIntensity: 0.46,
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
      color: new THREE.Color(0xc29f59),
      roughnessMap: brushedBronzeTex,
      roughness: 0.32,
      metalness: 0.88,
      envMapIntensity: 1.15,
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
  };

  // 3. Build Billiard Table Group
  const tableGroup = new THREE.Group();
  tableGroup.name = 'BilliardTable';

  const outerHalfW = HALF_W + CUSH_D + RAIL_W;
  const outerHalfH = HALF_H + CUSH_D + RAIL_W;
  const outerW = outerHalfW * 2;
  const outerH = outerHalfH * 2;

  // 3a. Solid walnut pedestal legs with brushed-brass collars & feet
  const legGeo = new THREE.BoxGeometry(0.132, 0.62, 0.132);
  const legCollarGeo = new THREE.BoxGeometry(0.138, 0.014, 0.138);
  const footGeo = new THREE.CylinderGeometry(0.056, 0.064, 0.042, 24);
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
    tableGroup.add(leg);

    const collar = new THREE.Mesh(legCollarGeo, mats.brassTrim);
    collar.position.set(lx, -0.74, lz);
    tableGroup.add(collar);

    const foot = new THREE.Mesh(footGeo, mats.brassTrim);
    foot.position.set(lx, -0.78, lz);
    tableGroup.add(foot);
  }

  // 3b. Tactile wool baize bed with 6 true pocket openings (top surface at y = 0)
  const bed = new THREE.Mesh(createFeltBedWithPocketHoles(), mats.feltBed);
  bed.receiveShadow = true;
  tableGroup.add(bed);

  // 3c. Subtle variant-specific crisp baize overlay markers (supplementing the 2048x1024 bedMap)
  const eightBallMarkingsGroup = new THREE.Group();
  eightBallMarkingsGroup.name = 'EightBallMarkings';
  const headLineGeo = new THREE.PlaneGeometry(0.0018, TABLE_H - 0.016);
  headLineGeo.rotateX(-Math.PI / 2);
  const headLine = new THREE.Mesh(
    headLineGeo,
    new THREE.MeshBasicMaterial({
      color: 0xd9eee0,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  headLine.position.set(HEAD_STRING_X, 0.0004, 0);
  headLine.renderOrder = 1;
  eightBallMarkingsGroup.add(headLine);
  tableGroup.add(eightBallMarkingsGroup);

  // 3d. Under-cabinet walnut apron & hollow perimeter shadow reveal
  const revealH = 0.135;
  const revealY = -0.084;
  const revealLongGeo = new THREE.BoxGeometry(outerW - 0.04, revealH, 0.022);
  const revealShortGeo = new THREE.BoxGeometry(0.022, revealH, outerH - 0.08);
  for (const sz of [-1, 1]) {
    const rb = new THREE.Mesh(revealLongGeo, mats.revealDark);
    rb.position.set(0, revealY, sz * (outerHalfH - 0.022));
    tableGroup.add(rb);
  }
  for (const sx of [-1, 1]) {
    const rb = new THREE.Mesh(revealShortGeo, mats.revealDark);
    rb.position.set(sx * (outerHalfW - 0.022), revealY, 0);
    tableGroup.add(rb);
  }

  const apron = new THREE.Mesh(
    new THREE.BoxGeometry(outerW - 0.06, 0.15, outerH - 0.06),
    mats.apronWood
  );
  apron.position.set(0, -0.228, 0);
  apron.castShadow = true;
  apron.receiveShadow = true;
  tableGroup.add(apron);

  const apronTrim = new THREE.Mesh(
    new THREE.BoxGeometry(outerW - 0.052, 0.010, outerH - 0.052),
    mats.brassTrim
  );
  apronTrim.position.set(0, -0.295, 0);
  tableGroup.add(apronTrim);

  // 3e. Segmented chamfered walnut outer rails
  const longRailLen = 1.016;
  const longRailGeo = createChamferedRailGeo(longRailLen, RAIL_W, RAIL_TOP_Y, RAIL_BOT_Y);
  const longRailCenterZ = HALF_H + CUSH_D + RAIL_W * 0.5;

  const longRailDefs = [
    { pos: [-0.580, 0, -longRailCenterZ], rotY: Math.PI },
    { pos: [ 0.580, 0, -longRailCenterZ], rotY: Math.PI },
    { pos: [-0.580, 0,  longRailCenterZ], rotY: 0 },
    { pos: [ 0.580, 0,  longRailCenterZ], rotY: 0 },
  ];
  for (const rd of longRailDefs) {
    const m = new THREE.Mesh(longRailGeo, mats.frameWood);
    m.position.set(...rd.pos);
    m.rotation.y = rd.rotY;
    m.castShadow = true;
    m.receiveShadow = true;
    tableGroup.add(m);
  }

  const shortRailLen = 1.056;
  const shortRailGeo = createChamferedRailGeo(shortRailLen, RAIL_W, RAIL_TOP_Y, RAIL_BOT_Y);
  const shortRailCenterX = HALF_W + CUSH_D + RAIL_W * 0.5;

  const shortRailDefs = [
    { pos: [-shortRailCenterX, 0, 0], rotY: -Math.PI / 2 },
    { pos: [ shortRailCenterX, 0, 0], rotY:  Math.PI / 2 },
  ];
  for (const rd of shortRailDefs) {
    const m = new THREE.Mesh(shortRailGeo, mats.frameWood);
    m.position.set(...rd.pos);
    m.rotation.y = rd.rotY;
    m.castShadow = true;
    m.receiveShadow = true;
    tableGroup.add(m);
  }

  // 3f. Six beveled K66 emerald baize cushions + jaw facing liners
  const cornerLongA = HALF_W - CORNER_MOUTH;
  const cornerLongB = HALF_W - 0.022;
  const cornerJawOutZ = HALF_H + 0.056;

  const cornerShortA = HALF_H - CORNER_MOUTH;
  const cornerShortB = HALF_H - 0.022;
  const cornerJawOutX = HALF_W + 0.056;

  const sideA = SIDE_MOUTH_HALF;
  const sideB = 0.054;
  const sideJawOutZ = HALF_H + 0.058;

  const longBackZ = HALF_H + CUSH_D + 0.002;
  const shortBackX = HALF_W + CUSH_D + 0.002;

  const cushionSpecs = [
    {
      B0: [-cornerLongB, -cornerJawOutZ],
      A0: [-cornerLongA, -HALF_H],
      A1: [-sideA,       -HALF_H],
      B1: [-sideB,       -sideJawOutZ],
      axis: 'z',
      back: -longBackZ,
    },
    {
      B0: [ sideB,       -sideJawOutZ],
      A0: [ sideA,       -HALF_H],
      A1: [ cornerLongA, -HALF_H],
      B1: [ cornerLongB, -cornerJawOutZ],
      axis: 'z',
      back: -longBackZ,
    },
    {
      B0: [ cornerLongB,  cornerJawOutZ],
      A0: [ cornerLongA,  HALF_H],
      A1: [ sideA,        HALF_H],
      B1: [ sideB,        sideJawOutZ],
      axis: 'z',
      back:  longBackZ,
    },
    {
      B0: [-sideB,        sideJawOutZ],
      A0: [-sideA,        HALF_H],
      A1: [-cornerLongA,  HALF_H],
      B1: [-cornerLongB,  cornerJawOutZ],
      axis: 'z',
      back:  longBackZ,
    },
    {
      B0: [-cornerJawOutX,  cornerShortB],
      A0: [-HALF_W,         cornerShortA],
      A1: [-HALF_W,        -cornerShortA],
      B1: [-cornerJawOutX, -cornerShortB],
      axis: 'x',
      back: -shortBackX,
    },
    {
      B0: [ cornerJawOutX, -cornerShortB],
      A0: [ HALF_W,        -cornerShortA],
      A1: [ HALF_W,         cornerShortA],
      B1: [ cornerJawOutX,  cornerShortB],
      axis: 'x',
      back:  shortBackX,
    },
  ];

  for (const cs of cushionSpecs) {
    tableGroup.add(createSweptK66CushionMesh(cs.B0, cs.A0, cs.A1, cs.B1, cs.axis, cs.back, mats.feltCushion));

    const dx0 = cs.A0[0] - cs.B0[0];
    const dz0 = cs.A0[1] - cs.B0[1];
    const l0 = Math.hypot(dx0, dz0);
    tableGroup.add(createJawFacingLiner(cs.A0, cs.B0, -dz0 / l0, dx0 / l0, mats.jawFacingRubber));

    const dx1 = cs.B1[0] - cs.A1[0];
    const dz1 = cs.B1[1] - cs.A1[1];
    const l1 = Math.hypot(dx1, dz1);
    tableGroup.add(createJawFacingLiner(cs.A1, cs.B1, -dz1 / l1, dx1 / l1, mats.jawFacingRubber));
  }

  // 3g. Six Pocket Assemblies + Snooker Tight-Pocket Visual Reducer Rings
  const pocketDepth = 0.145;
  const snookerPocketReducersGroup = new THREE.Group();
  snookerPocketReducersGroup.name = 'SnookerPocketReducers';

  for (const pk of VISUAL_POCKETS) {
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

    const lipGeo = new THREE.RingGeometry(r * 0.97, r * 1.04, 32);
    lipGeo.rotateX(-Math.PI / 2);
    const lip = new THREE.Mesh(lipGeo, mats.jawFacingRubber);
    lip.position.y = 0.00055;

    const shieldH = 0.056;
    const shieldArc = pk.corner ? Math.PI * 1.06 : Math.PI * 0.94;
    const shield = new THREE.Mesh(
      new THREE.CylinderGeometry(pk.shieldR, pk.shieldR * 0.985, shieldH, 28, 1, true, 0, shieldArc),
      mats.pocketLeather
    );
    shield.position.y = shieldH * 0.5 - 0.003;
    shield.castShadow = true;
    shield.receiveShadow = true;

    const rimGeo = new THREE.TorusGeometry(pk.shieldR, 0.0042, 10, 28, shieldArc);
    rimGeo.rotateX(Math.PI / 2);
    const rim = new THREE.Mesh(rimGeo, mats.pocketLeather);
    rim.position.y = shieldH - 0.003;
    rim.castShadow = true;

    if (pk.corner) {
      const sx = Math.sign(pk.x);
      const sz = Math.sign(pk.z);
      shield.rotation.y = Math.atan2(sx, sz) - shieldArc * 0.5;
      rim.rotation.y = shieldArc * 0.5 - Math.atan2(sz, sx);
      tableGroup.add(createCornerCastingMesh(sx, sz, mats.bronzeCasting));
    } else {
      const sz = Math.sign(pk.z);
      shield.rotation.y = (sz > 0 ? 0 : Math.PI) - shieldArc * 0.5;
      rim.rotation.y = shieldArc * 0.5 - Math.atan2(sz, 0);
      tableGroup.add(createSidePocketIronMesh(sz, mats.bronzeCasting));
    }

    g.add(well, bottom, lip, shield, rim);
    g.position.set(pk.vx, 0, pk.vz);
    tableGroup.add(g);

    // Snooker tighter-mouth visual pocket collar (narrows aperture from holeR to snookerHoleR)
    const reducer = new THREE.Group();
    reducer.position.set(pk.vx, 0, pk.vz);

    const baizeCollarGeo = new THREE.RingGeometry(pk.snookerHoleR, r * 1.03, 32);
    baizeCollarGeo.rotateX(-Math.PI / 2);
    const baizeCollar = new THREE.Mesh(baizeCollarGeo, mats.feltCushion);
    baizeCollar.position.y = 0.00075;

    const brassLipGeo = new THREE.TorusGeometry(pk.snookerHoleR + 0.0018, 0.0022, 8, 28);
    brassLipGeo.rotateX(Math.PI / 2);
    const brassLip = new THREE.Mesh(brassLipGeo, mats.brassTrim);
    brassLip.position.y = 0.0012;

    const innerWell = new THREE.Mesh(
      new THREE.CylinderGeometry(pk.snookerHoleR, pk.snookerHoleR * 0.92, pocketDepth * 0.7, 24, 1, true),
      mats.pocketBlack
    );
    innerWell.position.y = -pocketDepth * 0.35 + 0.0007;

    reducer.add(baizeCollar, brassLip, innerWell);
    snookerPocketReducersGroup.add(reducer);
  }
  tableGroup.add(snookerPocketReducersGroup);

  // 3h. 18 Inlaid Mother-of-Pearl & Brushed-Brass Diamond Sights along walnut rails
  const bezelGeoLong = createDiamondSightGeo(0.0104, 0.0056, 0.0010);
  const pearlGeoLong = createDiamondSightGeo(0.0080, 0.0042, 0.0014);
  const bezelGeoShort = createDiamondSightGeo(0.0104, 0.0056, 0.0010);
  const pearlGeoShort = createDiamondSightGeo(0.0080, 0.0042, 0.0014);
  bezelGeoShort.rotateY(Math.PI / 2);
  pearlGeoShort.rotateY(Math.PI / 2);

  const sightY = RAIL_TOP_Y + 0.0004;
  const longSightXs = [
    -HALF_W * 0.75, -HALF_W * 0.5, -HALF_W * 0.25,
     HALF_W * 0.25,  HALF_W * 0.5,  HALF_W * 0.75,
  ];
  const shortSightZs = [-HALF_H * 0.5, 0, HALF_H * 0.5];

  const sightsGroup = new THREE.Group();
  for (const sx of longSightXs) {
    for (const sz of [-longRailCenterZ, longRailCenterZ]) {
      const b = new THREE.Mesh(bezelGeoLong, mats.brassTrim);
      b.position.set(sx, sightY, sz);
      const p = new THREE.Mesh(pearlGeoLong, mats.sightPearl);
      p.position.set(sx, sightY + 0.00025, sz);
      sightsGroup.add(b, p);
    }
  }
  for (const sz of shortSightZs) {
    for (const sx of [-shortRailCenterX, shortRailCenterX]) {
      const b = new THREE.Mesh(bezelGeoShort, mats.brassTrim);
      b.position.set(sx, sightY, sz);
      const p = new THREE.Mesh(pearlGeoShort, mats.sightPearl);
      p.position.set(sx, sightY + 0.00025, sz);
      sightsGroup.add(b, p);
    }
  }
  tableGroup.add(sightsGroup);
  scene.add(tableGroup);

  // 4. Dual Variant Ball Pools (16 American 8-Ball + 22 Authentic Snooker Balls)
  // UPGRADED Ball Materials: MeshPhysicalMaterial with clearcoat 1.0, clearcoatRoughness 0.045, roughness 0.10
  function buildBallPool(variantName, count, radius, texFactory) {
    const geo = new THREE.SphereGeometry(radius, 48, 36);
    const shGeo = new THREE.PlaneGeometry(radius * 2.42, radius * 2.42);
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
      const mat = new THREE.MeshPhysicalMaterial({
        map: tex,
        roughness: 0.10,
        metalness: 0.0,
        clearcoat: 1.0,
        clearcoatRoughness: 0.045,
        ior: 1.54,
        reflectivity: 0.96,
        envMapIntensity: 1.35,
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
          opacity: 0.94,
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
    '8ball': buildBallPool('8ball', 16, BALL_RADIUS, createBallTexture),
    snooker: buildBallPool('snooker', 22, SNOOKER_BALL_RADIUS, createSnookerBallTexture),
  };

  let currentVariant = '8ball';
  let currentRadius = BALL_RADIUS;
  let activePool = ballPools['8ball'];

  // 5. Custom Tapered Cue Stick + Per-Cue Butt Texture Cache
  const cueParts = buildCueStick(mapleWoodTex, defaultCueButtTex);
  const { cueGroup, cueMeshes, materials: cueMats } = cueParts;
  cueGroup.visible = false;
  scene.add(cueGroup);

  const cueButtTexCache = new Map();
  let activeCue = resolveCue('pro_maple');

  function setCueStyle(cueId) {
    const cue = resolveCue(cueId);
    activeCue = cue;
    const style = cue.style || FALLBACK_CUE_MAP.pro_maple.style;
    const isCarbon = cue.id === 'carbon_break';
    const isAsh = cue.id === 'ash_snooker';
    const metallic = Number.isFinite(style.metallic) ? style.metallic : 0.32;

    // Tip color
    cueMats.tipMat.color.set(style.tipColor || '#2563eb');

    // Ferrule (brass ferrule on traditional Snooker cue, white phenolic on pool cues, dark steel on carbon break)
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

    // Shaft wood / carbon weave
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

    // Butt sleeve & joint collar
    cueMats.buttMat.color.set(style.buttColor || '#2d1810');
    cueMats.buttMat.metalness = metallic * 0.35;
    cueMats.buttMat.roughness = isCarbon ? 0.22 : 0.14;

    // Inlaid forearm texture tailored to cue style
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

    // Wrap & metallic accent rings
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
  const ringGeo = new THREE.RingGeometry(BALL_RADIUS * 1.15, BALL_RADIUS * 1.44, 48);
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
  placementRing.position.set(CUE_START.x, 0.002, CUE_START.z);
  placementRing.visible = false;
  placementRing.renderOrder = 5;

  const innerFillGeo = new THREE.CircleGeometry(BALL_RADIUS * 1.13, 36);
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
  // Variant Switcher: setVariant('8ball' | 'snooker')
  // -------------------------------------------------------------------------
  function setVariant(variant = '8ball') {
    const next = variant === 'snooker' ? 'snooker' : '8ball';
    const isSnooker = next === 'snooker';
    currentVariant = next;
    activePool = ballPools[next];
    currentRadius = activePool.radius;

    // 1. Swap cloth textures seamlessly (Simonis 860 vs Strachan Snooker with D-zone & 6 spots)
    const cloth = clothTexByVariant[next];
    mats.feltBed.map = cloth.bedMap;
    mats.feltBed.normalMap = cloth.normalMap;
    mats.feltBed.bumpMap = cloth.bumpMap;
    mats.feltBed.roughnessMap = cloth.roughnessMap;
    mats.feltBed.sheenColor.setHex(isSnooker ? 0x74eba8 : 0x6ee7a8);
    mats.feltBed.needsUpdate = true;

    mats.feltCushion.map = cloth.map;
    mats.feltCushion.normalMap = cloth.normalMap;
    mats.feltCushion.bumpMap = cloth.bumpMap;
    mats.feltCushion.roughnessMap = cloth.roughnessMap;
    mats.feltCushion.needsUpdate = true;

    // 2. Toggle markings & tighter Snooker pocket reducers
    eightBallMarkingsGroup.visible = !isSnooker;
    snookerPocketReducersGroup.visible = isSnooker;

    // 3. Toggle active ball pool (16 pool balls vs 22 snooker balls)
    ballPools['8ball'].ballsGrp.visible = !isSnooker;
    ballPools['8ball'].shadowsGrp.visible = !isSnooker;
    ballPools.snooker.ballsGrp.visible = isSnooker;
    ballPools.snooker.shadowsGrp.visible = isSnooker;

    // 4. Scale ghost ball & placement ring cleanly to match current ball radius
    const radiusScale = currentRadius / BALL_RADIUS;
    aimParts.ghostGroup.scale.setScalar(radiusScale);
    placementRing.userData.baseScale = radiusScale;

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

    // Auto-align variant pool if caller passes 22 balls while in 8ball mode
    if (ballStates.length > 16 && currentVariant !== 'snooker') {
      setVariant('snooker');
    }

    const { meshes, shadows, count, radius } = activePool;
    const isSnooker = currentVariant === 'snooker';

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
      mesh.position.set(b.x, b.y, b.z);
      if (
        Number.isFinite(b.qx) &&
        Number.isFinite(b.qy) &&
        Number.isFinite(b.qz) &&
        Number.isFinite(b.qw)
      ) {
        mesh.quaternion.set(b.qx, b.qy, b.qz, b.qw);
      }

      const bRadius = Number.isFinite(b.radius) ? b.radius : radius;
      const dy = b.y - bRadius;
      if (dy < -0.008 || dy > 0.25) {
        sh.visible = false;
        continue;
      }

      let overHole = false;
      for (let p = 0; p < VISUAL_POCKETS.length; p++) {
        const pk = VISUAL_POCKETS[p];
        const hr = isSnooker ? pk.snookerHoleR : pk.holeR;
        if (Math.hypot(b.x - pk.vx, b.z - pk.vz) < hr * 0.96) {
          overHole = true;
          break;
        }
      }
      if (overHole && (b.dropping || dy < -0.0008)) {
        sh.visible = false;
        continue;
      }

      const heightFade = dy >= 0
        ? Math.max(0, 1 - dy / 0.14)
        : Math.max(0, 1 + dy / 0.008);
      const scaleLift = dy >= 0 ? 1 + dy * 3.5 : 1.0;

      sh.visible = heightFade > 0.02;
      sh.position.set(b.x, 0.0006, b.z);
      sh.scale.setScalar(scaleLift);
      sh.material.opacity = 0.94 * heightFade;
    }
  }

  // Supports BOTH:
  //   1. CONTRACT.md signature: updateCue(cueBallPos, angleRad, pullback, visible, opacity, swayOffset)
  //   2. Legacy object signature: updateCue({ cueX, cueZ, angleRad, pullback, spinX, spinY, visible, opacity, swayOffset })
  function updateCue(arg0, arg1, arg2, arg3, arg4, arg5) {
    let visible = false;
    let cueX;
    let cueZ;
    let angleRad = 0;
    let pullback = 0;
    let spinX = 0;
    let spinY = 0;
    let opacity;
    let swayOffset = null;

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

    const effectiveAngle = angleRad + swayYaw;
    const dirX = Math.cos(effectiveAngle);
    const dirZ = Math.sin(effectiveAngle);
    const rightX = -dirZ;
    const rightZ = dirX;

    const r = currentRadius;
    const maxSpinOffset = r * 0.56;
    const latOffset = Math.max(-1, Math.min(1, spinX || 0)) * maxSpinOffset + handX;
    const vertOffset = Math.max(-1, Math.min(1, spinY || 0)) * maxSpinOffset + handY;

    const tipDist = Math.max(r * 0.92, r + 0.014 + (pullback || 0));
    const tipX = cueX - dirX * tipDist + rightX * latOffset;
    const tipZ = cueZ - dirZ * tipDist + rightZ * latOffset;
    const tipY = Math.max(0.010, r + vertOffset);
    const cuePitch = Math.max(-0.48, Math.min(-0.015, -0.058 + swayPitch));

    cueGroup.visible = true;
    cueGroup.position.set(tipX, tipY, tipZ);
    cueGroup.rotation.set(0, -effectiveAngle, cuePitch);

    if (Number.isFinite(opacity)) {
      const clampedOp = Math.max(0, Math.min(1, opacity));
      for (let i = 0; i < cueMeshes.length; i++) {
        cueMeshes[i].material.opacity = clampedOp;
        cueMeshes[i].castShadow = clampedOp > 0.5;
      }
    }
  }

  function setLineEndpoints(line, x0, y0, z0, x1, y1, z1, dashed = false) {
    const pos = line.geometry.attributes.position;
    pos.setXYZ(0, x0, y0, z0);
    pos.setXYZ(1, x1, y1, z1);
    pos.needsUpdate = true;
    line.geometry.computeBoundingSphere();
    if (dashed) {
      line.computeLineDistances();
    }
  }

  function updateAim(aimData, visible, cueStats = null) {
    if (!visible || !aimData) {
      aimGroup.visible = false;
      return;
    }

    const {
      hitType,
      contactX,
      contactZ,
      cueDirX,
      cueDirZ,
      hitBallX,
      hitBallZ,
      objectDirX,
      objectDirZ,
      tangentDirX,
      tangentDirZ,
      distance,
    } = aimData;

    // Resolve cue start position gracefully whether or not physics.raycastAim populates cueX/cueZ
    let cueX = aimData.cueX;
    let cueZ = aimData.cueZ;
    if (!Number.isFinite(cueX) || !Number.isFinite(cueZ)) {
      if (Number.isFinite(contactX) && Number.isFinite(contactZ) &&
          Number.isFinite(cueDirX) && Number.isFinite(cueDirZ) && Number.isFinite(distance)) {
        cueX = contactX - cueDirX * distance;
        cueZ = contactZ - cueDirZ * distance;
      } else {
        const cueMesh = activePool.meshes[0];
        cueX = cueMesh ? cueMesh.position.x : CUE_START.x;
        cueZ = cueMesh ? cueMesh.position.z : CUE_START.z;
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

    // Cue-dependent sight reach (visibly differs per cue: House 0.75m vs Master Custom 2.40m!)
    const stats = cueStats || activeCue || FALLBACK_CUE_MAP.pro_maple;
    const maxAimLen = Number.isFinite(stats.aimLength) ? Math.max(0.2, stats.aimLength) : 1.55;
    const maxDeflectLen = Number.isFinite(stats.deflectionLength) ? Math.max(0.05, stats.deflectionLength) : 0.48;
    const maxTangentLen = Number.isFinite(stats.tangentLength) ? Math.max(0.04, stats.tangentLength) : 0.28;

    const rayDx = contactX - cueX;
    const rayDz = contactZ - cueZ;
    const fullDist = Math.hypot(rayDx, rayDz);
    const withinReach = fullDist <= maxAimLen + 0.002;
    const drawnDist = Math.min(fullDist, maxAimLen);
    const dirX = fullDist > 1e-5 ? rayDx / fullDist : (cueDirX ?? 1);
    const dirZ = fullDist > 1e-5 ? rayDz / fullDist : (cueDirZ ?? 0);
    const endX = withinReach ? contactX : cueX + dirX * drawnDist;
    const endZ = withinReach ? contactZ : cueZ + dirZ * drawnDist;

    aimGroup.visible = true;
    const r = currentRadius;
    const lineY = r * 0.44;

    // 1. Cue-to-ghost sleek ivory dashed guide + whisper hairline (capped at cue aimLength)
    setLineEndpoints(aimParts.cueLine, cueX, lineY, cueZ, endX, lineY, endZ, true);
    setLineEndpoints(aimParts.cueGlowLine, cueX, lineY - 0.0004, cueZ, endX, lineY - 0.0004, endZ, false);
    aimParts.cueLine.material.opacity = withinReach ? 0.80 : 0.62;

    // 2. Ghost ball & contact ring (only shown when target contact is within cue's aimLength)
    const isBallHit = hitType === 'ball';
    if (withinReach) {
      aimParts.ghostGroup.visible = true;
      aimParts.ghostGroup.position.set(contactX, r, contactZ);
      aimParts.ghostSphere.material.opacity = isBallHit ? 0.17 : 0.10;
      aimParts.ghostRing.material.opacity = isBallHit ? 0.76 : 0.42;
    } else {
      aimParts.ghostGroup.visible = false;
    }

    // 3. Object-ball predicted travel line (scaled by cue deflectionLength)
    if (withinReach && isBallHit && Number.isFinite(objectDirX) && Number.isFinite(objectDirZ)) {
      const oLen = Math.hypot(objectDirX, objectDirZ);
      if (oLen > 1e-4) {
        const odx = objectDirX / oLen;
        const odz = objectDirZ / oLen;
        const ox = Number.isFinite(hitBallX) ? hitBallX : contactX + odx * r * 2;
        const oz = Number.isFinite(hitBallZ) ? hitBallZ : contactZ + odz * r * 2;
        const segLen = clampRayToTable(ox, oz, odx, odz, maxDeflectLen);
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

    // 4. Cue-ball post-impact tangent deflection line (scaled by cue tangentLength)
    if (withinReach && isBallHit && Number.isFinite(tangentDirX) && Number.isFinite(tangentDirZ)) {
      const tLen = Math.hypot(tangentDirX, tangentDirZ);
      if (tLen > 1e-4) {
        const tdx = tangentDirX / tLen;
        const tdz = tangentDirZ / tLen;
        const segLen = clampRayToTable(contactX, contactZ, tdx, tdz, maxTangentLen);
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

  function updateEnvironment(dt, cameraPos) {
    barScene.update(dt, cameraPos);
  }

  function getPatronCount() {
    return barScene.getPatronCount();
  }

  function getBallRadius() {
    return currentRadius;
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
    updateBalls,
    updateCue,
    updateAim,
    updatePlacementRing,
    setVariant,
    setCueStyle,
    updateEnvironment,
    getPatronCount,
    getBallRadius,
  };
}
