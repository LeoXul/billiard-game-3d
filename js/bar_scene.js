// Warm Upscale Billiard Bar & Lounge Environment + Animated Stylish Bar Patrons (v4)
// Zero external URLs, 100% procedural CanvasTextures & optimized Three.js geometry for 60fps WebGL.
// All furniture and patron waypoints stay outside the 12ft WPBSA snooker clearance envelope.

import * as THREE from 'three';
import {
  createHeartGlowTexture,
  createSparkleTexture,
  createPatronFaceTexture,
  createFabricSheenTexture,
  createHairStrandTexture,
} from './textures.js';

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

// Clamp a temporary near-table v5 choreography position strictly outside the table
// cabinet & rails (never clipping the table) and safely inside the lounge walls.
function clampOutsideTableBody(x, z, margin = 0.42) {
  const safeX = Number.isFinite(x) ? x : 0;
  const safeZ = Number.isFinite(z) ? z : 0;
  const tx = bounds.halfW + 0.16 + margin;
  const tz = bounds.halfH + 0.16 + margin;
  let rx = safeX;
  let rz = safeZ;
  if (Math.abs(rx) < tx && Math.abs(rz) < tz) {
    const dx = tx - Math.abs(rx);
    const dz = tz - Math.abs(rz);
    if (dx < dz) rx = (rx >= 0 ? 1 : -1) * tx;
    else rz = (rz >= 0 ? 1 : -1) * tz;
  }
  const maxX = ROOM_HALF_X - 0.52;
  const maxZ = ROOM_HALF_Z - 0.52;
  return { x: clamp(rx, -maxX, maxX), z: clamp(rz, -maxZ, maxZ) };
}

// True 3D extruded & beveled heart geometry for glamorous flying-kiss celebration
function create3DHeartGeometry() {
  const s = new THREE.Shape();
  s.moveTo(0, -0.028);
  s.bezierCurveTo(-0.036, -0.002, -0.042, 0.026, -0.020, 0.034);
  s.bezierCurveTo(-0.007, 0.038, 0, 0.025, 0, 0.016);
  s.bezierCurveTo(0, 0.025, 0.007, 0.038, 0.020, 0.034);
  s.bezierCurveTo(0.042, 0.026, 0.036, -0.002, 0, -0.028);

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.014,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.005,
    bevelSegments: 3,
    curveSegments: 16,
  });
  geo.center();
  geo.computeVertexNormals();
  return geo;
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
// Sculpted Stylized 3D Geometry Builders for Graceful Bar Patrons (v6)
// ---------------------------------------------------------------------------
function createSculptedHeadGeometry(isFemale) {
  const geo = new THREE.SphereGeometry(0.095, 32, 24);
  const pos = geo.attributes.position;
  const sx = isFemale ? 0.90 : 0.95;
  const sy = isFemale ? 1.09 : 1.07;
  const sz = isFemale ? 0.97 : 0.98;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const r = Math.hypot(x, y, z) || 1;
    const nx = x / r;
    const ny = y / r;
    const nz = z / r;

    x *= sx;
    y *= sy;
    z *= sz;

    // Tapered V-line jaw & graceful chin contour
    if (ny < -0.10) {
      const chinT = clamp((-ny - 0.10) / 0.85, 0, 1);
      const jawTaper = isFemale ? (1 - chinT * 0.28) : (1 - chinT * 0.16);
      x *= jawTaper;
      if (nz > 0.1) {
        const chinFwd = Math.sin(chinT * Math.PI) * (isFemale ? 0.0085 : 0.011) * nz;
        z += chinFwd;
        y -= chinT * (isFemale ? 0.0045 : 0.003) * Math.max(0, nz);
      }
    }

    // Subtle sculpted cheekbones
    if (nz > 0.25 && ny > -0.28 && ny < 0.12) {
      const cheekY = Math.exp(-Math.pow((ny + 0.09) / 0.14, 2));
      const cheekX = Math.exp(-Math.pow((Math.abs(nx) - 0.50) / 0.22, 2));
      const lift = (isFemale ? 0.0050 : 0.0040) * cheekY * cheekX * clamp(nz, 0, 1);
      z += lift;
      x += Math.sign(nx) * lift * 0.55;
    }

    // Refined sculpted 3D nose bridge & tip (catches warm lounge light seamlessly)
    if (nz > 0.68 && Math.abs(nx) < 0.26 && ny > -0.30 && ny < 0.14) {
      const noseW = Math.exp(-Math.pow(nx / (isFemale ? 0.095 : 0.115), 2));
      const noseH = Math.exp(-Math.pow((ny + 0.11) / 0.12, 2));
      const tipBoost = Math.exp(-Math.pow((ny + 0.17) / 0.065, 2)) * 0.45;
      z += (isFemale ? 0.0105 : 0.0135) * noseW * (noseH + tipBoost);
    }

    // Gentle soft lip cushion matching the high-res Cupid's bow lip texture
    if (nz > 0.68 && Math.abs(nx) < 0.30 && ny > -0.54 && ny < -0.28) {
      const lipW = Math.exp(-Math.pow(nx / 0.16, 2));
      const lipH = Math.exp(-Math.pow((ny + 0.41) / 0.075, 2));
      z += (isFemale ? 0.0042 : 0.0032) * lipW * lipH;
    }

    // Soft forehead crown refinement
    if (ny > 0.35 && nz > 0.3) {
      const fore = Math.exp(-Math.pow((ny - 0.55) / 0.25, 2)) * clamp(nz, 0, 1);
      z += fore * 0.0028;
    }

    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

const FEM_NECK_PROFILE = [
  [0.092, -0.026],
  [0.068, -0.008],
  [0.044,  0.012],
  [0.036,  0.038],
  [0.037,  0.066],
  [0.043,  0.094],
];

const FEM_DECOLLETAGE_PROFILE = [
  [0.112, 0.325],
  [0.124, 0.360],
  [0.135, 0.390],
  [0.122, 0.412],
  [0.092, 0.428],
  [0.066, 0.438],
  [0.048, 0.448],
];

function sampleLatheRadius(profile, y) {
  if (y <= profile[0][1]) return profile[0][0];
  const last = profile.length - 1;
  if (y >= profile[last][1]) return profile[last][0];
  for (let i = 0; i < last; i++) {
    const [r0, y0] = profile[i];
    const [r1, y1] = profile[i + 1];
    if (y >= y0 && y <= y1) {
      const t = (y - y0) / Math.max(1e-5, y1 - y0);
      return r0 + (r1 - r0) * t;
    }
  }
  return profile[last][0];
}

// Exact female neck + collarbone surface radii (torso space) for flush jewelry/straps
function sampleFemaleNeckChestSurface(y) {
  const neckY = y - 0.442;
  const rNeck = sampleLatheRadius(FEM_NECK_PROFILE, neckY);
  const neckRx = rNeck * 1.06;
  const neckRz = rNeck * 0.90;

  let decolRx = 0;
  let decolRz = 0;
  if (y <= 0.448) {
    const rDecol = sampleLatheRadius(FEM_DECOLLETAGE_PROFILE, y);
    decolRx = rDecol * 1.15;
    decolRz = rDecol * 0.76;
  }
  return {
    rx: Math.max(neckRx, decolRx),
    rz: Math.max(neckRz, decolRz),
  };
}

function createTaperedNeckGeometry(isFemale) {
  const pts = isFemale
    ? FEM_NECK_PROFILE.map(([r, y]) => new THREE.Vector2(r, y))
    : [
        new THREE.Vector2(0.112, -0.024),
        new THREE.Vector2(0.078, -0.004),
        new THREE.Vector2(0.052,  0.020),
        new THREE.Vector2(0.049,  0.054),
        new THREE.Vector2(0.052,  0.088),
      ];
  const geo = new THREE.LatheGeometry(pts, 20);
  geo.scale(1.06, 1.0, 0.90);
  geo.computeVertexNormals();
  return geo;
}

function createHourglassBodiceGeometry(offShoulder = false) {
  // Continuous contoured hourglass profile from hip overlap -> cinched waist -> ribcage -> bust -> neckline
  const pts = offShoulder
    ? [
        new THREE.Vector2(0.132, -0.045),
        new THREE.Vector2(0.122,  0.010),
        new THREE.Vector2(0.097,  0.075), // cinched hourglass waist
        new THREE.Vector2(0.099,  0.125),
        new THREE.Vector2(0.114,  0.195), // ribcage flare
        new THREE.Vector2(0.132,  0.268), // sculpted bust peak
        new THREE.Vector2(0.128,  0.322), // sweetheart upper neckline
        new THREE.Vector2(0.122,  0.354),
        new THREE.Vector2(0.104,  0.360),
      ]
    : [
        new THREE.Vector2(0.132, -0.045),
        new THREE.Vector2(0.122,  0.010),
        new THREE.Vector2(0.097,  0.075),
        new THREE.Vector2(0.099,  0.125),
        new THREE.Vector2(0.114,  0.195),
        new THREE.Vector2(0.132,  0.268),
        new THREE.Vector2(0.131,  0.328),
        new THREE.Vector2(0.131,  0.362), // fitted sleeveless upper chest
        new THREE.Vector2(0.129,  0.382), // tailored scoop/boat neckline edge
        new THREE.Vector2(0.112,  0.386), // tucks flush against decolletage
      ];

  const geo = new THREE.LatheGeometry(pts, 28);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const ang = Math.atan2(z, x); // +Z front => ang ~ +PI/2

    // Smooth elliptical feminine torso cross-section (wider across X shoulders/hips, slender front-to-back)
    const upperBlend = clamp((y - 0.24) / 0.14, 0, 1);
    const lowerBlend = clamp((0.06 - y) / 0.10, 0, 1);
    const widthScale = 1.06 + upperBlend * upperBlend * (3 - 2 * upperBlend) * 0.09 + lowerBlend * 0.06;
    const depthScale = 0.78;
    x *= widthScale;
    z *= depthScale;

    // Graceful anatomical front bust contour & subtle lower-back waist curve
    const frontFactor = Math.max(0, Math.sin(ang));
    const backFactor = Math.max(0, -Math.sin(ang));

    const bustEnv = Math.exp(-Math.pow((y - 0.278) / 0.068, 2));
    const twinCurve = 0.72 + 0.28 * Math.pow(Math.sin(ang * 2), 2);
    z += frontFactor * bustEnv * 0.036 * twinCurve;

    // Gentle hourglass back-waist hollow
    const waistBackEnv = Math.exp(-Math.pow((y - 0.095) / 0.075, 2));
    z += backFactor * waistBackEnv * 0.015;

    // Subtle sweetheart / scoop neckline dip in front
    if (offShoulder && y > 0.31) {
      const topT = clamp((y - 0.31) / 0.05, 0, 1);
      const centerDip = Math.pow(frontFactor, 4) * (1 - Math.abs(Math.cos(ang)) * 1.4);
      y -= Math.max(0, centerDip) * topT * 0.026;
    } else if (!offShoulder && y > 0.345) {
      const topT = clamp((y - 0.345) / 0.042, 0, 1);
      const centerDip = Math.pow(frontFactor, 2.6) * (1 - Math.abs(Math.cos(ang)) * 0.95);
      y -= Math.max(0, centerDip) * topT * 0.018;
    }

    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

function createDecolletageGeometry() {
  // Smooth bare upper chest, collarbones & sculpted shoulders blending seamlessly into neck & deltoids
  const pts = FEM_DECOLLETAGE_PROFILE.map(([r, y]) => new THREE.Vector2(r, y));
  const geo = new THREE.LatheGeometry(pts, 28);
  geo.scale(1.15, 1.0, 0.76);
  geo.computeVertexNormals();
  return geo;
}

function createFittedNecklaceGeometry() {
  // Sculpted 3D necklace seated flush onto the exact base-of-neck & collarbone surface (zero floating gap)
  const segs = 40;
  const pts = [];
  for (let i = 0; i < segs; i++) {
    const theta = (i / segs) * Math.PI * 2; // +PI/2 = front (+Z), -PI/2 = back (-Z)
    const front01 = 0.5 * (1 + Math.sin(theta));
    const y = 0.445 - 0.031 * Math.pow(front01, 1.75);
    const surf = sampleFemaleNeckChestSurface(y);
    // Seat chain centerline just ~1.4mm outside skin so the 3.6mm tube rests completely flush
    const pad = 0.0014;
    pts.push(new THREE.Vector3(
      Math.cos(theta) * (surf.rx + pad),
      y,
      Math.sin(theta) * (surf.rz + pad)
    ));
  }
  const curve = new THREE.CatmullRomCurve3(pts, true);
  const geo = new THREE.TubeGeometry(curve, 44, 0.0036, 8, true);
  geo.computeVertexNormals();
  return geo;
}

function createFittedDressStrapGeometry(sideSign) {
  // Tailored sleeveless dress strap hugging the collarbone/shoulder contour flush with zero floating gap
  const x = sideSign * 0.094;
  const sampleZ = (y) => {
    const surf = sampleFemaleNeckChestSurface(y);
    const ratio = clamp(Math.abs(x) / Math.max(1e-4, surf.rx), 0, 0.995);
    return surf.rz * Math.sqrt(Math.max(0, 1 - ratio * ratio));
  };
  const pts = [
    new THREE.Vector3(x, 0.354,  sampleZ(0.354) + 0.002),
    new THREE.Vector3(x, 0.388,  sampleZ(0.388) + 0.002),
    new THREE.Vector3(x, 0.412,  sampleZ(0.412) + 0.002),
    new THREE.Vector3(x, 0.426,  sampleZ(0.426) + 0.001),
    new THREE.Vector3(x, 0.4315, 0.000),
    new THREE.Vector3(x, 0.426, -(sampleZ(0.426) + 0.001)),
    new THREE.Vector3(x, 0.412, -(sampleZ(0.412) + 0.002)),
    new THREE.Vector3(x, 0.388, -(sampleZ(0.388) + 0.002)),
    new THREE.Vector3(x, 0.354, -(sampleZ(0.354) + 0.002)),
  ];
  const curve = new THREE.CatmullRomCurve3(pts, false);
  const geo = new THREE.TubeGeometry(curve, 22, 0.0095, 8, false);
  const pos = geo.attributes.position;
  const c = new THREE.Vector3();
  const rings = 23;
  const vpr = 9;
  for (let i = 0; i < rings; i++) {
    curve.getPointAt(i / 22, c);
    for (let j = 0; j < vpr; j++) {
      const idx = i * vpr + j;
      // Flatten ribbon cleanly onto the skin while keeping stylish strap width across X
      pos.setXYZ(
        idx,
        c.x + (pos.getX(idx) - c.x) * 1.45,
        c.y + (pos.getY(idx) - c.y) * 0.42,
        c.z + (pos.getZ(idx) - c.z) * 0.48
      );
    }
  }
  geo.computeVertexNormals();
  return geo;
}

function createSculptedDeltoidGeometry(isFemale) {
  // Sculpted anatomical deltoid cap overlapping smoothly into torso shoulder & tapering into upper arm
  const pts = isFemale
    ? [
        new THREE.Vector2(0.0295, -0.072),
        new THREE.Vector2(0.0335, -0.048),
        new THREE.Vector2(0.0375, -0.022),
        new THREE.Vector2(0.0398,  0.000),
        new THREE.Vector2(0.0375,  0.018),
        new THREE.Vector2(0.0295,  0.031),
        new THREE.Vector2(0.0165,  0.038),
        new THREE.Vector2(0.0000,  0.0405),
      ]
    : [
        new THREE.Vector2(0.0465, -0.078),
        new THREE.Vector2(0.0515, -0.048),
        new THREE.Vector2(0.0565, -0.018),
        new THREE.Vector2(0.0590,  0.006),
        new THREE.Vector2(0.0530,  0.030),
        new THREE.Vector2(0.0345,  0.048),
        new THREE.Vector2(0.0000,  0.0540),
      ];
  const geo = new THREE.LatheGeometry(pts, 18);
  geo.scale(1.05, 1.0, 0.94);
  geo.computeVertexNormals();
  return geo;
}

function createSculptedDressSkirtGeometry(style = 'slit') {
  let pts;
  if (style === 'flared') {
    // Flared A-line cocktail skirt with graceful hem flow
    pts = [
      new THREE.Vector2(0.108,  0.072),
      new THREE.Vector2(0.138,  0.012),
      new THREE.Vector2(0.156, -0.052),
      new THREE.Vector2(0.174, -0.145),
      new THREE.Vector2(0.205, -0.265),
      new THREE.Vector2(0.242, -0.375),
    ];
  } else if (style === 'sheath') {
    // Chic fitted Parisian cocktail sheath hugging hourglass hips
    pts = [
      new THREE.Vector2(0.106,  0.072),
      new THREE.Vector2(0.140,  0.008),
      new THREE.Vector2(0.156, -0.062),
      new THREE.Vector2(0.150, -0.175),
      new THREE.Vector2(0.142, -0.305),
      new THREE.Vector2(0.148, -0.415),
    ];
  } else {
    // Glamorous fitted-to-flared evening midi skirt with high thigh slit
    pts = [
      new THREE.Vector2(0.108,  0.072),
      new THREE.Vector2(0.142,  0.008),
      new THREE.Vector2(0.158, -0.065),
      new THREE.Vector2(0.154, -0.175),
      new THREE.Vector2(0.172, -0.320),
      new THREE.Vector2(0.204, -0.465),
    ];
  }

  const geo = new THREE.LatheGeometry(pts, 36);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const ang = Math.atan2(z, x); // +Z front => PI/2

    // Elliptical contoured hips
    x *= 1.12;
    z *= 0.86;

    // Subtle sculpted rear hip fullness
    const backFactor = Math.max(0, -Math.sin(ang));
    const hipEnv = Math.exp(-Math.pow((y + 0.04) / 0.085, 2));
    z -= backFactor * hipEnv * 0.022;

    // Soft organic fabric pleats/ripples toward the hem
    const hemT = clamp((0.02 - y) / 0.44, 0, 1);
    const pleatFreq = style === 'flared' ? 10 : 7;
    const pleatAmp = style === 'flared' ? 0.015 : (style === 'sheath' ? 0.004 : 0.009);
    const ripple = Math.sin(ang * pleatFreq) * pleatAmp * hemT * hemT;
    const r = Math.hypot(x, z) || 1;
    x += (x / r) * ripple;
    z += (z / r) * ripple;

    // Stylish curved high side-front thigh slit (lifts hem cleanly on front-right thigh!)
    if (style === 'slit' && y < -0.10) {
      const slitCenter = Math.PI * 0.34; // front-right leg reveal
      const dAng = Math.abs(wrapAngle(ang - slitCenter));
      if (dAng < 0.42) {
        const slitFactor = Math.pow(Math.cos((dAng / 0.42) * Math.PI * 0.5), 1.6);
        const lift = slitFactor * clamp((-0.10 - y) / 0.36, 0, 1) * 0.24;
        y += lift;
      }
    }

    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

function createMaleBlazerTorsoGeometry() {
  // Athletic V-taper tailored suit jacket torso
  const pts = [
    new THREE.Vector2(0.168, -0.020),
    new THREE.Vector2(0.160,  0.040),
    new THREE.Vector2(0.168,  0.140),
    new THREE.Vector2(0.194,  0.295),
    new THREE.Vector2(0.214,  0.415),
    new THREE.Vector2(0.196,  0.468),
    new THREE.Vector2(0.118,  0.490),
  ];
  const geo = new THREE.LatheGeometry(pts, 24);
  geo.scale(1.08, 1.0, 0.78);
  geo.computeVertexNormals();
  return geo;
}

function createLatheLimbGeometry(radiiPairs, segs = 14) {
  const pts = radiiPairs.map(([r, y]) => new THREE.Vector2(r, y));
  const geo = new THREE.LatheGeometry(pts, segs);
  geo.computeVertexNormals();
  return geo;
}

function createSculptedHandGeometry(isFemale) {
  // Graceful tapered palm + softly curved fingers silhouette
  const s = isFemale ? 0.88 : 1.08;
  const pts = [
    new THREE.Vector2(0.002, -0.056 * s),
    new THREE.Vector2(0.014 * s, -0.044 * s),
    new THREE.Vector2(0.022 * s, -0.020 * s),
    new THREE.Vector2(0.023 * s,  0.004 * s),
    new THREE.Vector2(0.019 * s,  0.022 * s),
    new THREE.Vector2(0.006 * s,  0.028 * s),
  ];
  const geo = new THREE.LatheGeometry(pts, 12);
  geo.scale(0.62, 1.0, 1.15);
  geo.computeVertexNormals();
  return geo;
}

function createTaperedHairRibbon(curvePoints, baseRadius, tipRadius, tubularSegs = 16, radialSegs = 8) {
  const curve = new THREE.CatmullRomCurve3(curvePoints);
  const geo = new THREE.TubeGeometry(curve, tubularSegs, 1.0, radialSegs, false);
  const pos = geo.attributes.position;
  const rings = tubularSegs + 1;
  const vertsPerRing = radialSegs + 1;
  const center = new THREE.Vector3();

  for (let i = 0; i < rings; i++) {
    const u = i / tubularSegs;
    curve.getPointAt(u, center);
    // Smooth swell near root-mid, graceful taper to delicate pointed hair tip
    const swell = Math.sin(Math.min(1, u * 1.15) * Math.PI * 0.5);
    const radius = baseRadius * (1 - u * 0.72) * (0.72 + 0.34 * swell) + tipRadius * u;
    for (let j = 0; j < vertsPerRing; j++) {
      const idx = i * vertsPerRing + j;
      const vx = pos.getX(idx) - center.x;
      const vy = pos.getY(idx) - center.y;
      const vz = pos.getZ(idx) - center.z;
      pos.setXYZ(
        idx,
        center.x + vx * radius * 1.25,
        center.y + vy * radius * 0.92,
        center.z + vz * radius * 0.82
      );
    }
  }
  geo.computeVertexNormals();
  return geo;
}

function createSculptedBobGeometry() {
  // Smooth Parisian chin-length bob hugging temples & curving softly inward at the jawline.
  // Ordered bottom-to-top for outward-facing LatheGeometry normals, tapering seamlessly inside
  // the rounded femHairCrown dome (y_local > 0.01) to a closed apex with zero open top rim.
  const pts = [
    new THREE.Vector2(0.076, -0.114),
    new THREE.Vector2(0.094, -0.098),
    new THREE.Vector2(0.105, -0.068),
    new THREE.Vector2(0.106, -0.028),
    new THREE.Vector2(0.101,  0.004),
    new THREE.Vector2(0.094,  0.026),
    new THREE.Vector2(0.084,  0.046),
    new THREE.Vector2(0.066,  0.068),
    new THREE.Vector2(0.036,  0.084),
    new THREE.Vector2(0.000,  0.090),
  ];
  // In Three.js LatheGeometry: x = r*sin(phi), z = r*cos(phi), so phi=0 is +Z (front face)
  // and phi=PI is -Z (back of head). Open [-0.36*PI, +0.36*PI] around +Z to keep the entire
  // front face cleanly exposed while wrapping ~230 deg around both sides and the back.
  const halfFaceGap = Math.PI * 0.36;
  const geo = new THREE.LatheGeometry(pts, 28, halfFaceGap, Math.PI * 2 - halfFaceGap * 2);
  geo.scale(0.96, 1.0, 1.02);
  geo.computeVertexNormals();
  return geo;
}

function buildLayeredHair(style, hairMat, accentMat, sharedGeo) {
  const hairGroup = new THREE.Group();

  if (style === 'waves') {
    // Sleek sculpted crown cap seated tightly against the temples
    const crown = new THREE.Mesh(sharedGeo.femHairCrown, hairMat);
    crown.position.set(0, 0.172, -0.012);
    crown.scale.set(0.95, 1.05, 1.02);
    hairGroup.add(crown);

    // Soft side-parted framing bangs sweeping snugly across forehead & temples
    const bangL = new THREE.Mesh(sharedGeo.bangWaveL, hairMat);
    const bangR = new THREE.Mesh(sharedGeo.bangWaveR, hairMat);
    hairGroup.add(bangL, bangR);

    // Layered cascading Hollywood waves flowing down back & over shoulders
    for (const waveGeo of sharedGeo.longWaveStrands) {
      hairGroup.add(new THREE.Mesh(waveGeo, hairMat));
    }
  } else if (style === 'ponytail') {
    // Sleek pulled-back crown + delicate face-framing front wisps tucked cleanly to temples
    const crown = new THREE.Mesh(sharedGeo.femHairCrown, hairMat);
    crown.position.set(0, 0.173, -0.009);
    crown.scale.set(0.94, 1.05, 1.01);
    hairGroup.add(crown);

    const wispL = new THREE.Mesh(sharedGeo.wispL, hairMat);
    const wispR = new THREE.Mesh(sharedGeo.wispR, hairMat);
    hairGroup.add(wispL, wispR);

    // Chic gold hair tie ring at high ponytail crown anchor
    const tie = new THREE.Mesh(sharedGeo.hairTie, accentMat);
    tie.position.set(0, 0.228, -0.088);
    tie.rotation.x = 0.65;
    hairGroup.add(tie);

    const knot = new THREE.Mesh(sharedGeo.hairKnot, hairMat);
    knot.position.set(0, 0.224, -0.092);
    hairGroup.add(knot);

    // Multi-strand arched high ponytail flowing gracefully down the back
    for (const ptGeo of sharedGeo.ponytailStrands) {
      hairGroup.add(new THREE.Mesh(ptGeo, hairMat));
    }
  } else if (style === 'bob') {
    // Chic sculpted French bob framing the cheekbones with inward curl + swept bangs
    const crown = new THREE.Mesh(sharedGeo.femHairCrown, hairMat);
    crown.position.set(0, 0.173, -0.011);
    crown.scale.set(0.96, 1.05, 1.02);
    hairGroup.add(crown);

    const bobShell = new THREE.Mesh(sharedGeo.bobShell, hairMat);
    bobShell.position.set(0, 0.173, -0.011);
    hairGroup.add(bobShell);

    const bangL = new THREE.Mesh(sharedGeo.bangWaveL, hairMat);
    const bangR = new THREE.Mesh(sharedGeo.bangWaveR, hairMat);
    hairGroup.add(bangL, bangR);
  } else {
    // Groomed stylish men's short cut with swept quiff volume
    const crown = new THREE.Mesh(sharedGeo.maleHairCrown, hairMat);
    crown.position.set(0, 0.178, -0.012);
    crown.scale.set(1.01, 1.05, 1.04);
    const quiff = new THREE.Mesh(sharedGeo.maleQuiff, hairMat);
    quiff.position.set(0.010, 0.236, 0.024);
    quiff.rotation.set(-0.18, 0.15, -0.14);
    hairGroup.add(crown, quiff);
  }

  return hairGroup;
}

// ---------------------------------------------------------------------------
// Upgraded Sculpted Stylized Bar Patrons (4 Chic Women + 2 Men + 1 AI Opponent)
// ---------------------------------------------------------------------------
function buildPatronMesh(spec, sharedGeo, shadowMat) {
  const root = new THREE.Group();
  root.name = `BarPatron_${spec.name}`;

  const skinMat = new THREE.MeshPhysicalMaterial({
    color: spec.skinColor,
    roughness: spec.isFemale ? 0.46 : 0.54,
    metalness: 0.01,
    sheen: spec.isFemale ? 0.26 : 0.14,
    sheenRoughness: 0.72,
    sheenColor: new THREE.Color(0xffd6c2),
    clearcoat: spec.isFemale ? 0.06 : 0.02,
    clearcoatRoughness: 0.48,
  });

  // High-res procedural Canvas facial texture (eyes, catchlights, lashes, brows, blush, lips)
  const faceTex = createPatronFaceTexture({
    isFemale: spec.isFemale,
    skinColor: spec.skinColor,
    hairColor: spec.hairColor,
    eyeColor: spec.eyeColor,
    lipColor: spec.lipColor,
    blushColor: spec.blushColor,
    eyeshadowColor: spec.eyeshadowColor,
    beautyMark: !!spec.beautyMark,
    stubble: !spec.isFemale,
  });
  const faceMat = new THREE.MeshPhysicalMaterial({
    map: faceTex,
    roughness: spec.isFemale ? 0.42 : 0.52,
    metalness: 0.01,
    sheen: spec.isFemale ? 0.24 : 0.12,
    sheenRoughness: 0.70,
    sheenColor: new THREE.Color(0xffd8c6),
    clearcoat: spec.isFemale ? 0.08 : 0.02,
    clearcoatRoughness: 0.40,
  });

  // Glossy multi-tonal hair material with combed strand highlights
  const hairTex = createHairStrandTexture(spec.hairColor, spec.hairHighlight);
  const hairMat = new THREE.MeshPhysicalMaterial({
    map: hairTex,
    color: 0xffffff,
    roughness: spec.isFemale ? 0.34 : 0.46,
    metalness: 0.06,
    sheen: spec.isFemale ? 0.72 : 0.30,
    sheenRoughness: 0.40,
    sheenColor: new THREE.Color(spec.hairHighlight || 0xd6b08c),
    clearcoat: spec.isFemale ? 0.24 : 0.08,
    clearcoatRoughness: 0.34,
    side: THREE.DoubleSide,
  });

  // Luxury satin / velvet / wool fabric textures with physical sheen
  const fabricStyle = spec.fabricStyle || (spec.isFemale ? 'satin' : 'wool');
  const fabricTex = createFabricSheenTexture({
    style: fabricStyle,
    color: spec.outfitColor,
    accentColor: spec.accentColor || 0xffffff,
  });
  const isVelvet = fabricStyle === 'velvet';
  const outfitMat = new THREE.MeshPhysicalMaterial({
    map: fabricTex.map,
    roughnessMap: fabricTex.roughnessMap,
    color: 0xffffff,
    roughness: isVelvet ? 0.72 : (spec.isFemale ? 0.28 : 0.68),
    metalness: spec.isFemale ? (isVelvet ? 0.04 : 0.10) : 0.03,
    sheen: spec.isFemale ? (isVelvet ? 0.92 : 0.68) : 0.22,
    sheenRoughness: isVelvet ? 0.42 : 0.38,
    sheenColor: new THREE.Color(spec.accentColor || 0xffffff),
    clearcoat: spec.isFemale && !isVelvet ? 0.18 : 0.0,
    clearcoatRoughness: 0.32,
    side: THREE.DoubleSide,
  });

  const secondaryMat = new THREE.MeshStandardMaterial({
    color: spec.secondaryColor || 0x1a1a1e,
    roughness: 0.65,
    metalness: 0.04,
  });
  const shoeMat = new THREE.MeshPhysicalMaterial({
    color: spec.shoeColor || 0x151315,
    roughness: 0.18,
    metalness: 0.08,
    clearcoat: 0.85,
    clearcoatRoughness: 0.15,
  });
  const goldAccentMat = new THREE.MeshPhysicalMaterial({
    color: 0xe3bf6e,
    roughness: 0.20,
    metalness: 0.92,
    clearcoat: 0.4,
  });
  const pearlMat = new THREE.MeshPhysicalMaterial({
    color: 0xfef8ef,
    roughness: 0.14,
    metalness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    sheen: 0.65,
    sheenColor: new THREE.Color(0xfff0dd),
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

  // --- Articulated Sculpted Legs (Left & Right) ---
  function makeLeg(sideSign) {
    const hipPivot = new THREE.Group();
    const hipOffset = spec.isFemale ? 0.082 : 0.106;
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

    // Smooth rounded knee cap blends thigh -> calf seamlessly when walking/bending
    const kneeCap = new THREE.Mesh(
      spec.isFemale ? sharedGeo.femKneeJoint : sharedGeo.maleKneeJoint,
      legMat
    );
    kneePivot.add(kneeCap);

    const calf = new THREE.Mesh(
      spec.isFemale ? sharedGeo.femCalf : sharedGeo.maleCalf,
      legMat
    );
    calf.position.y = -lowerLen * 0.5;
    kneePivot.add(calf);

    const foot = new THREE.Group();
    foot.position.y = -lowerLen;
    if (spec.isFemale) {
      // Chic sculpted pointed-toe stiletto heels with arched sole & delicate ankle strap
      const vamp = new THREE.Mesh(sharedGeo.heelVamp, shoeMat);
      vamp.position.set(0, -0.056, 0.044);
      vamp.rotation.x = 0.24;
      const heelCup = new THREE.Mesh(sharedGeo.heelCup, shoeMat);
      heelCup.position.set(0, -0.020, -0.018);
      const stiletto = new THREE.Mesh(sharedGeo.stiletto, shoeMat);
      stiletto.position.set(0, -0.046, -0.026);
      const ankleStrap = new THREE.Mesh(sharedGeo.ankleStrap, shoeMat);
      ankleStrap.position.set(0, 0.018, -0.004);
      const buckle = new THREE.Mesh(sharedGeo.earStud, goldAccentMat);
      buckle.position.set(sideSign * 0.026, 0.018, -0.002);
      foot.add(vamp, heelCup, stiletto, ankleStrap, buckle);
    } else {
      const loafer = new THREE.Mesh(sharedGeo.maleShoe, shoeMat);
      loafer.position.set(0, -0.040, 0.040);
      foot.add(loafer);
    }
    kneePivot.add(foot);

    return { hipPivot, kneePivot, foot };
  }

  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);
  pelvis.add(leftLeg.hipPivot, rightLeg.hipPivot);

  // --- Sculpted Cocktail / Evening Skirt or Tailored Trousers Hip ---
  let skirtMesh = null;
  if (spec.isFemale) {
    const skirtKey = spec.skirtStyle === 'flared'
      ? 'dressSkirtFlared'
      : (spec.skirtStyle === 'sheath' ? 'dressSkirtSheath' : 'dressSkirtSlit');
    skirtMesh = new THREE.Mesh(sharedGeo[skirtKey], outfitMat);
    skirtMesh.position.y = 0.01;
    pelvis.add(skirtMesh);
  } else {
    const hipBox = new THREE.Mesh(sharedGeo.malePelvis, secondaryMat);
    hipBox.position.y = 0.01;
    pelvis.add(hipBox);
  }

  // --- Sculpted Hourglass Upper Torso / Tailored Blazer ---
  const torso = new THREE.Group();
  torso.position.y = 0.05;
  pelvis.add(torso);

  if (spec.isFemale) {
    const bodice = new THREE.Mesh(
      spec.offShoulder ? sharedGeo.femBodiceOffShoulder : sharedGeo.femBodiceFitted,
      outfitMat
    );
    torso.add(bodice);

    // Continuous smooth bare décolletage, collarbones & sculpted shoulder slopes
    const decol = new THREE.Mesh(sharedGeo.femDecolletage, skinMat);
    torso.add(decol);

    // Torso-side sculpted shoulder bridges blend collarbone/trapezius seamlessly into arm deltoids
    for (const sideSign of [-1, 1]) {
      const shBridge = new THREE.Mesh(sharedGeo.femShoulderBridge, skinMat);
      shBridge.position.set(sideSign * 0.128, 0.390, -0.003);
      shBridge.rotation.z = -sideSign * 0.24;
      torso.add(shBridge);
    }

    if (!spec.offShoulder) {
      // Tailored sleeveless dress straps seated flush over the collarbone/shoulders
      const strapL = new THREE.Mesh(sharedGeo.femStrapL, outfitMat);
      const strapR = new THREE.Mesh(sharedGeo.femStrapR, outfitMat);
      torso.add(strapL, strapR);
    }

    // Delicate metallic gold waist sash hugging the cinched hourglass waist
    const belt = new THREE.Mesh(sharedGeo.beltRing, goldAccentMat);
    belt.position.y = 0.078;
    belt.scale.set(1.06, 1.0, 0.80);
    torso.add(belt);

    // Fitted collarbone necklace + luminous pearl or gold gem pendant seated flush on collarbone/base of neck
    const necklace = new THREE.Mesh(
      sharedGeo.necklace,
      spec.jewelryStyle === 'pearl' ? pearlMat : goldAccentMat
    );
    torso.add(necklace);

    const pendant = new THREE.Mesh(
      sharedGeo.pendant,
      spec.jewelryStyle === 'pearl' ? pearlMat : goldAccentMat
    );
    pendant.position.set(0, 0.406, 0.0965);
    torso.add(pendant);
  } else {
    const chest = new THREE.Mesh(sharedGeo.maleTorso, outfitMat);
    torso.add(chest);
    for (const sideSign of [-1, 1]) {
      const shPad = new THREE.Mesh(sharedGeo.maleShoulderBridge, outfitMat);
      shPad.position.set(sideSign * 0.186, 0.438, -0.002);
      shPad.rotation.z = -sideSign * 0.16;
      torso.add(shPad);
    }
    const shirtFront = new THREE.Mesh(sharedGeo.shirtV, new THREE.MeshStandardMaterial({
      color: spec.shirtColor || 0xf2eee6,
      roughness: 0.72,
    }));
    shirtFront.position.set(0, 0.36, 0.132);
    const belt = new THREE.Mesh(sharedGeo.maleBelt, shoeMat);
    belt.position.y = 0.005;
    torso.add(shirtFront, belt);

    const tieMat = new THREE.MeshStandardMaterial({
      color: spec.tieColor || 0x6b1c26,
      roughness: 0.40,
    });
    const tie = new THREE.Mesh(sharedGeo.tie, tieMat);
    tie.position.set(0, 0.32, 0.146);
    torso.add(tie);

    const lapelL = new THREE.Mesh(sharedGeo.lapel, outfitMat);
    lapelL.position.set(-0.072, 0.365, 0.142);
    lapelL.rotation.z = 0.22;
    const lapelR = new THREE.Mesh(sharedGeo.lapel, outfitMat);
    lapelR.position.set(0.072, 0.365, 0.142);
    lapelR.rotation.z = -0.22;
    torso.add(lapelL, lapelR);

    if (spec.isOpponent) {
      const pocketSquare = new THREE.Mesh(sharedGeo.pocketSquare, tieMat);
      pocketSquare.position.set(0.118, 0.372, 0.148);
      torso.add(pocketSquare);
    }
  }

  // --- Graceful Tapered Neck, Sculpted Head, High-Res Face & Layered Hair ---
  const headPivot = new THREE.Group();
  headPivot.position.y = spec.isFemale ? 0.442 : 0.495;
  torso.add(headPivot);

  const neck = new THREE.Mesh(
    spec.isFemale ? sharedGeo.femNeck : sharedGeo.maleNeck,
    skinMat
  );
  headPivot.add(neck);

  // Sculpted head mesh using high-res procedural facial Canvas texture
  const head = new THREE.Mesh(
    spec.isFemale ? sharedGeo.femHead : sharedGeo.maleHead,
    faceMat
  );
  head.position.y = 0.162;
  headPivot.add(head);

  // Subtle sculpted ears
  const earL = new THREE.Mesh(sharedGeo.ear, skinMat);
  earL.position.set(-0.083, 0.155, -0.004);
  earL.rotation.z = 0.16;
  const earR = new THREE.Mesh(sharedGeo.ear, skinMat);
  earR.position.set(0.083, 0.155, -0.004);
  earR.rotation.z = -0.16;
  headPivot.add(earL, earR);

  // Layered Sculpted Hair with silky strand highlights
  const hairGroup = buildLayeredHair(spec.hairStyle, hairMat, goldAccentMat, sharedGeo);
  headPivot.add(hairGroup);

  // Luminous Pearl & Gold Drop Earrings for women
  if (spec.isFemale) {
    const dropMat = spec.jewelryStyle === 'pearl' ? pearlMat : goldAccentMat;
    for (const sideSign of [-1, 1]) {
      const earring = new THREE.Group();
      earring.position.set(sideSign * 0.088, 0.138, 0.004);
      const stud = new THREE.Mesh(sharedGeo.earStud, goldAccentMat);
      const link = new THREE.Mesh(sharedGeo.earLink, goldAccentMat);
      link.position.y = -0.010;
      const drop = new THREE.Mesh(sharedGeo.earDrop, dropMat);
      drop.position.y = -0.022;
      earring.add(stud, link, drop);
      headPivot.add(earring);
    }
  }

  // --- Natural Articulated Tapered Arms & Sculpted Hands ---
  const shoulderY = spec.isFemale ? 0.388 : 0.436;
  const shoulderX = spec.isFemale ? 0.144 : 0.204;
  const sleeveMat = spec.isFemale ? (spec.offShoulder ? skinMat : outfitMat) : outfitMat;

  function makeArm(sideSign) {
    const shoulder = new THREE.Group();
    shoulder.position.set(sideSign * shoulderX, shoulderY, -0.003);
    torso.add(shoulder);

    // Sculpted anatomical deltoid cap overlaps smoothly into torso shoulder bridge & upper arm
    const deltoid = new THREE.Mesh(
      spec.isFemale ? sharedGeo.femShoulderJoint : sharedGeo.maleShoulderJoint,
      spec.isFemale ? skinMat : outfitMat
    );
    deltoid.position.set(-sideSign * (spec.isFemale ? 0.004 : 0.005), 0.002, 0);
    shoulder.add(deltoid);

    const upper = new THREE.Mesh(
      spec.isFemale ? sharedGeo.femArm : sharedGeo.maleArm,
      spec.isFemale ? skinMat : sleeveMat
    );
    upper.position.y = -0.135;
    shoulder.add(upper);

    const elbow = new THREE.Group();
    elbow.position.y = -0.265;
    shoulder.add(elbow);

    const elbowJoint = new THREE.Mesh(
      spec.isFemale ? sharedGeo.femElbowJoint : sharedGeo.maleElbowJoint,
      spec.isFemale ? skinMat : outfitMat
    );
    elbow.add(elbowJoint);

    const fore = new THREE.Mesh(
      spec.isFemale ? sharedGeo.femForearm : sharedGeo.maleForearm,
      spec.isOpponent || !spec.isFemale ? outfitMat : skinMat
    );
    fore.position.y = -0.122;
    elbow.add(fore);

    const wrist = new THREE.Group();
    wrist.position.y = -0.244;
    elbow.add(wrist);

    const hand = new THREE.Mesh(
      spec.isFemale ? sharedGeo.femHand : sharedGeo.maleHand,
      skinMat
    );
    hand.position.y = -0.012;
    wrist.add(hand);

    if (spec.isFemale) {
      const bracelet = new THREE.Mesh(sharedGeo.bracelet, goldAccentMat);
      bracelet.position.y = 0.018;
      wrist.add(bracelet);
    }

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

  // Attachable 3D Waiter Drink Tray (hidden unless carrying tray during sightline walk-past)
  const drinkTray = new THREE.Group();
  drinkTray.position.set(0, -0.022, 0.095);
  drinkTray.rotation.x = Math.PI * 0.44;
  const trayPlate = new THREE.Mesh(
    new THREE.CylinderGeometry(0.165, 0.155, 0.012, 20),
    new THREE.MeshPhysicalMaterial({
      color: 0x261812,
      roughness: 0.28,
      metalness: 0.25,
      clearcoat: 0.72,
    })
  );
  const trayRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.164, 0.008, 8, 24).rotateX(Math.PI / 2),
    goldAccentMat
  );
  trayRim.position.y = 0.007;
  const trayGlassA = new THREE.Mesh(sharedGeo.rocksGlass, glassMat);
  trayGlassA.position.set(-0.058, 0.048, -0.024);
  const trayLiqA = new THREE.Mesh(
    sharedGeo.rocksLiquid,
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xd97706, emissiveIntensity: 0.35, roughness: 0.2 })
  );
  trayLiqA.position.set(-0.058, 0.036, -0.024);
  const trayGlassB = new THREE.Mesh(sharedGeo.rocksGlass, glassMat);
  trayGlassB.position.set(0.056, 0.048, 0.032);
  const trayLiqB = new THREE.Mesh(
    sharedGeo.rocksLiquid,
    new THREE.MeshStandardMaterial({ color: 0xf43f5e, emissive: 0xe11d48, emissiveIntensity: 0.38, roughness: 0.2 })
  );
  trayLiqB.position.set(0.056, 0.036, 0.032);
  drinkTray.add(trayPlate, trayRim, trayGlassA, trayLiqA, trayGlassB, trayLiqB);
  drinkTray.visible = false;
  rightArm.wrist.add(drinkTray);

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
    drinkTray,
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

  // 10. Sculpted Shared Geometries for 7 Animated Patrons (4 Chic Women + 2 Men + 1 AI Opponent)
  const longWaveStrands = [
    // Center & back cascading Hollywood waves
    createTaperedHairRibbon([
      new THREE.Vector3( 0.000,  0.235, -0.078),
      new THREE.Vector3( 0.012,  0.145, -0.116),
      new THREE.Vector3(-0.010,  0.040, -0.104),
      new THREE.Vector3( 0.012, -0.065, -0.122),
      new THREE.Vector3( 0.000, -0.165, -0.108),
    ], 0.046, 0.014, 16, 8),
    createTaperedHairRibbon([
      new THREE.Vector3(-0.048,  0.228, -0.062),
      new THREE.Vector3(-0.072,  0.138, -0.102),
      new THREE.Vector3(-0.062,  0.032, -0.092),
      new THREE.Vector3(-0.082, -0.068, -0.108),
      new THREE.Vector3(-0.068, -0.155, -0.092),
    ], 0.042, 0.012, 16, 8),
    createTaperedHairRibbon([
      new THREE.Vector3( 0.048,  0.228, -0.062),
      new THREE.Vector3( 0.072,  0.138, -0.102),
      new THREE.Vector3( 0.062,  0.032, -0.092),
      new THREE.Vector3( 0.082, -0.068, -0.108),
      new THREE.Vector3( 0.068, -0.155, -0.092),
    ], 0.042, 0.012, 16, 8),
    // Lush side-shoulder flowing waves hugging temples & framing the neck & collarbone
    createTaperedHairRibbon([
      new THREE.Vector3(-0.072,  0.210, -0.018),
      new THREE.Vector3(-0.092,  0.132, -0.026),
      new THREE.Vector3(-0.090,  0.038, -0.008),
      new THREE.Vector3(-0.104, -0.052,  0.010),
      new THREE.Vector3(-0.096, -0.118,  0.018),
    ], 0.031, 0.008, 14, 8),
    createTaperedHairRibbon([
      new THREE.Vector3( 0.072,  0.210, -0.018),
      new THREE.Vector3( 0.092,  0.132, -0.026),
      new THREE.Vector3( 0.090,  0.038, -0.008),
      new THREE.Vector3( 0.104, -0.052,  0.010),
      new THREE.Vector3( 0.096, -0.118,  0.018),
    ], 0.031, 0.008, 14, 8),
  ];

  const ponytailStrands = [
    createTaperedHairRibbon([
      new THREE.Vector3( 0.000,  0.228, -0.092),
      new THREE.Vector3( 0.004,  0.264, -0.140),
      new THREE.Vector3(-0.008,  0.195, -0.174),
      new THREE.Vector3( 0.010,  0.078, -0.160),
      new THREE.Vector3( 0.000, -0.048, -0.172),
    ], 0.038, 0.010, 16, 8),
    createTaperedHairRibbon([
      new THREE.Vector3(-0.012,  0.228, -0.094),
      new THREE.Vector3(-0.032,  0.252, -0.136),
      new THREE.Vector3(-0.042,  0.175, -0.162),
      new THREE.Vector3(-0.028,  0.068, -0.148),
      new THREE.Vector3(-0.038, -0.032, -0.158),
    ], 0.030, 0.008, 14, 7),
    createTaperedHairRibbon([
      new THREE.Vector3( 0.012,  0.228, -0.094),
      new THREE.Vector3( 0.032,  0.252, -0.136),
      new THREE.Vector3( 0.042,  0.175, -0.162),
      new THREE.Vector3( 0.028,  0.068, -0.148),
      new THREE.Vector3( 0.038, -0.032, -0.158),
    ], 0.030, 0.008, 14, 7),
  ];

  const sharedGeo = {
    shadowDisc:          new THREE.CircleGeometry(0.28, 16).rotateX(-Math.PI / 2),
    femThigh:            createLatheLimbGeometry([[0.038, -0.21], [0.045, -0.12], [0.056, 0.0], [0.065, 0.13], [0.068, 0.21]], 16),
    femCalf:             createLatheLimbGeometry([[0.023, -0.21], [0.027, -0.12], [0.042, 0.02], [0.045, 0.11], [0.038, 0.21]], 16),
    femKneeJoint:        new THREE.SphereGeometry(0.039, 12, 10),
    maleThigh:           createLatheLimbGeometry([[0.064, -0.22], [0.072, -0.06], [0.080, 0.12], [0.084, 0.22]], 14),
    maleCalf:            createLatheLimbGeometry([[0.048, -0.22], [0.056, -0.05], [0.064, 0.12], [0.062, 0.22]], 14),
    maleKneeJoint:       new THREE.SphereGeometry(0.062, 10, 8),
    heelVamp:            new THREE.ConeGeometry(0.030, 0.118, 12).rotateX(Math.PI * 0.5).scale(1.0, 0.52, 1.0),
    heelCup:             new THREE.SphereGeometry(0.027, 10, 8).scale(0.92, 0.85, 1.15),
    stiletto:            new THREE.CylinderGeometry(0.0065, 0.0042, 0.084, 8),
    ankleStrap:          new THREE.TorusGeometry(0.027, 0.0045, 6, 14).rotateX(Math.PI / 2),
    maleShoe:            new THREE.CapsuleGeometry(0.036, 0.115, 6, 12).rotateX(Math.PI * 0.5).scale(1.12, 0.78, 1.0),
    dressSkirtSlit:      createSculptedDressSkirtGeometry('slit'),
    dressSkirtFlared:    createSculptedDressSkirtGeometry('flared'),
    dressSkirtSheath:    createSculptedDressSkirtGeometry('sheath'),
    malePelvis:          new THREE.CylinderGeometry(0.168, 0.158, 0.15, 16).scale(1.06, 1.0, 0.82),
    femBodiceOffShoulder:createHourglassBodiceGeometry(true),
    femBodiceFitted:     createHourglassBodiceGeometry(false),
    femDecolletage:      createDecolletageGeometry(),
    femShoulderBridge:   new THREE.SphereGeometry(0.037, 14, 12).scale(1.12, 0.88, 0.94),
    maleShoulderBridge:  new THREE.SphereGeometry(0.056, 12, 10).scale(1.10, 0.90, 0.94),
    femStrapL:           createFittedDressStrapGeometry(-1),
    femStrapR:           createFittedDressStrapGeometry(1),
    beltRing:            new THREE.TorusGeometry(0.102, 0.0085, 8, 28).rotateX(Math.PI / 2),
    necklace:            createFittedNecklaceGeometry(),
    pendant:             new THREE.SphereGeometry(0.0090, 12, 10).scale(0.85, 1.20, 0.72),
    maleTorso:           createMaleBlazerTorsoGeometry(),
    shirtV:              new THREE.ConeGeometry(0.080, 0.19, 4).rotateZ(Math.PI),
    tie:                 new THREE.BoxGeometry(0.034, 0.21, 0.010),
    lapel:               new THREE.BoxGeometry(0.052, 0.19, 0.012),
    pocketSquare:        new THREE.BoxGeometry(0.042, 0.016, 0.010),
    maleBelt:            new THREE.CylinderGeometry(0.168, 0.168, 0.034, 18).scale(1.06, 1.0, 0.80),
    femNeck:             createTaperedNeckGeometry(true),
    maleNeck:            createTaperedNeckGeometry(false),
    femHead:             createSculptedHeadGeometry(true),
    maleHead:            createSculptedHeadGeometry(false),
    ear:                 new THREE.SphereGeometry(0.016, 10, 8).scale(0.45, 1.25, 0.78),
    earStud:             new THREE.SphereGeometry(0.0042, 8, 6),
    earLink:             new THREE.CylinderGeometry(0.0014, 0.0014, 0.014, 6),
    earDrop:             new THREE.SphereGeometry(0.0072, 10, 8).scale(0.88, 1.18, 0.88),
    femHairCrown:        new THREE.SphereGeometry(0.098, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.56),
    maleHairCrown:       new THREE.SphereGeometry(0.097, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.52),
    maleQuiff:           new THREE.SphereGeometry(0.058, 14, 10).scale(1.25, 0.55, 1.15),
    bangWaveL:           createTaperedHairRibbon([
      new THREE.Vector3(-0.010, 0.252,  0.044),
      new THREE.Vector3(-0.050, 0.228,  0.052),
      new THREE.Vector3(-0.081, 0.180,  0.032),
      new THREE.Vector3(-0.076, 0.118,  0.010),
    ], 0.019, 0.005, 12, 7),
    bangWaveR:           createTaperedHairRibbon([
      new THREE.Vector3( 0.010, 0.252,  0.044),
      new THREE.Vector3( 0.050, 0.228,  0.052),
      new THREE.Vector3( 0.081, 0.180,  0.032),
      new THREE.Vector3( 0.076, 0.118,  0.010),
    ], 0.019, 0.005, 12, 7),
    wispL:               createTaperedHairRibbon([
      new THREE.Vector3(-0.036, 0.236,  0.052),
      new THREE.Vector3(-0.068, 0.205,  0.045),
      new THREE.Vector3(-0.083, 0.156,  0.026),
      new THREE.Vector3(-0.071, 0.112,  0.016),
    ], 0.011, 0.003, 12, 6),
    wispR:               createTaperedHairRibbon([
      new THREE.Vector3( 0.036, 0.236,  0.052),
      new THREE.Vector3( 0.068, 0.205,  0.045),
      new THREE.Vector3( 0.083, 0.156,  0.026),
      new THREE.Vector3( 0.071, 0.112,  0.016),
    ], 0.011, 0.003, 12, 6),
    hairTie:             new THREE.TorusGeometry(0.036, 0.008, 8, 16),
    hairKnot:            new THREE.SphereGeometry(0.042, 12, 10),
    longWaveStrands,
    ponytailStrands,
    bobShell:            createSculptedBobGeometry(),
    femShoulderJoint:    createSculptedDeltoidGeometry(true),
    maleShoulderJoint:   createSculptedDeltoidGeometry(false),
    femElbowJoint:       new THREE.SphereGeometry(0.025, 10, 8),
    maleElbowJoint:      new THREE.SphereGeometry(0.040, 10, 8),
    femArm:              createLatheLimbGeometry([[0.024, -0.135], [0.026, -0.04], [0.0305, 0.06], [0.0345, 0.132], [0.028, 0.146]], 14),
    femForearm:          createLatheLimbGeometry([[0.017, -0.122], [0.021, -0.02], [0.025, 0.08], [0.024, 0.122]], 14),
    maleArm:             createLatheLimbGeometry([[0.040, -0.135], [0.044, 0.0], [0.051, 0.132], [0.042, 0.148]], 12),
    maleForearm:         createLatheLimbGeometry([[0.030, -0.122], [0.035, 0.0], [0.040, 0.122]], 12),
    femHand:             createSculptedHandGeometry(true),
    maleHand:            createSculptedHandGeometry(false),
    bracelet:            new THREE.TorusGeometry(0.022, 0.0042, 6, 14).rotateX(Math.PI / 2),
    clutch:              new THREE.BoxGeometry(0.105, 0.052, 0.024),
    phone:               new THREE.BoxGeometry(0.046, 0.088, 0.008),
    phoneScreen:         new THREE.PlaneGeometry(0.038, 0.074),
    glassBase:           new THREE.CylinderGeometry(0.028, 0.028, 0.006, 10),
    glassStem:           new THREE.CylinderGeometry(0.004, 0.004, 0.08, 6),
    martiniBowl:         new THREE.ConeGeometry(0.042, 0.056, 12, 1, true).rotateX(Math.PI),
    martiniLiquid:       new THREE.ConeGeometry(0.034, 0.038, 10).rotateX(Math.PI),
    rocksGlass:          new THREE.CylinderGeometry(0.034, 0.030, 0.082, 12),
    rocksLiquid:         new THREE.CylinderGeometry(0.029, 0.027, 0.046, 10),
  };

  // 7 Distinct Stylish Patrons on staggered perimeter patrol loops.
  // Every waypoint is outside the 12ft snooker clearance envelope and clear of furniture.
  // North lane z = -3.58 (between barstools), south lane z = +3.55, side lanes x = +/-5.40.
  const patronConfigs = [
    {
      name: 'Elena',
      isFemale: true,
      skinColor: 0xe8bea0,
      hairColor: 0x241612,
      hairHighlight: 0x7c5038,
      hairStyle: 'waves',
      eyeColor: '#5c3c24',
      lipColor: '#c02848',
      blushColor: '#eb7a8d',
      eyeshadowColor: '#72444e',
      beautyMark: true,
      fabricStyle: 'satin',
      skirtStyle: 'slit',
      jewelryStyle: 'pearl',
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
      skinColor: 0xf0c9ad,
      hairColor: 0xc99a56,
      hairHighlight: 0xfbe2a8,
      hairStyle: 'ponytail',
      eyeColor: '#2d6e5a',
      lipColor: '#d05468',
      blushColor: '#f28c98',
      eyeshadowColor: '#7a5c44',
      fabricStyle: 'velvet',
      skirtStyle: 'flared',
      jewelryStyle: 'gold',
      outfitColor: 0x0f5f4c,
      accentColor: 0x5eead4,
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
      skinColor: 0xe0ae8e,
      hairColor: 0x5c2c1d,
      hairHighlight: 0xa86042,
      hairStyle: 'bob',
      eyeColor: '#365884',
      lipColor: '#b43248',
      blushColor: '#e67888',
      eyeshadowColor: '#5c4654',
      fabricStyle: 'velvet',
      skirtStyle: 'sheath',
      jewelryStyle: 'pearl',
      outfitColor: 0x16171d,
      accentColor: 0xe5c158,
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
      skinColor: 0xc48c6b,
      hairColor: 0x151216,
      hairHighlight: 0x5c4866,
      hairStyle: 'ponytail',
      eyeColor: '#482d1f',
      lipColor: '#a62c52',
      blushColor: '#d96c84',
      eyeshadowColor: '#663c5e',
      fabricStyle: 'satin',
      skirtStyle: 'slit',
      jewelryStyle: 'gold',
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
      v5Mode: null,
      returnTarget: null,
      celebYieldTarget: null,
    };
  });

  const opponent = patrons.find(p => p.isOpponent) || patrons[patrons.length - 1];

  // -------------------------------------------------------------------------
  // v5 Visual FX Rigs: 3D Hearts & Champagne Gold Sparkles + Club Spotlight Sweep
  // -------------------------------------------------------------------------
  const heartGlowTex = createHeartGlowTexture();
  const sparkleTex = createSparkleTexture();
  const heart3DGeo = create3DHeartGeometry();

  const celebFxGroup = new THREE.Group();
  celebFxGroup.name = 'CelebrationHeartsAndSparkles';
  group.add(celebFxGroup);

  const MAX_HEARTS = 16;
  const heartParticles = [];
  const heartColors = [0xff2e6b, 0xff4d88, 0xff1750, 0xff6b9d];
  for (let i = 0; i < MAX_HEARTS; i++) {
    const colHex = heartColors[i % heartColors.length];
    const hMat = new THREE.MeshStandardMaterial({
      color: colHex,
      emissive: colHex,
      emissiveIntensity: 1.45,
      roughness: 0.22,
      metalness: 0.12,
      transparent: true,
      opacity: 0,
    });
    const mesh = new THREE.Mesh(heart3DGeo, hMat);
    mesh.visible = false;
    mesh.renderOrder = 10;

    const haloMat = new THREE.SpriteMaterial({
      map: heartGlowTex,
      color: 0xff7aa8,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const halo = new THREE.Sprite(haloMat);
    halo.scale.setScalar(0.16);
    mesh.add(halo);

    celebFxGroup.add(mesh);
    heartParticles.push({
      mesh,
      halo,
      active: false,
      age: 0,
      life: 1.8,
      vx: 0,
      vy: 0,
      vz: 0,
      spinY: 0,
      driftPhase: i * 1.17,
      baseScale: 1.0,
    });
  }

  const MAX_SPARKLES = 44;
  const sparkleParticles = [];
  for (let i = 0; i < MAX_SPARKLES; i++) {
    const isChampagne = i % 5 !== 0;
    const sMat = new THREE.SpriteMaterial({
      map: sparkleTex,
      color: isChampagne ? 0xffe299 : 0xff9ec2,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(sMat);
    sprite.visible = false;
    sprite.renderOrder = 11;
    celebFxGroup.add(sprite);
    sparkleParticles.push({
      sprite,
      active: false,
      age: 0,
      life: 1.2,
      vx: 0,
      vy: 0,
      vz: 0,
      baseScale: 0.08,
      twinklePhase: i * 2.13,
    });
  }
  let heartCursor = 0;
  let sparkleCursor = 0;

  function spawnHeart3D(ox, oy, oz, towardX, towardY, towardZ, scale = 1.0) {
    const hp = heartParticles[heartCursor];
    heartCursor = (heartCursor + 1) % MAX_HEARTS;

    const dx = towardX - ox;
    const dy = towardY - oy;
    const dz = towardZ - oz;
    const len = Math.max(0.2, Math.hypot(dx, dy, dz));
    const speed = 0.62 + Math.random() * 0.34;

    hp.active = true;
    hp.age = 0;
    hp.life = 1.55 + Math.random() * 0.55;
    hp.vx = (dx / len) * speed + (Math.random() - 0.5) * 0.24;
    hp.vy = (dy / len) * speed + 0.14 + Math.random() * 0.18;
    hp.vz = (dz / len) * speed + (Math.random() - 0.5) * 0.18;
    hp.spinY = (Math.random() - 0.5) * 3.4;
    hp.baseScale = (0.75 + Math.random() * 0.65) * scale;
    hp.mesh.position.set(ox, oy, oz);
    hp.mesh.rotation.set(0, Math.atan2(dx, dz), (Math.random() - 0.5) * 0.25);
    hp.mesh.scale.setScalar(0.01);
    hp.mesh.material.opacity = 0;
    hp.halo.material.opacity = 0;
    hp.mesh.visible = true;
  }

  function spawnSparkle(ox, oy, oz, vx, vy, vz, scale = 0.09, life = 1.15, tintHex = 0xffe299) {
    const sp = sparkleParticles[sparkleCursor];
    sparkleCursor = (sparkleCursor + 1) % MAX_SPARKLES;

    sp.active = true;
    sp.age = 0;
    sp.life = life;
    sp.vx = vx;
    sp.vy = vy;
    sp.vz = vz;
    sp.baseScale = scale;
    sp.sprite.material.color.setHex(tintHex);
    sp.sprite.position.set(ox, oy, oz);
    sp.sprite.scale.setScalar(scale * 0.2);
    sp.sprite.material.opacity = 0;
    sp.sprite.visible = true;
  }

  function spawnCelebrationSparkleBurst(ox, oy, oz, towardX, towardZ, count = 18, goldOnly = false) {
    const dx = towardX - ox;
    const dz = towardZ - oz;
    const len = Math.max(0.2, Math.hypot(dx, dz));
    const ux = dx / len;
    const uz = dz / len;
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 0.22 + Math.random() * 0.55;
      const vx = Math.cos(ang) * spd + ux * (0.18 + Math.random() * 0.30);
      const vy = 0.14 + Math.random() * 0.45;
      const vz = Math.sin(ang) * spd + uz * (0.18 + Math.random() * 0.30);
      const tint = goldOnly || Math.random() < 0.72 ? 0xffdf85 : 0xff7eb3;
      spawnSparkle(
        ox + (Math.random() - 0.5) * 0.16,
        oy + (Math.random() - 0.5) * 0.16,
        oz + (Math.random() - 0.5) * 0.16,
        vx, vy, vz,
        0.075 + Math.random() * 0.085,
        0.95 + Math.random() * 0.75,
        tint
      );
    }
  }

  function spawnKissParticles(cs, hearts, sparkles, scale) {
    // Fan out along the close-up camera's horizontal axis, clear of both cheeks.
    const rightX = Math.cos(cs.faceAngle), rightZ = -Math.sin(cs.faceAngle);
    const side = heartCursor % 2 ? -1 : 1;
    for (let i = 0; i < hearts; i++) {
      const sign = i % 2 ? -side : side;
      const offset = sign * (0.21 + Math.random() * 0.05);
      const x = cs.standX + rightX * offset;
      const z = cs.standZ + rightZ * offset;
      const y = FLOOR_Y + 1.51 + (i >= 2 ? 0.12 : 0) + Math.random() * 0.04;
      spawnHeart3D(x, y, z, cs.camBaseX + rightX * sign * 0.72, y + 0.16,
        cs.camBaseZ + rightZ * sign * 0.72, scale);
    }
    for (let i = 0; i < sparkles; i++) {
      const sign = i % 2 ? -side : side;
      const offset = sign * (0.19 + Math.random() * 0.14);
      const drift = sign * (0.08 + Math.random() * 0.32);
      spawnSparkle(cs.standX + rightX * offset, FLOOR_Y + 1.45 + Math.random() * 0.24,
        cs.standZ + rightZ * offset, rightX * drift, 0.14 + Math.random() * 0.45, rightZ * drift,
        0.075 + Math.random() * 0.085, 0.95 + Math.random() * 0.75, Math.random() < 0.72 ? 0xffdf85 : 0xff7eb3);
    }
  }

  function updateCelebrationParticles(dt) {
    if (dt <= 0) return;
    const drag = Math.exp(-dt * 0.9);
    for (let i = 0; i < MAX_HEARTS; i++) {
      const hp = heartParticles[i];
      if (!hp.active) continue;
      hp.age += dt;
      if (hp.age >= hp.life) {
        hp.active = false;
        hp.mesh.visible = false;
        continue;
      }
      const u = hp.age / hp.life;
      hp.vx *= drag;
      hp.vz *= drag;
      hp.vy = hp.vy * drag + 0.05 * dt;

      const sway = Math.sin(hp.age * 5.2 + hp.driftPhase) * 0.12 * dt;
      hp.mesh.position.x += hp.vx * dt + sway;
      hp.mesh.position.y += hp.vy * dt;
      hp.mesh.position.z += hp.vz * dt;
      hp.mesh.rotation.y += hp.spinY * dt;
      hp.mesh.rotation.z = Math.sin(hp.age * 4.5 + hp.driftPhase) * 0.22;

      const grow = Math.min(1, u * 5.2);
      const pulse = 1 + Math.sin(hp.age * 9.5 + hp.driftPhase) * 0.12;
      const fade = u < 0.16 ? (u / 0.16) : Math.pow(Math.max(0, 1 - (u - 0.16) / 0.84), 1.35);
      hp.mesh.scale.setScalar(hp.baseScale * grow * pulse);
      hp.mesh.material.opacity = clamp(fade * 0.95, 0, 1);
      hp.halo.material.opacity = clamp(fade * 0.72, 0, 1);
    }

    const sDrag = Math.exp(-dt * 1.45);
    for (let i = 0; i < MAX_SPARKLES; i++) {
      const sp = sparkleParticles[i];
      if (!sp.active) continue;
      sp.age += dt;
      if (sp.age >= sp.life) {
        sp.active = false;
        sp.sprite.visible = false;
        continue;
      }
      const u = sp.age / sp.life;
      sp.vx *= sDrag;
      sp.vz *= sDrag;
      sp.vy = sp.vy * sDrag - 0.08 * dt;

      sp.sprite.position.x += sp.vx * dt;
      sp.sprite.position.y += sp.vy * dt;
      sp.sprite.position.z += sp.vz * dt;

      const twinkle = 0.65 + 0.35 * Math.sin(sp.age * 16 + sp.twinklePhase);
      const fade = u < 0.14 ? (u / 0.14) : Math.pow(Math.max(0, 1 - (u - 0.14) / 0.86), 1.4);
      sp.sprite.scale.setScalar(sp.baseScale * (0.45 + 0.85 * Math.sin(Math.min(1, u * 2.2) * Math.PI * 0.5)) * twinkle);
      sp.sprite.material.opacity = clamp(fade * twinkle * 0.95, 0, 1);
    }
  }

  // Club Spotlight Sweep Rig (bright colored cone + SpotLight + felt projection disc)
  const sweepOrigin = new THREE.Vector3(0, 2.48, -0.35);
  const sweepTarget = new THREE.Vector3(0, 0, 0);
  const sweepColor = new THREE.Color(0xff4fd8);
  const sweepNegY = new THREE.Vector3(0, -1, 0);
  const sweepDirVec = new THREE.Vector3();

  const sweepSpot = new THREE.SpotLight(0xff4fd8, 0.0, 8.0, Math.PI * 0.24, 0.72, 1.1);
  sweepSpot.position.copy(sweepOrigin);
  sweepSpot.target.position.copy(sweepTarget);
  group.add(sweepSpot);
  group.add(sweepSpot.target);

  const sweepConeGeo = new THREE.ConeGeometry(0.68, 2.55, 28, 1, true);
  sweepConeGeo.translate(0, -1.275, 0);
  const sweepConeMat = new THREE.MeshBasicMaterial({
    color: 0xff4fd8,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const sweepCone = new THREE.Mesh(sweepConeGeo, sweepConeMat);
  sweepCone.name = 'ClubSpotlightSweepCone';
  sweepCone.position.copy(sweepOrigin);
  sweepCone.visible = false;
  sweepCone.renderOrder = 9;
  group.add(sweepCone);

  const sweepDiscGeo = new THREE.CircleGeometry(0.56, 32);
  sweepDiscGeo.rotateX(-Math.PI / 2);
  const sweepDiscMat = new THREE.MeshBasicMaterial({
    map: sparkleTex,
    color: 0xff4fd8,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const sweepDisc = new THREE.Mesh(sweepDiscGeo, sweepDiscMat);
  sweepDisc.name = 'ClubSpotlightSweepDisc';
  sweepDisc.position.set(0, 0.0025, 0);
  sweepDisc.visible = false;
  sweepDisc.renderOrder = 5;
  group.add(sweepDisc);

  // Gentle warm close-up beauty fill SpotLight for celebrating woman's face (tight range so background stays balanced)
  const celebFaceLight = new THREE.SpotLight(0xffe2be, 0.0, 2.6, Math.PI * 0.22, 0.85, 1.8);
  celebFaceLight.castShadow = false;
  celebFaceLight.position.set(0, FLOOR_Y + 1.72, -0.5);
  celebFaceLight.target.position.set(0, FLOOR_Y + 1.50, -1.4);
  group.add(celebFaceLight);
  group.add(celebFaceLight.target);
  let celebLightFade = 0;

  function aimCelebrationFaceLight(cs) {
    if (!cs || !cs.patron) return;
    const p = cs.patron;
    const scale = p.cfg?.scale || 1.0;
    const faceX = p.x;
    const faceY = FLOOR_Y + 1.54 * scale;
    const faceZ = p.z;
    const dx = cs.camBaseX - faceX;
    const dz = cs.camBaseZ - faceZ;
    const len = Math.max(0.1, Math.hypot(dx, dz));
    const ux = dx / len;
    const uz = dz / len;
    // Slight warm beauty-key angle: ~0.88m toward camera, 0.18m lateral, +0.22m above eye level
    celebFaceLight.position.set(
      faceX + ux * 0.88 - uz * 0.18,
      faceY + 0.22,
      faceZ + uz * 0.88 + ux * 0.18
    );
    celebFaceLight.target.position.set(faceX, faceY - 0.04, faceZ);
    celebFaceLight.target.updateMatrixWorld();
  }

  // Active v5 choreography state slots
  let celebrationState = null;
  let sightlineState = null;
  let spotlightSweepState = null;
  let assistWalkState = null;

  function beginReturnToPatrol(patron) {
    if (!patron) return;
    patron.v5Mode = 'return';
    if (patron.rig.drinkTray) patron.rig.drinkTray.visible = false;
    patron.rig.glassGroup.visible = true;
    const wp = patron.cfg.waypoints[patron.wpIndex] || { x: patron.homeX, z: patron.homeZ };
    const safe = clampSafePosition(wp.x, wp.z);
    patron.returnTarget = { x: safe.x, z: safe.z };
  }

  function releaseExistingPatronState(patron) {
    if (!patron) return;
    if (celebrationState && celebrationState.patron === patron) {
      celebrationState = null;
      releaseCelebrationYields();
    }
    if (sightlineState && sightlineState.patron === patron) {
      if (patron.rig.drinkTray) patron.rig.drinkTray.visible = false;
      sightlineState = null;
    }
    if (assistWalkState && assistWalkState.patron === patron) {
      assistWalkState = null;
    }
    if (patron.v5Mode === 'celeb_yield') {
      patron.v5Mode = null;
      patron.celebYieldTarget = null;
    }
  }

  // Gently displace any nearby background patrons out of the celebration close-up sightline
  // corridor so the celebrating woman always has a clean, glamorous, unobstructed portrait framing.
  function keepCelebrationSightlineClear(cs, immediate = false) {
    if (!cs || !cs.active) return;
    const ox = cs.camBaseX;
    const oz = cs.camBaseZ;
    const dx = cs.standX - ox;
    const dz = cs.standZ - oz;
    const len = Math.max(0.1, Math.hypot(dx, dz));
    const ux = dx / len;
    const uz = dz / len;
    // Perpendicular horizontal right axis of the close-up camera frustum
    const rx = -uz;
    const rz = ux;

    for (let i = 0; i < patrons.length; i++) {
      const other = patrons[i];
      if (other === cs.patron) continue;
      if (other.v5Mode === 'sightline' || other.v5Mode === 'assist') continue;

      const vx = other.x - ox;
      const vz = other.z - oz;
      const along = vx * ux + vz * uz;
      const lateral = vx * rx + vz * rz;
      const distToWoman = Math.hypot(other.x - cs.standX, other.z - cs.standZ);

      // Widening frustum corridor extending behind the celebrating woman all the way to the bar
      const corridorHalfW = 1.45 + Math.max(0, along - 1.1) * 0.40;
      const inFrustum = along > -0.45 && along < 6.4 && Math.abs(lateral) < corridorHalfW;

      if (inFrustum || distToWoman < 2.25) {
        // Keep existing clear destination to prevent target oscillation while gliding clear
        if (other.v5Mode === 'celeb_yield' && other.celebYieldTarget) {
          const tLat = (other.celebYieldTarget.x - ox) * rx + (other.celebYieldTarget.z - oz) * rz;
          const tDist = Math.hypot(other.celebYieldTarget.x - cs.standX, other.celebYieldTarget.z - cs.standZ);
          if (Math.abs(tLat) >= corridorHalfW + 0.30 && tDist >= 2.30) {
            continue;
          }
        }

        // Choose lateral exit direction with maximum room inside the lounge walls
        let sideSign = Math.abs(lateral) > 0.12 ? Math.sign(lateral) : ((i % 2 === 0) ? 1 : -1);
        const needShift = Math.max(corridorHalfW + 0.65 - Math.abs(lateral), 0.75);
        let cand = clampSafePosition(
          other.x + rx * sideSign * needShift,
          other.z + rz * sideSign * needShift
        );

        // Verify clamped candidate is genuinely outside the frustum; otherwise flip side
        const cLat = (cand.x - ox) * rx + (cand.z - oz) * rz;
        if (Math.abs(cLat) < corridorHalfW + 0.25) {
          sideSign = -sideSign;
          const flipShift = corridorHalfW + 0.75 + Math.abs(lateral);
          cand = clampSafePosition(
            other.x + rx * sideSign * flipShift,
            other.z + rz * sideSign * flipShift
          );
        }

        other.celebYieldTarget = { x: cand.x, z: cand.z };
        other.v5Mode = 'celeb_yield';

        // If a patron is already directly behind the woman at trigger instant, give a gentle
        // head-start glide so the close-up frame is crystal clear before the camera settles
        if (immediate && Math.abs(lateral) < 1.35 && along > 0.4) {
          const preBlend = 0.62;
          const nudged = clampSafePosition(
            other.x + (cand.x - other.x) * preBlend,
            other.z + (cand.z - other.z) * preBlend
          );
          other.x = nudged.x;
          other.z = nudged.z;
          other.rig.root.position.set(other.x, FLOOR_Y, other.z);
        }
      }
    }
  }

  function releaseCelebrationYields() {
    for (const other of patrons) {
      if (other.v5Mode === 'celeb_yield') {
        other.v5Mode = null;
        other.celebYieldTarget = null;
        other.state = 'walk';
      }
    }
  }

  function triggerWomanCelebration(mode = 'kiss', tableFocusPos = { x: 0, z: 0 }) {
    const safeMode = mode === 'hug' ? 'hug' : 'kiss';
    const fx = Number.isFinite(tableFocusPos?.x) ? tableFocusPos.x : 0;
    const fz = Number.isFinite(tableFocusPos?.z) ? tableFocusPos.z : 0;

    // Release any previous celebration cleanly
    if (celebrationState?.patron) {
      beginReturnToPatrol(celebrationState.patron);
      releaseCelebrationYields();
    }

    const women = patrons.filter(p => p.isFemale && !p.isOpponent);
    if (!women.length) return false;

    // Stand near the North long rail (warm backlit bar behind her) facing the player/table
    const standX = clamp(fx * 0.42, -bounds.halfW * 0.55, bounds.halfW * 0.55);
    const standZ = -(bounds.halfH + 0.56);
    const stand = clampOutsideTableBody(standX, standZ, 0.36);

    // Pick closest available female patron
    const candidates = women.filter(p => !p.v5Mode || p.v5Mode === 'return');
    const pool = candidates.length ? candidates : women;
    pool.sort((a, b) => Math.hypot(a.x - stand.x, a.z - stand.z) - Math.hypot(b.x - stand.x, b.z - stand.z));
    const patron = pool[0];
    releaseExistingPatronState(patron);

    // If she is far across the room, place her approach entry ~1.6m away so she walks in briskly & visibly
    const dist = Math.hypot(patron.x - stand.x, patron.z - stand.z);
    let startX = patron.x;
    let startZ = patron.z;
    if (dist > 1.85) {
      const ang = Math.atan2(patron.z - stand.z, patron.x - stand.x);
      const entry = clampOutsideTableBody(stand.x + Math.cos(ang) * 1.55, stand.z + Math.sin(ang) * 1.55, 0.38);
      startX = entry.x;
      startZ = entry.z;
      patron.x = startX;
      patron.z = startZ;
    }

    const camBaseX = clamp(stand.x + (fx >= stand.x ? 0.16 : -0.16), -bounds.halfW * 0.85, bounds.halfW * 0.85);
    const camBaseZ = stand.z + 1.52;
    const camBaseY = FLOOR_Y + 1.56; // eye-level warm close-up (~0.76m world Y, clear above felt)

    const faceAngle = Math.atan2(camBaseX - stand.x, camBaseZ - stand.z);
    patron.v5Mode = 'celebration';
    patron.returnTarget = null;
    patron.celebYieldTarget = null;
    patron.mood = 'idle';
    patron.moodTimer = 0;
    patron.lookTarget = null;
    if (patron.rig.drinkTray) patron.rig.drinkTray.visible = false;

    celebrationState = {
      active: true,
      patron,
      mode: safeMode,
      elapsed: 0,
      duration: 4.5,
      approachDuration: 0.78,
      startX,
      startZ,
      standX: stand.x,
      standZ: stand.z,
      faceAngle,
      camBaseX,
      camBaseY,
      camBaseZ,
      focusX: fx,
      focusZ: fz,
      heartSpawnAccum: 0,
      burstStage: 0,
    };

    // Immediately begin clearing any background patrons from the close-up sightline
    keepCelebrationSightlineClear(celebrationState, true);
    aimCelebrationFaceLight(celebrationState);

    pulseClubLights(1.85);
    return true;
  }

  function getCelebrationFocus() {
    if (!celebrationState || !celebrationState.active) return null;
    const remaining = Math.max(0, celebrationState.duration - celebrationState.elapsed);
    if (remaining <= 0) return null;

    const p = celebrationState.patron;
    const t = celebrationState.elapsed;
    const orbit = Math.sin(t * 0.95) * 0.11;
    const bobY = Math.sin(t * 1.4) * 0.025;

    const cameraPos = {
      x: celebrationState.camBaseX + orbit,
      y: celebrationState.camBaseY + bobY,
      z: celebrationState.camBaseZ - Math.abs(orbit) * 0.25,
    };
    const lookAt = {
      x: p.x,
      y: FLOOR_Y + 1.44,
      z: p.z,
    };

    if (![cameraPos.x, cameraPos.y, cameraPos.z, lookAt.x, lookAt.y, lookAt.z].every(Number.isFinite)) {
      return null;
    }

    return {
      active: true,
      cameraPos,
      lookAt,
      mode: celebrationState.mode,
      remaining,
    };
  }

  function triggerSightlineWalkPast(cuePos = { x: 0, z: 0 }, aimDir = { x: 1, z: 0 }) {
    if (sightlineState?.patron) {
      beginReturnToPatrol(sightlineState.patron);
      sightlineState = null;
    }

    const cx = Number.isFinite(cuePos?.x) ? cuePos.x : 0;
    const cz = Number.isFinite(cuePos?.z) ? cuePos.z : 0;
    let dx = 1;
    let dz = 0;
    if (typeof aimDir === 'number' && Number.isFinite(aimDir)) {
      dx = Math.cos(aimDir);
      dz = Math.sin(aimDir);
    } else if (aimDir && Number.isFinite(aimDir.x) && Number.isFinite(aimDir.z)) {
      const len = Math.hypot(aimDir.x, aimDir.z);
      if (len > 1e-4) {
        dx = aimDir.x / len;
        dz = aimDir.z / len;
      }
    }

    // Pick a male waiter/patron not currently celebrating
    const busyPatron = celebrationState?.patron || assistWalkState?.patron || null;
    const preferred = patrons.filter(p => !p.isFemale && !p.isOpponent && p !== busyPatron);
    const fallback = patrons.filter(p => p !== busyPatron);
    const pool = preferred.length ? preferred : fallback;
    if (!pool.length) return false;
    const patron = pool[Math.floor(Math.random() * pool.length)];
    releaseExistingPatronState(patron);

    // Place a sightline crossing chord just past the table edge along aimDir
    const reach = Math.max(bounds.halfW, bounds.halfH) + 0.92;
    const mid = clampOutsideTableBody(cx + dx * reach, cz + dz * reach, 0.50);
    const perpX = -dz;
    const perpZ = dx;
    const halfChord = 1.28;
    const startPt = clampOutsideTableBody(mid.x - perpX * halfChord, mid.z - perpZ * halfChord, 0.45);
    const endPt = clampOutsideTableBody(mid.x + perpX * halfChord, mid.z + perpZ * halfChord, 0.45);

    patron.v5Mode = 'sightline';
    patron.returnTarget = null;
    patron.mood = 'idle';
    patron.moodTimer = 0;
    patron.x = startPt.x;
    patron.z = startPt.z;
    patron.facing = Math.atan2(endPt.x - startPt.x, endPt.z - startPt.z);
    if (patron.rig.drinkTray) patron.rig.drinkTray.visible = true;
    patron.rig.glassGroup.visible = false;

    sightlineState = {
      patron,
      elapsed: 0,
      duration: 2.8,
      startX: startPt.x,
      startZ: startPt.z,
      endX: endPt.x,
      endZ: endPt.z,
      lookX: cx,
      lookZ: cz,
    };
    return true;
  }

  function triggerSpotlightSweep() {
    spotlightSweepState = {
      elapsed: 0,
      duration: 2.2,
      phase: Math.random() * Math.PI * 2,
      dir: Math.random() < 0.5 ? 1 : -1,
    };
    pulseClubLights(2.2);
    return true;
  }

  function triggerPatronAssistWalk(cuePos = { x: 0, z: 0 }, aimAngle = 0, persona = 'pro') {
    if (assistWalkState?.patron) {
      beginReturnToPatrol(assistWalkState.patron);
      assistWalkState = null;
    }

    const safePersona = persona === 'drunk' ? 'drunk' : 'pro';
    const cx = Number.isFinite(cuePos?.x) ? cuePos.x : 0;
    const cz = Number.isFinite(cuePos?.z) ? cuePos.z : 0;
    const ang = Number.isFinite(aimAngle) ? aimAngle : 0;

    const busyA = celebrationState?.patron || null;
    const busyB = sightlineState?.patron || null;
    const preferredName = safePersona === 'pro' ? 'Julian' : 'Marcus';
    let patron = patrons.find(p => p.name === preferredName && p !== busyA && p !== busyB);
    if (!patron) {
      patron = patrons.find(p => !p.isOpponent && p !== busyA && p !== busyB) || patrons[0];
    }
    if (!patron) return false;
    releaseExistingPatronState(patron);

    // Stand behind the cue ball along the reverse shot line, right beside the table rail
    const backX = -Math.cos(ang);
    const backZ = -Math.sin(ang);
    const stand = clampOutsideTableBody(cx + backX * 0.92, cz + backZ * 0.92, 0.34);

    // Start within ~1.65m if far away so patron strides cleanly up to the table in ~0.72s
    let startX = patron.x;
    let startZ = patron.z;
    const dist = Math.hypot(patron.x - stand.x, patron.z - stand.z);
    if (dist > 1.75) {
      const sideX = -backZ;
      const sideZ = backX;
      const entry = clampOutsideTableBody(
        stand.x + backX * 1.15 + sideX * 0.85,
        stand.z + backZ * 1.15 + sideZ * 0.85,
        0.42
      );
      startX = entry.x;
      startZ = entry.z;
      patron.x = startX;
      patron.z = startZ;
    }

    patron.v5Mode = 'assist';
    patron.returnTarget = null;
    patron.mood = 'idle';
    patron.moodTimer = 0;
    if (patron.rig.drinkTray) patron.rig.drinkTray.visible = false;

    assistWalkState = {
      patron,
      persona: safePersona,
      elapsed: 0,
      duration: 3.2,
      approachDuration: 0.72,
      stepBackStart: 2.72,
      startX,
      startZ,
      standX: stand.x,
      standZ: stand.z,
      cueX: cx,
      cueZ: cz,
      aimFace: Math.atan2(cx - stand.x, cz - stand.z),
    };
    return true;
  }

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
      if (!p.v5Mode) {
        p.x = safe.x;
        p.z = safe.z;
        p.rig.root.position.set(p.x, FLOOR_Y, p.z);
      }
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
  // Animation Update Loop (Patrol, Expressive Moods, v5 Set-Pieces, Club Lights)
  // -------------------------------------------------------------------------
  function update(dt, cameraPos) {
    const safeDt = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.05);
    elapsed += safeDt;
    dancePulse = Math.max(0, dancePulse - safeDt * 0.55);
    const dimFactor = 1 - spotlightDim * 0.58;
    const energy = 1 + hypeLevel * 0.75 + dancePulse * 1.15;

    // Top-down camera softens the club beams so the table stays legible
    const topTarget = cameraPos && typeof cameraPos === 'object' && Number.isFinite(cameraPos.y) && cameraPos.y > 2.4 ? 1 : 0;
    topViewBlend += (topTarget - topViewBlend) * Math.min(1, safeDt * 5);

    // 1. Gentle bartender idle glass-polishing sway (gently slides off-axis during celebration close-up)
    btArmL.rotation.z = 0.10 + Math.sin(elapsed * 2.2) * 0.08;
    btArmR.rotation.z = -0.10 + Math.cos(elapsed * 2.2) * 0.09;
    let btTargetX = -0.4 + Math.sin(elapsed * 0.42) * 0.45;
    if (celebrationState?.active) {
      const side = celebrationState.standX >= 0 ? -1 : 1;
      btTargetX = clamp(celebrationState.standX + side * 2.25, -2.55, 2.55);
    }
    bartender.position.x += (btTargetX - bartender.position.x) * Math.min(1, safeDt * 4.5);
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

    // 2b. Update Club Spotlight Sweep (bright colored sweeping beam across the felt ~2.2s)
    if (spotlightSweepState) {
      const ss = spotlightSweepState;
      ss.elapsed += safeDt;
      if (ss.elapsed >= ss.duration) {
        spotlightSweepState = null;
        sweepSpot.intensity = 0;
        sweepCone.visible = false;
        sweepConeMat.opacity = 0;
        sweepDisc.visible = false;
        sweepDiscMat.opacity = 0;
      } else {
        const u = clamp(ss.elapsed / ss.duration, 0, 1);
        const envIn = Math.min(1, u / 0.14);
        const envOut = Math.min(1, (1 - u) / 0.18);
        const env = envIn * envOut;

        // Smooth vibrant S-curve sweep across the felt
        const sweepX = Math.sin((u * 1.85 - 0.92) * Math.PI) * bounds.halfW * 0.92 * ss.dir;
        const sweepZ = Math.sin(u * Math.PI * 2.5 + ss.phase) * bounds.halfH * 0.65;
        sweepTarget.set(sweepX, 0, sweepZ);

        // Shift through club magenta -> cyan -> gold -> rose
        const hue = (0.86 + u * 0.58) % 1.0;
        sweepColor.setHSL(hue, 0.92, 0.60);
        sweepSpot.color.copy(sweepColor);
        sweepConeMat.color.copy(sweepColor);
        sweepDiscMat.color.copy(sweepColor);

        sweepSpot.intensity = env * 7.8;
        sweepSpot.target.position.copy(sweepTarget);
        sweepSpot.target.updateMatrixWorld();

        sweepDirVec.subVectors(sweepTarget, sweepOrigin);
        const beamDist = Math.max(0.5, sweepDirVec.length());
        sweepCone.visible = true;
        sweepCone.scale.set(1, beamDist / 2.55, 1);
        sweepCone.quaternion.setFromUnitVectors(sweepNegY, sweepDirVec.normalize());
        sweepConeMat.opacity = env * 0.14 * (1 - topViewBlend * 0.55);

        sweepDisc.visible = true;
        sweepDisc.position.set(sweepX, 0.0025, sweepZ);
        const discPulse = 0.92 + Math.sin(ss.elapsed * 14) * 0.10;
        sweepDisc.scale.setScalar(discPulse);
        sweepDiscMat.opacity = env * 0.42;

        pulseClubLights(1.25 * env);
      }
    }

    // 2c. Advance v5 Celebration Particles (3D Hearts & Champagne Gold Sparkles)
    updateCelebrationParticles(safeDt);

    // 2d. Advance active v5 choreography clocks
    if (celebrationState) {
      const cs = celebrationState;
      cs.elapsed += safeDt;
      if (cs.elapsed >= cs.duration) {
        const finishedPatron = cs.patron;
        cs.active = false;
        celebrationState = null;
        beginReturnToPatrol(finishedPatron);
        releaseCelebrationYields();
      } else {
        // Continuously keep background patrons out of the close-up sightline corridor
        keepCelebrationSightlineClear(cs, false);
        const p = cs.patron;
        if (cs.elapsed < cs.approachDuration) {
          const u = clamp(cs.elapsed / cs.approachDuration, 0, 1);
          const ease = u * u * (3 - 2 * u);
          p.x = cs.startX + (cs.standX - cs.startX) * ease;
          p.z = cs.startZ + (cs.standZ - cs.startZ) * ease;
          const moveAng = Math.atan2(cs.standX - cs.startX, cs.standZ - cs.startZ);
          const desired = u < 0.72 ? moveAng : cs.faceAngle;
          p.facing = wrapAngle(p.facing + wrapAngle(desired - p.facing) * Math.min(1, safeDt * 9.0));
          p.walkCycle += safeDt * 7.8;
        } else {
          p.x = cs.standX;
          p.z = cs.standZ;
          p.facing = wrapAngle(p.facing + wrapAngle(cs.faceAngle - p.facing) * Math.min(1, safeDt * 8.0));

          const poseT = cs.elapsed - cs.approachDuration;
          if (cs.mode === 'kiss') {
            if (poseT >= 0.45 && cs.burstStage === 0) {
              cs.burstStage = 1;
              spawnKissParticles(cs, 4, 16, 1.05);
            } else if (poseT >= 1.75 && cs.burstStage === 1) {
              cs.burstStage = 2;
              spawnKissParticles(cs, 4, 14, 1.15);
            }
            if (poseT >= 0.50 && poseT <= 3.35) {
              cs.heartSpawnAccum += safeDt;
              if (cs.heartSpawnAccum >= 0.36) {
                cs.heartSpawnAccum = 0;
                spawnKissParticles(cs, 1, 1, 0.92);
              }
            }
          } else {
            // 'hug' mode: affectionate open-arms hug / cheers + champagne gold sparkle bursts
            const mouthX = p.x + Math.sin(p.facing) * 0.14;
            const mouthY = FLOOR_Y + 1.50;
            const mouthZ = p.z + Math.cos(p.facing) * 0.14;
            if (poseT >= 0.22 && cs.burstStage === 0) {
              cs.burstStage = 1;
              spawnCelebrationSparkleBurst(p.x, FLOOR_Y + 1.38, p.z + 0.16, cs.camBaseX, cs.camBaseZ, 24, true);
              spawnHeart3D(mouthX, mouthY, mouthZ, cs.camBaseX, cs.camBaseY + 0.06, cs.camBaseZ, 0.85);
            } else if (poseT >= 1.55 && cs.burstStage === 1) {
              cs.burstStage = 2;
              spawnCelebrationSparkleBurst(p.x, FLOOR_Y + 1.45, p.z + 0.18, cs.camBaseX, cs.camBaseZ, 20, true);
              spawnHeart3D(mouthX, mouthY, mouthZ, cs.camBaseX, cs.camBaseY + 0.04, cs.camBaseZ, 0.95);
            }
            if (poseT >= 0.3 && poseT <= 3.3) {
              cs.heartSpawnAccum += safeDt;
              if (cs.heartSpawnAccum >= 0.22) {
                cs.heartSpawnAccum = 0;
                spawnSparkle(
                  p.x + (Math.random() - 0.5) * 0.42,
                  FLOOR_Y + 1.25 + Math.random() * 0.36,
                  p.z + (Math.random() - 0.5) * 0.32,
                  (Math.random() - 0.5) * 0.28,
                  0.22 + Math.random() * 0.28,
                  (cs.camBaseZ - p.z) * 0.22 + (Math.random() - 0.5) * 0.22,
                  0.095, 1.1, 0xffdf78
                );
              }
            }
          }
        }
      }
    }

    // Gentle warm face fill light tracks celebrating woman and fades out cleanly afterwards
    if (celebrationState && celebrationState.active) {
      aimCelebrationFaceLight(celebrationState);
      const remaining = Math.max(0, celebrationState.duration - celebrationState.elapsed);
      const targetFade = remaining < 0.65 ? clamp(remaining / 0.65, 0, 1) : 1.0;
      const rate = targetFade > celebLightFade ? 2.4 : 2.8;
      celebLightFade += (targetFade - celebLightFade) * Math.min(1, safeDt * rate);
      if (Math.abs(targetFade - celebLightFade) < 0.002) celebLightFade = targetFade;
    } else if (celebLightFade > 0) {
      celebLightFade = Math.max(0, celebLightFade - safeDt * 2.4);
    }
    const smoothCelebFade = celebLightFade * celebLightFade * (3 - 2 * celebLightFade);
    const warmShimmer = 0.96 + 0.04 * Math.sin(elapsed * 2.8);
    celebFaceLight.intensity = 1.40 * smoothCelebFade * warmShimmer * (1 - topViewBlend * 0.85);

    if (sightlineState) {
      const sl = sightlineState;
      sl.elapsed += safeDt;
      if (sl.elapsed >= sl.duration) {
        const finishedPatron = sl.patron;
        sightlineState = null;
        beginReturnToPatrol(finishedPatron);
      } else {
        const p = sl.patron;
        const u = clamp(sl.elapsed / sl.duration, 0, 1);
        const smooth = u * u * (3 - 2 * u);
        p.x = sl.startX + (sl.endX - sl.startX) * smooth;
        p.z = sl.startZ + (sl.endZ - sl.startZ) * smooth;
        const walkAng = Math.atan2(sl.endX - sl.startX, sl.endZ - sl.startZ);
        p.facing = wrapAngle(p.facing + wrapAngle(walkAng - p.facing) * Math.min(1, safeDt * 7.5));
        p.walkCycle += safeDt * 6.4;
      }
    }

    if (assistWalkState) {
      const aw = assistWalkState;
      aw.elapsed += safeDt;
      if (aw.elapsed >= aw.duration) {
        const finishedPatron = aw.patron;
        assistWalkState = null;
        beginReturnToPatrol(finishedPatron);
      } else {
        const p = aw.patron;
        if (aw.elapsed < aw.approachDuration) {
          const u = clamp(aw.elapsed / aw.approachDuration, 0, 1);
          const ease = u * u * (3 - 2 * u);
          p.x = aw.startX + (aw.standX - aw.startX) * ease;
          p.z = aw.startZ + (aw.standZ - aw.startZ) * ease;
          const moveAng = Math.atan2(aw.standX - aw.startX, aw.standZ - aw.startZ);
          const desired = u < 0.72 ? moveAng : aw.aimFace;
          p.facing = wrapAngle(p.facing + wrapAngle(desired - p.facing) * Math.min(1, safeDt * 8.5));
          p.walkCycle += safeDt * 6.8;
        } else if (aw.elapsed >= aw.stepBackStart) {
          const u = clamp((aw.elapsed - aw.stepBackStart) / (aw.duration - aw.stepBackStart), 0, 1);
          const backDx = aw.standX - aw.cueX;
          const backDz = aw.standZ - aw.cueZ;
          const bLen = Math.max(0.1, Math.hypot(backDx, backDz));
          const stepPos = clampOutsideTableBody(
            aw.standX + (backDx / bLen) * 0.45 * u,
            aw.standZ + (backDz / bLen) * 0.45 * u,
            0.34
          );
          p.x = stepPos.x;
          p.z = stepPos.z;
          p.walkCycle += safeDt * 5.2;
        } else {
          p.x = aw.standX;
          p.z = aw.standZ;
          p.facing = wrapAngle(p.facing + wrapAngle(aw.aimFace - p.facing) * Math.min(1, safeDt * 8.0));
        }
      }
    }

    // 3. Smooth Animated Walking, Lounge Idling, Expressive Moods & v5 Choreography Poses
    for (let i = 0; i < patrons.length; i++) {
      const p = patrons[i];
      const { rig, cfg } = p;
      const v5Mode = p.v5Mode;

      // Handle smooth displacement out of the celebration close-up sightline corridor
      let v5Walking = false;
      if (v5Mode === 'celeb_yield') {
        if (!celebrationState || !celebrationState.active) {
          p.v5Mode = null;
          p.celebYieldTarget = null;
          p.state = 'walk';
        } else {
          const yt = p.celebYieldTarget || clampSafePosition(p.x, p.z);
          const dx = yt.x - p.x;
          const dz = yt.z - p.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.10) {
            v5Walking = true;
            const desiredAngle = Math.atan2(dx, dz);
            p.facing = wrapAngle(p.facing + wrapAngle(desiredAngle - p.facing) * Math.min(1, safeDt * 6.5));
            const step = Math.min(dist, 2.15 * safeDt);
            const nextPos = clampSafePosition(p.x + (dx / dist) * step, p.z + (dz / dist) * step);
            p.x = nextPos.x;
            p.z = nextPos.z;
            p.walkCycle += safeDt * (cfg.isFemale ? 6.6 : 6.0);
            p.idleBlend = Math.max(0, p.idleBlend - safeDt * 4.5);
          } else {
            // Arrived safely outside the close-up framing: face table politely until celebration finishes
            const lookAng = Math.atan2(-p.x, -p.z);
            p.facing = wrapAngle(p.facing + wrapAngle(lookAng - p.facing) * Math.min(1, safeDt * 3.5));
            p.idleBlend = Math.min(1, p.idleBlend + safeDt * 3.2);
          }
        }
      } else if (v5Mode === 'return') {
        const rt = p.returnTarget || clampSafePosition(p.homeX, p.homeZ);
        const dx = rt.x - p.x;
        const dz = rt.z - p.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.16) {
          const finalSafe = clampSafePosition(rt.x, rt.z);
          p.x = finalSafe.x;
          p.z = finalSafe.z;
          p.v5Mode = null;
          p.returnTarget = null;
          p.state = 'pause';
          p.pauseTimer = 1.4;
        } else {
          v5Walking = true;
          const desiredAngle = Math.atan2(dx, dz);
          p.facing = wrapAngle(p.facing + wrapAngle(desiredAngle - p.facing) * Math.min(1, safeDt * 5.5));
          const step = Math.min(dist, Math.max(1.05, cfg.speed * 1.9) * safeDt);
          const nextPos = clampOutsideTableBody(p.x + (dx / dist) * step, p.z + (dz / dist) * step, 0.36);
          p.x = nextPos.x;
          p.z = nextPos.z;
          p.walkCycle += safeDt * (cfg.isFemale ? 6.4 : 5.8);
          p.idleBlend = Math.max(0, p.idleBlend - safeDt * 4.0);
        }
      }

      const special = !v5Mode && isSpecialMood(p.mood) && p.moodTimer > 0;
      const mood = v5Mode ? 'idle' : (special ? p.mood : (p.mood === 'watch' && p.moodTimer > 0 ? 'watch' : 'idle'));
      if (!v5Mode && (special || mood === 'watch')) {
        p.moodTimer = Math.max(0, p.moodTimer - safeDt);
        p.actionPhase += safeDt;
        if (p.moodTimer <= 0) {
          p.mood = 'idle';
          p.lookTarget = null;
          p.actionTag = '';
        }
      }

      const targetWp = cfg.waypoints[p.wpIndex];
      let walking = v5Walking;

      if (!v5Mode && !special) {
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
      } else if (v5Mode === 'celebration' && celebrationState) {
        walking = celebrationState.elapsed < celebrationState.approachDuration;
        p.idleBlend = walking ? 0 : 1;
      } else if (v5Mode === 'sightline') {
        walking = true;
        p.idleBlend = 0;
      } else if (v5Mode === 'assist' && assistWalkState) {
        walking = assistWalkState.elapsed < assistWalkState.approachDuration ||
          assistWalkState.elapsed >= assistWalkState.stepBackStart;
        p.idleBlend = walking ? 0 : 1;
      } else if (special) {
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

      // --- v5 Choreographed Set-Piece Pose Overrides ---
      if (v5Mode === 'celebration' && celebrationState && celebrationState.elapsed >= celebrationState.approachDuration) {
        const pt = celebrationState.elapsed - celebrationState.approachDuration;
        if (celebrationState.mode === 'kiss') {
          // Glamorous flying-kiss pose: raise right hand to lips, blow kiss outward toward camera!
          const cycle = (pt % 1.65) / 1.65;
          const toLips = cycle < 0.35 ? (cycle / 0.35) : (cycle < 0.65 ? (1 - (cycle - 0.35) / 0.30) : 0);
          const blowOut = cycle >= 0.35 && cycle < 0.85 ? Math.sin(((cycle - 0.35) / 0.50) * Math.PI) : 0;

          hipRoll = 0.08 + Math.sin(pt * 2.4) * 0.04;
          torsoRoll = -0.06;
          torsoPitch = 0.09 + blowOut * 0.06;
          pelvisLift = Math.abs(Math.sin(pt * 3.1)) * 0.014;

          // Right hand rises to lips then sweeps gracefully forward toward camera
          rShoulderX = -0.95 - toLips * 0.62 - blowOut * 0.42;
          rShoulderZ = -0.18 * toLips + 0.24 * blowOut;
          rElbowX = -0.95 - toLips * 1.12 + blowOut * 0.65;

          // Left hand rests chicly on hip
          lShoulderX = 0.16;
          lShoulderZ = -0.44;
          lElbowX = -1.28;

          headRoll = 0.13 * Math.sin(pt * 1.8 + 0.4);
          headPitch = -0.04 - blowOut * 0.06;
          headYaw = Math.sin(pt * 1.4) * 0.08;
        } else {
          // 'hug' mode: warm lean-in open-arms affectionate hug / celebratory cheers!
          const openWave = 0.5 + 0.5 * Math.sin(pt * 2.6 - 0.5);
          hipRoll = Math.sin(pt * 3.2) * 0.065;
          torsoRoll = -hipRoll * 0.6;
          torsoPitch = 0.14 + openWave * 0.08;
          pelvisLift = Math.abs(Math.sin(pt * 4.8)) * 0.028;

          lShoulderX = -1.18 - openWave * 0.35;
          rShoulderX = -1.18 - openWave * 0.35;
          lShoulderZ = -0.62 - openWave * 0.26;
          rShoulderZ = 0.62 + openWave * 0.26;
          lElbowX = -0.48 + openWave * 0.22;
          rElbowX = -0.48 + openWave * 0.22;

          headRoll = Math.sin(pt * 2.4) * 0.11;
          headPitch = -0.08;
          headYaw = Math.sin(pt * 1.9) * 0.10;
        }
      } else if (v5Mode === 'sightline' && sightlineState) {
        // Waiter carrying raised drink tray steadily while striding past player's sightline
        rShoulderX = -0.95;
        rShoulderZ = 0.16;
        rElbowX = -1.32;
        lShoulderX = strideOpp * 0.22;
        lElbowX = -0.25;
        torsoPitch = 0.03;
        const lookAng = Math.atan2(sightlineState.lookX - p.x, sightlineState.lookZ - p.z);
        headYaw = clamp(wrapAngle(lookAng - p.facing), -0.95, 0.95);
        headPitch = 0.04;
      } else if (v5Mode === 'assist' && assistWalkState &&
        assistWalkState.elapsed >= assistWalkState.approachDuration &&
        assistWalkState.elapsed < assistWalkState.stepBackStart) {
        const st = assistWalkState.elapsed - assistWalkState.approachDuration;
        if (assistWalkState.persona === 'pro') {
          // Confident master billiard shot stance: low lean, steady bridge arm, rhythmic stroke arm
          const stroke = Math.sin(st * 5.2) * 0.22;
          pelvisLift = -0.065;
          torsoPitch = 0.44;
          torsoYaw = -0.26;
          lLegHipX = -0.22;
          lKneeX = 0.34;
          rLegHipX = 0.16;
          rKneeX = 0.18;

          lShoulderX = -1.08;
          lShoulderZ = 0.08;
          lElbowX = -0.22;

          rShoulderX = -0.35 + stroke;
          rShoulderZ = 0.18;
          rElbowX = -1.18 - stroke * 0.55;

          headPitch = -0.32;
          headYaw = 0.22;
        } else {
          // Exaggerated tipsy/drunk swaying wobble while attempting a shot!
          const wob = Math.sin(st * 3.8);
          const wob2 = Math.cos(st * 2.5);
          pelvisLift = -0.03 + Math.sin(st * 5.0) * 0.028;
          hipRoll = wob * 0.22;
          torsoRoll = -wob * 0.14 + wob2 * 0.16;
          torsoPitch = 0.24 + Math.sin(st * 4.4) * 0.14;
          torsoYaw = wob2 * 0.20;

          lLegHipX = -0.14 + Math.max(0, wob) * 0.14;
          rLegHipX = 0.12 + Math.max(0, -wob) * 0.14;
          lKneeX = 0.22;
          rKneeX = 0.20;

          lShoulderX = -0.92 + wob * 0.32;
          lShoulderZ = -0.38 + wob2 * 0.25;
          lElbowX = -0.58;

          rShoulderX = -0.68 - wob * 0.42;
          rShoulderZ = 0.34 + wob * 0.24;
          rElbowX = -1.05 + wob2 * 0.35;

          headRoll = wob * 0.28;
          headPitch = -0.10 + wob2 * 0.14;
          headYaw = wob * 0.24;
        }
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
      if (rig.drinkTray) {
        rig.drinkTray.visible = v5Mode === 'sightline';
      }
      const hideGlass = mood === 'distract' ||
        (mood === 'dance' && cfg.isFemale === false) ||
        v5Mode === 'sightline' ||
        (v5Mode === 'celebration' && celebrationState?.mode === 'kiss') ||
        (v5Mode === 'assist' && assistWalkState?.persona === 'pro');
      rig.glassGroup.visible = !hideGlass;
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
    triggerWomanCelebration,
    getCelebrationFocus,
    triggerSightlineWalkPast,
    triggerSpotlightSweep,
    triggerPatronAssistWalk,
  };
}

export const buildBarScene = createBarScene;

