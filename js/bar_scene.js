// Warm Upscale Billiard Bar & Lounge Environment + Animated Stylish Bar Patrons (v4)
// Zero external URLs, 100% procedural CanvasTextures & optimized Three.js geometry for 60fps WebGL.
// All furniture and patron waypoints stay outside the 12ft WPBSA snooker clearance envelope.

import * as THREE from 'three';

const FLOOR_Y = -0.80;
const WALL_H = 3.60;
const ROOM_HALF_X = 6.8;
const ROOM_HALF_Z = 6.2;

// Minimum free cueing clearance beyond the billiard table playing surface
const CLEAR_X = 3.25;
const CLEAR_Z = 2.35;

// Default to the 12ft WPBSA Snooker footprint until setTableBounds() is called
let bounds = { halfW: 1.7845, halfH: 0.889 };
let exclX = bounds.halfW + CLEAR_X;
let exclZ = bounds.halfH + CLEAR_Z;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

// Clamp any coordinate strictly outside the dynamic table clearance rectangle
// (|x| < halfW + 3.25 && |z| < halfH + 2.35) and inside the room walls.
function clampSafePosition(x, z) {
  const pad = 0.12;
  const ex = exclX + pad;
  const ez = exclZ + pad;
  if (Math.abs(x) < ex && Math.abs(z) < ez) {
    const dx = ex - Math.abs(x);
    const dz = ez - Math.abs(z);
    if (dx < dz) x = (x >= 0 ? 1 : -1) * ex;
    else z = (z >= 0 ? 1 : -1) * ez;
  }
  const maxX = ROOM_HALF_X - 0.48;
  const maxZ = ROOM_HALF_Z - 0.48;
  return { x: clamp(x, -maxX, maxX), z: clamp(z, -maxZ, maxZ) };
}

// ---------------------------------------------------------------------------
// Procedural Bar & Lounge Textures (Hardwood Floor, Exposed Brick, Neon, Posters)
// ---------------------------------------------------------------------------
function createHardwoodPlankTextures() {
  const size = 512;
  const cCanvas = document.createElement('canvas');
  cCanvas.width = size;
  cCanvas.height = size;
  const cCtx = cCanvas.getContext('2d');

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d');

  const plankRows = 8;
  const plankH = size / plankRows;

  for (let row = 0; row < plankRows; row++) {
    const y0 = row * plankH;
    const offset = ((row * 173) % size);
    const segs = 2;
    const segW = size / segs;

    for (let s = -1; s <= segs; s++) {
      const x0 = s * segW + offset - segW;
      const seed = row * 17 + s * 7.3;
      const shade = 0.78 + hash2(seed, 1.9) * 0.42;
      const r = Math.round(78 * shade);
      const g = Math.round(47 * shade);
      const b = Math.round(28 * shade);

      cCtx.fillStyle = `rgb(${r},${g},${b})`;
      cCtx.fillRect(x0, y0, segW, plankH);

      for (let gy = 2; gy < plankH - 2; gy += 3) {
        const gVar = (hash2(seed + gy * 0.3, row) - 0.5) * 0.24;
        cCtx.fillStyle = gVar > 0
          ? `rgba(148, 96, 56, ${Math.abs(gVar).toFixed(3)})`
          : `rgba(18, 10, 6, ${Math.abs(gVar).toFixed(3)})`;
        cCtx.fillRect(x0, y0 + gy, segW, 1.6);
      }

      cCtx.strokeStyle = 'rgba(12, 7, 4, 0.78)';
      cCtx.lineWidth = 2;
      cCtx.strokeRect(x0 + 0.5, y0 + 0.5, segW - 1, plankH - 1);

      const rv = Math.round(138 + hash2(seed, 9.4) * 52);
      rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rCtx.fillRect(x0, y0, segW, plankH);
      rCtx.strokeStyle = 'rgb(238,238,238)';
      rCtx.lineWidth = 2;
      rCtx.strokeRect(x0 + 0.5, y0 + 0.5, segW - 1, plankH - 1);
    }
  }

  const map = new THREE.CanvasTexture(cCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(8.5, 7.6);
  map.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(8.5, 7.6);
  roughnessMap.anisotropy = 4;

  return { map, roughnessMap };
}

function createExposedBrickTextures() {
  const size = 512;
  const cCanvas = document.createElement('canvas');
  cCanvas.width = size;
  cCanvas.height = size;
  const cCtx = cCanvas.getContext('2d');

  const bCanvas = document.createElement('canvas');
  bCanvas.width = size;
  bCanvas.height = size;
  const bCtx = bCanvas.getContext('2d');

  cCtx.fillStyle = '#241c18';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#383838';
  bCtx.fillRect(0, 0, size, size);

  const rows = 16;
  const cols = 8;
  const bh = size / rows;
  const bw = size / cols;
  const mortar = 3.2;

  for (let r = 0; r < rows; r++) {
    const stagger = (r % 2) * (bw * 0.5);
    for (let c = -1; c <= cols; c++) {
      const bx = c * bw + stagger + mortar * 0.5;
      const by = r * bh + mortar * 0.5;
      const w = bw - mortar;
      const h = bh - mortar;
      const h1 = hash2(c * 3.1 + r * 11.7, r * 2.3);
      const h2 = hash2(c * 5.7, r * 7.1);

      const cr = Math.round(78 + h1 * 48 + h2 * 14);
      const cg = Math.round(36 + h1 * 22);
      const cb = Math.round(28 + h1 * 16);

      cCtx.fillStyle = `rgb(${cr},${cg},${cb})`;
      cCtx.fillRect(bx, by, w, h);

      cCtx.fillStyle = `rgba(18, 10, 8, ${(0.12 + h2 * 0.20).toFixed(2)})`;
      cCtx.fillRect(bx + w * 0.12, by + h * 0.58, w * 0.72, h * 0.34);

      const bv = Math.round(168 + h1 * 56);
      bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bCtx.fillRect(bx, by, w, h);
    }
  }

  const map = new THREE.CanvasTexture(cCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(7.0, 2.0);
  map.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(bCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(7.0, 2.0);
  bumpMap.anisotropy = 4;

  return { map, bumpMap };
}

function createNeonSignTexture(title, subtitle, primaryHex = '#ffb347', secondaryHex = '#ff6b6b') {
  const w = 512;
  const h = 192;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#0c0807';
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.strokeStyle = secondaryHex;
  ctx.shadowColor = secondaryHex;
  ctx.shadowBlur = 22;
  ctx.lineWidth = 5;
  ctx.strokeRect(14, 14, w - 28, h - 28);
  ctx.strokeStyle = '#fff3e6';
  ctx.shadowBlur = 4;
  ctx.lineWidth = 1.8;
  ctx.strokeRect(14, 14, w - 28, h - 28);
  ctx.restore();

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 54px "Helvetica Neue", Arial, sans-serif';
  ctx.fillStyle = primaryHex;
  ctx.shadowColor = primaryHex;
  ctx.shadowBlur = 28;
  ctx.fillText(title, w * 0.5, subtitle ? h * 0.43 : h * 0.52);
  ctx.fillStyle = '#fff8ec';
  ctx.shadowBlur = 6;
  ctx.fillText(title, w * 0.5, subtitle ? h * 0.43 : h * 0.52);

  if (subtitle) {
    ctx.font = '600 22px "Helvetica Neue", Arial, sans-serif';
    ctx.fillStyle = secondaryHex;
    ctx.shadowColor = secondaryHex;
    ctx.shadowBlur = 18;
    ctx.fillText(subtitle, w * 0.5, h * 0.75);
    ctx.fillStyle = '#ffece4';
    ctx.shadowBlur = 4;
    ctx.fillText(subtitle, w * 0.5, h * 0.75);
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createVintagePosterTexture(headline, subline, accentColor, ballNum) {
  const w = 256;
  const h = 360;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#1e2722');
  bg.addColorStop(1, '#121714');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#d9b574';
  ctx.lineWidth = 4;
  ctx.strokeRect(14, 14, w - 28, h - 28);
  ctx.strokeStyle = 'rgba(217, 181, 116, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(22, 22, w - 44, h - 44);

  ctx.save();
  ctx.strokeStyle = '#e5cfa0';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(46, 260);
  ctx.lineTo(210, 96);
  ctx.moveTo(210, 260);
  ctx.lineTo(46, 96);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.fillStyle = accentColor;
  ctx.beginPath();
  ctx.arc(w * 0.5, 178, 52, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f5eedc';
  ctx.beginPath();
  ctx.arc(w * 0.5, 178, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#111214';
  ctx.font = '800 28px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(ballNum), w * 0.5, 179);
  ctx.restore();

  ctx.fillStyle = '#f0dec0';
  ctx.font = '700 22px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText(headline, w * 0.5, 66);

  ctx.fillStyle = '#c9a66b';
  ctx.font = '600 15px Arial, sans-serif';
  ctx.fillText(subline, w * 0.5, 306);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createPatronShadowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size / 2;
  const g = ctx.createRadialGradient(c, c, 4, c, c, c - 2);
  g.addColorStop(0.0, 'rgba(0, 0, 0, 0.58)');
  g.addColorStop(0.5, 'rgba(0, 0, 0, 0.28)');
  g.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------
// Upgraded Articulated Bar Patrons (4 Chic Women + 2 Men + 1 AI Opponent NPC)
// ---------------------------------------------------------------------------
function buildPatronMesh(spec, sharedGeo, shadowMat) {
  const root = new THREE.Group();
  root.name = `BarPatron_${spec.name}`;

  const skinMat = new THREE.MeshStandardMaterial({
    color: spec.skinColor,
    roughness: 0.58,
    metalness: 0.02,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: spec.hairColor,
    roughness: 0.48,
    metalness: 0.08,
  });
  const outfitMat = new THREE.MeshPhysicalMaterial({
    color: spec.outfitColor,
    roughness: spec.isFemale ? 0.34 : 0.62,
    metalness: 0.05,
    sheen: spec.isFemale ? 0.52 : 0.18,
    sheenRoughness: 0.55,
    sheenColor: new THREE.Color(spec.accentColor || 0xffffff),
  });
  const secondaryMat = new THREE.MeshStandardMaterial({
    color: spec.secondaryColor || 0x1a1a1e,
    roughness: 0.65,
    metalness: 0.04,
  });
  const shoeMat = new THREE.MeshPhysicalMaterial({
    color: spec.shoeColor || 0x151315,
    roughness: 0.22,
    clearcoat: 0.7,
  });
  const goldAccentMat = new THREE.MeshStandardMaterial({
    color: 0xd9b566,
    roughness: 0.24,
    metalness: 0.9,
  });
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x1c1412, roughness: 0.3 });
  const lipMat = new THREE.MeshStandardMaterial({
    color: spec.isFemale ? (spec.lipColor || 0xa83748) : 0x9c6358,
    roughness: 0.42,
  });

  // Grounded contact shadow disc on floor
  const shadow = new THREE.Mesh(sharedGeo.shadowDisc, shadowMat);
  shadow.position.y = 0.004;
  root.add(shadow);

  // Pelvis / hip root (controls vertical walk bob, contrapposto & hip sway)
  const hipY = spec.isFemale ? 0.92 : 0.96;
  const pelvis = new THREE.Group();
  pelvis.position.y = hipY;
  root.add(pelvis);

  // --- Articulated Legs (Left & Right) ---
  function makeLeg(sideSign) {
    const hipPivot = new THREE.Group();
    const hipOffset = spec.isFemale ? 0.088 : 0.108;
    hipPivot.position.set(sideSign * hipOffset, 0, 0);

    const upperLen = spec.isFemale ? 0.42 : 0.44;
    const lowerLen = spec.isFemale ? 0.42 : 0.44;
    const legMat = spec.isFemale ? skinMat : secondaryMat;

    const thigh = new THREE.Mesh(
      spec.isFemale ? sharedGeo.femThigh : sharedGeo.maleThigh,
      legMat
    );
    thigh.position.y = -upperLen * 0.5;
    hipPivot.add(thigh);

    const kneePivot = new THREE.Group();
    kneePivot.position.y = -upperLen;
    hipPivot.add(kneePivot);

    const calf = new THREE.Mesh(
      spec.isFemale ? sharedGeo.femCalf : sharedGeo.maleCalf,
      legMat
    );
    calf.position.y = -lowerLen * 0.5;
    kneePivot.add(calf);

    const foot = new THREE.Group();
    foot.position.y = -lowerLen;
    if (spec.isFemale) {
      const vamp = new THREE.Mesh(sharedGeo.heelVamp, shoeMat);
      vamp.position.set(0, -0.04, 0.032);
      const stiletto = new THREE.Mesh(sharedGeo.stiletto, shoeMat);
      stiletto.position.set(0, -0.042, -0.028);
      const ankleStrap = new THREE.Mesh(sharedGeo.ankleStrap, shoeMat);
      ankleStrap.position.set(0, 0.035, -0.005);
      foot.add(vamp, stiletto, ankleStrap);
    } else {
      const loafer = new THREE.Mesh(sharedGeo.maleShoe, shoeMat);
      loafer.position.set(0, -0.038, 0.038);
      foot.add(loafer);
    }
    kneePivot.add(foot);

    return { hipPivot, kneePivot, foot };
  }

  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);
  pelvis.add(leftLeg.hipPivot, rightLeg.hipPivot);

  // --- Skirt / Hip Silhouette ---
  let skirtMesh = null;
  if (spec.isFemale) {
    skirtMesh = new THREE.Mesh(sharedGeo.dressSkirt, outfitMat);
    skirtMesh.position.y = -0.15;
    pelvis.add(skirtMesh);
  } else {
    const hipBox = new THREE.Mesh(sharedGeo.malePelvis, secondaryMat);
    hipBox.position.y = 0.01;
    pelvis.add(hipBox);
  }

  // --- Upper Torso ---
  const torso = new THREE.Group();
  torso.position.y = 0.05;
  pelvis.add(torso);

  if (spec.isFemale) {
    const waist = new THREE.Mesh(sharedGeo.femWaist, outfitMat);
    waist.position.y = 0.10;
    const bust = new THREE.Mesh(sharedGeo.femBust, outfitMat);
    bust.position.y = 0.28;
    const belt = new THREE.Mesh(sharedGeo.beltRing, goldAccentMat);
    belt.position.y = 0.07;
    const shoulders = new THREE.Mesh(sharedGeo.femShoulders, spec.offShoulder ? skinMat : outfitMat);
    shoulders.position.y = 0.39;
    torso.add(waist, bust, belt, shoulders);

    const necklace = new THREE.Mesh(sharedGeo.necklace, goldAccentMat);
    necklace.position.set(0, 0.435, 0.012);
    necklace.rotation.x = Math.PI * 0.42;
    torso.add(necklace);

    // Delicate pendant + clutch bag at left hip
    const pendant = new THREE.Mesh(sharedGeo.pendant, goldAccentMat);
    pendant.position.set(0, 0.385, 0.115);
    torso.add(pendant);
  } else {
    const chest = new THREE.Mesh(sharedGeo.maleTorso, outfitMat);
    chest.position.y = 0.24;
    const shirtFront = new THREE.Mesh(sharedGeo.shirtV, new THREE.MeshStandardMaterial({
      color: spec.shirtColor || 0xf2eee6,
      roughness: 0.72,
    }));
    shirtFront.position.set(0, 0.31, 0.092);
    const belt = new THREE.Mesh(sharedGeo.maleBelt, shoeMat);
    belt.position.y = 0.01;
    torso.add(chest, shirtFront, belt);

    // Tailored lapels, tie / pocket square for the AI Opponent & blazer patrons
    const tieMat = new THREE.MeshStandardMaterial({
      color: spec.tieColor || 0x6b1c26,
      roughness: 0.44,
    });
    const tie = new THREE.Mesh(sharedGeo.tie, tieMat);
    tie.position.set(0, 0.29, 0.12);
    torso.add(tie);
    if (spec.isOpponent) {
      const lapelL = new THREE.Mesh(sharedGeo.lapel, outfitMat);
      lapelL.position.set(-0.075, 0.34, 0.115);
      lapelL.rotation.z = 0.22;
      const lapelR = new THREE.Mesh(sharedGeo.lapel, outfitMat);
      lapelR.position.set(0.075, 0.34, 0.115);
      lapelR.rotation.z = -0.22;
      const pocketSquare = new THREE.Mesh(sharedGeo.pocketSquare, tieMat);
      pocketSquare.position.set(0.12, 0.36, 0.125);
      torso.add(lapelL, lapelR, pocketSquare);
    }
  }

  // --- Neck & Head Pivot ---
  const headPivot = new THREE.Group();
  headPivot.position.y = spec.isFemale ? 0.45 : 0.50;
  torso.add(headPivot);

  const neck = new THREE.Mesh(sharedGeo.neck, skinMat);
  neck.position.y = 0.038;
  headPivot.add(neck);

  const head = new THREE.Mesh(sharedGeo.head, skinMat);
  head.position.y = 0.158;
  head.scale.set(0.92, 1.08, 0.96);
  headPivot.add(head);

  // Subtle facial features (eyes, brows, nose, lips)
  const eyeL = new THREE.Mesh(sharedGeo.eye, eyeMat);
  eyeL.position.set(-0.036, 0.172, 0.086);
  const eyeR = new THREE.Mesh(sharedGeo.eye, eyeMat);
  eyeR.position.set(0.036, 0.172, 0.086);
  const nose = new THREE.Mesh(sharedGeo.nose, skinMat);
  nose.position.set(0, 0.145, 0.096);
  const lips = new THREE.Mesh(sharedGeo.lips, lipMat);
  lips.position.set(0, 0.115, 0.089);
  headPivot.add(eyeL, eyeR, nose, lips);

  // Styled Hair
  const hairCrown = new THREE.Mesh(sharedGeo.hairCrown, hairMat);
  hairCrown.position.set(0, 0.188, -0.012);
  hairCrown.scale.set(1.02, 1.02, 1.05);
  headPivot.add(hairCrown);

  if (spec.hairStyle === 'waves') {
    const backHair = new THREE.Mesh(sharedGeo.longWaves, hairMat);
    backHair.position.set(0, 0.04, -0.068);
    const sideL = new THREE.Mesh(sharedGeo.hairSideLock, hairMat);
    sideL.position.set(-0.088, 0.075, -0.015);
    const sideR = new THREE.Mesh(sharedGeo.hairSideLock, hairMat);
    sideR.position.set(0.088, 0.075, -0.015);
    headPivot.add(backHair, sideL, sideR);
  } else if (spec.hairStyle === 'ponytail') {
    const bun = new THREE.Mesh(sharedGeo.hairBun, hairMat);
    bun.position.set(0, 0.22, -0.095);
    const tail = new THREE.Mesh(sharedGeo.ponytail, hairMat);
    tail.position.set(0, 0.09, -0.125);
    tail.rotation.x = 0.22;
    headPivot.add(bun, tail);
  } else if (spec.hairStyle === 'bob') {
    const bobBack = new THREE.Mesh(sharedGeo.bobCut, hairMat);
    bobBack.position.set(0, 0.115, -0.032);
    headPivot.add(bobBack);
  } else {
    const topHair = new THREE.Mesh(sharedGeo.shortHair, hairMat);
    topHair.position.set(0, 0.224, 0.012);
    headPivot.add(topHair);
  }

  if (spec.isFemale) {
    const earL = new THREE.Mesh(sharedGeo.earring, goldAccentMat);
    earL.position.set(-0.098, 0.135, 0.004);
    const earR = new THREE.Mesh(sharedGeo.earring, goldAccentMat);
    earR.position.set(0.098, 0.135, 0.004);
    headPivot.add(earL, earR);
  }

  // --- Articulated Arms ---
  const shoulderY = spec.isFemale ? 0.39 : 0.44;
  const shoulderX = spec.isFemale ? 0.165 : 0.215;
  const sleeveMat = spec.isFemale ? skinMat : outfitMat;

  function makeArm(sideSign) {
    const shoulder = new THREE.Group();
    shoulder.position.set(sideSign * shoulderX, shoulderY, 0);
    torso.add(shoulder);

    const upper = new THREE.Mesh(
      spec.isFemale ? sharedGeo.femArm : sharedGeo.maleArm,
      sleeveMat
    );
    upper.position.y = -0.135;
    shoulder.add(upper);

    const elbow = new THREE.Group();
    elbow.position.y = -0.265;
    shoulder.add(elbow);

    const fore = new THREE.Mesh(
      spec.isFemale ? sharedGeo.femForearm : sharedGeo.maleForearm,
      spec.isOpponent ? outfitMat : skinMat
    );
    fore.position.y = -0.125;
    elbow.add(fore);

    const wrist = new THREE.Group();
    wrist.position.y = -0.25;
    elbow.add(wrist);

    const hand = new THREE.Mesh(sharedGeo.hand, skinMat);
    wrist.add(hand);

    const bracelet = new THREE.Mesh(sharedGeo.bracelet, goldAccentMat);
    bracelet.position.y = 0.022;
    wrist.add(bracelet);

    return { shoulder, elbow, wrist, hand };
  }

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  // Cocktail glass in right hand
  const glassGroup = new THREE.Group();
  glassGroup.position.set(0, -0.032, 0.032);
  glassGroup.rotation.x = Math.PI * 0.42;
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xeef6ff,
    roughness: 0.08,
    metalness: 0.05,
    transparent: true,
    opacity: 0.46,
    clearcoat: 1.0,
  });
  const drinkMat = new THREE.MeshStandardMaterial({
    color: spec.drinkColor || 0xf59e0b,
    emissive: spec.drinkColor || 0xf59e0b,
    emissiveIntensity: 0.25,
    roughness: 0.2,
  });

  if (spec.isFemale) {
    const base = new THREE.Mesh(sharedGeo.glassBase, glassMat);
    const stem = new THREE.Mesh(sharedGeo.glassStem, glassMat);
    stem.position.y = 0.045;
    const bowl = new THREE.Mesh(sharedGeo.martiniBowl, glassMat);
    bowl.position.y = 0.11;
    const liquid = new THREE.Mesh(sharedGeo.martiniLiquid, drinkMat);
    liquid.position.y = 0.108;
    glassGroup.add(base, stem, bowl, liquid);
  } else {
    const tumbler = new THREE.Mesh(sharedGeo.rocksGlass, glassMat);
    tumbler.position.y = 0.045;
    const liquid = new THREE.Mesh(sharedGeo.rocksLiquid, drinkMat);
    liquid.position.y = 0.032;
    glassGroup.add(tumbler, liquid);
  }
  rightArm.wrist.add(glassGroup);

  // Chic evening clutch in left hand for women
  if (spec.isFemale) {
    const clutch = new THREE.Mesh(sharedGeo.clutch, goldAccentMat);
    clutch.position.set(0, -0.028, 0.018);
    leftArm.wrist.add(clutch);
  }

  // Smartphone prop for the dedicated AI Opponent (used in distraction act)
  let phone = null;
  if (spec.isOpponent) {
    phone = new THREE.Group();
    const body = new THREE.Mesh(
      sharedGeo.phone,
      new THREE.MeshStandardMaterial({ color: 0x111318, roughness: 0.22, metalness: 0.55 })
    );
    const screen = new THREE.Mesh(
      sharedGeo.phoneScreen,
      new THREE.MeshStandardMaterial({
        color: 0x7fd4ff,
        emissive: 0x3aa6ff,
        emissiveIntensity: 0.85,
        roughness: 0.15,
      })
    );
    screen.position.set(0, 0, 0.004);
    phone.add(body, screen);
    phone.position.set(0, -0.028, 0.035);
    phone.rotation.x = -0.5;
    leftArm.wrist.add(phone);
    phone.visible = false;
  }

  root.scale.setScalar(spec.scale || 1.0);

  return {
    root,
    pelvis,
    torso,
    headPivot,
    skirtMesh,
    leftLeg,
    rightLeg,
    leftShoulder: leftArm.shoulder,
    leftElbow: leftArm.elbow,
    leftWrist: leftArm.wrist,
    rightShoulder: rightArm.shoulder,
    rightElbow: rightArm.elbow,
    rightWrist: rightArm.wrist,
    glassGroup,
    phone,
    hipY,
    isFemale: spec.isFemale,
    isOpponent: !!spec.isOpponent,
  };
}

// ---------------------------------------------------------------------------
// Main Export: createBarScene(scene)
// ---------------------------------------------------------------------------
export function createBarScene(scene) {
  const group = new THREE.Group();
  group.name = 'UpscaleBilliardBarLounge';

  // 1. Procedural materials
  const floorTex = createHardwoodPlankTextures();
  const brickTex = createExposedBrickTextures();
  const patronShadowTex = createPatronShadowTexture();

  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex.map,
    roughnessMap: floorTex.roughnessMap,
    roughness: 0.72,
    metalness: 0.06,
    color: 0xd8c3b0,
  });

  const wainscotMat = new THREE.MeshStandardMaterial({
    color: 0x2c1a12,
    roughness: 0.56,
    metalness: 0.06,
  });

  const darkMahoganyMat = new THREE.MeshPhysicalMaterial({
    color: 0x3b1f14,
    roughness: 0.34,
    metalness: 0.04,
    clearcoat: 0.52,
    clearcoatRoughness: 0.24,
  });

  const brickMat = new THREE.MeshStandardMaterial({
    map: brickTex.map,
    bumpMap: brickTex.bumpMap,
    bumpScale: 0.015,
    roughness: 0.88,
    metalness: 0.02,
    color: 0xc29e8c,
  });

  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd4ad5a,
    roughness: 0.26,
    metalness: 0.88,
  });

  const darkIronMat = new THREE.MeshStandardMaterial({
    color: 0x1b1c20,
    roughness: 0.48,
    metalness: 0.78,
  });

  const leatherBoothMat = new THREE.MeshPhysicalMaterial({
    color: 0x4c1d1b,
    roughness: 0.48,
    metalness: 0.04,
    clearcoat: 0.24,
    clearcoatRoughness: 0.42,
  });

  const stoolLeatherMat = new THREE.MeshPhysicalMaterial({
    color: 0x261614,
    roughness: 0.45,
    clearcoat: 0.26,
  });

  const amberGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffb85c,
    emissive: 0xff8c24,
    emissiveIntensity: 1.55,
    roughness: 0.25,
  });

  const candleFlameMat = new THREE.MeshBasicMaterial({ color: 0xffcf70 });

  const sconceGlassMat = new THREE.MeshStandardMaterial({
    color: 0xffe4b8,
    emissive: 0xffaa44,
    emissiveIntensity: 1.4,
    roughness: 0.35,
  });

  const patronShadowMat = new THREE.MeshBasicMaterial({
    map: patronShadowTex,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });

  // 2. Hardwood Plank Floor + Deep Woven Club Rug under the Billiard Table
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(ROOM_HALF_X * 2 + 0.4, ROOM_HALF_Z * 2 + 0.4),
    floorMat
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = FLOOR_Y;
  floor.receiveShadow = true;
  group.add(floor);

  const rugOuter = new THREE.Mesh(
    new THREE.PlaneGeometry(4.15, 2.65),
    new THREE.MeshStandardMaterial({ color: 0x16241d, roughness: 0.96, metalness: 0.0 })
  );
  rugOuter.rotation.x = -Math.PI / 2;
  rugOuter.position.y = FLOOR_Y + 0.002;
  rugOuter.receiveShadow = true;
  group.add(rugOuter);

  const rugBorder = new THREE.Mesh(
    new THREE.RingGeometry(1.0, 1.035, 4),
    new THREE.MeshStandardMaterial({ color: 0x8c6d3f, roughness: 0.88 })
  );
  rugBorder.rotation.x = -Math.PI / 2;
  rugBorder.rotation.z = Math.PI / 4;
  rugBorder.scale.set(2.78, 1.78, 1);
  rugBorder.position.y = FLOOR_Y + 0.003;
  group.add(rugBorder);

  // 3. Four Inward-Facing Walls (Wood Wainscoting + Exposed Brick + Crown Trim)
  const wainscotH = 1.08;
  const brickH = WALL_H - wainscotH;
  const wallDefs = [
    { len: ROOM_HALF_X * 2, pos: [0, 0, -ROOM_HALF_Z], rotY: 0 },
    { len: ROOM_HALF_X * 2, pos: [0, 0,  ROOM_HALF_Z], rotY: Math.PI },
    { len: ROOM_HALF_Z * 2, pos: [-ROOM_HALF_X, 0, 0], rotY: Math.PI / 2 },
    { len: ROOM_HALF_Z * 2, pos: [ ROOM_HALF_X, 0, 0], rotY: -Math.PI / 2 },
  ];

  for (const wd of wallDefs) {
    const wallGroup = new THREE.Group();
    wallGroup.position.set(wd.pos[0], FLOOR_Y, wd.pos[2]);
    wallGroup.rotation.y = wd.rotY;

    const wainscot = new THREE.Mesh(new THREE.PlaneGeometry(wd.len, wainscotH), wainscotMat);
    wainscot.position.y = wainscotH * 0.5;
    wallGroup.add(wainscot);

    const chairRail = new THREE.Mesh(
      new THREE.BoxGeometry(wd.len, 0.055, 0.045),
      darkMahoganyMat
    );
    chairRail.position.set(0, wainscotH, 0.02);
    wallGroup.add(chairRail);

    const brickWall = new THREE.Mesh(new THREE.PlaneGeometry(wd.len, brickH), brickMat);
    brickWall.position.y = wainscotH + brickH * 0.5;
    wallGroup.add(brickWall);

    const baseboard = new THREE.Mesh(new THREE.BoxGeometry(wd.len, 0.11, 0.03), darkMahoganyMat);
    baseboard.position.set(0, 0.055, 0.015);
    wallGroup.add(baseboard);

    const crown = new THREE.Mesh(new THREE.BoxGeometry(wd.len, 0.10, 0.06), darkMahoganyMat);
    crown.position.set(0, WALL_H - 0.05, 0.03);
    wallGroup.add(crown);

    const numPanels = Math.round(wd.len / 1.35);
    const panelStep = wd.len / numPanels;
    for (let i = 1; i < numPanels; i++) {
      const pil = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, wainscotH - 0.12, 0.026),
        darkMahoganyMat
      );
      pil.position.set(-wd.len * 0.5 + i * panelStep, wainscotH * 0.5, 0.013);
      wallGroup.add(pil);
    }

    group.add(wallGroup);
  }

  // Backface-culled ceiling high above (facing DOWN only -> TOP camera sees straight through)
  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(ROOM_HALF_X * 2, ROOM_HALF_Z * 2),
    new THREE.MeshStandardMaterial({ color: 0x100c0a, roughness: 0.94, side: THREE.FrontSide })
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = FLOOR_Y + WALL_H;
  group.add(ceiling);

  // Warm brass wall sconces
  const sconceShadeGeo = new THREE.CylinderGeometry(0.065, 0.09, 0.20, 14);
  const sconceMountGeo = new THREE.BoxGeometry(0.05, 0.24, 0.07);
  const sconcePlacements = [
    { pos: [-4.6, FLOOR_Y + 2.05, -ROOM_HALF_Z + 0.07], rotY: 0 },
    { pos: [ 4.6, FLOOR_Y + 2.05, -ROOM_HALF_Z + 0.07], rotY: 0 },
    { pos: [-4.6, FLOOR_Y + 2.05,  ROOM_HALF_Z - 0.07], rotY: Math.PI },
    { pos: [ 4.6, FLOOR_Y + 2.05,  ROOM_HALF_Z - 0.07], rotY: Math.PI },
    { pos: [-ROOM_HALF_X + 0.07, FLOOR_Y + 2.05, -2.8], rotY: Math.PI / 2 },
    { pos: [-ROOM_HALF_X + 0.07, FLOOR_Y + 2.05,  2.8], rotY: Math.PI / 2 },
    { pos: [ ROOM_HALF_X - 0.07, FLOOR_Y + 2.05, -2.8], rotY: -Math.PI / 2 },
    { pos: [ ROOM_HALF_X - 0.07, FLOOR_Y + 2.05,  2.8], rotY: -Math.PI / 2 },
  ];
  for (const sp of sconcePlacements) {
    const sg = new THREE.Group();
    sg.position.set(...sp.pos);
    sg.rotation.y = sp.rotY;
    const mount = new THREE.Mesh(sconceMountGeo, brassMat);
    const shade = new THREE.Mesh(sconceShadeGeo, sconceGlassMat);
    shade.position.set(0, 0.04, 0.06);
    sg.add(mount, shade);
    group.add(sg);
  }

  // 4. Backlit Amber Liquor Bar Counter (North Side, center z = -4.95)
  const barGroup = new THREE.Group();
  barGroup.name = 'LiquorBarCounter';
  barGroup.position.set(0, FLOOR_Y, -4.95);

  const barW = 6.2;
  const barH = 1.06;
  const barD = 0.62;
  const barBase = new THREE.Mesh(new THREE.BoxGeometry(barW, barH, barD), wainscotMat);
  barBase.position.set(0, barH * 0.5, 0);
  barGroup.add(barBase);

  const barTop = new THREE.Mesh(
    new THREE.BoxGeometry(barW + 0.16, 0.055, barD + 0.22),
    darkMahoganyMat
  );
  barTop.position.set(0, barH + 0.025, 0.04);
  barGroup.add(barTop);

  const barBolster = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.032, barW + 0.16, 12),
    stoolLeatherMat
  );
  barBolster.rotation.z = Math.PI / 2;
  barBolster.position.set(0, barH + 0.036, barD * 0.5 + 0.14);
  barGroup.add(barBolster);

  const barUnderGlow = new THREE.Mesh(
    new THREE.BoxGeometry(barW - 0.12, 0.028, 0.02),
    amberGlowMat
  );
  barUnderGlow.position.set(0, barH - 0.03, barD * 0.5 + 0.01);
  barGroup.add(barUnderGlow);

  const footRail = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, barW, 12), brassMat);
  footRail.rotation.z = Math.PI / 2;
  footRail.position.set(0, 0.19, barD * 0.5 + 0.16);
  barGroup.add(footRail);

  // Backlit Amber Liquor Shelf Display against North Wall (local z = -1.00 -> world -5.95)
  const backBarCabinet = new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.92, 0.30), darkMahoganyMat);
  backBarCabinet.position.set(0, 0.46, -1.00);
  barGroup.add(backBarCabinet);

  const backGlowPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(5.4, 1.32),
    new THREE.MeshStandardMaterial({
      color: 0x3b2210,
      emissive: 0xd9731e,
      emissiveIntensity: 0.72,
      roughness: 0.35,
    })
  );
  backGlowPanel.position.set(0, 1.62, -1.19);
  barGroup.add(backGlowPanel);

  const shelfYs = [1.06, 1.44, 1.82];
  for (const sy of shelfYs) {
    const shelfWood = new THREE.Mesh(new THREE.BoxGeometry(5.3, 0.032, 0.24), darkMahoganyMat);
    shelfWood.position.set(0, sy, -1.02);
    const shelfStrip = new THREE.Mesh(new THREE.BoxGeometry(5.18, 0.016, 0.16), amberGlowMat);
    shelfStrip.position.set(0, sy + 0.02, -1.02);
    barGroup.add(shelfWood, shelfStrip);
  }

  // InstancedMesh colorful glass liquor bottles (48 bottles in 2 draw calls)
  const bottleCount = 48;
  const bottleBodyGeo = new THREE.CylinderGeometry(0.034, 0.038, 0.20, 10);
  const bottleNeckGeo = new THREE.CylinderGeometry(0.012, 0.024, 0.09, 8);
  const bottleMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.14,
    metalness: 0.06,
    clearcoat: 0.9,
    clearcoatRoughness: 0.1,
  });
  const bottleBodies = new THREE.InstancedMesh(bottleBodyGeo, bottleMat, bottleCount);
  const bottleNecks = new THREE.InstancedMesh(bottleNeckGeo, bottleMat, bottleCount);
  const bottlePalette = [
    new THREE.Color(0xc86b1a),
    new THREE.Color(0x1f6b3a),
    new THREE.Color(0x8c1922),
    new THREE.Color(0xdca030),
    new THREE.Color(0x28568c),
    new THREE.Color(0xd6d9dc),
    new THREE.Color(0x4b2416),
  ];
  const dummy = new THREE.Object3D();
  let bIdx = 0;
  for (let tier = 0; tier < 3; tier++) {
    const sy = shelfYs[tier] + 0.028;
    const perTier = 16;
    for (let i = 0; i < perTier; i++) {
      const bx = -2.40 + (i / (perTier - 1)) * 4.80 + (hash2(i, tier) - 0.5) * 0.05;
      const bz = -1.02 + (hash2(tier, i * 3.1) - 0.5) * 0.05;
      const hScale = 0.85 + hash2(i * 2.7, tier * 5.1) * 0.35;
      const rScale = 0.88 + hash2(i * 4.1, tier) * 0.25;

      dummy.position.set(bx, sy + 0.10 * hScale, bz);
      dummy.scale.set(rScale, hScale, rScale);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      bottleBodies.setMatrixAt(bIdx, dummy.matrix);

      dummy.position.set(bx, sy + 0.20 * hScale + 0.042, bz);
      dummy.scale.set(rScale, 1, rScale);
      dummy.updateMatrix();
      bottleNecks.setMatrixAt(bIdx, dummy.matrix);

      const col = bottlePalette[(bIdx * 5 + tier * 2) % bottlePalette.length];
      bottleBodies.setColorAt(bIdx, col);
      bottleNecks.setColorAt(bIdx, col);
      bIdx++;
    }
  }
  bottleBodies.instanceMatrix.needsUpdate = true;
  bottleNecks.instanceMatrix.needsUpdate = true;
  bottleBodies.instanceColor.needsUpdate = true;
  bottleNecks.instanceColor.needsUpdate = true;
  barGroup.add(bottleBodies, bottleNecks);

  // Barstools lined neatly along front of bar counter (local z = +0.87 -> world -4.08).
  // Generous 1.20m spacing and a clear 0.19m gap from the brass foot rail;
  // backrests end at world z = -3.90, well behind the -3.58 patron lane.
  const stoolXs = [-2.4, -1.2, 0.0, 1.2, 2.4];
  const stoolSeatGeo = new THREE.CylinderGeometry(0.185, 0.175, 0.065, 18);
  const stoolBackGeo = new THREE.BoxGeometry(0.32, 0.22, 0.045);
  const stoolPostGeo = new THREE.CylinderGeometry(0.028, 0.036, 0.72, 12);
  const stoolBaseGeo = new THREE.CylinderGeometry(0.18, 0.21, 0.03, 16);
  const stoolRingGeo = new THREE.TorusGeometry(0.145, 0.012, 8, 20);
  stoolRingGeo.rotateX(Math.PI / 2);

  for (const sx of stoolXs) {
    const stool = new THREE.Group();
    stool.position.set(sx, 0, 0.87);
    const base = new THREE.Mesh(stoolBaseGeo, darkIronMat);
    base.position.y = 0.015;
    const post = new THREE.Mesh(stoolPostGeo, darkIronMat);
    post.position.y = 0.37;
    const ring = new THREE.Mesh(stoolRingGeo, brassMat);
    ring.position.y = 0.26;
    const seat = new THREE.Mesh(stoolSeatGeo, stoolLeatherMat);
    seat.position.y = 0.74;
    const back = new THREE.Mesh(stoolBackGeo, stoolLeatherMat);
    back.position.set(0, 0.90, 0.16);
    stool.add(base, post, ring, seat, back);
    barGroup.add(stool);
  }

  const barGlassGeo = new THREE.CylinderGeometry(0.032, 0.024, 0.085, 12);
  const barGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0xeff6ff,
    roughness: 0.1,
    transparent: true,
    opacity: 0.5,
  });
  for (const gx of [-2.05, -0.65, 0.75, 2.15]) {
    const gl = new THREE.Mesh(barGlassGeo, barGlassMat);
    gl.position.set(gx, barH + 0.095, 0.14);
    barGroup.add(gl);
  }

  // Stylish Bartender silhouette behind the counter (local z = -0.55 -> world -5.50)
  const bartender = new THREE.Group();
  bartender.position.set(-0.4, 0, -0.55);
  const btShirtMat = new THREE.MeshStandardMaterial({ color: 0xebe6dd, roughness: 0.72 });
  const btVestMat = new THREE.MeshStandardMaterial({ color: 0x16171a, roughness: 0.65 });
  const btSkinMat = new THREE.MeshStandardMaterial({ color: 0xd6a686, roughness: 0.62 });
  const btHairMat = new THREE.MeshStandardMaterial({ color: 0x201815, roughness: 0.58 });

  const btLegs = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.12, 0.92, 12), btVestMat);
  btLegs.position.y = 0.46;
  const btTorso = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.15, 0.52, 14), btVestMat);
  btTorso.position.y = 1.18;
  const btCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.14, 0.10, 12), btShirtMat);
  btCollar.position.y = 1.44;
  const btHead = new THREE.Mesh(new THREE.SphereGeometry(0.105, 14, 12), btSkinMat);
  btHead.position.y = 1.62;
  const btHair = new THREE.Mesh(
    new THREE.SphereGeometry(0.109, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58),
    btHairMat
  );
  btHair.position.set(0, 1.64, -0.01);

  const btArmL = new THREE.Group();
  btArmL.position.set(-0.21, 1.38, 0.04);
  const btSleeveL = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.036, 0.34, 10), btShirtMat);
  btSleeveL.position.set(0, -0.14, 0.08);
  btSleeveL.rotation.x = -0.58;
  btArmL.add(btSleeveL);

  const btArmR = new THREE.Group();
  btArmR.position.set(0.21, 1.38, 0.04);
  const btSleeveR = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.036, 0.34, 10), btShirtMat);
  btSleeveR.position.set(0, -0.14, 0.08);
  btSleeveR.rotation.x = -0.58;
  btArmR.add(btSleeveR);

  bartender.add(btLegs, btTorso, btCollar, btHead, btHair, btArmL, btArmR);
  barGroup.add(bartender);

  const pendantShadeGeo = new THREE.ConeGeometry(0.16, 0.14, 16, 1, true);
  const pendantShadeMat = new THREE.MeshStandardMaterial({
    color: 0x1a3826,
    roughness: 0.42,
    metalness: 0.35,
    side: THREE.DoubleSide,
  });
  for (const px of [-2.1, 0.0, 2.1]) {
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 1.15, 6), darkIronMat);
    cord.position.set(px, 2.95, 0.02);
    const shade = new THREE.Mesh(pendantShadeGeo, pendantShadeMat);
    shade.position.set(px, 2.34, 0.02);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), sconceGlassMat);
    bulb.position.set(px, 2.29, 0.02);
    barGroup.add(cord, shade, bulb);
  }

  group.add(barGroup);

  // 5. Warm Neon Bar Signs
  const neon1Tex = createNeonSignTexture('8-BALL LOUNGE', 'COCKTAILS · BILLIARDS', '#ffb84d', '#ff5e6c');
  const neon1 = new THREE.Mesh(new THREE.PlaneGeometry(2.25, 0.82), new THREE.MeshBasicMaterial({ map: neon1Tex }));
  neon1.position.set(0, FLOOR_Y + 2.75, -ROOM_HALF_Z + 0.05);
  group.add(neon1);

  const neon2Tex = createNeonSignTexture('CLUB', 'EST. 1958', '#ffd166', '#4ade80');
  const neon2 = new THREE.Mesh(
    new THREE.PlaneGeometry(1.35, 0.52),
    new THREE.MeshBasicMaterial({ map: neon2Tex })
  );
  neon2.rotation.y = Math.PI / 2;
  neon2.position.set(-ROOM_HALF_X + 0.05, FLOOR_Y + 2.45, 0);
  group.add(neon2);

  const neon3Tex = createNeonSignTexture('LIVE STAGE', 'LATE NIGHT GROOVE', '#ff8fa3', '#ffb347');
  const neon3 = new THREE.Mesh(
    new THREE.PlaneGeometry(1.35, 0.52),
    new THREE.MeshBasicMaterial({ map: neon3Tex })
  );
  neon3.rotation.y = -Math.PI / 2;
  neon3.position.set(ROOM_HALF_X - 0.05, FLOOR_Y + 2.45, 5.35);
  group.add(neon3);

  // 6. Leather Lounge Booths & Candle-Lit Cocktail Tables (South Perimeter)
  const candleFlames = [];
  function createCocktailTable(x, z, height = 0.72, radius = 0.34) {
    const tg = new THREE.Group();
    tg.position.set(x, FLOOR_Y, z);

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.24, 0.035, 16), darkIronMat);
    base.position.y = 0.018;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.036, height - 0.06, 10), brassMat);
    pole.position.y = height * 0.5;
    const top = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.96, 0.042, 24), darkMahoganyMat);
    top.position.y = height;
    const trim = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.008, 8, 28), brassMat);
    trim.rotation.x = Math.PI / 2;
    trim.position.y = height;

    const holder = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.026, 0.062, 10),
      new THREE.MeshStandardMaterial({
        color: 0xd97724,
        emissive: 0xff8c1a,
        emissiveIntensity: 0.95,
        roughness: 0.3,
        transparent: true,
        opacity: 0.85,
      })
    );
    holder.position.y = height + 0.052;
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.036, 8), candleFlameMat);
    flame.position.y = height + 0.095;
    candleFlames.push({ mesh: flame, baseY: height + 0.095, phase: x * 2.1 + z * 1.7 });

    const g1 = new THREE.Mesh(barGlassGeo, barGlassMat);
    g1.position.set(radius * 0.45, height + 0.062, radius * 0.22);
    const g2 = new THREE.Mesh(barGlassGeo, barGlassMat);
    g2.position.set(-radius * 0.42, height + 0.062, -radius * 0.28);

    tg.add(base, pole, top, trim, holder, flame, g1, g2);
    group.add(tg);
    return tg;
  }

  // Two Plush Tufted Leather Lounge Booths along South Wall (z = +5.30)
  for (const bx of [-2.60, 2.60]) {
    const booth = new THREE.Group();
    booth.position.set(bx, FLOOR_Y, 5.30);

    const seat = new THREE.Mesh(new THREE.BoxGeometry(2.40, 0.42, 0.72), leatherBoothMat);
    seat.position.set(0, 0.21, 0);
    const back = new THREE.Mesh(new THREE.BoxGeometry(2.40, 0.68, 0.22), leatherBoothMat);
    back.position.set(0, 0.72, 0.24);
    const sideL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.62, 0.95), leatherBoothMat);
    sideL.position.set(-1.12, 0.48, -0.12);
    const sideR = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.62, 0.95), leatherBoothMat);
    sideR.position.set(1.12, 0.48, -0.12);
    const woodCap = new THREE.Mesh(new THREE.BoxGeometry(2.54, 0.06, 0.26), darkMahoganyMat);
    woodCap.position.set(0, 1.08, 0.24);

    booth.add(seat, back, sideL, sideR, woodCap);
    group.add(booth);

    createCocktailTable(bx, 4.25, 0.68, 0.36);
  }

  // Side high-top candle-lit lounge tables along West & East walls (clear of walking lanes!)
  createCocktailTable(-6.10, -1.60, 0.96, 0.34);
  createCocktailTable(-6.10,  1.60, 0.96, 0.34);
  createCocktailTable( 6.10, -1.60, 0.96, 0.34);
  createCocktailTable( 6.10,  1.60, 0.96, 0.34);

  // 7. Dedicated Dancefloor & Live Stage (South-East Corner, outside snooker clearance)
  const dancefloorCenter = { x: 5.85, z: 4.15 };
  const danceTiles = [];
  const tileColors = [0xffa63d, 0xff5e7e, 0xffd166, 0x9b6bff, 0xff8c42];
  const tileGeo = new THREE.BoxGeometry(0.38, 0.022, 0.38);
  const deckBase = new THREE.Mesh(
    new THREE.BoxGeometry(1.45, 0.032, 1.45),
    darkIronMat
  );
  deckBase.position.set(dancefloorCenter.x, FLOOR_Y + 0.016, dancefloorCenter.z);
  group.add(deckBase);

  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const colHex = tileColors[(row * 3 + col) % tileColors.length];
      const mat = new THREE.MeshStandardMaterial({
        color: colHex,
        emissive: colHex,
        emissiveIntensity: 0.45,
        roughness: 0.28,
        metalness: 0.1,
      });
      const tile = new THREE.Mesh(tileGeo, mat);
      tile.position.set(
        dancefloorCenter.x + (col - 1) * 0.44,
        FLOOR_Y + 0.038,
        dancefloorCenter.z + (row - 1) * 0.44
      );
      group.add(tile);
      danceTiles.push({ mat, phase: row * 1.3 + col * 0.9 });
    }
  }

  const stage = new THREE.Group();
  stage.position.set(5.85, FLOOR_Y, 5.48);
  const stageDeck = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.16, 0.72), darkMahoganyMat);
  stageDeck.position.y = 0.08;
  const stageTrim = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.025, 0.75), brassMat);
  stageTrim.position.y = 0.17;
  const micStand = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.010, 1.25, 8), darkIronMat);
  micStand.position.set(0, 0.16 + 0.625, -0.10);
  const micHead = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 6), brassMat);
  micHead.position.set(0, 0.16 + 1.25, -0.10);
  const speakerGeo = new THREE.BoxGeometry(0.22, 0.42, 0.22);
  const speakerMat = new THREE.MeshStandardMaterial({ color: 0x19191d, roughness: 0.7 });
  const speakerL = new THREE.Mesh(speakerGeo, speakerMat);
  speakerL.position.set(-0.56, 0.16 + 0.21, 0.05);
  const speakerR = new THREE.Mesh(speakerGeo, speakerMat);
  speakerR.position.set(0.56, 0.16 + 0.21, 0.05);
  stage.add(stageDeck, stageTrim, micStand, micHead, speakerL, speakerR);
  group.add(stage);

  // Warm pulsing club beams above the dancefloor
  const danceBeams = [];
  const beamGeo = new THREE.ConeGeometry(0.48, 2.20, 18, 1, true);
  beamGeo.translate(0, -1.10, 0);
  for (let i = 0; i < 2; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: i === 0 ? 0xffb066 : 0xff6b8b,
      transparent: true,
      opacity: 0.045,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const beam = new THREE.Mesh(beamGeo, mat);
    beam.position.set(dancefloorCenter.x + (i === 0 ? -0.22 : 0.22), FLOOR_Y + 2.55, dancefloorCenter.z);
    group.add(beam);
    danceBeams.push({ mesh: beam, mat, phase: i * 1.7 });
  }

  // 8. Wall-Mounted Cue Rack & Vintage Framed Billiard Art Posters
  const cueRack = new THREE.Group();
  cueRack.position.set(-ROOM_HALF_X + 0.08, FLOOR_Y + 0.12, 0);
  cueRack.rotation.y = Math.PI / 2;

  const rackBack = new THREE.Mesh(new THREE.BoxGeometry(1.12, 1.72, 0.04), darkMahoganyMat);
  rackBack.position.y = 1.06;
  const rackTopBar = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.06, 0.14), darkMahoganyMat);
  rackTopBar.position.set(0, 1.78, 0.06);
  const rackBotBar = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.08, 0.16), darkMahoganyMat);
  rackBotBar.position.set(0, 0.26, 0.06);
  cueRack.add(rackBack, rackTopBar, rackBotBar);

  const wallCueShaftGeo = new THREE.CylinderGeometry(0.006, 0.014, 1.44, 8);
  const wallCueMat = new THREE.MeshStandardMaterial({ color: 0xe6d0a6, roughness: 0.35 });
  const wallButtMat = new THREE.MeshStandardMaterial({ color: 0x24140e, roughness: 0.32 });
  for (let i = 0; i < 6; i++) {
    const cx = -0.38 + i * 0.152;
    const shaft = new THREE.Mesh(wallCueShaftGeo, wallCueMat);
    shaft.position.set(cx, 1.02, 0.075);
    const butt = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.015, 0.56, 8), wallButtMat);
    butt.position.set(cx, 0.58, 0.075);
    cueRack.add(shaft, butt);
  }
  group.add(cueRack);

  const posterSpecs = [
    { pos: [-ROOM_HALF_X + 0.05, FLOOR_Y + 2.0, -3.2], rotY: Math.PI / 2,  h: 'GRAND CLUB', sub: '8-BALL CHAMPIONSHIP', c: '#0d0e10', n: '8' },
    { pos: [-ROOM_HALF_X + 0.05, FLOOR_Y + 2.0,  3.2], rotY: Math.PI / 2,  h: 'ROYAL SNOOKER', sub: 'LONDON · EST 1958', c: '#b8141e', n: '147' },
    { pos: [ ROOM_HALF_X - 0.05, FLOOR_Y + 2.0, -3.2], rotY: -Math.PI / 2, h: 'MIDNIGHT CUE', sub: 'BOURBON & BREAKS', c: '#d9a514', n: '9' },
    { pos: [ ROOM_HALF_X - 0.05, FLOOR_Y + 2.0,  3.2], rotY: -Math.PI / 2, h: 'VELVET BAIZE', sub: 'TOURNAMENT HALL', c: '#1648b8', n: '2' },
    { pos: [ 0,                  FLOOR_Y + 2.0,  ROOM_HALF_Z - 0.05], rotY: Math.PI, h: 'THE LOUNGE', sub: 'FINE SPIRITS & POOL', c: '#cc2020', n: '3' },
  ];
  const frameGeo = new THREE.BoxGeometry(0.76, 1.04, 0.035);
  const artGeo = new THREE.PlaneGeometry(0.68, 0.96);
  for (const ps of posterSpecs) {
    const pg = new THREE.Group();
    pg.position.set(...ps.pos);
    pg.rotation.y = ps.rotY;
    const frame = new THREE.Mesh(frameGeo, darkMahoganyMat);
    const art = new THREE.Mesh(
      artGeo,
      new THREE.MeshStandardMaterial({
        map: createVintagePosterTexture(ps.h, ps.sub, ps.c, ps.n),
        roughness: 0.55,
      })
    );
    art.position.z = 0.019;
    pg.add(frame, art);
    group.add(pg);
  }

  // 9. Warm Atmospheric Bar & Pulsing Club Lights (lightweight non-shadow PointLights)
  const barLight = new THREE.PointLight(0xff9c42, 4.2, 10.0, 1.6);
  barLight.position.set(0, FLOOR_Y + 2.15, -4.85);
  group.add(barLight);

  const southLoungeLight = new THREE.PointLight(0xffa858, 2.7, 9.0, 1.7);
  southLoungeLight.position.set(0, FLOOR_Y + 2.1, 4.70);
  group.add(southLoungeLight);

  const westLoungeLight = new THREE.PointLight(0xff9e4a, 2.0, 7.6, 1.8);
  westLoungeLight.position.set(-5.7, FLOOR_Y + 2.05, 0);
  group.add(westLoungeLight);

  const eastLoungeLight = new THREE.PointLight(0xffa452, 2.0, 7.6, 1.8);
  eastLoungeLight.position.set(5.7, FLOOR_Y + 2.05, 0);
  group.add(eastLoungeLight);

  const danceLightWarm = new THREE.PointLight(0xffa33c, 2.4, 5.2, 1.5);
  danceLightWarm.position.set(dancefloorCenter.x, FLOOR_Y + 2.15, dancefloorCenter.z);
  group.add(danceLightWarm);

  const danceLightPink = new THREE.PointLight(0xff5f8f, 1.8, 5.0, 1.5);
  danceLightPink.position.set(dancefloorCenter.x - 0.2, FLOOR_Y + 1.75, dancefloorCenter.z + 0.3);
  group.add(danceLightPink);

  // 10. Shared Geometries for 7 Animated Patrons (4 Women + 2 Men + 1 AI Opponent)
  const sharedGeo = {
    shadowDisc:    new THREE.CircleGeometry(0.28, 16).rotateX(-Math.PI / 2),
    femThigh:      new THREE.CylinderGeometry(0.062, 0.048, 0.42, 10),
    femCalf:       new THREE.CylinderGeometry(0.044, 0.028, 0.42, 10),
    maleThigh:     new THREE.CylinderGeometry(0.080, 0.068, 0.44, 10),
    maleCalf:      new THREE.CylinderGeometry(0.064, 0.048, 0.44, 10),
    heelVamp:      new THREE.BoxGeometry(0.064, 0.036, 0.13),
    stiletto:      new THREE.CylinderGeometry(0.008, 0.006, 0.075, 6),
    ankleStrap:    new THREE.TorusGeometry(0.034, 0.006, 6, 12).rotateX(Math.PI / 2),
    maleShoe:      new THREE.BoxGeometry(0.086, 0.062, 0.19),
    dressSkirt:    new THREE.CylinderGeometry(0.135, 0.225, 0.44, 16),
    malePelvis:    new THREE.CylinderGeometry(0.165, 0.155, 0.15, 12),
    femWaist:      new THREE.CylinderGeometry(0.118, 0.132, 0.20, 14),
    femBust:       new THREE.CylinderGeometry(0.145, 0.118, 0.22, 14),
    femShoulders:  new THREE.CylinderGeometry(0.145, 0.152, 0.07, 14),
    beltRing:      new THREE.TorusGeometry(0.125, 0.012, 8, 20).rotateX(Math.PI / 2),
    necklace:      new THREE.TorusGeometry(0.064, 0.006, 6, 16),
    pendant:       new THREE.OctahedronGeometry(0.013, 0),
    maleTorso:     new THREE.CylinderGeometry(0.205, 0.162, 0.48, 14),
    shirtV:        new THREE.ConeGeometry(0.085, 0.20, 4).rotateZ(Math.PI),
    tie:           new THREE.BoxGeometry(0.036, 0.21, 0.012),
    lapel:         new THREE.BoxGeometry(0.055, 0.19, 0.012),
    pocketSquare:  new THREE.BoxGeometry(0.045, 0.018, 0.012),
    maleBelt:      new THREE.CylinderGeometry(0.166, 0.166, 0.036, 14),
    neck:          new THREE.CylinderGeometry(0.042, 0.048, 0.09, 10),
    head:          new THREE.SphereGeometry(0.098, 14, 12),
    eye:           new THREE.SphereGeometry(0.009, 6, 6),
    nose:          new THREE.ConeGeometry(0.010, 0.024, 6).rotateX(Math.PI / 2),
    lips:          new THREE.SphereGeometry(0.018, 8, 6).scale(1.5, 0.45, 0.4),
    hairCrown:     new THREE.SphereGeometry(0.104, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62),
    longWaves:     new THREE.CylinderGeometry(0.096, 0.118, 0.28, 12),
    hairSideLock:  new THREE.CylinderGeometry(0.026, 0.022, 0.22, 8),
    hairBun:       new THREE.SphereGeometry(0.056, 10, 8),
    ponytail:      new THREE.CylinderGeometry(0.032, 0.018, 0.26, 10),
    bobCut:        new THREE.CylinderGeometry(0.108, 0.114, 0.15, 14),
    shortHair:     new THREE.SphereGeometry(0.095, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.48),
    earring:       new THREE.SphereGeometry(0.012, 8, 6),
    femArm:        new THREE.CylinderGeometry(0.032, 0.026, 0.27, 8),
    femForearm:    new THREE.CylinderGeometry(0.025, 0.020, 0.25, 8),
    maleArm:       new THREE.CylinderGeometry(0.048, 0.040, 0.27, 8),
    maleForearm:   new THREE.CylinderGeometry(0.038, 0.030, 0.25, 8),
    hand:          new THREE.SphereGeometry(0.028, 8, 6),
    bracelet:      new THREE.TorusGeometry(0.026, 0.005, 6, 12).rotateX(Math.PI / 2),
    clutch:        new THREE.BoxGeometry(0.105, 0.055, 0.028),
    phone:         new THREE.BoxGeometry(0.046, 0.088, 0.008),
    phoneScreen:   new THREE.PlaneGeometry(0.038, 0.074),
    glassBase:     new THREE.CylinderGeometry(0.028, 0.028, 0.006, 10),
    glassStem:     new THREE.CylinderGeometry(0.004, 0.004, 0.08, 6),
    martiniBowl:   new THREE.ConeGeometry(0.042, 0.056, 12, 1, true).rotateX(Math.PI),
    martiniLiquid: new THREE.ConeGeometry(0.034, 0.038, 10).rotateX(Math.PI),
    rocksGlass:    new THREE.CylinderGeometry(0.034, 0.030, 0.082, 12),
    rocksLiquid:   new THREE.CylinderGeometry(0.029, 0.027, 0.046, 10),
  };

  // 7 Distinct Stylish Patrons on staggered perimeter patrol loops.
  // Every waypoint is outside the 12ft snooker clearance envelope and clear of furniture.
  // North lane z = -3.58 (between barstools), south lane z = +3.55, side lanes x = +/-5.40.
  const patronConfigs = [
    {
      name: 'Elena',
      isFemale: true,
      skinColor: 0xe2b494,
      hairColor: 0x221612,
      hairStyle: 'waves',
      outfitColor: 0xa6192e,
      accentColor: 0xff6b81,
      shoeColor: 0x161214,
      drinkColor: 0xff6b8b,
      offShoulder: true,
      scale: 0.99,
      speed: 0.56,
      phase: 0.0,
      waypoints: [
        { x: -5.40, z: -3.58, pause: 3.2, lookAtTable: true },
        { x: -3.40, z: -3.58, pause: 3.4, lookAtTable: true },
        { x: -1.80, z: -3.58, pause: 4.2, lookAtTable: false },
        { x:  0.60, z: -3.58, pause: 3.0, lookAtTable: false },
        { x:  3.40, z: -3.58, pause: 2.6, lookAtTable: true },
        { x:  5.40, z: -3.58, pause: 3.0, lookAtTable: true },
        { x:  5.40, z: -1.60, pause: 2.8, lookAtTable: true },
        { x:  5.40, z:  1.60, pause: 3.4, lookAtTable: true },
        { x:  4.40, z:  3.55, pause: 3.0, lookAtTable: true },
        { x:  0.00, z:  3.55, pause: 3.2, lookAtTable: true },
        { x: -4.40, z:  3.55, pause: 2.8, lookAtTable: true },
        { x: -5.40, z:  1.60, pause: 3.0, lookAtTable: true },
        { x: -5.40, z: -1.60, pause: 2.8, lookAtTable: true },
      ],
    },
    {
      name: 'Chloe',
      isFemale: true,
      skinColor: 0xebc2a4,
      hairColor: 0xc99c58,
      hairStyle: 'ponytail',
      outfitColor: 0x0f5f4c,
      accentColor: 0x4ade80,
      shoeColor: 0xc8a46e,
      drinkColor: 0xfde047,
      offShoulder: false,
      scale: 1.01,
      speed: 0.62,
      phase: 1.4,
      waypoints: [
        { x:  1.80, z: -3.58, pause: 3.8, lookAtTable: false },
        { x: -0.60, z: -3.58, pause: 4.5, lookAtTable: false },
        { x: -3.40, z: -3.58, pause: 2.4, lookAtTable: true },
        { x: -5.40, z: -3.58, pause: 3.4, lookAtTable: true },
        { x: -5.40, z: -1.60, pause: 3.2, lookAtTable: true },
        { x: -5.40, z:  1.60, pause: 4.0, lookAtTable: true },
        { x: -4.40, z:  3.55, pause: 3.0, lookAtTable: true },
        { x: -2.60, z:  3.55, pause: 3.2, lookAtTable: false },
        { x:  0.00, z:  3.55, pause: 3.0, lookAtTable: true },
        { x:  2.60, z:  3.55, pause: 3.2, lookAtTable: false },
        { x:  4.40, z:  3.55, pause: 2.6, lookAtTable: true },
        { x:  5.40, z:  1.60, pause: 2.8, lookAtTable: true },
        { x:  5.40, z: -1.60, pause: 3.0, lookAtTable: true },
      ],
    },
    {
      name: 'Sophia',
      isFemale: true,
      skinColor: 0xd9a482,
      hairColor: 0x5c2c1d,
      hairStyle: 'bob',
      outfitColor: 0x16171d,
      accentColor: 0xd4af37,
      shoeColor: 0x6b1420,
      drinkColor: 0xfb7185,
      offShoulder: true,
      scale: 0.97,
      speed: 0.54,
      phase: 2.9,
      waypoints: [
        { x:  4.40, z:  3.55, pause: 3.6, lookAtTable: true },
        { x:  2.60, z:  3.55, pause: 4.1, lookAtTable: true },
        { x:  0.00, z:  3.55, pause: 3.5, lookAtTable: false },
        { x: -2.60, z:  3.55, pause: 3.2, lookAtTable: true },
        { x: -5.40, z:  3.55, pause: 2.8, lookAtTable: true },
        { x: -5.40, z:  1.60, pause: 3.4, lookAtTable: true },
        { x: -5.40, z: -1.60, pause: 3.0, lookAtTable: true },
        { x: -5.40, z: -3.58, pause: 2.8, lookAtTable: true },
        { x: -1.80, z: -3.58, pause: 4.4, lookAtTable: false },
        { x:  1.80, z: -3.58, pause: 2.6, lookAtTable: false },
        { x:  5.40, z: -3.58, pause: 3.0, lookAtTable: true },
        { x:  5.40, z: -1.60, pause: 3.0, lookAtTable: true },
        { x:  5.40, z:  1.60, pause: 3.2, lookAtTable: true },
      ],
    },
    {
      name: 'Maya',
      isFemale: true,
      skinColor: 0xb98262,
      hairColor: 0x141214,
      hairStyle: 'ponytail',
      outfitColor: 0x5c234d,
      accentColor: 0xe879f9,
      shoeColor: 0x141216,
      drinkColor: 0xf59e0b,
      offShoulder: true,
      scale: 1.00,
      speed: 0.59,
      phase: 4.1,
      waypoints: [
        { x: -5.40, z:  3.55, pause: 3.8, lookAtTable: true },
        { x: -5.40, z:  1.60, pause: 3.4, lookAtTable: true },
        { x: -5.40, z: -1.60, pause: 4.2, lookAtTable: true },
        { x: -5.40, z: -3.58, pause: 3.5, lookAtTable: true },
        { x: -0.60, z: -3.58, pause: 3.2, lookAtTable: false },
        { x:  3.40, z: -3.58, pause: 2.9, lookAtTable: true },
        { x:  5.40, z: -3.58, pause: 3.7, lookAtTable: true },
        { x:  5.40, z: -1.60, pause: 3.3, lookAtTable: true },
        { x:  5.40, z:  1.60, pause: 3.4, lookAtTable: true },
        { x:  4.40, z:  3.55, pause: 3.0, lookAtTable: false },
        { x:  2.60, z:  3.55, pause: 3.0, lookAtTable: true },
      ],
    },
    {
      name: 'Julian',
      isFemale: false,
      skinColor: 0xdda886,
      hairColor: 0x2a1d16,
      hairStyle: 'short',
      outfitColor: 0x262930,
      secondaryColor: 0x181a1f,
      shirtColor: 0xf4f0e8,
      tieColor: 0x5d2330,
      shoeColor: 0x281a12,
      drinkColor: 0xd97706,
      scale: 1.02,
      speed: 0.52,
      phase: 0.8,
      waypoints: [
        { x: -1.80, z: -3.58, pause: 4.6, lookAtTable: false },
        { x:  1.80, z: -3.58, pause: 3.2, lookAtTable: true },
        { x:  5.40, z: -3.58, pause: 4.0, lookAtTable: true },
        { x:  5.40, z: -1.60, pause: 3.5, lookAtTable: true },
        { x:  5.40, z:  1.60, pause: 4.2, lookAtTable: true },
        { x:  4.40, z:  3.55, pause: 3.1, lookAtTable: true },
        { x:  0.00, z:  3.55, pause: 3.6, lookAtTable: true },
        { x: -4.40, z:  3.55, pause: 3.4, lookAtTable: true },
        { x: -5.40, z: -1.60, pause: 3.6, lookAtTable: true },
      ],
    },
    {
      name: 'Marcus',
      isFemale: false,
      skinColor: 0xc28a68,
      hairColor: 0x171413,
      hairStyle: 'short',
      outfitColor: 0x1d2d44,
      secondaryColor: 0x7c6a56,
      shirtColor: 0x2b3e58,
      tieColor: 0x8a5a30,
      shoeColor: 0x3a2216,
      drinkColor: 0xeab308,
      scale: 1.03,
      speed: 0.55,
      phase: 3.5,
      waypoints: [
        { x:  2.60, z:  3.55, pause: 3.9, lookAtTable: true },
        { x:  0.00, z:  3.55, pause: 3.4, lookAtTable: true },
        { x: -4.40, z:  3.55, pause: 4.0, lookAtTable: true },
        { x: -5.40, z:  1.60, pause: 3.1, lookAtTable: true },
        { x: -5.40, z: -1.60, pause: 3.8, lookAtTable: true },
        { x: -5.40, z: -3.58, pause: 4.8, lookAtTable: false },
        { x:  0.60, z: -3.58, pause: 3.2, lookAtTable: false },
        { x:  3.40, z: -3.58, pause: 3.6, lookAtTable: true },
      ],
    },
    {
      // Dedicated AI Opponent NPC: sharp tailored suit, red pocket square, smartphone
      name: 'Victor',
      isFemale: false,
      isOpponent: true,
      skinColor: 0xd9a785,
      hairColor: 0x161210,
      hairStyle: 'short',
      outfitColor: 0x15171e,
      secondaryColor: 0x101116,
      shirtColor: 0xf7f3ec,
      tieColor: 0xa01f32,
      shoeColor: 0x0d0c0f,
      drinkColor: 0xc2410c,
      scale: 1.04,
      speed: 0.66,
      phase: 2.1,
      waypoints: [
        { x: -5.40, z: -1.60, pause: 5.2, lookAtTable: true },
        { x: -5.40, z:  1.60, pause: 4.0, lookAtTable: true },
        { x: -4.40, z:  3.55, pause: 4.4, lookAtTable: true },
        { x: -2.60, z:  3.55, pause: 3.5, lookAtTable: true },
        { x: -5.40, z:  1.60, pause: 3.2, lookAtTable: true },
      ],
    },
  ];

  const patrons = patronConfigs.map((cfg, idx) => {
    const rig = buildPatronMesh(cfg, sharedGeo, patronShadowMat);
    const startWp = cfg.waypoints[0];
    const nextWp = cfg.waypoints[1 % cfg.waypoints.length];
    const safeStart = clampSafePosition(startWp.x, startWp.z);
    rig.root.position.set(safeStart.x, FLOOR_Y, safeStart.z);
    const initAngle = Math.atan2(nextWp.x - safeStart.x, nextWp.z - safeStart.z);
    rig.root.rotation.y = initAngle;
    group.add(rig.root);

    // Clamp all waypoints to the safe perimeter zone on creation
    for (const wp of cfg.waypoints) {
      const safe = clampSafePosition(wp.x, wp.z);
      wp.x = safe.x;
      wp.z = safe.z;
    }

    return {
      name: cfg.name,
      cfg,
      rig,
      root: rig.root,
      x: safeStart.x,
      z: safeStart.z,
      facing: initAngle,
      wpIndex: 1,
      state: idx % 2 === 0 ? 'walk' : 'pause',
      pauseTimer: idx % 2 === 0 ? 0 : 1.2 + idx * 0.45,
      walkCycle: cfg.phase,
      sipPhase: cfg.phase * 0.7,
      idleBlend: idx % 2 === 0 ? 0 : 1,
      mood: 'idle',
      lookTarget: null,
      moodTimer: 0,
      isFemale: !!cfg.isFemale,
      isOpponent: !!cfg.isOpponent,
      actionPhase: 0,
      actionTag: '',
      homeX: safeStart.x,
      homeZ: safeStart.z,
    };
  });

  const opponent = patrons.find(p => p.isOpponent) || patrons[patrons.length - 1];

  scene.add(group);

  // -------------------------------------------------------------------------
  // Dynamic State & Public API
  // -------------------------------------------------------------------------
  let elapsed = 0;
  let hypeLevel = 0;
  let spotlightDim = 0;
  let dancePulse = 0;
  let topViewBlend = 0;

  function setTableBounds(halfW, halfH) {
    if (!Number.isFinite(halfW) || !Number.isFinite(halfH) || halfW <= 0 || halfH <= 0) return;
    bounds = { halfW, halfH };
    exclX = halfW + CLEAR_X;
    exclZ = halfH + CLEAR_Z;
    const rugScaleX = (halfW + 0.28) / 2.075;
    const rugScaleZ = (halfH + 0.44) / 1.325;
    rugOuter.scale.set(rugScaleX, rugScaleZ, 1);
    rugBorder.scale.set(2.78 * rugScaleX, 1.78 * rugScaleZ, 1);
    for (const p of patrons) {
      for (const wp of p.cfg.waypoints) {
        const safe = clampSafePosition(wp.x, wp.z);
        wp.x = safe.x;
        wp.z = safe.z;
      }
      const safe = clampSafePosition(p.x, p.z);
      p.x = safe.x;
      p.z = safe.z;
      p.rig.root.position.set(p.x, FLOOR_Y, p.z);
    }
  }

  function setHypeLevel(level01) {
    hypeLevel = clamp(Number(level01) || 0, 0, 1);
  }

  function setSpotlightDim(dim01) {
    spotlightDim = clamp(Number(dim01) || 0, 0, 1);
  }

  function pulseClubLights(strength = 1) {
    dancePulse = Math.max(dancePulse, clamp(Number(strength) || 0, 0, 2.5));
  }

  function getPatronCount() {
    return patrons.length;
  }

  function getPatrons() {
    return patrons;
  }

  function getOpponent() {
    return opponent;
  }

  function getDancefloorCenter() {
    return dancefloorCenter;
  }

  function getBounds() {
    return { ...bounds, exclX, exclZ, roomHalfX: ROOM_HALF_X, roomHalfZ: ROOM_HALF_Z, floorY: FLOOR_Y };
  }

  function isSpecialMood(mood) {
    return mood === 'cheer' || mood === 'clap' || mood === 'groan' || mood === 'dance' ||
      mood === 'distract' || mood === 'beer' || mood === 'fire' || mood === 'tease';
  }

  function setPatronMood(patron, mood, duration = 2.5, lookTarget = null, actionTag = '') {
    if (!patron) return;
    patron.mood = mood || 'idle';
    patron.moodTimer = Math.max(0, Number(duration) || 0);
    patron.lookTarget = lookTarget || null;
    patron.actionTag = actionTag || '';
    patron.actionPhase = 0;
  }

  function setCrowdMood(mood, duration = 2.6, lookTarget = null, excludeOpponent = false) {
    for (const p of patrons) {
      const skip = excludeOpponent && p.isOpponent;
      const protectedMood = isSpecialMood(p.mood) && p.moodTimer > 0 &&
        (p.mood === 'dance' || p.mood === 'distract');
      if (skip || protectedMood) continue;
      setPatronMood(p, mood, duration * (0.85 + hash2(p.walkCycle, elapsed) * 0.3), lookTarget);
    }
  }

  function clearCrowdMood() {
    for (const p of patrons) {
      if (p.mood !== 'dance' && p.mood !== 'distract') {
        p.mood = 'idle';
        p.moodTimer = 0;
        p.lookTarget = null;
        p.actionTag = '';
      }
    }
  }

  // -------------------------------------------------------------------------
  // Animation Update Loop (Patrol, Expressive Moods, Candle/Club Light Pulse)
  // -------------------------------------------------------------------------
  function update(dt, cameraPos) {
    const safeDt = Math.min(Math.max(dt || 0, 0), 0.05);
    elapsed += safeDt;
    dancePulse = Math.max(0, dancePulse - safeDt * 0.55);
    const dimFactor = 1 - spotlightDim * 0.58;
    const energy = 1 + hypeLevel * 0.75 + dancePulse * 1.15;

    // Top-down camera softens the club beams so the table stays legible
    const topTarget = cameraPos && Number.isFinite(cameraPos.y) && cameraPos.y > 2.4 ? 1 : 0;
    topViewBlend += (topTarget - topViewBlend) * Math.min(1, safeDt * 5);

    // 1. Gentle bartender idle glass-polishing sway
    btArmL.rotation.z = 0.10 + Math.sin(elapsed * 2.2) * 0.08;
    btArmR.rotation.z = -0.10 + Math.cos(elapsed * 2.2) * 0.09;
    bartender.position.x = -0.4 + Math.sin(elapsed * 0.42) * 0.45;
    bartender.rotation.y = Math.sin(elapsed * 0.42) * 0.16;

    // 2. Soft candle flame flicker & warm pulsing club / dancefloor lights
    for (let i = 0; i < candleFlames.length; i++) {
      const cf = candleFlames[i];
      const f = Math.sin(elapsed * 7.5 + cf.phase) * 0.12 + Math.sin(elapsed * 13.1 + cf.phase * 2.3) * 0.07;
      cf.mesh.scale.set(1 - f * 0.4, 1 + f, 1 - f * 0.4);
      cf.mesh.position.y = cf.baseY + f * 0.004;
    }

    const clubBeat = Math.sin(elapsed * (3.1 + hypeLevel * 2.4 + dancePulse * 2.0));
    barLight.intensity = (4.15 + Math.sin(elapsed * 3.1) * 0.14) * dimFactor * (1 + hypeLevel * 0.16);
    southLoungeLight.intensity = (2.75 + Math.sin(elapsed * 2.4 + 1.3) * 0.12) * dimFactor;
    westLoungeLight.intensity = 2.0 * dimFactor;
    eastLoungeLight.intensity = 2.0 * dimFactor;
    danceLightWarm.intensity = (1.9 + 0.75 * (0.5 + 0.5 * clubBeat)) * energy * dimFactor;
    danceLightPink.intensity = (1.2 + 0.9 * (0.5 + 0.5 * Math.sin(elapsed * 4.2 + 2.1))) * energy * dimFactor;
    amberGlowMat.emissiveIntensity = (1.50 + Math.sin(elapsed * 1.9) * 0.08 + dancePulse * 0.35) * dimFactor;

    for (const dtile of danceTiles) {
      const wave = 0.5 + 0.5 * Math.sin(elapsed * (3.4 + hypeLevel * 3.0 + dancePulse * 3.2) + dtile.phase);
      dtile.mat.emissiveIntensity = (0.30 + wave * 0.85) * energy * dimFactor;
    }
    for (const beam of danceBeams) {
      const sway = Math.sin(elapsed * 1.15 + beam.phase) * 0.28;
      beam.mesh.rotation.z = sway;
      beam.mesh.rotation.x = Math.cos(elapsed * 0.95 + beam.phase) * 0.18;
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * 3.6 + beam.phase);
      beam.mat.opacity = (0.025 + pulse * 0.045) * (0.5 + dancePulse * 0.75 + hypeLevel * 0.45) *
        dimFactor * (1 - topViewBlend * 0.8);
    }

    // 3. Smooth Animated Walking, Lounge Idling & Expressive Crowd Moods
    for (let i = 0; i < patrons.length; i++) {
      const p = patrons[i];
      const { rig, cfg } = p;
      const special = isSpecialMood(p.mood) && p.moodTimer > 0;
      const mood = special ? p.mood : (p.mood === 'watch' && p.moodTimer > 0 ? 'watch' : 'idle');
      if (special || mood === 'watch') {
        p.moodTimer = Math.max(0, p.moodTimer - safeDt);
        p.actionPhase += safeDt;
        if (p.moodTimer <= 0) {
          p.mood = 'idle';
          p.lookTarget = null;
          p.actionTag = '';
        }
      }

      const targetWp = cfg.waypoints[p.wpIndex];
      let walking = false;

      if (!special) {
        if (p.state === 'walk') {
          const dx = targetWp.x - p.x;
          const dz = targetWp.z - p.z;
          const dist = Math.hypot(dx, dz);

          if (dist < 0.12) {
            p.state = 'pause';
            p.pauseTimer = targetWp.pause * (0.82 + 0.35 * hash2(i, elapsed * 0.1));
            p.sipPhase = 0;
          } else {
            walking = true;
            const desiredAngle = Math.atan2(dx, dz);
            p.facing = wrapAngle(p.facing + wrapAngle(desiredAngle - p.facing) * Math.min(1, safeDt * 4.5));

            const step = Math.min(dist, cfg.speed * safeDt);
            const nextPos = clampSafePosition(
              p.x + (dx / dist) * step,
              p.z + (dz / dist) * step
            );
            p.x = nextPos.x;
            p.z = nextPos.z;
            p.walkCycle += safeDt * (cfg.isFemale ? 5.6 : 5.0);
          }
          p.idleBlend = Math.max(0, p.idleBlend - safeDt * 3.2);
        } else {
          p.pauseTimer -= safeDt;
          p.sipPhase += safeDt;
          const lookAngle = targetWp.lookAtTable
            ? Math.atan2(-p.x, -p.z)
            : Math.atan2(0 - p.x, -4.6 - p.z);
          p.facing = wrapAngle(p.facing + wrapAngle(lookAngle - p.facing) * Math.min(1, safeDt * 2.4));
          p.idleBlend = Math.min(1, p.idleBlend + safeDt * 2.6);

          if (p.pauseTimer <= 0) {
            p.wpIndex = (p.wpIndex + 1) % cfg.waypoints.length;
            p.state = 'walk';
          }
        }
      } else {
        // Special event mood: events.js may drive p.x/p.z/p.facing (distraction walk, dance)
        p.idleBlend = Math.min(1, p.idleBlend + safeDt * 2.5);
      }

      const walkAmp = walking ? (1 - p.idleBlend) : 0;
      const w = p.walkCycle;
      const stride = Math.sin(w) * walkAmp;
      const strideOpp = Math.sin(w + Math.PI) * walkAmp;
      const t = p.actionPhase;
      const moodAmp = mood === 'idle' ? 0 : Math.min(1, p.moodTimer * 2.5);

      // Root transform
      rig.root.position.set(p.x, FLOOR_Y, p.z);
      rig.root.rotation.y = p.facing;

      // Natural vertical step bob + chic hip sway / contrapposto
      let bob = Math.abs(Math.sin(w)) * (cfg.isFemale ? 0.022 : 0.018) * walkAmp;
      let hipRoll = Math.sin(w) * (cfg.isFemale ? 0.068 : 0.026) * walkAmp;
      let hipYaw = Math.cos(w) * (cfg.isFemale ? 0.095 : 0.045) * walkAmp;
      let torsoRoll = -hipRoll * 0.72;
      let torsoYaw = -hipYaw * 0.65;
      let torsoPitch = Math.sin(elapsed * 1.6 + i) * 0.015 * p.idleBlend;
      let pelvisLift = 0;

      // Default arm pose (relaxed with cocktail glass)
      let lShoulderX = strideOpp * 0.34;
      let lShoulderZ = cfg.isFemale ? -0.10 : -0.06;
      let lElbowX = -0.14 - Math.max(0, -strideOpp) * 0.18;
      let rShoulderX = -0.46 + stride * 0.06;
      let rShoulderZ = cfg.isFemale ? 0.12 : 0.08;
      let rElbowX = -0.92;
      let lLegHipX = stride * (cfg.isFemale ? 0.36 : 0.40);
      let rLegHipX = strideOpp * (cfg.isFemale ? 0.36 : 0.40);
      let lKneeX = Math.max(0, -Math.cos(w)) * 0.42 * walkAmp;
      let rKneeX = Math.max(0, Math.cos(w)) * 0.42 * walkAmp;
      let headYaw = Math.sin(elapsed * 0.65 + i * 1.9) * (0.28 * p.idleBlend + 0.08 * walkAmp);
      let headPitch = Math.sin(elapsed * 0.9 + i) * 0.045 * p.idleBlend;
      let headRoll = 0;

      // Idle contrapposto: weight on one leg, subtle shoulder counter-tilt
      if (p.idleBlend > 0.05 && mood === 'idle') {
        const shift = Math.sin(elapsed * 0.55 + i * 1.7);
        hipRoll += shift * (cfg.isFemale ? 0.045 : 0.022) * p.idleBlend;
        torsoRoll -= shift * 0.032 * p.idleBlend;
        lLegHipX += Math.max(0, shift) * 0.06 * p.idleBlend;
        rKneeX += Math.max(0, shift) * 0.07 * p.idleBlend;
        torsoPitch += Math.sin(elapsed * 1.3 + i) * 0.012;
      }

      // Sipping cocktail while paused
      const sipPulse = p.idleBlend * Math.pow(Math.max(0, Math.sin(p.sipPhase * 1.15 - 0.5)), 4) *
        (mood === 'idle' ? 1 : 0.15);
      rShoulderX -= sipPulse * 0.46;
      rShoulderZ -= sipPulse * 0.14;
      rElbowX -= sipPulse * 0.58;
      headPitch -= sipPulse * 0.10;

      // --- Expressive Crowd Reaction Overrides ---
      if (mood === 'watch') {
        torsoPitch += 0.05 * moodAmp;
        headPitch += 0.04 * moodAmp;
        lShoulderX = -0.06;
        rShoulderX = -0.14;
        lElbowX = -0.32;
        rElbowX = -0.52;
      } else if (mood === 'cheer' || mood === 'fire') {
        const bounce = Math.abs(Math.sin(t * 8.5)) * (mood === 'fire' ? 0.085 : 0.060);
        pelvisLift = bounce * moodAmp;
        hipRoll = Math.sin(t * 8.5) * 0.09 * moodAmp;
        torsoPitch = -0.10 * moodAmp;
        headPitch = -0.14 * moodAmp;
        lShoulderX = -2.35 + Math.sin(t * 8.5) * 0.24;
        rShoulderX = -2.45 - Math.sin(t * 8.5) * 0.24;
        lShoulderZ = -0.38;
        rShoulderZ = 0.38;
        lElbowX = -0.45 - Math.max(0, Math.sin(t * 8.5)) * 0.4;
        rElbowX = -0.45 - Math.max(0, -Math.sin(t * 8.5)) * 0.4;
        headYaw = Math.sin(t * 3.4 + i) * 0.24;
      } else if (mood === 'clap') {
        const clap = Math.sin(t * 13);
        torsoPitch = 0.09 * moodAmp;
        headPitch = 0.06 * moodAmp;
        lShoulderX = -1.05;
        rShoulderX = -1.05;
        lShoulderZ = 0.34 + clap * 0.14;
        rShoulderZ = -0.34 - clap * 0.14;
        lElbowX = -1.15;
        rElbowX = -1.15;
        pelvisLift = Math.abs(Math.sin(t * 6.5)) * 0.022 * moodAmp;
      } else if (mood === 'groan') {
        const shake = Math.sin(t * 10.5) * 0.34 * moodAmp;
        torsoPitch = 0.18 * moodAmp;
        torsoRoll = 0.04 * Math.sin(t * 3.1);
        headYaw = shake;
        headPitch = 0.22 * moodAmp;
        lShoulderX = 0.22 * moodAmp;
        rShoulderX = 0.22 * moodAmp;
        lShoulderZ = -0.24;
        rShoulderZ = 0.24;
        lElbowX = -0.12;
        rElbowX = -0.18;
        lLegHipX = -0.08 * moodAmp;
        rKneeX = 0.12 * moodAmp;
      } else if (mood === 'beer') {
        const sway = Math.sin(t * 3.4);
        hipRoll = sway * 0.06 * moodAmp;
        torsoRoll = -sway * 0.05 * moodAmp;
        headPitch = -0.08 * moodAmp;
        rShoulderX = -2.20 + sway * 0.12;
        rShoulderZ = 0.30;
        rElbowX = -0.55;
        lShoulderX = -0.55 - sway * 0.10;
        lShoulderZ = -0.22;
        lElbowX = -1.05;
        pelvisLift = Math.abs(Math.sin(t * 5.2)) * 0.025 * moodAmp;
      } else if (mood === 'tease') {
        const wag = Math.sin(t * 7.0);
        hipYaw = 0.14 * moodAmp;
        torsoPitch = 0.08 * moodAmp;
        headRoll = 0.16 * moodAmp;
        headYaw = wag * 0.10 * moodAmp;
        lShoulderX = 0.06;
        lShoulderZ = -0.45;
        lElbowX = -1.25;
        rShoulderX = -1.32;
        rShoulderZ = 0.26;
        rElbowX = -1.05 + wag * 0.22;
      } else if (mood === 'dance') {
        // Lively lounge dance: stepping, hip groove, alternating overhead waves & bounce
        const beat = t * 7.2;
        const groove = Math.sin(beat);
        pelvisLift = Math.abs(Math.sin(beat)) * 0.075 * moodAmp;
        hipRoll = groove * 0.18 * moodAmp;
        hipYaw = Math.sin(beat * 0.5) * 0.28 * moodAmp;
        torsoRoll = -groove * 0.14 * moodAmp;
        torsoYaw = Math.cos(beat * 0.5) * 0.16 * moodAmp;
        torsoPitch = -0.06 * moodAmp;
        lLegHipX = Math.max(0, groove) * 0.55 * moodAmp;
        rLegHipX = Math.max(0, -groove) * 0.55 * moodAmp;
        lKneeX = Math.max(0, groove) * 0.65 * moodAmp;
        rKneeX = Math.max(0, -groove) * 0.65 * moodAmp;
        lShoulderX = -1.85 - groove * 0.65;
        rShoulderX = -1.85 + groove * 0.65;
        lShoulderZ = -0.45 - Math.cos(beat * 0.5) * 0.22;
        rShoulderZ = 0.45 + Math.cos(beat * 0.5) * 0.22;
        lElbowX = -0.55 - Math.max(0, groove) * 0.65;
        rElbowX = -0.55 - Math.max(0, -groove) * 0.65;
        headRoll = groove * 0.10 * moodAmp;
        headPitch = -0.08 * moodAmp;
        headYaw = Math.sin(beat * 0.5) * 0.28;
        rig.root.rotation.y = p.facing + Math.sin(beat * 0.25) * 0.32 * moodAmp;
      } else if (mood === 'distract') {
        // Opponent cheeky distraction: wave / stretch / phone-check cycle
        const act = p.actionTag || 'wave';
        const swing = Math.sin(t * 5.6);
        torsoPitch = (act === 'phone' ? 0.14 : -0.04) * moodAmp;
        hipRoll = swing * 0.04 * moodAmp;
        if (act === 'wave') {
          lShoulderX = -0.20;
          lElbowX = -0.35;
          rShoulderX = -2.35;
          rShoulderZ = 0.42;
          rElbowX = -0.65 + swing * 0.30;
        } else if (act === 'stretch') {
          lShoulderX = -2.75 + swing * 0.08;
          rShoulderX = -2.75 - swing * 0.08;
          lShoulderZ = -0.30;
          rShoulderZ = 0.30;
          lElbowX = -0.22;
          rElbowX = -0.22;
          torsoPitch = -0.12 * moodAmp;
        } else {
          // Checking phone with a sly glance back at the player
          lShoulderX = -1.22;
          lShoulderZ = -0.18;
          lElbowX = -1.45;
          rShoulderX = -0.28;
          rElbowX = -0.60;
          headPitch = 0.24 * moodAmp;
          headYaw = 0.35 * moodAmp;
        }
        headRoll = 0.09 * Math.sin(t * 2.2) * moodAmp;
      }

      // Apply lookTarget (head + subtle upper-body turn toward cue ball / player)
      if (p.lookTarget) {
        const lx = p.lookTarget.x - p.x;
        const lz = p.lookTarget.z - p.z;
        const targetYaw = Math.atan2(lx, lz);
        const rel = wrapAngle(targetYaw - p.facing);
        const limited = clamp(rel, -1.15, 1.15);
        const blend = Math.min(1, safeDt * 5.5);
        headYaw += (limited - headYaw) * blend;
        torsoYaw += (limited * 0.28 - torsoYaw) * blend;
        const dist = Math.hypot(lx, lz);
        const ly = (p.lookTarget.y ?? 0.8) - 0.8;
        headPitch += clamp(-Math.atan2(ly, Math.max(0.8, dist)), -0.28, 0.28) * blend;
      }

      rig.pelvis.position.y = rig.hipY + bob + pelvisLift;
      rig.pelvis.rotation.z = hipRoll;
      rig.pelvis.rotation.y = hipYaw;

      rig.torso.rotation.z = torsoRoll;
      rig.torso.rotation.y = torsoYaw;
      rig.torso.rotation.x = torsoPitch;

      if (rig.skirtMesh) {
        rig.skirtMesh.rotation.z = Math.sin(w - 0.35) * 0.06 * walkAmp + hipRoll * 0.35;
        rig.skirtMesh.rotation.x = Math.cos(w * 2) * 0.025 * walkAmp;
      }

      rig.leftLeg.hipPivot.rotation.x = lLegHipX;
      rig.rightLeg.hipPivot.rotation.x = rLegHipX;
      rig.leftLeg.kneePivot.rotation.x = lKneeX;
      rig.rightLeg.kneePivot.rotation.x = rKneeX;

      rig.leftShoulder.rotation.x = lShoulderX;
      rig.leftShoulder.rotation.z = lShoulderZ;
      rig.leftElbow.rotation.x = lElbowX;
      rig.rightShoulder.rotation.x = rShoulderX;
      rig.rightShoulder.rotation.z = rShoulderZ;
      rig.rightElbow.rotation.x = rElbowX;

      rig.headPivot.rotation.y = headYaw;
      rig.headPivot.rotation.x = headPitch;
      rig.headPivot.rotation.z = headRoll;

      if (rig.phone) {
        rig.phone.visible = mood === 'distract' && p.actionTag === 'phone';
      }
      rig.glassGroup.visible = !(mood === 'distract' || (mood === 'dance' && cfg.isFemale === false));
    }
  }

  return {
    group,
    update,
    getPatronCount,
    setTableBounds,
    getPatrons,
    setHypeLevel,
    setSpotlightDim,
    getBounds,
    getOpponent,
    getDancefloorCenter,
    pulseClubLights,
    setPatronMood,
    setCrowdMood,
    clearCrowdMood,
    clampSafePosition,
  };
}
