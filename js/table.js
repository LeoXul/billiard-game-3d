// Photorealistic 3D American 8-Ball Billiard Table, Balls, Shadows, Cue Stick,
// Aiming Guide, and Ball-in-Hand Placement Ring.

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
  createLacquerScratchMap,
  createMapleWoodTexture,
  createDarkWoodTexture,
  createContactShadowTexture,
  createBilliardStudioEnv,
  createClubBackdropTexture,
} from './textures.js';

// Rounded beveled wood rail bar (length along X)
function createRoundedRailGeo(length, height, depth, radius = 0.009) {
  const w = Math.max(0.005, depth - radius * 2);
  const h = Math.max(0.005, height - radius * 2);
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2, -h / 2);
  shape.lineTo(w / 2, -h / 2);
  shape.lineTo(w / 2, h / 2);
  shape.lineTo(-w / 2, h / 2);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.01, length - radius * 2),
    bevelEnabled: true,
    bevelThickness: radius,
    bevelSize: radius,
    bevelSegments: 4,
    curveSegments: 4,
  });
  geo.center();
  geo.rotateY(Math.PI / 2);
  return geo;
}

// K66 beveled rubber cushion wrapped in felt (length along X, nose pointing toward +Z)
function createCushionProfileGeo(length, height = 0.039, depth = 0.044) {
  const bevelSize = 0.003;
  const shape = new THREE.Shape();
  shape.moveTo(-depth * 0.5, 0.0);
  shape.lineTo(depth * 0.34, 0.0);
  shape.lineTo(depth * 0.5, height * 0.63); // authentic K66 nose height (~63% ball height)
  shape.lineTo(depth * 0.47, height * 0.86);
  shape.lineTo(depth * 0.25, height);
  shape.lineTo(-depth * 0.5, height);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.02, length - 0.008),
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize,
    bevelSegments: 3,
  });
  geo.center();
  geo.rotateY(-Math.PI / 2);
  geo.computeBoundingBox();
  const minY = geo.boundingBox.min.y;
  const maxZ = geo.boundingBox.max.z;
  geo.translate(0, -minY, 0);
  return { geo, noseHalfZ: maxZ };
}

// Emerald felt bed with 6 true circular pocket cutouts so pocketed balls drop into real wells
function createFeltBedWithPocketHoles() {
  const pad = 0.095;
  const hw = HALF_W + pad;
  const hh = HALF_H + pad;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw, hh);
  shape.lineTo(-hw, hh);
  shape.closePath();

  for (const pk of POCKETS) {
    const hole = new THREE.Path();
    const holeR = pk.corner ? POCKET_R * 0.90 : POCKET_R * 0.84;
    // Shape XY maps to world (X, -Z) after rotateX(-PI/2)
    hole.absarc(pk.x, -pk.z, holeR, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.036,
    bevelEnabled: false,
    curveSegments: 28,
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

// Inlaid mother-of-pearl diamond sight geometry
function createDiamondSightGeo() {
  const s = new THREE.Shape();
  const rx = 0.0068;
  const rz = 0.0038;
  s.moveTo(0, rz);
  s.lineTo(rx, 0);
  s.lineTo(0, -rz);
  s.lineTo(-rx, 0);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.0012,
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

// Build seamless tapered maple cue stick: tip apex at local (0,0,0), shaft extending along -X
function buildCueStick(mapleWoodTex, darkWoodTex) {
  const cueGroup = new THREE.Group();
  cueGroup.name = 'CueStick';
  cueGroup.rotation.order = 'YXZ';

  // 1. Rounded blue chalked leather tip (x: 0 to -0.0095)
  const tipPts = [
    new THREE.Vector2(0.0001, 0.0),
    new THREE.Vector2(0.0028, 0.0006),
    new THREE.Vector2(0.0049, 0.0020),
    new THREE.Vector2(0.0059, 0.0042),
    new THREE.Vector2(0.00615, 0.0095),
  ];
  const tipGeo = new THREE.LatheGeometry(tipPts, 28);
  tipGeo.rotateZ(Math.PI / 2);
  const tip = new THREE.Mesh(
    tipGeo,
    new THREE.MeshStandardMaterial({ color: 0x1d62b2, roughness: 0.85, metalness: 0.0 })
  );
  tip.castShadow = true;

  // 2. White phenolic ferrule (x: -0.0095 to -0.036)
  const ferrPts = [
    new THREE.Vector2(0.00615, 0.0095),
    new THREE.Vector2(0.00645, 0.036),
  ];
  const ferruleGeo = new THREE.LatheGeometry(ferrPts, 28);
  ferruleGeo.rotateZ(Math.PI / 2);
  const ferrule = new THREE.Mesh(
    ferruleGeo,
    new THREE.MeshPhysicalMaterial({ color: 0xf5f2ea, roughness: 0.22, clearcoat: 0.55 })
  );
  ferrule.castShadow = true;

  // 3. Continuous tapered maple shaft (x: -0.036 to -0.82)
  const shaftPts = [
    new THREE.Vector2(0.00645, 0.036),
    new THREE.Vector2(0.0078, 0.28),
    new THREE.Vector2(0.0095, 0.56),
    new THREE.Vector2(0.0112, 0.82),
  ];
  const shaftGeo = new THREE.LatheGeometry(shaftPts, 28);
  shaftGeo.rotateZ(Math.PI / 2);
  const shaft = new THREE.Mesh(
    shaftGeo,
    new THREE.MeshPhysicalMaterial({
      map: mapleWoodTex,
      color: 0xf6ead3,
      roughness: 0.28,
      clearcoat: 0.45,
      clearcoatRoughness: 0.22,
    })
  );
  shaft.castShadow = true;

  // 4. Brushed brass joint collar (x: -0.82 to -0.838)
  const collarPts = [
    new THREE.Vector2(0.0112, 0.82),
    new THREE.Vector2(0.0114, 0.838),
  ];
  const collarGeo = new THREE.LatheGeometry(collarPts, 28);
  collarGeo.rotateZ(Math.PI / 2);
  const collar = new THREE.Mesh(
    collarGeo,
    new THREE.MeshStandardMaterial({ color: 0xc5a25d, roughness: 0.32, metalness: 0.82 })
  );
  collar.castShadow = true;

  // 5. Dark Irish-linen grip wrap (x: -0.838 to -1.16)
  const gripPts = [
    new THREE.Vector2(0.0114, 0.838),
    new THREE.Vector2(0.0136, 1.16),
  ];
  const gripGeo = new THREE.LatheGeometry(gripPts, 28);
  gripGeo.rotateZ(Math.PI / 2);
  const grip = new THREE.Mesh(
    gripGeo,
    new THREE.MeshStandardMaterial({ color: 0x161414, roughness: 0.88, metalness: 0.0 })
  );
  grip.castShadow = true;

  // 6. Lacquered dark walnut butt (x: -1.16 to -1.42)
  const buttPts = [
    new THREE.Vector2(0.0136, 1.16),
    new THREE.Vector2(0.0155, 1.42),
  ];
  const buttGeo = new THREE.LatheGeometry(buttPts, 28);
  buttGeo.rotateZ(Math.PI / 2);
  const butt = new THREE.Mesh(
    buttGeo,
    new THREE.MeshPhysicalMaterial({
      map: darkWoodTex,
      color: 0xa88468,
      roughness: 0.20,
      clearcoat: 0.88,
      clearcoatRoughness: 0.14,
    })
  );
  butt.castShadow = true;

  // 7. Rubber butt bumper (x: -1.42 to -1.435)
  const capPts = [
    new THREE.Vector2(0.0155, 1.42),
    new THREE.Vector2(0.0142, 1.434),
    new THREE.Vector2(0.0001, 1.435),
  ];
  const capGeo = new THREE.LatheGeometry(capPts, 24);
  capGeo.rotateZ(Math.PI / 2);
  const cap = new THREE.Mesh(
    capGeo,
    new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.9 })
  );

  cueGroup.add(tip, ferrule, shaft, collar, grip, butt, cap);
  return cueGroup;
}

// Build glowing 3D aiming guide: cue-to-ghost dashed line, translucent ghost ball,
// object-ball predicted direction line, and cue-ball tangent line.
function buildAimGuide() {
  const aimGroup = new THREE.Group();
  aimGroup.name = 'AimGuide';
  aimGroup.visible = false;

  // 1a. Primary dashed glowing cue-to-ghost line
  const cueLineGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(),
    new THREE.Vector3(0.5, 0, 0),
  ]);
  const cueLineMat = new THREE.LineDashedMaterial({
    color: 0xe6fff5,
    dashSize: 0.034,
    gapSize: 0.020,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  const cueLine = new THREE.Line(cueLineGeo, cueLineMat);
  cueLine.renderOrder = 6;

  // 1b. Soft continuous under-glow line for luminous read on emerald felt
  const cueGlowGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(),
    new THREE.Vector3(0.5, 0, 0),
  ]);
  const cueGlowMat = new THREE.LineBasicMaterial({
    color: 0x5eead4,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });
  const cueGlowLine = new THREE.Line(cueGlowGeo, cueGlowMat);
  cueGlowLine.renderOrder = 5;

  // 2. Translucent ghost ball + crisp ground contact ring
  const ghostGroup = new THREE.Group();
  const ghostSphere = new THREE.Mesh(
    new THREE.SphereGeometry(BALL_RADIUS * 0.99, 28, 20),
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      emissive: 0x8ef7db,
      emissiveIntensity: 0.35,
      transparent: true,
      opacity: 0.28,
      roughness: 0.15,
      depthWrite: false,
    })
  );
  ghostSphere.renderOrder = 7;

  const ghostRingGeo = new THREE.RingGeometry(BALL_RADIUS * 0.88, BALL_RADIUS * 1.07, 40);
  ghostRingGeo.rotateX(-Math.PI / 2);
  const ghostRing = new THREE.Mesh(
    ghostRingGeo,
    new THREE.MeshBasicMaterial({
      color: 0xdcfef2,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  ghostRing.position.y = -BALL_RADIUS + 0.0022;
  ghostRing.renderOrder = 6;
  ghostGroup.add(ghostSphere, ghostRing);

  // 3. Object-ball predicted direction line (warm golden glow + tip dot)
  const objLineGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(),
    new THREE.Vector3(0.3, 0, 0),
  ]);
  const objLineMat = new THREE.LineBasicMaterial({
    color: 0xfcd34d,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  const objLine = new THREE.Line(objLineGeo, objLineMat);
  objLine.renderOrder = 7;

  const objTipGeo = new THREE.CircleGeometry(0.0085, 20);
  objTipGeo.rotateX(-Math.PI / 2);
  const objTip = new THREE.Mesh(
    objTipGeo,
    new THREE.MeshBasicMaterial({
      color: 0xfde68a,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    })
  );
  objTip.renderOrder = 7;

  // 4. Cue-ball post-impact tangent deflection line (subtle dashed ice-blue)
  const tanLineGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(),
    new THREE.Vector3(0.2, 0, 0),
  ]);
  const tanLineMat = new THREE.LineDashedMaterial({
    color: 0x93c5fd,
    dashSize: 0.018,
    gapSize: 0.014,
    transparent: true,
    opacity: 0.65,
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
  // 1. Dark billiards club atmosphere & PMREM studio reflections
  scene.background = new THREE.Color(0x060908);
  scene.fog = new THREE.Fog(0x060908, 7.2, 18.5);

  if (renderer) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    scene.environment = createBilliardStudioEnv(renderer);
  }

  // Lighting: overhead tournament billiard light rig (no ceiling mesh blocking top camera)
  const hemiLight = new THREE.HemisphereLight(0xdce8e0, 0x0a1711, 0.52);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfff6e8, 1.85);
  keyLight.position.set(0.08, 3.1, 0.22);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.near = 1.2;
  keyLight.shadow.camera.far = 5.2;
  keyLight.shadow.camera.left = -1.55;
  keyLight.shadow.camera.right = 1.55;
  keyLight.shadow.camera.top = 0.95;
  keyLight.shadow.camera.bottom = -0.95;
  keyLight.shadow.bias = -0.00035;
  keyLight.shadow.normalBias = 0.012;
  scene.add(keyLight);

  // Twin overhead pool-lamp fill lights along table axis for even cloth illumination
  const lampLeft = new THREE.PointLight(0xfff4df, 1.35, 5.2, 1.6);
  lampLeft.position.set(-0.62, 1.68, 0.0);
  scene.add(lampLeft);

  const lampRight = new THREE.PointLight(0xfff4df, 1.35, 5.2, 1.6);
  lampRight.position.set(0.62, 1.68, 0.0);
  scene.add(lampRight);

  // Subtle cool rim accent for dark wood rails and diamond sights
  const rimLight = new THREE.DirectionalLight(0xcbe0ff, 0.34);
  rimLight.position.set(-1.8, 2.0, -1.9);
  scene.add(rimLight);

  // Seamless dark billiards club enclosure: large dome + expansive fog-blended floor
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
    new THREE.MeshStandardMaterial({ color: 0x080c0a, roughness: 0.94, metalness: 0.04 })
  );
  clubFloor.rotation.x = -Math.PI / 2;
  clubFloor.position.y = -0.80;
  clubFloor.receiveShadow = true;
  roomGroup.add(clubFloor);
  scene.add(roomGroup);

  // 2. Procedural textures & materials
  const feltTex = createFeltTextures();
  const scratchMap = createLacquerScratchMap(0.85);
  const mapleWoodTex = createMapleWoodTexture();
  const darkWoodTex = createDarkWoodTexture();
  const contactShadowTex = createContactShadowTexture();

  const mats = {
    feltBed: new THREE.MeshPhysicalMaterial({
      map: feltTex.map,
      bumpMap: feltTex.bumpMap,
      bumpScale: 0.0024,
      roughness: 0.90,
      metalness: 0.0,
      sheen: 0.55,
      sheenRoughness: 0.72,
      sheenColor: new THREE.Color(0x2d8a52),
      color: new THREE.Color(0xffffff),
    }),
    feltCushion: new THREE.MeshPhysicalMaterial({
      map: feltTex.map,
      bumpMap: feltTex.bumpMap,
      bumpScale: 0.0020,
      roughness: 0.88,
      metalness: 0.0,
      sheen: 0.48,
      sheenRoughness: 0.74,
      sheenColor: new THREE.Color(0x28804a),
      color: new THREE.Color(0xdcf0e2),
    }),
    frameWood: new THREE.MeshPhysicalMaterial({
      map: darkWoodTex,
      color: new THREE.Color(0xcfa98b),
      roughness: 0.27,
      metalness: 0.04,
      clearcoat: 0.80,
      clearcoatRoughness: 0.16,
      reflectivity: 0.84,
    }),
    apronWood: new THREE.MeshPhysicalMaterial({
      map: darkWoodTex,
      color: new THREE.Color(0x8a6a54),
      roughness: 0.36,
      metalness: 0.05,
      clearcoat: 0.55,
      clearcoatRoughness: 0.26,
    }),
    legDark: new THREE.MeshStandardMaterial({
      color: new THREE.Color(0x16100d),
      roughness: 0.42,
      metalness: 0.14,
    }),
    brassTrim: new THREE.MeshStandardMaterial({
      color: new THREE.Color(0xb89652),
      roughness: 0.34,
      metalness: 0.82,
    }),
    pocketBlack: new THREE.MeshBasicMaterial({
      color: new THREE.Color(0x010102),
      side: THREE.DoubleSide,
    }),
    pocketLeather: new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0x151314),
      roughness: 0.46,
      metalness: 0.18,
      clearcoat: 0.25,
    }),
    sight: new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0xe6decb),
      roughness: 0.18,
      metalness: 0.12,
      clearcoat: 0.85,
      clearcoatRoughness: 0.10,
    }),
  };

  // 3. Build Pool Table Group
  const tableGroup = new THREE.Group();
  tableGroup.name = 'BilliardTable';

  const railWidth = 0.128;
  const railHeight = 0.056;
  const outerW = TABLE_W + railWidth * 2;
  const outerH = TABLE_H + railWidth * 2;

  // 3a. Four solid club legs with brass leveling feet
  const legGeo = new THREE.BoxGeometry(0.118, 0.66, 0.118);
  const footGeo = new THREE.CylinderGeometry(0.054, 0.062, 0.04, 20);
  const legOffsets = [
    [-outerW * 0.41, -0.45, -outerH * 0.38],
    [ outerW * 0.41, -0.45, -outerH * 0.38],
    [-outerW * 0.41, -0.45,  outerH * 0.38],
    [ outerW * 0.41, -0.45,  outerH * 0.38],
  ];
  for (const [lx, ly, lz] of legOffsets) {
    const leg = new THREE.Mesh(legGeo, mats.legDark);
    leg.position.set(lx, ly, lz);
    leg.castShadow = true;
    leg.receiveShadow = true;
    tableGroup.add(leg);

    const foot = new THREE.Mesh(footGeo, mats.brassTrim);
    foot.position.set(lx, -0.78, lz);
    tableGroup.add(foot);
  }

  // 3b. Emerald felt bed with 6 true pocket openings (top surface at y = 0)
  const bed = new THREE.Mesh(createFeltBedWithPocketHoles(), mats.feltBed);
  bed.receiveShadow = true;
  tableGroup.add(bed);

  // 3c. Baize markings: head-string line, foot spot, and subtle head spot
  const headLineGeo = new THREE.PlaneGeometry(0.0026, TABLE_H - 0.012);
  headLineGeo.rotateX(-Math.PI / 2);
  const headLine = new THREE.Mesh(
    headLineGeo,
    new THREE.MeshBasicMaterial({
      color: 0xdcf2e4,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  headLine.position.set(HEAD_STRING_X, 0.00045, 0);
  headLine.renderOrder = 1;
  tableGroup.add(headLine);

  const footSpotOuterGeo = new THREE.CircleGeometry(0.011, 24);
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
  footSpotOuter.position.set(FOOT_SPOT.x, 0.0005, FOOT_SPOT.z);
  footSpotOuter.renderOrder = 1;
  tableGroup.add(footSpotOuter);

  const footSpotInnerGeo = new THREE.CircleGeometry(0.0034, 16);
  footSpotInnerGeo.rotateX(-Math.PI / 2);
  const footSpotInner = new THREE.Mesh(
    footSpotInnerGeo,
    new THREE.MeshBasicMaterial({
      color: 0xe6e2d3,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    })
  );
  footSpotInner.position.set(FOOT_SPOT.x, 0.00055, FOOT_SPOT.z);
  footSpotInner.renderOrder = 1;
  tableGroup.add(footSpotInner);

  const headSpotGeo = new THREE.CircleGeometry(0.0044, 16);
  headSpotGeo.rotateX(-Math.PI / 2);
  const headSpot = new THREE.Mesh(
    headSpotGeo,
    new THREE.MeshBasicMaterial({
      color: 0xdcf2e4,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  headSpot.position.set(CUE_START.x, 0.0005, CUE_START.z);
  headSpot.renderOrder = 1;
  tableGroup.add(headSpot);

  // 3d. Under-cabinet apron (cleanly below -0.145m pocket wells)
  const apron = new THREE.Mesh(
    new THREE.BoxGeometry(outerW - 0.08, 0.16, outerH - 0.08),
    mats.apronWood
  );
  apron.position.set(0, -0.23, 0);
  apron.castShadow = true;
  apron.receiveShadow = true;
  tableGroup.add(apron);

  // 3e. Rounded dark varnished wood outer rails
  const railDepth = railWidth * 0.68;
  const railCenterY = railHeight * 0.5 - 0.010;
  const topRailLong = createRoundedRailGeo(outerW, railHeight, railDepth, 0.009);
  const sideRailShort = createRoundedRailGeo(TABLE_H + railWidth * 0.64, railHeight, railDepth, 0.009);
  sideRailShort.rotateY(Math.PI / 2);

  const railSpecs = [
    { geo: topRailLong,   pos: [0, railCenterY, -HALF_H - railWidth * 0.67] },
    { geo: topRailLong,   pos: [0, railCenterY,  HALF_H + railWidth * 0.67] },
    { geo: sideRailShort, pos: [-HALF_W - railWidth * 0.67, railCenterY, 0] },
    { geo: sideRailShort, pos: [ HALF_W + railWidth * 0.67, railCenterY, 0] },
  ];
  for (const rs of railSpecs) {
    const m = new THREE.Mesh(rs.geo, mats.frameWood);
    m.position.set(...rs.pos);
    m.castShadow = true;
    m.receiveShadow = true;
    tableGroup.add(m);
  }

  // 3f. Six beveled K66 felt cushions leaving clean pocket mouths
  const gapCorner = 0.070;
  const gapSide = 0.058;
  const longCushLen = HALF_W - gapCorner - gapSide;
  const shortCushLen = TABLE_H - gapCorner * 2;
  const cushD = 0.044;
  const cushH = 0.039;

  const { geo: longCushGeo, noseHalfZ: longNoseZ } = createCushionProfileGeo(longCushLen, cushH, cushD);
  const { geo: shortCushGeo, noseHalfZ: shortNoseZ } = createCushionProfileGeo(shortCushLen, cushH, cushD);

  const cushionDefs = [
    // Far rail (-Z): nose at z = -HALF_H pointing +Z
    { geo: longCushGeo,  pos: [-gapSide - longCushLen * 0.5, 0, -HALF_H - longNoseZ], rotY: 0 },
    { geo: longCushGeo,  pos: [ gapSide + longCushLen * 0.5, 0, -HALF_H - longNoseZ], rotY: 0 },
    // Near rail (+Z): nose at z = +HALF_H pointing -Z
    { geo: longCushGeo,  pos: [-gapSide - longCushLen * 0.5, 0,  HALF_H + longNoseZ], rotY: Math.PI },
    { geo: longCushGeo,  pos: [ gapSide + longCushLen * 0.5, 0,  HALF_H + longNoseZ], rotY: Math.PI },
    // Left rail (-X): nose at x = -HALF_W pointing +X
    { geo: shortCushGeo, pos: [-HALF_W - shortNoseZ, 0, 0], rotY: Math.PI / 2 },
    // Right rail (+X): nose at x = +HALF_W pointing -X
    { geo: shortCushGeo, pos: [ HALF_W + shortNoseZ, 0, 0], rotY: -Math.PI / 2 },
  ];
  for (const cd of cushionDefs) {
    const m = new THREE.Mesh(cd.geo, mats.feltCushion);
    m.position.set(...cd.pos);
    m.rotation.y = cd.rotY;
    m.castShadow = true;
    m.receiveShadow = true;
    tableGroup.add(m);
  }

  // 3g. Six deep recessed black pockets + leather liners + brushed brass castings
  const pocketDepth = 0.145;
  const railTopY = railCenterY + railHeight * 0.5;
  for (const pk of POCKETS) {
    const g = new THREE.Group();
    const r = pk.corner ? POCKET_R * 0.90 : POCKET_R * 0.84;

    const well = new THREE.Mesh(
      new THREE.CylinderGeometry(r * 0.985, r * 0.88, pocketDepth, 32, 1, true),
      mats.pocketBlack
    );
    well.position.y = -pocketDepth * 0.5 + 0.001;

    const bottomGeo = new THREE.CircleGeometry(r * 0.96, 28);
    bottomGeo.rotateX(-Math.PI / 2);
    const bottom = new THREE.Mesh(bottomGeo, mats.pocketBlack);
    bottom.position.y = -pocketDepth + 0.004;

    const lipGeo = new THREE.RingGeometry(r * 0.95, r * 1.05, 32);
    lipGeo.rotateX(-Math.PI / 2);
    const lip = new THREE.Mesh(lipGeo, mats.pocketBlack);
    lip.position.y = 0.0008;

    const liner = new THREE.Mesh(
      new THREE.CylinderGeometry(r * 1.18, r * 1.04, railHeight * 0.96, 24, 1, true, 0, Math.PI * 1.35),
      mats.pocketLeather
    );
    liner.position.y = railHeight * 0.44 - 0.008;

    const castingArc = pk.corner ? Math.PI * 1.15 : Math.PI * 1.0;
    const castingGeo = new THREE.RingGeometry(r * 1.02, r * 1.34, 24, 1, 0, castingArc);
    castingGeo.rotateX(-Math.PI / 2);
    const casting = new THREE.Mesh(castingGeo, mats.brassTrim);
    casting.position.y = railTopY + 0.0006;

    if (pk.corner) {
      const sx = Math.sign(pk.x);
      const sz = Math.sign(pk.z);
      liner.rotation.y = Math.atan2(sx, sz) - Math.PI * 0.675;
      casting.rotation.y = Math.atan2(-sz, sx) - castingArc * 0.5;
    } else {
      liner.rotation.y = pk.z < 0 ? Math.PI - Math.PI * 0.675 : -Math.PI * 0.675;
      casting.rotation.y = pk.z < 0 ? 0 : Math.PI;
    }

    g.add(well, bottom, lip, liner, casting);
    g.position.set(pk.x, 0, pk.z);
    tableGroup.add(g);
  }

  // 3h. 18 inlaid mother-of-pearl diamond sights on the wood rails
  const sightGeoLong = createDiamondSightGeo();
  const sightGeoShort = createDiamondSightGeo();
  sightGeoShort.rotateY(Math.PI / 2);

  const sightY = railTopY + 0.0005;
  const railCenterZ = HALF_H + railWidth * 0.67;
  const railCenterX = HALF_W + railWidth * 0.67;
  const longSightXs = [-HALF_W * 0.75, -HALF_W * 0.5, -HALF_W * 0.25, HALF_W * 0.25, HALF_W * 0.5, HALF_W * 0.75];
  const shortSightZs = [-HALF_H * 0.5, 0, HALF_H * 0.5];

  for (const sx of longSightXs) {
    for (const sz of [-railCenterZ, railCenterZ]) {
      const s = new THREE.Mesh(sightGeoLong, mats.sight);
      s.position.set(sx, sightY, sz);
      tableGroup.add(s);
    }
  }
  for (const sz of shortSightZs) {
    for (const sx of [-railCenterX, railCenterX]) {
      const s = new THREE.Mesh(sightGeoShort, mats.sight);
      s.position.set(sx, sightY, sz);
      tableGroup.add(s);
    }
  }

  scene.add(tableGroup);

  // 4. 16 Glossy Pool Balls + 16 Grounded Contact Shadow Planes
  const ballGeo = new THREE.SphereGeometry(BALL_RADIUS, 48, 36);
  const shadowGeo = new THREE.PlaneGeometry(BALL_RADIUS * 2.58, BALL_RADIUS * 2.58);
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
    const isEight = id === 8;
    const isCue = id === 0;
    const mat = new THREE.MeshPhysicalMaterial({
      map: tex,
      roughness: isEight ? 0.045 : (isCue ? 0.055 : 0.072),
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: isEight ? 0.024 : 0.036,
      clearcoatRoughnessMap: isEight ? scratchMap : null,
      reflectivity: 0.96,
      envMapIntensity: isEight ? 1.18 : (isCue ? 1.04 : 1.10),
    });

    const mesh = new THREE.Mesh(ballGeo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.ballId = id;

    const p = initById.get(id) || { x: 0, z: 0 };
    mesh.position.set(p.x, BALL_RADIUS, p.z);
    if (isEight) {
      mesh.rotation.set(-0.35, -Math.PI * 0.5, 0);
    }
    ballsGroup.add(mesh);
    ballMeshes[id] = mesh;

    const shMesh = new THREE.Mesh(
      shadowGeo,
      new THREE.MeshBasicMaterial({
        map: contactShadowTex,
        transparent: true,
        opacity: 0.86,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      })
    );
    shMesh.position.set(p.x, 0.0007, p.z);
    shMesh.renderOrder = 2;
    shadowsGroup.add(shMesh);
    shadowMeshes[id] = shMesh;
  }

  scene.add(shadowsGroup);
  scene.add(ballsGroup);

  // 5. Tapered Maple Cue Stick (tip at local origin, shaft along -X)
  const cueGroup = buildCueStick(mapleWoodTex, darkWoodTex);
  cueGroup.visible = false;
  scene.add(cueGroup);

  // 6. Glowing 3D Aiming Guide
  const aimParts = buildAimGuide();
  const { aimGroup } = aimParts;
  scene.add(aimGroup);

  // 7. Ball-in-Hand Placement Ring on y = 0.002
  const ringGeo = new THREE.RingGeometry(BALL_RADIUS * 1.16, BALL_RADIUS * 1.50, 48);
  ringGeo.rotateX(-Math.PI / 2);
  const placementRingMat = new THREE.MeshBasicMaterial({
    color: 0x34d399,
    transparent: true,
    opacity: 0.90,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const placementRing = new THREE.Mesh(ringGeo, placementRingMat);
  placementRing.name = 'PlacementRing';
  placementRing.position.set(CUE_START.x, 0.002, CUE_START.z);
  placementRing.visible = false;
  placementRing.renderOrder = 5;

  const innerFillGeo = new THREE.CircleGeometry(BALL_RADIUS * 1.14, 36);
  innerFillGeo.rotateX(-Math.PI / 2);
  const innerFillMat = new THREE.MeshBasicMaterial({
    color: 0x34d399,
    transparent: true,
    opacity: 0.18,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const innerFill = new THREE.Mesh(innerFillGeo, innerFillMat);
  innerFill.position.y = -0.0001;
  placementRing.add(innerFill);
  scene.add(placementRing);

  // -------------------------------------------------------------------------
  // Runtime Update API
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

      // Sync grounded contact shadow & hide cleanly when dropping into a pocket hole
      const dy = b.y - BALL_RADIUS;
      if (dy < -0.012 || dy > 0.25) {
        sh.visible = false;
        continue;
      }

      let overHole = false;
      for (let p = 0; p < POCKETS.length; p++) {
        const pk = POCKETS[p];
        const holeR = pk.corner ? POCKET_R * 0.84 : POCKET_R * 0.78;
        if (Math.hypot(b.x - pk.x, b.z - pk.z) < holeR) {
          overHole = true;
          break;
        }
      }
      if (overHole && (b.dropping || dy < -0.001)) {
        sh.visible = false;
        continue;
      }

      const heightFade = dy >= 0
        ? Math.max(0, 1 - dy / 0.14)
        : Math.max(0, 1 + dy / 0.012);
      const scaleLift = dy >= 0 ? 1 + dy * 3.8 : 1.0;

      sh.visible = heightFade > 0.02;
      sh.position.set(b.x, 0.0007, b.z);
      sh.scale.setScalar(scaleLift);
      sh.material.opacity = 0.86 * heightFade;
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
    // Right vector in XZ plane looking along shot direction (dirX, 0, dirZ) × (0, 1, 0)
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
    // Align local +X (shot direction) to (cos(angleRad), 0, sin(angleRad)) and gently elevate butt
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
    const lineY = BALL_RADIUS * 0.46;

    // 1. Cue-to-ghost dashed line + soft glow line
    setLineEndpoints(aimParts.cueLine, cueX, lineY, cueZ, contactX, lineY, contactZ, true);
    setLineEndpoints(aimParts.cueGlowLine, cueX, lineY - 0.0005, cueZ, contactX, lineY - 0.0005, contactZ, false);

    // 2. Translucent ghost ball at impact point
    aimParts.ghostGroup.visible = true;
    aimParts.ghostGroup.position.set(contactX, BALL_RADIUS, contactZ);
    const isBallHit = hitType === 'ball';
    aimParts.ghostSphere.material.opacity = isBallHit ? 0.30 : 0.18;
    aimParts.ghostRing.material.opacity = isBallHit ? 0.82 : 0.45;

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
        aimParts.objTip.position.set(ex, 0.0025, ez);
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
        const segLen = clampRayToTable(contactX, contactZ, tdx, tdz, 0.26);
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

    const colorHex = valid ? 0x34d399 : 0xf87171;
    placementRingMat.color.setHex(colorHex);
    innerFillMat.color.setHex(colorHex);

    const pulse = 1 + 0.045 * Math.sin(performance.now() * 0.0075);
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
