// Warm Upscale Billiard Bar & Lounge Environment + Animated Stylish Bar Patrons
// Zero external URLs, 100% procedural CanvasTextures & optimized Three.js geometry for 60fps WebGL.

import * as THREE from 'three';

const FLOOR_Y = -0.80;
const WALL_H = 3.55;
const ROOM_HALF_X = 5.2;
const ROOM_HALF_Z = 4.2;

function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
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

      // Subtle horizontal oak/walnut wood grain streaks
      for (let gy = 2; gy < plankH - 2; gy += 3) {
        const gVar = (hash2(seed + gy * 0.3, row) - 0.5) * 0.24;
        cCtx.fillStyle = gVar > 0
          ? `rgba(148, 96, 56, ${Math.abs(gVar).toFixed(3)})`
          : `rgba(18, 10, 6, ${Math.abs(gVar).toFixed(3)})`;
        cCtx.fillRect(x0, y0 + gy, segW, 1.6);
      }

      // Plank bevel seam
      cCtx.strokeStyle = 'rgba(12, 7, 4, 0.78)';
      cCtx.lineWidth = 2;
      cCtx.strokeRect(x0 + 0.5, y0 + 0.5, segW - 1, plankH - 1);

      // Satin hardwood roughness variation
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
  map.repeat.set(6.5, 5.2);
  map.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(6.5, 5.2);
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

  // Deep warm charcoal-mortar background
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

      // Rich warm vintage tavern brick palette (terracotta, deep sienna, weathered claret)
      const cr = Math.round(78 + h1 * 48 + h2 * 14);
      const cg = Math.round(36 + h1 * 22);
      const cb = Math.round(28 + h1 * 16);

      cCtx.fillStyle = `rgb(${cr},${cg},${cb})`;
      cCtx.fillRect(bx, by, w, h);

      // Subtle weathered brick texture speckles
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
  map.repeat.set(5.5, 1.8);
  map.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(bCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(5.5, 1.8);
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

  // Dark smoked acrylic backing
  ctx.fillStyle = '#0c0807';
  ctx.fillRect(0, 0, w, h);

  // Outer warm neon border tube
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

  // Main neon script/headline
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

  // Warm aged parchment background
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#1e2722');
  bg.addColorStop(1, '#121714');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Inner cream art-deco border
  ctx.strokeStyle = '#d9b574';
  ctx.lineWidth = 4;
  ctx.strokeRect(14, 14, w - 28, h - 28);
  ctx.strokeStyle = 'rgba(217, 181, 116, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(22, 22, w - 44, h - 44);

  // Stylized crossed cues silhouette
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

  // Center billiard ball emblem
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

  // Typography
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
// Stylized Articulated Bar Patrons (4 Chic Women + 2 Casual Stylish Men)
// ---------------------------------------------------------------------------
function buildPatronMesh(spec, sharedGeo, shadowMat) {
  const root = new THREE.Group();
  root.name = `BarPatron_${spec.name}`;

  const skinMat = new THREE.MeshStandardMaterial({
    color: spec.skinColor,
    roughness: 0.62,
    metalness: 0.02,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: spec.hairColor,
    roughness: 0.52,
    metalness: 0.08,
  });
  const outfitMat = new THREE.MeshPhysicalMaterial({
    color: spec.outfitColor,
    roughness: spec.isFemale ? 0.36 : 0.68,
    metalness: 0.04,
    sheen: spec.isFemale ? 0.45 : 0.15,
    sheenRoughness: 0.6,
    sheenColor: new THREE.Color(spec.accentColor || 0xffffff),
  });
  const secondaryMat = new THREE.MeshStandardMaterial({
    color: spec.secondaryColor || 0x1a1a1e,
    roughness: 0.68,
    metalness: 0.04,
  });
  const shoeMat = new THREE.MeshPhysicalMaterial({
    color: spec.shoeColor || 0x151315,
    roughness: 0.25,
    clearcoat: 0.65,
  });
  const goldAccentMat = new THREE.MeshStandardMaterial({
    color: 0xd9b566,
    roughness: 0.26,
    metalness: 0.88,
  });

  // Grounded contact shadow disc on floor
  const shadow = new THREE.Mesh(sharedGeo.shadowDisc, shadowMat);
  shadow.position.y = 0.004;
  root.add(shadow);

  // Pelvis / hip root (controls vertical walk bob & graceful hip sway)
  const hipY = spec.isFemale ? 0.90 : 0.95;
  const pelvis = new THREE.Group();
  pelvis.position.y = hipY;
  root.add(pelvis);

  // --- Articulated Legs (Left & Right) ---
  function makeLeg(sideSign) {
    const hipPivot = new THREE.Group();
    const hipOffset = spec.isFemale ? 0.085 : 0.105;
    hipPivot.position.set(sideSign * hipOffset, 0, 0);

    const upperLen = spec.isFemale ? 0.41 : 0.44;
    const lowerLen = spec.isFemale ? 0.41 : 0.44;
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

    // Stylish heels for women / loafers for men
    const foot = new THREE.Group();
    foot.position.y = -lowerLen;
    if (spec.isFemale) {
      const vamp = new THREE.Mesh(sharedGeo.heelVamp, shoeMat);
      vamp.position.set(0, -0.04, 0.032);
      const stiletto = new THREE.Mesh(sharedGeo.stiletto, shoeMat);
      stiletto.position.set(0, -0.042, -0.028);
      foot.add(vamp, stiletto);
    } else {
      const loafer = new THREE.Mesh(sharedGeo.maleShoe, shoeMat);
      loafer.position.set(0, -0.038, 0.038);
      foot.add(loafer);
    }
    kneePivot.add(foot);

    return { hipPivot, kneePivot };
  }

  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);
  pelvis.add(leftLeg.hipPivot, rightLeg.hipPivot);

  // --- Skirt / Hip Silhouette ---
  let skirtMesh = null;
  if (spec.isFemale) {
    skirtMesh = new THREE.Mesh(sharedGeo.dressSkirt, outfitMat);
    skirtMesh.position.y = -0.14;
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
    // Sculpted hourglass cocktail bodice
    const waist = new THREE.Mesh(sharedGeo.femWaist, outfitMat);
    waist.position.y = 0.10;
    const bust = new THREE.Mesh(sharedGeo.femBust, outfitMat);
    bust.position.y = 0.28;
    const belt = new THREE.Mesh(sharedGeo.beltRing, goldAccentMat);
    belt.position.y = 0.07;
    const shoulders = new THREE.Mesh(sharedGeo.femShoulders, spec.offShoulder ? skinMat : outfitMat);
    shoulders.position.y = 0.39;
    torso.add(waist, bust, belt, shoulders);

    // Subtle delicate necklace
    const necklace = new THREE.Mesh(sharedGeo.necklace, goldAccentMat);
    necklace.position.set(0, 0.435, 0.012);
    necklace.rotation.x = Math.PI * 0.42;
    torso.add(necklace);
  } else {
    // Tailored blazer / shirt torso + shirt collar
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
  }

  // --- Neck & Head Pivot ---
  const headPivot = new THREE.Group();
  headPivot.position.y = spec.isFemale ? 0.44 : 0.49;
  torso.add(headPivot);

  const neck = new THREE.Mesh(sharedGeo.neck, skinMat);
  neck.position.y = 0.038;
  headPivot.add(neck);

  const head = new THREE.Mesh(sharedGeo.head, skinMat);
  head.position.y = 0.155;
  head.scale.set(0.92, 1.08, 0.96);
  headPivot.add(head);

  // Styled Hair
  const hairCrown = new THREE.Mesh(sharedGeo.hairCrown, hairMat);
  hairCrown.position.set(0, 0.185, -0.012);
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
    // Neat tailored short men's hair
    const topHair = new THREE.Mesh(sharedGeo.shortHair, hairMat);
    topHair.position.set(0, 0.222, 0.012);
    headPivot.add(topHair);
  }

  // Subtle gold/pearl earrings for female patrons
  if (spec.isFemale) {
    const earL = new THREE.Mesh(sharedGeo.earring, goldAccentMat);
    earL.position.set(-0.098, 0.135, 0.004);
    const earR = new THREE.Mesh(sharedGeo.earring, goldAccentMat);
    earR.position.set(0.098, 0.135, 0.004);
    headPivot.add(earL, earR);
  }

  // --- Articulated Arms ---
  const shoulderY = spec.isFemale ? 0.39 : 0.43;
  const shoulderX = spec.isFemale ? 0.165 : 0.215;
  const sleeveMat = spec.isFemale ? skinMat : outfitMat;

  // Left arm (swings naturally opposite right leg)
  const leftShoulder = new THREE.Group();
  leftShoulder.position.set(-shoulderX, shoulderY, 0);
  torso.add(leftShoulder);

  const lUpper = new THREE.Mesh(spec.isFemale ? sharedGeo.femArm : sharedGeo.maleArm, sleeveMat);
  lUpper.position.y = -0.135;
  leftShoulder.add(lUpper);

  const leftElbow = new THREE.Group();
  leftElbow.position.y = -0.265;
  leftShoulder.add(leftElbow);

  const lFore = new THREE.Mesh(spec.isFemale ? sharedGeo.femForearm : sharedGeo.maleForearm, skinMat);
  lFore.position.y = -0.125;
  const lHand = new THREE.Mesh(sharedGeo.hand, skinMat);
  lHand.position.y = -0.25;
  leftElbow.add(lFore, lHand);

  // Right arm (holds cocktail / whiskey glass, lifts gracefully to sip when paused)
  const rightShoulder = new THREE.Group();
  rightShoulder.position.set(shoulderX, shoulderY, 0);
  torso.add(rightShoulder);

  const rUpper = new THREE.Mesh(spec.isFemale ? sharedGeo.femArm : sharedGeo.maleArm, sleeveMat);
  rUpper.position.y = -0.135;
  rightShoulder.add(rUpper);

  const rightElbow = new THREE.Group();
  rightElbow.position.y = -0.265;
  rightShoulder.add(rightElbow);

  const rFore = new THREE.Mesh(spec.isFemale ? sharedGeo.femForearm : sharedGeo.maleForearm, skinMat);
  rFore.position.y = -0.125;
  const rHand = new THREE.Mesh(sharedGeo.hand, skinMat);
  rHand.position.y = -0.25;
  rightElbow.add(rFore, rHand);

  // Cocktail glass in right hand
  const glassGroup = new THREE.Group();
  glassGroup.position.set(0, -0.265, 0.032);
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
    // Stemmed cocktail / martini glass
    const base = new THREE.Mesh(sharedGeo.glassBase, glassMat);
    const stem = new THREE.Mesh(sharedGeo.glassStem, glassMat);
    stem.position.y = 0.045;
    const bowl = new THREE.Mesh(sharedGeo.martiniBowl, glassMat);
    bowl.position.y = 0.11;
    const liquid = new THREE.Mesh(sharedGeo.martiniLiquid, drinkMat);
    liquid.position.y = 0.108;
    glassGroup.add(base, stem, bowl, liquid);
  } else {
    // Heavy whiskey rocks glass
    const tumbler = new THREE.Mesh(sharedGeo.rocksGlass, glassMat);
    tumbler.position.y = 0.045;
    const liquid = new THREE.Mesh(sharedGeo.rocksLiquid, drinkMat);
    liquid.position.y = 0.032;
    glassGroup.add(tumbler, liquid);
  }
  rightElbow.add(glassGroup);

  root.scale.setScalar(spec.scale || 1.0);

  return {
    root,
    pelvis,
    torso,
    headPivot,
    skirtMesh,
    leftLeg,
    rightLeg,
    leftShoulder,
    leftElbow,
    rightShoulder,
    rightElbow,
    hipY,
    isFemale: spec.isFemale,
  };
}

// Clamp any coordinate strictly outside the billiard table clearance box (|x| < 1.92 && |z| < 1.42)
// and outside minimum radial distance 2.20m so patrons NEVER clip the table or camera.
function enforceTableClearance(x, z) {
  const exclX = 1.92;
  const exclZ = 1.42;
  if (Math.abs(x) < exclX && Math.abs(z) < exclZ) {
    const dx = exclX - Math.abs(x);
    const dz = exclZ - Math.abs(z);
    if (dx < dz) {
      x = (x >= 0 ? 1 : -1) * exclX;
    } else {
      z = (z >= 0 ? 1 : -1) * exclZ;
    }
  }
  const r = Math.hypot(x, z);
  if (r < 2.20 && r > 1e-4) {
    const s = 2.20 / r;
    x *= s;
    z *= s;
  }
  return { x, z };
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
    color: 0x4c1d1b, // Rich cognac-burgundy tufted club leather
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

  const candleFlameMat = new THREE.MeshBasicMaterial({
    color: 0xffcf70,
  });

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
    new THREE.PlaneGeometry(3.85, 2.55),
    new THREE.MeshStandardMaterial({ color: 0x16241d, roughness: 0.96, metalness: 0.0 })
  );
  rugOuter.rotation.x = -Math.PI / 2;
  rugOuter.position.y = FLOOR_Y + 0.002;
  rugOuter.receiveShadow = true;
  group.add(rugOuter);

  const rugBorder = new THREE.Mesh(
    new THREE.RingGeometry(1.0, 1.04, 4),
    new THREE.MeshStandardMaterial({ color: 0x8c6d3f, roughness: 0.88 })
  );
  rugBorder.rotation.x = -Math.PI / 2;
  rugBorder.rotation.z = Math.PI / 4;
  rugBorder.scale.set(2.58, 1.68, 1);
  rugBorder.position.y = FLOOR_Y + 0.003;
  group.add(rugBorder);

  // 3. Four Inward-Facing Walls (Wood Wainscoting + Exposed Brick + Crown Trim)
  // Using FrontSide facing INWARD so outside cameras are NEVER occluded!
  const wainscotH = 1.08;
  const brickH = WALL_H - wainscotH;
  const wallDefs = [
    // North wall (behind bar, z = -ROOM_HALF_Z, facing +Z)
    { len: ROOM_HALF_X * 2, pos: [0, 0, -ROOM_HALF_Z], rotY: 0 },
    // South wall (behind lounge booths, z = +ROOM_HALF_Z, facing -Z)
    { len: ROOM_HALF_X * 2, pos: [0, 0,  ROOM_HALF_Z], rotY: Math.PI },
    // West wall (x = -ROOM_HALF_X, facing +X)
    { len: ROOM_HALF_Z * 2, pos: [-ROOM_HALF_X, 0, 0], rotY: Math.PI / 2 },
    // East wall (x = +ROOM_HALF_X, facing -X)
    { len: ROOM_HALF_Z * 2, pos: [ ROOM_HALF_X, 0, 0], rotY: -Math.PI / 2 },
  ];

  for (const wd of wallDefs) {
    const wallGroup = new THREE.Group();
    wallGroup.position.set(wd.pos[0], FLOOR_Y, wd.pos[2]);
    wallGroup.rotation.y = wd.rotY;

    // Lower wood wainscoting
    const wainscot = new THREE.Mesh(
      new THREE.PlaneGeometry(wd.len, wainscotH),
      wainscotMat
    );
    wainscot.position.y = wainscotH * 0.5;
    wallGroup.add(wainscot);

    // Chair rail molding trim separating wainscoting & exposed brick
    const chairRail = new THREE.Mesh(
      new THREE.BoxGeometry(wd.len, 0.055, 0.045),
      darkMahoganyMat
    );
    chairRail.position.set(0, wainscotH, 0.02);
    wallGroup.add(chairRail);

    // Upper exposed warm brick wall
    const brickWall = new THREE.Mesh(
      new THREE.PlaneGeometry(wd.len, brickH),
      brickMat
    );
    brickWall.position.y = wainscotH + brickH * 0.5;
    wallGroup.add(brickWall);

    // Baseboard & dark mahogany crown trim
    const baseboard = new THREE.Mesh(
      new THREE.BoxGeometry(wd.len, 0.11, 0.03),
      darkMahoganyMat
    );
    baseboard.position.set(0, 0.055, 0.015);
    wallGroup.add(baseboard);

    const crown = new THREE.Mesh(
      new THREE.BoxGeometry(wd.len, 0.10, 0.06),
      darkMahoganyMat
    );
    crown.position.set(0, WALL_H - 0.05, 0.03);
    wallGroup.add(crown);

    // Vertical wainscoting pilasters for architectural depth
    const numPanels = Math.round(wd.len / 1.3);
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

  // Backface-culled ceiling high above (facing DOWN only -> TOP camera above it sees straight through!)
  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(ROOM_HALF_X * 2, ROOM_HALF_Z * 2),
    new THREE.MeshStandardMaterial({ color: 0x100c0a, roughness: 0.94, side: THREE.FrontSide })
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = FLOOR_Y + WALL_H;
  group.add(ceiling);

  // Warm brass wall sconces (emissive shades, zero expensive shadow casting)
  const sconceShadeGeo = new THREE.CylinderGeometry(0.065, 0.09, 0.20, 14);
  const sconceMountGeo = new THREE.BoxGeometry(0.05, 0.24, 0.07);
  const sconcePlacements = [
    { pos: [-3.4, FLOOR_Y + 2.05, -ROOM_HALF_Z + 0.07], rotY: 0 },
    { pos: [ 3.4, FLOOR_Y + 2.05, -ROOM_HALF_Z + 0.07], rotY: 0 },
    { pos: [-3.4, FLOOR_Y + 2.05,  ROOM_HALF_Z - 0.07], rotY: Math.PI },
    { pos: [ 3.4, FLOOR_Y + 2.05,  ROOM_HALF_Z - 0.07], rotY: Math.PI },
    { pos: [-ROOM_HALF_X + 0.07, FLOOR_Y + 2.05, -1.9], rotY: Math.PI / 2 },
    { pos: [-ROOM_HALF_X + 0.07, FLOOR_Y + 2.05,  1.9], rotY: Math.PI / 2 },
    { pos: [ ROOM_HALF_X - 0.07, FLOOR_Y + 2.05, -1.9], rotY: -Math.PI / 2 },
    { pos: [ ROOM_HALF_X - 0.07, FLOOR_Y + 2.05,  1.9], rotY: -Math.PI / 2 },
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

  // 4. Backlit Amber Liquor Bar Counter (North Side, z ≈ -3.18)
  const barGroup = new THREE.Group();
  barGroup.name = 'LiquorBarCounter';
  barGroup.position.set(0, FLOOR_Y, -3.22);

  // Main bar counter body
  const barW = 5.4;
  const barH = 1.06;
  const barD = 0.62;
  const barBase = new THREE.Mesh(new THREE.BoxGeometry(barW, barH, barD), wainscotMat);
  barBase.position.set(0, barH * 0.5, 0);
  barGroup.add(barBase);

  // Polished mahogany bar top + padded leather front armrest bolster
  const barTop = new THREE.Mesh(new THREE.BoxGeometry(barW + 0.16, 0.055, barD + 0.22), darkMahoganyMat);
  barTop.position.set(0, barH + 0.025, 0.04);
  barGroup.add(barTop);

  const barBolster = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.032, barW + 0.16, 12),
    stoolLeatherMat
  );
  barBolster.rotation.z = Math.PI / 2;
  barBolster.position.set(0, barH + 0.036, barD * 0.5 + 0.14);
  barGroup.add(barBolster);

  // Recessed warm amber LED under-bar strip & brass foot rail
  const barUnderGlow = new THREE.Mesh(new THREE.BoxGeometry(barW - 0.12, 0.028, 0.02), amberGlowMat);
  barUnderGlow.position.set(0, barH - 0.03, barD * 0.5 + 0.01);
  barGroup.add(barUnderGlow);

  const footRail = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, barW, 12), brassMat);
  footRail.rotation.z = Math.PI / 2;
  footRail.position.set(0, 0.19, barD * 0.5 + 0.16);
  barGroup.add(footRail);

  // Backlit Amber Liquor Shelf Display against North Wall (local z = -0.86)
  const backBarCabinet = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.92, 0.36), darkMahoganyMat);
  backBarCabinet.position.set(0, 0.46, -0.80);
  barGroup.add(backBarCabinet);

  // Backlit amber frosted mirror panel behind liquor tiers
  const backGlowPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(4.7, 1.32),
    new THREE.MeshStandardMaterial({
      color: 0x3b2210,
      emissive: 0xd9731e,
      emissiveIntensity: 0.72,
      roughness: 0.35,
    })
  );
  backGlowPanel.position.set(0, 1.62, -0.94);
  barGroup.add(backGlowPanel);

  // Three glowing amber liquor shelf tiers
  const shelfYs = [1.06, 1.44, 1.82];
  for (const sy of shelfYs) {
    const shelfWood = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.032, 0.24), darkMahoganyMat);
    shelfWood.position.set(0, sy, -0.84);
    const shelfStrip = new THREE.Mesh(new THREE.BoxGeometry(4.68, 0.016, 0.16), amberGlowMat);
    shelfStrip.position.set(0, sy + 0.02, -0.84);
    barGroup.add(shelfWood, shelfStrip);
  }

  // InstancedMesh colorful glass liquor bottles (48 bottles in 2 draw calls!)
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
    new THREE.Color(0xc86b1a), // Amber whiskey
    new THREE.Color(0x1f6b3a), // Emerald gin / chartreuse
    new THREE.Color(0x8c1922), // Ruby campari / vermouth
    new THREE.Color(0xdca030), // Golden tequila / cognac
    new THREE.Color(0x28568c), // Cobalt liqueur
    new THREE.Color(0xd6d9dc), // Frosted vodka
    new THREE.Color(0x4b2416), // Dark rum / stout
  ];
  const dummy = new THREE.Object3D();
  let bIdx = 0;
  for (let tier = 0; tier < 3; tier++) {
    const sy = shelfYs[tier] + 0.028;
    const perTier = 16;
    for (let i = 0; i < perTier; i++) {
      const bx = -2.18 + (i / (perTier - 1)) * 4.36 + (hash2(i, tier) - 0.5) * 0.05;
      const bz = -0.84 + (hash2(tier, i * 3.1) - 0.5) * 0.05;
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

  // Brass barstools lined neatly along front of bar counter (local z = +0.54 -> world z = -2.68)
  const stoolXs = [-2.1, -1.05, 0.0, 1.05, 2.1];
  const stoolSeatGeo = new THREE.CylinderGeometry(0.185, 0.175, 0.065, 18);
  const stoolBackGeo = new THREE.BoxGeometry(0.32, 0.22, 0.045);
  const stoolPostGeo = new THREE.CylinderGeometry(0.028, 0.036, 0.72, 12);
  const stoolBaseGeo = new THREE.CylinderGeometry(0.18, 0.21, 0.03, 16);
  const stoolRingGeo = new THREE.TorusGeometry(0.145, 0.012, 8, 20);
  stoolRingGeo.rotateX(Math.PI / 2);

  for (const sx of stoolXs) {
    const stool = new THREE.Group();
    stool.position.set(sx, 0, 0.54);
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

  // Cocktail glasses on top of the bar counter
  const barGlassGeo = new THREE.CylinderGeometry(0.032, 0.024, 0.085, 12);
  const barGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0xeff6ff,
    roughness: 0.1,
    transparent: true,
    opacity: 0.5,
  });
  for (const gx of [-1.75, -0.45, 0.85, 1.92]) {
    const gl = new THREE.Mesh(barGlassGeo, barGlassMat);
    gl.position.set(gx, barH + 0.095, 0.14);
    barGroup.add(gl);
  }

  // Stylish Bartender Silhouette behind the bar counter (local z = -0.44 -> world z = -3.66)
  const bartender = new THREE.Group();
  bartender.position.set(-0.35, 0, -0.44);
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
  const btHair = new THREE.Mesh(new THREE.SphereGeometry(0.109, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), btHairMat);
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

  // Subtle warm hanging bar pendant lamps strictly over the bar counter (never over the billiard table!)
  const pendantShadeGeo = new THREE.ConeGeometry(0.16, 0.14, 16, 1, true);
  const pendantShadeMat = new THREE.MeshStandardMaterial({
    color: 0x1a3826,
    roughness: 0.42,
    metalness: 0.35,
    side: THREE.DoubleSide,
  });
  for (const px of [-1.7, 0.0, 1.7]) {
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
  const neon1Mat = new THREE.MeshBasicMaterial({ map: neon1Tex });
  const neon1 = new THREE.Mesh(new THREE.PlaneGeometry(1.85, 0.68), neon1Mat);
  neon1.position.set(0, FLOOR_Y + 2.62, -ROOM_HALF_Z + 0.05);
  group.add(neon1);

  const neon2Tex = createNeonSignTexture('CLUB', 'EST. 1958', '#ffd166', '#4ade80');
  const neon2Mat = new THREE.MeshBasicMaterial({ map: neon2Tex });
  const neon2 = new THREE.Mesh(new THREE.PlaneGeometry(1.20, 0.46), neon2Mat);
  neon2.rotation.y = Math.PI / 2;
  neon2.position.set(-ROOM_HALF_X + 0.05, FLOOR_Y + 2.32, 0);
  group.add(neon2);

  // 6. Leather Lounge Booths & Candle-Lit Cocktail Tables (South, West & East Perimeters)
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

    // Glowing amber votive candle holder on table center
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

    // Cocktail glasses on table
    const g1 = new THREE.Mesh(barGlassGeo, barGlassMat);
    g1.position.set(radius * 0.45, height + 0.062, radius * 0.22);
    const g2 = new THREE.Mesh(barGlassGeo, barGlassMat);
    g2.position.set(-radius * 0.42, height + 0.062, -radius * 0.28);

    tg.add(base, pole, top, trim, holder, flame, g1, g2);
    group.add(tg);
    return tg;
  }

  // Two Plush Tufted Leather Lounge Booths along South Wall (z = +3.55)
  for (const bx of [-2.25, 2.25]) {
    const booth = new THREE.Group();
    booth.position.set(bx, FLOOR_Y, 3.62);

    const seat = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.42, 0.68), leatherBoothMat);
    seat.position.set(0, 0.21, 0);
    const back = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.68, 0.22), leatherBoothMat);
    back.position.set(0, 0.72, 0.24);
    const sideL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.62, 1.15), leatherBoothMat);
    sideL.position.set(-1.02, 0.48, -0.24);
    const sideR = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.62, 1.15), leatherBoothMat);
    sideR.position.set(1.02, 0.48, -0.24);
    const woodCap = new THREE.Mesh(new THREE.BoxGeometry(2.28, 0.06, 0.26), darkMahoganyMat);
    woodCap.position.set(0, 1.08, 0.24);

    booth.add(seat, back, sideL, sideR, woodCap);
    group.add(booth);

    createCocktailTable(bx, 2.95, 0.68, 0.38);
  }

  // Side high-top candle-lit lounge tables along West & East walls (clear of walking aisles!)
  createCocktailTable(-4.35, -1.65, 0.96, 0.34);
  createCocktailTable(-4.35,  1.65, 0.96, 0.34);
  createCocktailTable( 4.35, -1.75, 0.96, 0.34);
  createCocktailTable( 4.35,  1.75, 0.96, 0.34);

  // 7. Wall-Mounted Cue Rack & Vintage Framed Billiard Art Posters
  const cueRack = new THREE.Group();
  cueRack.position.set(ROOM_HALF_X - 0.08, FLOOR_Y + 0.12, 0);
  cueRack.rotation.y = -Math.PI / 2;

  const rackBack = new THREE.Mesh(new THREE.BoxGeometry(1.12, 1.72, 0.04), darkMahoganyMat);
  rackBack.position.y = 1.06;
  const rackTopBar = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.06, 0.14), darkMahoganyMat);
  rackTopBar.position.set(0, 1.78, 0.06);
  const rackBotBar = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.08, 0.16), darkMahoganyMat);
  rackBotBar.position.set(0, 0.26, 0.06);
  cueRack.add(rackBack, rackTopBar, rackBotBar);

  // 6 vertical wall cues in rack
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

  // Framed Vintage Billiard Posters on West & East & South walls
  const posterSpecs = [
    { pos: [-ROOM_HALF_X + 0.05, FLOOR_Y + 1.92, -1.65], rotY: Math.PI / 2,  h: 'GRAND CLUB', sub: '8-BALL CHAMPIONSHIP', c: '#0d0e10', n: '8' },
    { pos: [-ROOM_HALF_X + 0.05, FLOOR_Y + 1.92,  1.65], rotY: Math.PI / 2,  h: 'ROYAL SNOOKER', sub: 'LONDON · EST 1958', c: '#b8141e', n: '147' },
    { pos: [ ROOM_HALF_X - 0.05, FLOOR_Y + 1.92, -1.75], rotY: -Math.PI / 2, h: 'MIDNIGHT CUE', sub: 'BOURBON & BREAKS', c: '#d9a514', n: '9' },
    { pos: [ ROOM_HALF_X - 0.05, FLOOR_Y + 1.92,  1.75], rotY: -Math.PI / 2, h: 'VELVET BAIZE', sub: 'TOURNAMENT HALL', c: '#1648b8', n: '2' },
    { pos: [ 0,                  FLOOR_Y + 1.95,  ROOM_HALF_Z - 0.05], rotY: Math.PI, h: 'THE LOUNGE', sub: 'FINE SPIRITS & POOL', c: '#cc2020', n: '3' },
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

  // 8. Warm Atmospheric Bar Lights (3 lightweight non-shadow PointLights for warm lounge glow)
  const barLight = new THREE.PointLight(0xff9c42, 4.2, 8.5, 1.6);
  barLight.position.set(0, FLOOR_Y + 2.15, -3.15);
  group.add(barLight);

  const southLoungeLight = new THREE.PointLight(0xffa858, 2.8, 8.2, 1.7);
  southLoungeLight.position.set(0, FLOOR_Y + 2.05, 3.05);
  group.add(southLoungeLight);

  const westLoungeLight = new THREE.PointLight(0xff9e4a, 2.1, 7.0, 1.8);
  westLoungeLight.position.set(-3.9, FLOOR_Y + 2.0, 0);
  group.add(westLoungeLight);

  const eastLoungeLight = new THREE.PointLight(0xffa452, 2.1, 7.0, 1.8);
  eastLoungeLight.position.set(3.9, FLOOR_Y + 2.0, 0);
  group.add(eastLoungeLight);

  // 9. Shared Geometries for 6 Animated Bar Patrons (4 Chic Women + 2 Casual Men)
  const sharedGeo = {
    shadowDisc:    new THREE.CircleGeometry(0.28, 16).rotateX(-Math.PI / 2),
    femThigh:      new THREE.CylinderGeometry(0.062, 0.048, 0.41, 10),
    femCalf:       new THREE.CylinderGeometry(0.044, 0.028, 0.41, 10),
    maleThigh:     new THREE.CylinderGeometry(0.080, 0.068, 0.44, 10),
    maleCalf:      new THREE.CylinderGeometry(0.064, 0.048, 0.44, 10),
    heelVamp:      new THREE.BoxGeometry(0.064, 0.036, 0.13),
    stiletto:      new THREE.CylinderGeometry(0.008, 0.006, 0.075, 6),
    maleShoe:      new THREE.BoxGeometry(0.086, 0.062, 0.19),
    dressSkirt:    new THREE.CylinderGeometry(0.135, 0.225, 0.44, 16),
    malePelvis:    new THREE.CylinderGeometry(0.165, 0.155, 0.15, 12),
    femWaist:      new THREE.CylinderGeometry(0.118, 0.132, 0.20, 14),
    femBust:       new THREE.CylinderGeometry(0.145, 0.118, 0.22, 14),
    femShoulders:  new THREE.CylinderGeometry(0.145, 0.152, 0.07, 14),
    beltRing:      new THREE.TorusGeometry(0.125, 0.012, 8, 20).rotateX(Math.PI / 2),
    necklace:      new THREE.TorusGeometry(0.064, 0.006, 6, 16),
    maleTorso:     new THREE.CylinderGeometry(0.205, 0.162, 0.48, 14),
    shirtV:        new THREE.ConeGeometry(0.085, 0.20, 4).rotateZ(Math.PI),
    maleBelt:      new THREE.CylinderGeometry(0.166, 0.166, 0.036, 14),
    neck:          new THREE.CylinderGeometry(0.042, 0.048, 0.09, 10),
    head:          new THREE.SphereGeometry(0.098, 14, 12),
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
    glassBase:     new THREE.CylinderGeometry(0.028, 0.028, 0.006, 10),
    glassStem:     new THREE.CylinderGeometry(0.004, 0.004, 0.08, 6),
    martiniBowl:   new THREE.ConeGeometry(0.042, 0.056, 12, 1, true).rotateX(Math.PI),
    martiniLiquid: new THREE.ConeGeometry(0.034, 0.038, 10).rotateX(Math.PI),
    rocksGlass:    new THREE.CylinderGeometry(0.034, 0.030, 0.082, 12),
    rocksLiquid:   new THREE.CylinderGeometry(0.029, 0.027, 0.046, 10),
  };

  // 6 Distinct Stylish Patrons (4 Chic Women + 2 Casual Men) with Staggered Safe Patrol Loops
  // ALL waypoints strictly outside |x| < 1.92 && |z| < 1.42 AND radial distance >= 2.25m!
  const patronConfigs = [
    {
      name: 'Elena',
      isFemale: true,
      skinColor: 0xe2b494,
      hairColor: 0x221612,
      hairStyle: 'waves',
      outfitColor: 0xa6192e, // Scarlet velvet cocktail dress
      accentColor: 0xff6b81,
      shoeColor: 0x161214,
      drinkColor: 0xff6b8b,
      offShoulder: true,
      scale: 0.99,
      speed: 0.56,
      phase: 0.0,
      waypoints: [
        { x: -2.95, z: -2.28, pause: 3.4, lookAtTable: false },
        { x: -0.95, z: -2.26, pause: 4.2, lookAtTable: false }, // Near bar
        { x:  1.45, z: -2.26, pause: 2.8, lookAtTable: true },
        { x:  3.05, z: -1.65, pause: 2.5, lookAtTable: true },
        { x:  3.05, z:  1.35, pause: 3.6, lookAtTable: true },
        { x:  1.50, z:  2.28, pause: 3.2, lookAtTable: true },
        { x: -1.55, z:  2.28, pause: 2.8, lookAtTable: true },
        { x: -3.05, z:  1.35, pause: 3.0, lookAtTable: true },
      ],
    },
    {
      name: 'Chloe',
      isFemale: true,
      skinColor: 0xebc2a4,
      hairColor: 0xc99c58, // Honey blonde
      hairStyle: 'ponytail',
      outfitColor: 0x0f5f4c, // Emerald satin evening dress
      accentColor: 0x4ade80,
      shoeColor: 0xc8a46e,
      drinkColor: 0xfde047,
      offShoulder: false,
      scale: 1.01,
      speed: 0.62,
      phase: 1.4,
      waypoints: [
        { x:  2.65, z: -2.30, pause: 3.8, lookAtTable: false },
        { x:  0.40, z: -2.32, pause: 4.5, lookAtTable: false }, // Bar chat
        { x: -2.15, z: -2.30, pause: 2.2, lookAtTable: true },
        { x: -3.28, z: -1.10, pause: 3.5, lookAtTable: true },
        { x: -3.28, z:  1.55, pause: 4.0, lookAtTable: false },
        { x: -0.75, z:  2.32, pause: 3.0, lookAtTable: true },
        { x:  2.65, z:  2.28, pause: 3.2, lookAtTable: false },
        { x:  3.32, z:  0.15, pause: 2.8, lookAtTable: true },
      ],
    },
    {
      name: 'Sophia',
      isFemale: true,
      skinColor: 0xd9a482,
      hairColor: 0x5c2c1d, // Auburn chic bob
      hairStyle: 'bob',
      outfitColor: 0x16171d, // Classic Little Black Dress
      accentColor: 0xd4af37,
      shoeColor: 0x6b1420,
      drinkColor: 0xfb7185,
      offShoulder: true,
      scale: 0.97,
      speed: 0.54,
      phase: 2.9,
      waypoints: [
        { x:  3.18, z:  1.88, pause: 3.6, lookAtTable: true },
        { x:  0.85, z:  2.36, pause: 4.1, lookAtTable: true }, // Lounge promenade
        { x: -1.85, z:  2.36, pause: 3.5, lookAtTable: false },
        { x: -3.40, z:  0.45, pause: 3.2, lookAtTable: true },
        { x: -3.35, z: -1.85, pause: 2.8, lookAtTable: true },
        { x: -1.25, z: -2.34, pause: 4.4, lookAtTable: false }, // Bar order
        { x:  2.20, z: -2.32, pause: 2.6, lookAtTable: true },
        { x:  3.25, z: -0.55, pause: 3.0, lookAtTable: true },
      ],
    },
    {
      name: 'Maya',
      isFemale: true,
      skinColor: 0xb98262,
      hairColor: 0x141214, // Raven black high ponytail
      hairStyle: 'ponytail',
      outfitColor: 0x5c234d, // Deep plum-burgundy cocktail dress
      accentColor: 0xe879f9,
      shoeColor: 0x141216,
      drinkColor: 0xf59e0b,
      offShoulder: true,
      scale: 1.00,
      speed: 0.59,
      phase: 4.1,
      waypoints: [
        { x: -3.12, z:  1.92, pause: 3.8, lookAtTable: true },
        { x: -3.18, z: -0.35, pause: 3.4, lookAtTable: true },
        { x: -2.45, z: -2.26, pause: 4.2, lookAtTable: false },
        { x:  0.95, z: -2.28, pause: 3.5, lookAtTable: false },
        { x:  3.38, z: -1.35, pause: 2.9, lookAtTable: true },
        { x:  3.38, z:  0.95, pause: 3.7, lookAtTable: true },
        { x:  1.75, z:  2.25, pause: 3.3, lookAtTable: false },
        { x: -0.95, z:  2.26, pause: 3.0, lookAtTable: true },
      ],
    },
    {
      name: 'Julian',
      isFemale: false,
      skinColor: 0xdda886,
      hairColor: 0x2a1d16,
      hairStyle: 'short',
      outfitColor: 0x262930, // Charcoal casual blazer
      secondaryColor: 0x181a1f,
      shirtColor: 0xf4f0e8,
      shoeColor: 0x281a12,
      drinkColor: 0xd97706, // Amber whiskey
      scale: 1.02,
      speed: 0.52,
      phase: 0.8,
      waypoints: [
        { x: -1.85, z: -2.35, pause: 4.6, lookAtTable: false },
        { x:  1.85, z: -2.35, pause: 3.2, lookAtTable: true },
        { x:  3.48, z: -0.85, pause: 4.0, lookAtTable: true }, // Watches table near cue rack
        { x:  3.42, z:  1.65, pause: 3.5, lookAtTable: true },
        { x:  0.15, z:  2.38, pause: 4.2, lookAtTable: true },
        { x: -2.85, z:  2.22, pause: 3.1, lookAtTable: true },
        { x: -3.45, z: -0.95, pause: 3.6, lookAtTable: true },
      ],
    },
    {
      name: 'Marcus',
      isFemale: false,
      skinColor: 0xc28a68,
      hairColor: 0x171413,
      hairStyle: 'short',
      outfitColor: 0x1d2d44, // Navy smart-casual shirt
      secondaryColor: 0x7c6a56, // Tan chinos
      shirtColor: 0x2b3e58,
      shoeColor: 0x3a2216,
      drinkColor: 0xeab308,
      scale: 1.03,
      speed: 0.55,
      phase: 3.5,
      waypoints: [
        { x:  2.95, z:  2.25, pause: 3.9, lookAtTable: true },
        { x: -0.35, z:  2.30, pause: 3.4, lookAtTable: true },
        { x: -3.35, z:  1.45, pause: 4.0, lookAtTable: true },
        { x: -3.35, z: -1.65, pause: 3.1, lookAtTable: true },
        { x: -0.25, z: -2.35, pause: 4.8, lookAtTable: false }, // Bar drink pause
        { x:  2.85, z: -2.26, pause: 3.2, lookAtTable: true },
        { x:  3.45, z:  0.45, pause: 3.6, lookAtTable: true },
      ],
    },
  ];

  const patrons = patronConfigs.map((cfg, idx) => {
    const rig = buildPatronMesh(cfg, sharedGeo, patronShadowMat);
    const startWp = cfg.waypoints[0];
    const nextWp = cfg.waypoints[1 % cfg.waypoints.length];
    const safeStart = enforceTableClearance(startWp.x, startWp.z);
    rig.root.position.set(safeStart.x, FLOOR_Y, safeStart.z);
    const initAngle = Math.atan2(nextWp.x - safeStart.x, nextWp.z - safeStart.z);
    rig.root.rotation.y = initAngle;
    group.add(rig.root);

    return {
      cfg,
      rig,
      x: safeStart.x,
      z: safeStart.z,
      facing: initAngle,
      wpIndex: 1,
      state: idx % 2 === 0 ? 'walk' : 'pause',
      pauseTimer: idx % 2 === 0 ? 0 : 1.2 + idx * 0.45,
      walkCycle: cfg.phase,
      sipPhase: cfg.phase * 0.7,
      idleBlend: idx % 2 === 0 ? 0 : 1,
    };
  });

  scene.add(group);

  // -------------------------------------------------------------------------
  // Animation Update Loop (Patrons Patrol + Sipping + Candle/Neon Shimmer)
  // -------------------------------------------------------------------------
  let elapsed = 0;

  function wrapAngle(a) {
    return Math.atan2(Math.sin(a), Math.cos(a));
  }

  function update(dt) {
    const safeDt = Math.min(Math.max(dt || 0, 0), 0.05);
    elapsed += safeDt;

    // 1. Gentle bartender idle glass-polishing sway
    btArmL.rotation.z = 0.10 + Math.sin(elapsed * 2.2) * 0.08;
    btArmR.rotation.z = -0.10 + Math.cos(elapsed * 2.2) * 0.09;
    bartender.position.x = -0.35 + Math.sin(elapsed * 0.42) * 0.45;
    bartender.rotation.y = Math.sin(elapsed * 0.42) * 0.16;

    // 2. Soft candle flame flicker & warm bar light shimmer
    for (let i = 0; i < candleFlames.length; i++) {
      const cf = candleFlames[i];
      const f = Math.sin(elapsed * 7.5 + cf.phase) * 0.12 + Math.sin(elapsed * 13.1 + cf.phase * 2.3) * 0.07;
      cf.mesh.scale.set(1 - f * 0.4, 1 + f, 1 - f * 0.4);
      cf.mesh.position.y = cf.baseY + f * 0.004;
    }
    barLight.intensity = 4.15 + Math.sin(elapsed * 3.1) * 0.14;
    southLoungeLight.intensity = 2.75 + Math.sin(elapsed * 2.4 + 1.3) * 0.12;
    amberGlowMat.emissiveIntensity = 1.50 + Math.sin(elapsed * 1.9) * 0.08;

    // 3. Smooth Animated Walking & Lounge Idling for all 6 Patrons
    for (let i = 0; i < patrons.length; i++) {
      const p = patrons[i];
      const { rig, cfg } = p;
      const targetWp = cfg.waypoints[p.wpIndex];

      if (p.state === 'walk') {
        const dx = targetWp.x - p.x;
        const dz = targetWp.z - p.z;
        const dist = Math.hypot(dx, dz);

        if (dist < 0.12) {
          p.state = 'pause';
          p.pauseTimer = targetWp.pause * (0.82 + 0.35 * hash2(i, elapsed * 0.1));
          p.sipPhase = 0;
        } else {
          const desiredAngle = Math.atan2(dx, dz);
          p.facing = wrapAngle(p.facing + wrapAngle(desiredAngle - p.facing) * Math.min(1, safeDt * 4.5));

          const step = Math.min(dist, cfg.speed * safeDt);
          const nextPos = enforceTableClearance(
            p.x + (dx / dist) * step,
            p.z + (dz / dist) * step
          );
          p.x = nextPos.x;
          p.z = nextPos.z;
          p.walkCycle += safeDt * (cfg.isFemale ? 5.6 : 5.0);
        }
        p.idleBlend = Math.max(0, p.idleBlend - safeDt * 3.2);
      } else {
        // Paused near bar/lounge: face table or bar, glance around & sip cocktail
        p.pauseTimer -= safeDt;
        p.sipPhase += safeDt;
        const lookAngle = targetWp.lookAtTable
          ? Math.atan2(-p.x, -p.z) // Look casually toward the billiard table
          : Math.atan2(0 - p.x, -3.6 - p.z); // Look toward the bar/lounge
        p.facing = wrapAngle(p.facing + wrapAngle(lookAngle - p.facing) * Math.min(1, safeDt * 2.4));
        p.idleBlend = Math.min(1, p.idleBlend + safeDt * 2.6);

        if (p.pauseTimer <= 0) {
          p.wpIndex = (p.wpIndex + 1) % cfg.waypoints.length;
          p.state = 'walk';
        }
      }

      const walkAmp = 1 - p.idleBlend;
      const w = p.walkCycle;
      const stride = Math.sin(w) * walkAmp;
      const strideOpp = Math.sin(w + Math.PI) * walkAmp;

      // Root transform
      rig.root.position.set(p.x, FLOOR_Y, p.z);
      rig.root.rotation.y = p.facing;

      // Natural vertical step bob + chic hip sway for female patrons
      const bob = Math.abs(Math.sin(w)) * (cfg.isFemale ? 0.022 : 0.018) * walkAmp;
      rig.pelvis.position.y = rig.hipY + bob;
      rig.pelvis.rotation.z = Math.sin(w) * (cfg.isFemale ? 0.068 : 0.026) * walkAmp;
      rig.pelvis.rotation.y = Math.cos(w) * (cfg.isFemale ? 0.095 : 0.045) * walkAmp;

      // Counter-sway torso + subtle idle breathing
      rig.torso.rotation.z = -rig.pelvis.rotation.z * 0.72;
      rig.torso.rotation.y = -rig.pelvis.rotation.y * 0.65;
      rig.torso.rotation.x = Math.sin(elapsed * 1.6 + i) * 0.015 * p.idleBlend;

      if (rig.skirtMesh) {
        rig.skirtMesh.rotation.z = Math.sin(w - 0.35) * 0.06 * walkAmp;
        rig.skirtMesh.rotation.x = Math.cos(w * 2) * 0.025 * walkAmp;
      }

      // Articulated legs (hip swing + natural trailing knee bend)
      const legMax = cfg.isFemale ? 0.36 : 0.40;
      rig.leftLeg.hipPivot.rotation.x = stride * legMax;
      rig.rightLeg.hipPivot.rotation.x = strideOpp * legMax;
      rig.leftLeg.kneePivot.rotation.x = Math.max(0, -Math.cos(w)) * 0.42 * walkAmp;
      rig.rightLeg.kneePivot.rotation.x = Math.max(0, Math.cos(w)) * 0.42 * walkAmp;

      // Left arm natural swing (opposite right leg)
      rig.leftShoulder.rotation.x = strideOpp * 0.34;
      rig.leftShoulder.rotation.z = cfg.isFemale ? -0.10 : -0.06;
      rig.leftElbow.rotation.x = -0.14 - Math.max(0, -strideOpp) * 0.18;

      // Right arm holds cocktail glass smoothly; lifts gracefully for a sip while paused!
      const sipPulse = p.idleBlend * Math.pow(Math.max(0, Math.sin(p.sipPhase * 1.15 - 0.5)), 4);
      rig.rightShoulder.rotation.x = -0.46 - sipPulse * 0.46 + stride * 0.06;
      rig.rightShoulder.rotation.z = (cfg.isFemale ? 0.12 : 0.08) - sipPulse * 0.14;
      rig.rightElbow.rotation.x = -0.92 - sipPulse * 0.58;

      // Subtle head turn (glancing around lounge / nodding during pause)
      rig.headPivot.rotation.y =
        Math.sin(elapsed * 0.65 + i * 1.9) * (0.28 * p.idleBlend + 0.08 * walkAmp);
      rig.headPivot.rotation.x =
        Math.sin(elapsed * 0.9 + i) * 0.045 * p.idleBlend - sipPulse * 0.10;
    }
  }

  function getPatronCount() {
    return patrons.length;
  }

  return {
    group,
    update,
    getPatronCount,
  };
}
