// Photorealistic 3D American 8-Ball Billiard Table, Aramith Phenolic Balls,
// Grounded Contact Shadows, Custom Inlaid Cue Stick, Sleek Aiming Guide,
// and Ball-in-Hand Placement Ring.

import * as THREE from 'three';
import {
  BALL_RADIUS,
  TABLE_W,
  TABLE_H,
  HALF_W,
  HALF_H,
  POCKETS,
  POCKET_R,
  HEAD_STRING_X,
  CUE_START,
  FOOT_SPOT,
  getInitialRackPositions,
} from './config.js';
import {
  createBallTexture,
  createFeltTextures,
  createMapleWoodTexture,
  createWalnutWoodTextures,
  createStitchedLeatherTexture,
  createBrushedBronzeTexture,
  createCueButtTexture,
  createContactShadowTexture,
  createBilliardStudioEnv,
  createClubBackdropTexture,
} from './textures.js';

// Exact table & pocket jaw dimensions aligned with physics geometry
const CORNER_MOUTH = 0.084;
const SIDE_MOUTH_HALF = 0.066;
const KNUCKLE_R = 0.012;

const CUSH_H = 0.041;       // K66 cushion top height above bed
const CUSH_D = 0.046;       // Cushion depth from nose to wood rail inner edge
const RAIL_W = 0.088;       // Hardwood top-rail width outside cushion
const RAIL_TOP_Y = 0.046;   // Hardwood rail top surface (5mm step above cushion)
const RAIL_BOT_Y = -0.016;

// Visual pocket well centers & radii (aligned to angled jaws & physics drop trajectories)
const VISUAL_POCKETS = POCKETS.map((pk) => {
  if (pk.corner) {
    const sx = Math.sign(pk.x);
    const sz = Math.sign(pk.z);
    return {
      ...pk,
      vx: sx * (HALF_W + 0.012), // ±1.132
      vz: sz * (HALF_H + 0.012), // ±0.572
      holeR: 0.0558,
      shieldR: 0.0582,
      castR: 0.060,
    };
  }
  const sz = Math.sign(pk.z);
  return {
    ...pk,
    vx: 0,
    vz: sz * (HALF_H + 0.026),   // ±0.586
    holeR: 0.0522,
    shieldR: 0.0575,
    castR: 0.0595,
  };
});

// ---------------------------------------------------------------------------
// Geometry Builders
// ---------------------------------------------------------------------------

// Chamfered hardwood rail segment along X (local Z: -width/2 = inner edge, +width/2 = outer edge)
function createChamferedRailGeo(length, width = RAIL_W, topY = RAIL_TOP_Y, botY = RAIL_BOT_Y) {
  const hw = width * 0.5;
  const h = topY - botY;
  const shape = new THREE.Shape();

  // Cross-section in (zLocal, yLocal): inner edge at -hw, outer edge at +hw
  shape.moveTo(-hw, 0);
  shape.lineTo(hw - 0.006, 0);
  shape.lineTo(hw, 0.008);
  shape.lineTo(hw, h - 0.011);
  shape.lineTo(hw - 0.011, h);          // Crisp 45° outer chamfer
  shape.lineTo(-hw + 0.006, h);         // Flat crowned top rail
  shape.lineTo(-hw, h - 0.005);         // Subtle inner cushion-lip bevel
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: length,
    bevelEnabled: false,
    curveSegments: 4,
  });
  // Extrude runs along +Z; rotate so length runs along X, cross-section Z stays on Z
  geo.translate(0, botY, -length * 0.5);
  geo.rotateY(Math.PI / 2);

  // Clean world-scaled UVs so fine walnut grain flows lengthwise along each rail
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

// Compute a smooth 2D polyline with exact tangent circular fillets at corners A0 and A1
// Points must be ordered B0 -> A0 -> A1 -> B1 so N_out = (-tz, tx) faces the playing field/pocket mouth.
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

// Build one complete K66 beveled cushion + 2 rounded jaw knuckles + 2 angled jaw facings
// Sweeps the authentic K66 profile (beveled underside recess + crisp nose at 63% ball height)
// along the filleted polyline and caps the emerald baize top deck flush to the walnut rail.
function createSweptK66CushionMesh(B0, A0, A1, B1, backAxis, backCoord, material) {
  const curve = buildFilletedFrontPolyline(B0, A0, A1, B1, KNUCKLE_R, 10);

  // K66 cross-section profile: [inwardRecessFromNose, yHeight]
  // Note maxRecess (0.0102) < KNUCKLE_R (0.012) guarantees zero self-intersection at knuckles.
  const profile = [
    [0.0102, 0.0000], // Recessed underside base (creates physical underside shadow)
    [0.0072, 0.0115], // Lower K66 underside bevel
    [0.0012, 0.0315], // Lower nose bevel
    [0.0000, 0.0355], // Crisp K66 nose apex (exact physics plane ±HALF_W / ±HALF_H)
    [0.0016, 0.0386], // Upper nose shoulder
    [0.0085, CUSH_H], // Top emerald baize crown
  ];

  const nCurve = curve.length;
  const nProf = profile.length;

  // Cumulative arc length along the front curve for clean worsted-cloth UV mapping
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
      // Outward normal = (T × Y) = (-tz, 0, tx) = N_out
      indices.push(a, b, c, a, c, d);
    }
  }

  const frontGeo = new THREE.BufferGeometry();
  frontGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  frontGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  frontGeo.setIndex(indices);
  frontGeo.computeVertexNormals();

  // Top emerald baize deck stretching smoothly from the K66 top crown back under the walnut rail
  const topRec = profile[nProf - 1][0];
  const crownPts = curve.map((p) => [p.x - p.nx * topRec, p.z - p.nz * topRec]);

  // Project back corners cleanly to the rail backing line (clamped if jaw end extends deeper)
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

  // Shape XY maps to world (X, -Z) after rotateX(-PI/2)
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

  // Solid underside shadow-blocker backing strip so low-angle cameras never see gaps inside jaws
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

// Build one dark vulcanized-rubber / leather pocket jaw facing liner along jaw A -> B
// Outward normal points into pocket mouth: N_jaw = (nx, nz)
function createJawFacingLiner(A, B, nx, nz, material) {
  const dx = B[0] - A[0];
  const dz = B[1] - A[1];
  const totalLen = Math.hypot(dx, dz);
  const ux = dx / totalLen;
  const uz = dz / totalLen;

  // Facing liner sits cleanly on the inner pocket-throat portion of the angled jaw
  const startFrac = 0.34;
  const linerLen = totalLen * (1.0 - startFrac) + 0.002;
  const midFrac = (startFrac + 1.0) * 0.5;
  const mx = A[0] + dx * midFrac;
  const mz = A[1] + dz * midFrac;

  const thickness = 0.0038;
  const height = CUSH_H - 0.0015;

  // Tapered K66-conforming rubber facing wedge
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

  // Align local +Z along U = (ux, uz) and local +X along N = (nx, nz)
  const mesh = new THREE.Mesh(geo, material);
  const basis = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(nx, 0, nz),
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(ux, 0, uz)
  );
  mesh.quaternion.setFromRotationMatrix(basis);
  // Position flush against the jaw face (slightly proud so zero z-fighting)
  mesh.position.set(mx + nx * 0.0004, 0, mz + nz * 0.0004);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

// Sculpted matte dark-bronze / brushed-gunmetal corner pocket casting
function createCornerCastingMesh(sx, sz, material) {
  // Build in positive quadrant (u = sx*x >= 0, v = sz*z >= 0) then map to (sx, sz)
  const uIn = HALF_W + CUSH_D;             // 1.166
  const uOut = HALF_W + CUSH_D + RAIL_W;   // 1.254
  const vIn = HALF_H + CUSH_D;             // 0.606
  const vOut = HALF_H + CUSH_D + RAIL_W;   // 0.694
  const cornerR = 0.042;

  const pCx = HALF_W + 0.012;              // 1.132
  const pCz = HALF_H + 0.012;              // 0.572
  const cutR = 0.0598;

  const uStart = 1.082;
  const vStart = 0.522;
  const aLong = Math.atan2(vIn - pCz, uStart - pCx);
  const aShort = Math.atan2(vStart - pCz, uIn - pCx);

  // Shape XY maps to world (X, -Z) after rotateX(-PI/2)
  const pts = [];
  pts.push([uStart, vIn]);
  pts.push([uStart, vOut]);
  pts.push([uOut - cornerR, vOut]);

  // Rounded outer table corner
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

  // Inner circular pocket cutout arc wrapping the leather shield
  const innerSegs = 20;
  for (let i = 1; i < innerSegs; i++) {
    const ang = aShort + (i / innerSegs) * (aLong - aShort);
    pts.push([pCx + Math.cos(ang) * cutR, pCz + Math.sin(ang) * cutR]);
  }

  // Transform to exact (sx, sz) quadrant and convert to Shape (x, -z)
  const shapePts = pts.map(([u, v]) => [sx * u, -sz * v]);
  // Ensure consistent CCW winding in Shape XY so ExtrudeGeometry faces outward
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

// Sculpted matte dark-bronze / brushed-gunmetal side pocket iron
function createSidePocketIronMesh(sz, material) {
  const vIn = HALF_H + CUSH_D;             // 0.606
  const vOut = HALF_H + CUSH_D + RAIL_W;   // 0.694
  const halfSpan = 0.078;

  const pCz = HALF_H + 0.026;              // 0.586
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

// Emerald felt bed with 6 true circular pocket cutouts aligned to the angled pocket throats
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
    // Shape XY maps to world (X, -Z) after rotateX(-PI/2)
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

// Inlaid mother-of-pearl + brushed-brass diamond sight geometry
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

// Clamp a 2D ray inside the inner playing rectangle so aim lines stop cleanly at cushions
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
// Custom Tapered Maple & Inlaid Ebony Cue Stick
// Tip apex at local (0, 0, 0), shaft extending cleanly along -X
// ---------------------------------------------------------------------------
function buildCueStick(mapleWoodTex, cueButtTex) {
  const cueGroup = new THREE.Group();
  cueGroup.name = 'CueStick';
  cueGroup.rotation.order = 'YXZ';

  function latheSegment(pts, mat, segs = 32) {
    const geo = new THREE.LatheGeometry(pts, segs);
    geo.rotateZ(Math.PI / 2);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    return mesh;
  }

  // Materials
  const chalkTipMat = new THREE.MeshStandardMaterial({
    color: 0x1c5998,
    roughness: 0.92,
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
  const mapleShaftMat = new THREE.MeshPhysicalMaterial({
    map: mapleWoodTex,
    color: 0xf8eedb,
    roughness: 0.30,
    metalness: 0.0,
    clearcoat: 0.36,
    clearcoatRoughness: 0.24,
  });
  const ebonyGlossMat = new THREE.MeshPhysicalMaterial({
    color: 0x120f0e,
    roughness: 0.14,
    metalness: 0.02,
    clearcoat: 0.95,
    clearcoatRoughness: 0.08,
  });
  const brassRingMat = new THREE.MeshStandardMaterial({
    color: 0xc9a863,
    roughness: 0.28,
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
    metalness: 0.02,
    clearcoat: 0.95,
    clearcoatRoughness: 0.08,
  });
  const linenWrapMat = new THREE.MeshStandardMaterial({
    color: 0x141313,
    roughness: 0.92,
    metalness: 0.0,
  });
  const bumperMat = new THREE.MeshStandardMaterial({
    color: 0x0b0b0c,
    roughness: 0.92,
    metalness: 0.0,
  });

  // 1a. Chalked Master-blue domed leather tip crown (x: 0 to -0.0052)
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.0001, 0.0000),
    new THREE.Vector2(0.0029, 0.0005),
    new THREE.Vector2(0.0050, 0.0018),
    new THREE.Vector2(0.0060, 0.0036),
    new THREE.Vector2(0.00615, 0.0052),
  ], chalkTipMat));

  // 1b. Layered dark brown leather tip base (x: -0.0052 to -0.0088)
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.00615, 0.0052),
    new THREE.Vector2(0.00622, 0.0088),
  ], leatherBaseMat));

  // 2. White phenolic ferrule (x: -0.0088 to -0.032)
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.00622, 0.0088),
    new THREE.Vector2(0.00642, 0.032),
  ], ferruleMat));

  // 3. Pro-taper hard-rock maple shaft (x: -0.032 to -0.770)
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.00642, 0.032),
    new THREE.Vector2(0.00685, 0.24),
    new THREE.Vector2(0.0086,  0.52),
    new THREE.Vector2(0.0108,  0.770),
  ], mapleShaftMat));

  // 4. Inlaid joint ringwork (ebony collar + brass/silver/ivory ringwork, x: -0.770 to -0.820)
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.0108, 0.770),
    new THREE.Vector2(0.01095, 0.784),
  ], ebonyGlossMat));
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.01095, 0.784),
    new THREE.Vector2(0.0110,  0.788),
  ], brassRingMat));
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.0110,  0.788),
    new THREE.Vector2(0.01108, 0.796),
  ], silverRingMat));
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.01108, 0.796),
    new THREE.Vector2(0.01112, 0.800),
  ], brassRingMat));
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.01112, 0.800),
    new THREE.Vector2(0.01125, 0.816),
  ], ebonyGlossMat));
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.01125, 0.816),
    new THREE.Vector2(0.01130, 0.820),
  ], ivoryRingMat));

  // 5. Ebony forearm with inlaid maple/ivory points (x: -0.820 to -1.010)
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.01130, 0.820),
    new THREE.Vector2(0.01275, 1.010),
  ], forearmMat));

  // Upper wrap decorative ringwork
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.01275, 1.010),
    new THREE.Vector2(0.01282, 1.016),
  ], brassRingMat));

  // 6. Black Irish-linen textured grip wrap (x: -1.016 to -1.275)
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.01282, 1.016),
    new THREE.Vector2(0.01455, 1.275),
  ], linenWrapMat));

  // Lower wrap decorative ringwork (brass + ivory + ebony)
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.01455, 1.275),
    new THREE.Vector2(0.01462, 1.281),
  ], brassRingMat));
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.01462, 1.281),
    new THREE.Vector2(0.01470, 1.288),
  ], ivoryRingMat));

  // 7. High-gloss dark ebony butt sleeve (x: -1.288 to -1.402)
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.01470, 1.288),
    new THREE.Vector2(0.01545, 1.402),
  ], ebonyGlossMat));

  // 8. Decorative brass ring + warm-ivory butt cap (x: -1.402 to -1.430)
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.01545, 1.402),
    new THREE.Vector2(0.01550, 1.407),
  ], brassRingMat));
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.01550, 1.407),
    new THREE.Vector2(0.01565, 1.430),
  ], ivoryRingMat));

  // 9. Contoured matte-black rubber bumper (x: -1.430 to -1.448)
  cueGroup.add(latheSegment([
    new THREE.Vector2(0.01565, 1.430),
    new THREE.Vector2(0.0144,  1.445),
    new THREE.Vector2(0.0001,  1.448),
  ], bumperMat, 24));

  return cueGroup;
}

// ---------------------------------------------------------------------------
// Sleek, Refined Broadcast-Style Aiming Guide (Non-Arcadey)
// Subtle translucent warm-ivory dashed guide + clean ghost-ball ring
// ---------------------------------------------------------------------------
function buildAimGuide() {
  const aimGroup = new THREE.Group();
  aimGroup.name = 'AimGuide';
  aimGroup.visible = false;

  // 1a. Primary crisp dashed warm-ivory guide line
  const cueLineGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(),
    new THREE.Vector3(0.5, 0, 0),
  ]);
  const cueLineMat = new THREE.LineDashedMaterial({
    color: 0xf5f0e3,
    dashSize: 0.026,
    gapSize: 0.017,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
  });
  const cueLine = new THREE.Line(cueLineGeo, cueLineMat);
  cueLine.renderOrder = 6;

  // 1b. Whisper-thin continuous ivory hairline for crisp read across shadows
  const cueGlowGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(),
    new THREE.Vector3(0.5, 0, 0),
  ]);
  const cueGlowMat = new THREE.LineBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.12,
    depthWrite: false,
  });
  const cueGlowLine = new THREE.Line(cueGlowGeo, cueGlowMat);
  cueGlowLine.renderOrder = 5;

  // 2. Clean translucent ghost ball silhouette + crisp ground contact ring
  const ghostGroup = new THREE.Group();
  const ghostSphere = new THREE.Mesh(
    new THREE.SphereGeometry(BALL_RADIUS * 0.99, 28, 20),
    new THREE.MeshPhysicalMaterial({
      color: 0xfbf8f0,
      transparent: true,
      opacity: 0.16,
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
      opacity: 0.72,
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
      opacity: 0.55,
      depthWrite: false,
    })
  );
  ghostCenter.position.y = -BALL_RADIUS + 0.0019;
  ghostCenter.renderOrder = 6;

  ghostGroup.add(ghostSphere, ghostRing, ghostCenter);

  // 3. Object-ball predicted travel line (refined translucent champagne-ivory)
  const objLineGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(),
    new THREE.Vector3(0.3, 0, 0),
  ]);
  const objLineMat = new THREE.LineBasicMaterial({
    color: 0xeed9a6,
    transparent: true,
    opacity: 0.76,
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
      opacity: 0.74,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  objTip.renderOrder = 7;

  // 4. Cue-ball post-impact tangent line (subtle translucent ivory-silver dashes)
  const tanLineGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(),
    new THREE.Vector3(0.2, 0, 0),
  ]);
  const tanLineMat = new THREE.LineDashedMaterial({
    color: 0xdce4e0,
    dashSize: 0.015,
    gapSize: 0.014,
    transparent: true,
    opacity: 0.44,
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
// Main Export: createBilliardScene(scene, renderer)
// ---------------------------------------------------------------------------
export function createBilliardScene(scene, renderer) {
  // 1. Dark upscale billiards club atmosphere & 3-shade overhead lamp PMREM reflections
  scene.background = new THREE.Color(0x060807);
  scene.fog = new THREE.Fog(0x060807, 7.0, 18.0);

  if (renderer) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    scene.environment = createBilliardStudioEnv(renderer);
  }

  // Lighting: 3-shade overhead 4200K billiard light rig creating a rich warm-neutral
  // illumination pool across the emerald baize tapering smoothly toward the rails & club room
  const hemiLight = new THREE.HemisphereLight(0xd9e0d6, 0x0a140e, 0.36);
  scene.add(hemiLight);

  // Main overhead shadow-casting directional light aligned with center lamp shade
  const keyLight = new THREE.DirectionalLight(0xfff3df, 1.55);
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

  // Three warm-white 4200K overhead pool-lamp shades positioned along the table axis
  // Gives realistic warm-neutral illumination pool over the cloth + subtle falloff toward rails
  const shadePositions = [-0.72, 0.0, 0.72];
  for (const sx of shadePositions) {
    const shadeSpot = new THREE.SpotLight(0xfff1db, 2.35, 4.4, Math.PI * 0.34, 0.72, 1.45);
    shadeSpot.position.set(sx, 1.58, 0.0);
    shadeSpot.target.position.set(sx * 0.85, 0.0, 0.0);
    scene.add(shadeSpot);
    scene.add(shadeSpot.target);
  }

  // Subtle warm club ambient rim to kiss the chamfered walnut rails & bronze pocket castings
  const warmRim = new THREE.DirectionalLight(0xffdfc0, 0.28);
  warmRim.position.set(1.9, 1.6, 2.1);
  scene.add(warmRim);

  const coolFill = new THREE.DirectionalLight(0xc2d8ee, 0.20);
  coolFill.position.set(-2.1, 1.9, -1.8);
  scene.add(coolFill);

  // Seamless moody dark billiards lounge enclosure
  const roomGroup = new THREE.Group();
  roomGroup.name = 'ClubRoomEnclosure';
  const clubTex = createClubBackdropTexture();
  const roomDome = new THREE.Mesh(
    new THREE.SphereGeometry(34, 48, 24),
    new THREE.MeshBasicMaterial({ map: clubTex, side: THREE.BackSide, fog: false, depthWrite: false })
  );
  roomGroup.add(roomDome);

  const clubFloor = new THREE.Mesh(
    new THREE.CircleGeometry(30, 64),
    new THREE.MeshStandardMaterial({ color: 0x070a08, roughness: 0.94, metalness: 0.04 })
  );
  clubFloor.rotation.x = -Math.PI / 2;
  clubFloor.position.y = -0.80;
  clubFloor.receiveShadow = true;
  roomGroup.add(clubFloor);
  scene.add(roomGroup);

  // 2. Procedural textures & physically-based materials
  const feltTex = createFeltTextures();
  const walnutTex = createWalnutWoodTextures();
  const mapleWoodTex = createMapleWoodTexture();
  const leatherTex = createStitchedLeatherTexture();
  const brushedBronzeTex = createBrushedBronzeTexture();
  const cueButtTex = createCueButtTexture();
  const contactShadowTex = createContactShadowTexture();

  const mats = {
    feltBed: new THREE.MeshPhysicalMaterial({
      map: feltTex.bedMap,
      normalMap: feltTex.normalMap,
      normalScale: new THREE.Vector2(0.32, 0.32),
      roughnessMap: feltTex.roughnessMap,
      roughness: 0.94,
      metalness: 0.0,
      sheen: 0.48,
      sheenRoughness: 0.78,
      sheenColor: new THREE.Color(0x2d8654),
      envMapIntensity: 0.42,
      color: new THREE.Color(0xffffff),
    }),
    feltCushion: new THREE.MeshPhysicalMaterial({
      map: feltTex.map,
      normalMap: feltTex.normalMap,
      normalScale: new THREE.Vector2(0.28, 0.28),
      roughnessMap: feltTex.roughnessMap,
      roughness: 0.92,
      metalness: 0.0,
      sheen: 0.45,
      sheenRoughness: 0.78,
      sheenColor: new THREE.Color(0x2a804f),
      envMapIntensity: 0.46,
      color: new THREE.Color(0xe6f2ea),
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

  // 3. Build Pool Table Group
  const tableGroup = new THREE.Group();
  tableGroup.name = 'BilliardTable';

  const outerHalfW = HALF_W + CUSH_D + RAIL_W; // 1.254
  const outerHalfH = HALF_H + CUSH_D + RAIL_W; // 0.694
  const outerW = outerHalfW * 2;
  const outerH = outerHalfH * 2;

  // 3a. Solid walnut pedestal legs with brushed-brass trim collars & leveling feet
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

  // 3b. Emerald Simonis-860 felt bed with 6 true pocket openings (top surface at y = 0)
  const bed = new THREE.Mesh(createFeltBedWithPocketHoles(), mats.feltBed);
  bed.receiveShadow = true;
  tableGroup.add(bed);

  // 3c. Authentic baize markings: delicate chalked head-string line, foot spot & head spot
  const headLineGeo = new THREE.PlaneGeometry(0.0022, TABLE_H - 0.014);
  headLineGeo.rotateX(-Math.PI / 2);
  const headLine = new THREE.Mesh(
    headLineGeo,
    new THREE.MeshBasicMaterial({
      color: 0xd9eee0,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  headLine.position.set(HEAD_STRING_X, 0.0004, 0);
  headLine.renderOrder = 1;
  tableGroup.add(headLine);

  const footSpotOuterGeo = new THREE.CircleGeometry(0.0105, 24);
  footSpotOuterGeo.rotateX(-Math.PI / 2);
  const footSpotOuter = new THREE.Mesh(
    footSpotOuterGeo,
    new THREE.MeshBasicMaterial({
      color: 0x0d120f,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  footSpotOuter.position.set(FOOT_SPOT.x, 0.00045, FOOT_SPOT.z);
  footSpotOuter.renderOrder = 1;
  tableGroup.add(footSpotOuter);

  const footSpotInnerGeo = new THREE.CircleGeometry(0.0032, 16);
  footSpotInnerGeo.rotateX(-Math.PI / 2);
  const footSpotInner = new THREE.Mesh(
    footSpotInnerGeo,
    new THREE.MeshBasicMaterial({
      color: 0xebe6d6,
      transparent: true,
      opacity: 0.84,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    })
  );
  footSpotInner.position.set(FOOT_SPOT.x, 0.0005, FOOT_SPOT.z);
  footSpotInner.renderOrder = 1;
  tableGroup.add(footSpotInner);

  const headSpotGeo = new THREE.CircleGeometry(0.0038, 16);
  headSpotGeo.rotateX(-Math.PI / 2);
  const headSpot = new THREE.Mesh(
    headSpotGeo,
    new THREE.MeshBasicMaterial({
      color: 0xd9eee0,
      transparent: true,
      opacity: 0.30,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  headSpot.position.set(CUE_START.x, 0.00045, CUE_START.z);
  headSpot.renderOrder = 1;
  tableGroup.add(headSpot);

  // 3d. Under-cabinet walnut apron & hollow perimeter shadow reveal
  //     (strictly outside the 6 deep pocket wells so wells stay pitch-black down to y = -0.145)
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

  // Lower walnut cabinet apron cleanly below -0.15m pocket wells
  const apron = new THREE.Mesh(
    new THREE.BoxGeometry(outerW - 0.06, 0.15, outerH - 0.06),
    mats.apronWood
  );
  apron.position.set(0, -0.228, 0);
  apron.castShadow = true;
  apron.receiveShadow = true;
  tableGroup.add(apron);

  // Subtle brushed-brass lower apron trim accent molding
  const apronTrim = new THREE.Mesh(
    new THREE.BoxGeometry(outerW - 0.052, 0.010, outerH - 0.052),
    mats.brassTrim
  );
  apronTrim.position.set(0, -0.295, 0);
  tableGroup.add(apronTrim);

  // 3e. Segmented chamfered walnut outer rails (zero wood poking into pocket openings!)
  const longRailLen = 1.016; // spans |x| from 0.072 to 1.088
  const longRailGeo = createChamferedRailGeo(longRailLen, RAIL_W, RAIL_TOP_Y, RAIL_BOT_Y);
  const longRailCenterZ = HALF_H + CUSH_D + RAIL_W * 0.5; // 0.650

  const longRailDefs = [
    // Far rails (-Z): rotateY(PI) so outer chamfer faces -Z
    { pos: [-0.580, 0, -longRailCenterZ], rotY: Math.PI },
    { pos: [ 0.580, 0, -longRailCenterZ], rotY: Math.PI },
    // Near rails (+Z): outer chamfer faces +Z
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

  const shortRailLen = 1.056; // spans z from -0.528 to +0.528
  const shortRailGeo = createChamferedRailGeo(shortRailLen, RAIL_W, RAIL_TOP_Y, RAIL_BOT_Y);
  const shortRailCenterX = HALF_W + CUSH_D + RAIL_W * 0.5; // 1.210

  const shortRailDefs = [
    // Left rail (-X): outer chamfer faces -X
    { pos: [-shortRailCenterX, 0, 0], rotY: -Math.PI / 2 },
    // Right rail (+X): outer chamfer faces +X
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

  // 3f. Six beveled K66 emerald baize cushions + 12 rounded 12mm jaw knuckles
  //     + 12 exact angled pocket jaw facings + dark rubber/leather facing liners!
  const cornerLongA = HALF_W - CORNER_MOUTH;  // 1.036
  const cornerLongB = HALF_W - 0.022;         // 1.098
  const cornerJawOutZ = HALF_H + 0.056;       // 0.616

  const cornerShortA = HALF_H - CORNER_MOUTH; // 0.476
  const cornerShortB = HALF_H - 0.022;        // 0.538
  const cornerJawOutX = HALF_W + 0.056;       // 1.176

  const sideA = SIDE_MOUTH_HALF;              // 0.066
  const sideB = 0.054;
  const sideJawOutZ = HALF_H + 0.058;         // 0.618

  const longBackZ = HALF_H + CUSH_D + 0.002;  // 0.608 (tucks 2mm under walnut rail inner lip)
  const shortBackX = HALF_W + CUSH_D + 0.002; // 1.168

  const cushionSpecs = [
    // Far-left long cushion (sz = -1, x < 0)
    {
      B0: [-cornerLongB, -cornerJawOutZ],
      A0: [-cornerLongA, -HALF_H],
      A1: [-sideA,       -HALF_H],
      B1: [-sideB,       -sideJawOutZ],
      axis: 'z',
      back: -longBackZ,
    },
    // Far-right long cushion (sz = -1, x > 0)
    {
      B0: [ sideB,       -sideJawOutZ],
      A0: [ sideA,       -HALF_H],
      A1: [ cornerLongA, -HALF_H],
      B1: [ cornerLongB, -cornerJawOutZ],
      axis: 'z',
      back: -longBackZ,
    },
    // Near-right long cushion (sz = +1, x > 0)
    {
      B0: [ cornerLongB,  cornerJawOutZ],
      A0: [ cornerLongA,  HALF_H],
      A1: [ sideA,        HALF_H],
      B1: [ sideB,        sideJawOutZ],
      axis: 'z',
      back:  longBackZ,
    },
    // Near-left long cushion (sz = +1, x < 0)
    {
      B0: [-sideB,        sideJawOutZ],
      A0: [-sideA,        HALF_H],
      A1: [-cornerLongA,  HALF_H],
      B1: [-cornerLongB,  cornerJawOutZ],
      axis: 'z',
      back:  longBackZ,
    },
    // Left short cushion (sx = -1)
    {
      B0: [-cornerJawOutX,  cornerShortB],
      A0: [-HALF_W,         cornerShortA],
      A1: [-HALF_W,        -cornerShortA],
      B1: [-cornerJawOutX, -cornerShortB],
      axis: 'x',
      back: -shortBackX,
    },
    // Right short cushion (sx = +1)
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

    // Dark leather/rubber pocket facing liner on jaw 0 (A0 -> B0)
    const dx0 = cs.A0[0] - cs.B0[0];
    const dz0 = cs.A0[1] - cs.B0[1];
    const l0 = Math.hypot(dx0, dz0);
    tableGroup.add(createJawFacingLiner(cs.A0, cs.B0, -dz0 / l0, dx0 / l0, mats.jawFacingRubber));

    // Dark leather/rubber pocket facing liner on jaw 1 (A1 -> B1)
    const dx1 = cs.B1[0] - cs.A1[0];
    const dz1 = cs.B1[1] - cs.A1[1];
    const l1 = Math.hypot(dx1, dz1);
    tableGroup.add(createJawFacingLiner(cs.A1, cs.B1, -dz1 / l1, dx1 / l1, mats.jawFacingRubber));
  }

  // 3g. Six Pocket Assemblies: deep dark cylindrical pocket wells (down to y = -0.145),
  //     matte dark-bronze / brushed-gunmetal corner castings & side pocket irons,
  //     and subtle stitched dark leather pocket shields with rolled leather rims.
  const pocketDepth = 0.145;
  for (const pk of VISUAL_POCKETS) {
    const g = new THREE.Group();
    const r = pk.holeR;

    // Deep cylindrical dark pocket well (y: +0.0005 down to -0.145, well below -0.11)
    const well = new THREE.Mesh(
      new THREE.CylinderGeometry(r * 1.005, r * 0.90, pocketDepth, 32, 1, true),
      mats.pocketBlack
    );
    well.position.y = -pocketDepth * 0.5 + 0.0005;

    // Deep pitch-black pocket bottom cap
    const bottomGeo = new THREE.CircleGeometry(r * 0.94, 28);
    bottomGeo.rotateX(-Math.PI / 2);
    const bottom = new THREE.Mesh(bottomGeo, mats.pocketBlack);
    bottom.position.y = -pocketDepth + 0.002;

    // Subtle dark slate drop-off lip ring around the baize pocket hole
    const lipGeo = new THREE.RingGeometry(r * 0.97, r * 1.04, 32);
    lipGeo.rotateX(-Math.PI / 2);
    const lip = new THREE.Mesh(lipGeo, mats.jawFacingRubber);
    lip.position.y = 0.00055;

    // Stitched dark leather pocket shield hugging the outer back arc of the pocket opening
    const shieldH = 0.056;
    const shieldArc = pk.corner ? Math.PI * 1.06 : Math.PI * 0.94;
    const shield = new THREE.Mesh(
      new THREE.CylinderGeometry(pk.shieldR, pk.shieldR * 0.985, shieldH, 28, 1, true, 0, shieldArc),
      mats.pocketLeather
    );
    shield.position.y = shieldH * 0.5 - 0.003;
    shield.castShadow = true;
    shield.receiveShadow = true;

    // Smooth rolled dark-leather upper edge along the pocket shield rim
    const rimGeo = new THREE.TorusGeometry(pk.shieldR, 0.0042, 10, 28, shieldArc);
    rimGeo.rotateX(Math.PI / 2);
    const rim = new THREE.Mesh(rimGeo, mats.pocketLeather);
    rim.position.y = shieldH - 0.003;
    rim.castShadow = true;

    // Orient stitched leather shield & rolled leather rim cleanly around the outward back of each pocket
    if (pk.corner) {
      const sx = Math.sign(pk.x);
      const sz = Math.sign(pk.z);
      // CylinderGeometry angle 0 is +Z, advancing toward +X: midpoint at atan2(sx, sz)
      shield.rotation.y = Math.atan2(sx, sz) - shieldArc * 0.5;
      // TorusGeometry after rotateX(+PI/2) maps u -> (cos(u - Ry), 0, sin(u - Ry))
      // Midpoint u = shieldArc/2 lands at atan2(sz, sx) when Ry = shieldArc/2 - atan2(sz, sx)
      rim.rotation.y = shieldArc * 0.5 - Math.atan2(sz, sx);

      // Sculpted matte dark-bronze corner pocket casting
      tableGroup.add(createCornerCastingMesh(sx, sz, mats.bronzeCasting));
    } else {
      const sz = Math.sign(pk.z);
      shield.rotation.y = (sz > 0 ? 0 : Math.PI) - shieldArc * 0.5;
      rim.rotation.y = shieldArc * 0.5 - Math.atan2(sz, 0);

      // Sculpted matte dark-bronze side pocket iron
      tableGroup.add(createSidePocketIronMesh(sz, mats.bronzeCasting));
    }

    g.add(well, bottom, lip, shield, rim);
    g.position.set(pk.vx, 0, pk.vz);
    tableGroup.add(g);
  }

  // 3h. 18 Inlaid Mother-of-Pearl & Brushed-Brass Diamond Sights along the walnut rails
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

  for (const sx of longSightXs) {
    for (const sz of [-longRailCenterZ, longRailCenterZ]) {
      const b = new THREE.Mesh(bezelGeoLong, mats.brassTrim);
      b.position.set(sx, sightY, sz);
      const p = new THREE.Mesh(pearlGeoLong, mats.sightPearl);
      p.position.set(sx, sightY + 0.00025, sz);
      tableGroup.add(b, p);
    }
  }
  for (const sz of shortSightZs) {
    for (const sx of [-shortRailCenterX, shortRailCenterX]) {
      const b = new THREE.Mesh(bezelGeoShort, mats.brassTrim);
      b.position.set(sx, sightY, sz);
      const p = new THREE.Mesh(pearlGeoShort, mats.sightPearl);
      p.position.set(sx, sightY + 0.00025, sz);
      tableGroup.add(b, p);
    }
  }

  scene.add(tableGroup);

  // 4. 16 Aramith-Style Phenolic Resin Balls + 16 Tight Grounded Contact Shadows
  const ballGeo = new THREE.SphereGeometry(BALL_RADIUS, 48, 36);
  const shadowGeo = new THREE.PlaneGeometry(BALL_RADIUS * 2.38, BALL_RADIUS * 2.38);
  shadowGeo.rotateX(-Math.PI / 2);

  const ballMeshes = new Array(16);
  const shadowMeshes = new Array(16);
  const ballsGroup = new THREE.Group();
  ballsGroup.name = 'BilliardBalls';
  const shadowsGroup = new THREE.Group();
  shadowsGroup.name = 'BallContactShadows';

  const initPositions = getInitialRackPositions();
  const initById = new Map(initPositions.map((p) => [p.id, p]));

  for (let id = 0; id <= 15; id++) {
    const tex = createBallTexture(id);
    const mat = new THREE.MeshPhysicalMaterial({
      map: tex,
      roughness: 0.09,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.035,
      ior: 1.54,
      reflectivity: 0.96,
      envMapIntensity: 1.35,
    });

    const mesh = new THREE.Mesh(ballGeo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.ballId = id;

    const p = initById.get(id) || { x: 0, z: 0 };
    mesh.position.set(p.x, BALL_RADIUS, p.z);
    if (id === 8) {
      mesh.rotation.set(-0.35, -Math.PI * 0.5, 0);
    }
    ballsGroup.add(mesh);
    ballMeshes[id] = mesh;

    const shMesh = new THREE.Mesh(
      shadowGeo,
      new THREE.MeshBasicMaterial({
        map: contactShadowTex,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      })
    );
    shMesh.position.set(p.x, 0.0006, p.z);
    shMesh.renderOrder = 2;
    shadowsGroup.add(shMesh);
    shadowMeshes[id] = shMesh;
  }

  scene.add(shadowsGroup);
  scene.add(ballsGroup);

  // 5. Custom Tapered Maple & Inlaid Ebony Cue Stick (tip at local origin, shaft along -X)
  const cueGroup = buildCueStick(mapleWoodTex, cueButtTex);
  cueGroup.visible = false;
  scene.add(cueGroup);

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
  // Runtime Update API (100% compatible with SPEC.md, js/app.js, js/controls.js)
  // -------------------------------------------------------------------------
  function updateBalls(ballStates) {
    if (!Array.isArray(ballStates)) return;

    for (let i = 0; i < ballStates.length; i++) {
      const b = ballStates[i];
      if (!b || b.id < 0 || b.id > 15) continue;
      const mesh = ballMeshes[b.id];
      const sh = shadowMeshes[b.id];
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

      // Sync tight grounded contact shadow & hide cleanly as ball drops into a pocket well
      const dy = b.y - BALL_RADIUS;
      if (dy < -0.008 || dy > 0.25) {
        sh.visible = false;
        continue;
      }

      let overHole = false;
      for (let p = 0; p < VISUAL_POCKETS.length; p++) {
        const pk = VISUAL_POCKETS[p];
        if (Math.hypot(b.x - pk.vx, b.z - pk.vz) < pk.holeR * 0.96) {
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
      sh.material.opacity = 0.92 * heightFade;
    }
  }

  function updateCue(cueState) {
    if (!cueState || !cueState.visible) {
      cueGroup.visible = false;
      return;
    }
    const { cueX, cueZ, angleRad = 0, pullback = 0, spinX = 0, spinY = 0 } = cueState;
    if (!Number.isFinite(cueX) || !Number.isFinite(cueZ) || !Number.isFinite(angleRad)) {
      cueGroup.visible = false;
      return;
    }

    const dirX = Math.cos(angleRad);
    const dirZ = Math.sin(angleRad);
    const rightX = -dirZ;
    const rightZ = dirX;

    const maxSpinOffset = BALL_RADIUS * 0.56;
    const latOffset = Math.max(-1, Math.min(1, spinX || 0)) * maxSpinOffset;
    const vertOffset = Math.max(-1, Math.min(1, spinY || 0)) * maxSpinOffset;

    const tipDist = Math.max(BALL_RADIUS * 0.92, BALL_RADIUS + 0.014 + (pullback || 0));
    const tipX = cueX - dirX * tipDist + rightX * latOffset;
    const tipZ = cueZ - dirZ * tipDist + rightZ * latOffset;
    const tipY = Math.max(0.012, BALL_RADIUS + vertOffset);

    cueGroup.visible = true;
    cueGroup.position.set(tipX, tipY, tipZ);
    cueGroup.rotation.set(0, -angleRad, -0.058);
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

  function updateAim(aimData, visible) {
    if (!visible || !aimData) {
      aimGroup.visible = false;
      return;
    }

    const {
      hitType,
      cueX,
      cueZ,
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
    } = aimData;

    if (
      !Number.isFinite(cueX) ||
      !Number.isFinite(cueZ) ||
      !Number.isFinite(contactX) ||
      !Number.isFinite(contactZ)
    ) {
      aimGroup.visible = false;
      return;
    }

    aimGroup.visible = true;
    const lineY = BALL_RADIUS * 0.44;

    // 1. Cue-to-ghost sleek ivory dashed guide + whisper hairline
    setLineEndpoints(aimParts.cueLine, cueX, lineY, cueZ, contactX, lineY, contactZ, true);
    setLineEndpoints(aimParts.cueGlowLine, cueX, lineY - 0.0004, cueZ, contactX, lineY - 0.0004, contactZ, false);

    // 2. Subtle translucent ghost ball & crisp contact ring
    aimParts.ghostGroup.visible = true;
    aimParts.ghostGroup.position.set(contactX, BALL_RADIUS, contactZ);
    const isBallHit = hitType === 'ball';
    aimParts.ghostSphere.material.opacity = isBallHit ? 0.17 : 0.10;
    aimParts.ghostRing.material.opacity = isBallHit ? 0.76 : 0.42;

    // 3. Object-ball predicted travel line
    if (isBallHit && Number.isFinite(objectDirX) && Number.isFinite(objectDirZ)) {
      const oLen = Math.hypot(objectDirX, objectDirZ);
      if (oLen > 1e-4) {
        const odx = objectDirX / oLen;
        const odz = objectDirZ / oLen;
        const ox = Number.isFinite(hitBallX) ? hitBallX : contactX + odx * BALL_RADIUS * 2;
        const oz = Number.isFinite(hitBallZ) ? hitBallZ : contactZ + odz * BALL_RADIUS * 2;
        const segLen = clampRayToTable(ox, oz, odx, odz, 0.46);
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

    // 4. Cue-ball tangent deflection line
    if (isBallHit && Number.isFinite(tangentDirX) && Number.isFinite(tangentDirZ)) {
      const tLen = Math.hypot(tangentDirX, tangentDirZ);
      if (tLen > 1e-4) {
        const tdx = tangentDirX / tLen;
        const tdz = tangentDirZ / tLen;
        const segLen = clampRayToTable(contactX, contactZ, tdx, tdz, 0.25);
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
    } else if (!isBallHit && Number.isFinite(cueDirX) && Number.isFinite(cueDirZ)) {
      aimParts.tanLine.visible = false;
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

    const pulse = 1 + 0.035 * Math.sin(performance.now() * 0.0065);
    placementRing.scale.set(pulse, 1, pulse);
  }

  return {
    tableGroup,
    ballMeshes,
    shadowMeshes,
    cueGroup,
    aimGroup,
    placementRing,
    updateBalls,
    updateCue,
    updateAim,
    updatePlacementRing,
  };
}
