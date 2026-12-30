// Procedural photorealistic textures & studio PMREM environment for 3D Billiards (8-Ball & Snooker).
// Zero external URLs, zero CDN fonts, 100% locally generated CanvasTextures.

import * as THREE from 'three';
import * as CFG from './config.js';

function getFallbackVariantSpec(variant = '8ball') {
  if (typeof CFG.getVariantSpec === 'function') {
    const spec = CFG.getVariantSpec(variant);
    if (spec) return spec;
  }
  if (variant === 'snooker') {
    const halfW = 1.7845;
    const halfH = 0.889;
    const baulkX = -halfW + 0.737;
    const dRadius = 0.292;
    return {
      variant: 'snooker',
      tableW: 3.569,
      tableH: 1.778,
      halfW,
      halfH,
      headStringX: baulkX,
      baulkX,
      dRadius,
      cueStart: { x: baulkX - 0.12, z: 0.06 },
      footSpot: { x: halfW * 0.5, z: 0 },
      spots: {
        yellow: { x: baulkX, z: -dRadius },
        brown:  { x: baulkX, z:  0 },
        green:  { x: baulkX, z:  dRadius },
        blue:   { x: 0,      z:  0 },
        pink:   { x: halfW * 0.5, z: 0 },
        black:  { x: halfW - 0.324, z: 0 },
      },
    };
  }
  return {
    variant: '8ball',
    tableW: CFG.TABLE_W ?? 2.54,
    tableH: CFG.TABLE_H ?? 1.27,
    halfW: CFG.HALF_W ?? 1.27,
    halfH: CFG.HALF_H ?? 0.635,
    headStringX: CFG.HEAD_STRING_X ?? -0.635,
    baulkX: null,
    dRadius: 0,
    cueStart: CFG.CUE_START ?? { x: -0.635, z: 0 },
    footSpot: CFG.FOOT_SPOT ?? { x: 0.635, z: 0 },
    spots: {},
  };
}

const DEFAULT_BALL_COLORS = {
  0:  '#f4f1e8',
  1:  '#e8b923',
  2:  '#1d4ed8',
  3:  '#dc2626',
  4:  '#6d28d9',
  5:  '#ea580c',
  6:  '#15803d',
  7:  '#881337',
  8:  '#0b0c0e',
  9:  '#e8b923',
  10: '#1d4ed8',
  11: '#dc2626',
  12: '#6d28d9',
  13: '#ea580c',
  14: '#15803d',
  15: '#881337',
};
const BALL_COLORS = CFG.BALL_COLORS ?? DEFAULT_BALL_COLORS;

function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function valueNoise2D(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm2D(x, y, octaves = 4) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2D(x * freq, y * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

// Pure-geometry crisp tournament "8" numeral (Aramith Pro proportion, OS-independent)
function drawCrispEight(ctx, cx, cy, scale = 1.0) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  ctx.fillStyle = '#09090b';
  ctx.beginPath();
  ctx.ellipse(0, -17.5, 20.8, 19.4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(0, 17.0, 24.4, 22.4, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#f7f1e3';
  ctx.beginPath();
  ctx.ellipse(0, -17.5, 9.2, 8.6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(0, 17.0, 11.4, 10.6, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

// Rich Aramith phenolic resin hues calibrated to BALL_COLORS
const PHENOLIC_PALETTE = {
  1:  '#eab71c',
  2:  '#1848be',
  3:  '#cf1f1f',
  4:  '#5821a4',
  5:  '#e45510',
  6:  '#127238',
  7:  '#7c142d',
  8:  '#07080a',
  9:  '#eab71c',
  10: '#1848be',
  11: '#cf1f1f',
  12: '#5821a4',
  13: '#e45510',
  14: '#127238',
  15: '#7c142d',
};

// Authentic Aramith Tournament Snooker phenolic hues (0..21)
const SNOOKER_PHENOLIC_PALETTE = {
  0:  '#f6f1e4', // Cue ball ivory
  red: '#b4101a', // 1..15 deep tournament crimson red
  16: '#eec114', // Yellow (2 pts)
  17: '#0e783a', // Emerald green (3 pts)
  18: '#743b18', // Rich chestnut brown (4 pts)
  19: '#164cc4', // Royal blue (5 pts)
  20: '#ee6392', // Vibrant tournament pink (6 pts)
  21: '#0a0b0e', // Obsidian black (7 pts)
};

// Render an equirectangular spherical 6-dot cue ball texture (Aramith Pro-Cup / Snooker)
function paintSphericalSixDotCue(ctx, w, h, spotRad, dotRgb, dotStrength = 1.0) {
  const img = ctx.createImageData(w, h);
  const d = img.data;

  // Slightly tilted orthonormal octahedron so dots are immediately legible and show spin cleanly
  const ax1 = new THREE.Vector3(0.88, 0.34, 0.33).normalize();
  const tmp = new THREE.Vector3(-0.32, 0.92, -0.22).normalize();
  const ax3 = new THREE.Vector3().crossVectors(ax1, tmp).normalize();
  const ax2 = new THREE.Vector3().crossVectors(ax3, ax1).normalize();
  const axes = [ax1, ax2, ax3];

  const edgeSoft = 0.011;
  const cosInner = Math.cos(spotRad - edgeSoft);
  const cosOuter = Math.cos(spotRad + edgeSoft);

  for (let y = 0; y < h; y++) {
    const phi = ((y + 0.5) / h) * Math.PI;
    const sinPhi = Math.sin(phi);
    const py = Math.cos(phi);
    // Subtle porcelain-ivory phenolic warmth gradient
    const shade = 1.0 - (y / h) * 0.028;
    const baseR = 248 * shade;
    const baseG = 242 * shade;
    const baseB = 229 * shade;

    for (let x = 0; x < w; x++) {
      const theta = ((x + 0.5) / w) * Math.PI * 2;
      const px = sinPhi * Math.cos(theta);
      const pz = sinPhi * Math.sin(theta);

      let maxAbsDot = 0;
      for (let k = 0; k < 3; k++) {
        const a = axes[k];
        const ad = Math.abs(px * a.x + py * a.y + pz * a.z);
        if (ad > maxAbsDot) maxAbsDot = ad;
      }

      let r = baseR;
      let g = baseG;
      let b = baseB;

      if (maxAbsDot > cosOuter) {
        let t = (maxAbsDot - cosOuter) / (cosInner - cosOuter);
        t = Math.max(0, Math.min(1, t));
        t = t * t * (3 - 2 * t) * dotStrength;
        r = baseR * (1 - t) + dotRgb[0] * t;
        g = baseG * (1 - t) + dotRgb[1] * t;
        b = baseB * (1 - t) + dotRgb[2] * t;
      }

      const idx = (y * w + x) * 4;
      d[idx] = Math.round(r);
      d[idx + 1] = Math.round(g);
      d[idx + 2] = Math.round(b);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

// ---------------------------------------------------------------------------
// 1. Aramith Phenolic Resin Pool Ball Textures (High-Res Anti-Aliased Medallions)
//    0 = Pro-Cup 6-Red-Dot Cue Ball, 1-7 = Solids, 8 = Black-8, 9-15 = Stripes
// ---------------------------------------------------------------------------
export function createBallTexture(num) {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const ivoryBase = '#f7f1e3';
  const ivoryCircle = '#f6f0e1';

  if (num === 0) {
    paintSphericalSixDotCue(ctx, w, h, 0.165, [196, 22, 28], 1.0);
  } else {
    const isStripe = num >= 9;
    const baseColor = PHENOLIC_PALETTE[num] || BALL_COLORS[num] || '#141416';

    if (isStripe) {
      // Warm-ivory resin poles with crisp tournament equatorial stripe band
      ctx.fillStyle = ivoryBase;
      ctx.fillRect(0, 0, w, h);

      // Subtle ivory pole shading for phenolic depth
      const poleGrad = ctx.createLinearGradient(0, 0, 0, h);
      poleGrad.addColorStop(0.0, 'rgba(255, 252, 244, 0.08)');
      poleGrad.addColorStop(0.22, 'rgba(180, 168, 145, 0.04)');
      poleGrad.addColorStop(0.78, 'rgba(180, 168, 145, 0.05)');
      poleGrad.addColorStop(1.0, 'rgba(140, 128, 108, 0.10)');
      ctx.fillStyle = poleGrad;
      ctx.fillRect(0, 0, w, h);

      const stripeTop = Math.round(h * 0.222);
      const stripeH = Math.round(h * 0.556);
      ctx.fillStyle = baseColor;
      ctx.fillRect(0, stripeTop, w, stripeH);

      // Subtle depth variation across phenolic color band
      const bandGrad = ctx.createLinearGradient(0, stripeTop, 0, stripeTop + stripeH);
      bandGrad.addColorStop(0.0, 'rgba(0, 0, 0, 0.11)');
      bandGrad.addColorStop(0.10, 'rgba(255, 255, 255, 0.06)');
      bandGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.0)');
      bandGrad.addColorStop(0.90, 'rgba(255, 255, 255, 0.04)');
      bandGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0.13)');
      ctx.fillStyle = bandGrad;
      ctx.fillRect(0, stripeTop, w, stripeH);

      // Razor-crisp anti-aliased stripe borders
      ctx.fillStyle = 'rgba(20, 14, 10, 0.20)';
      ctx.fillRect(0, stripeTop, w, 1.5);
      ctx.fillRect(0, stripeTop + stripeH - 1.5, w, 1.5);
      ctx.fillStyle = 'rgba(255, 252, 245, 0.40)';
      ctx.fillRect(0, stripeTop - 1.2, w, 1.2);
      ctx.fillRect(0, stripeTop + stripeH, w, 1.2);
    } else {
      ctx.fillStyle = baseColor;
      ctx.fillRect(0, 0, w, h);

      // Subtle phenolic resin depth
      const depthGrad = ctx.createLinearGradient(0, 0, 0, h);
      depthGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.05)');
      depthGrad.addColorStop(0.45, 'rgba(255, 255, 255, 0.0)');
      depthGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0.10)');
      ctx.fillStyle = depthGrad;
      ctx.fillRect(0, 0, w, h);
    }

    // Opposite-hemisphere high-res anti-aliased warm-ivory cream medallions (u = 0.25, u = 0.75)
    // Equirectangular projection stretches longitude by ~1.0 at equator (cos(0)=1);
    // rendering medallions via clean vector arcs & centered typography yields crisp results.
    const centers = [w * 0.25, w * 0.75];
    const circleR = num === 8 ? 82 : 71;

    for (const cx of centers) {
      const cy = h * 0.5;
      ctx.save();

      // Subtle crisp outer bevel seam around medallion
      ctx.beginPath();
      ctx.arc(cx, cy, circleR + 2.0, 0, Math.PI * 2);
      ctx.fillStyle = num === 8 ? 'rgba(248, 242, 228, 0.22)' : 'rgba(0, 0, 0, 0.20)';
      ctx.fill();

      // Warm-ivory cream medallion disk
      const medGrad = ctx.createRadialGradient(cx - 12, cy - 12, 4, cx, cy, circleR);
      medGrad.addColorStop(0.0, '#fcf8ee');
      medGrad.addColorStop(0.76, ivoryCircle);
      medGrad.addColorStop(1.0, '#e8e0cb');
      ctx.beginPath();
      ctx.arc(cx, cy, circleR, 0, Math.PI * 2);
      ctx.fillStyle = medGrad;
      ctx.fill();

      // Fine Aramith hairline accent ring inside medallion
      ctx.beginPath();
      ctx.arc(cx, cy, circleR - 3.6, 0, Math.PI * 2);
      ctx.strokeStyle = num === 8 ? 'rgba(12, 12, 14, 0.12)' : 'rgba(22, 18, 15, 0.13)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      if (num === 8) {
        drawCrispEight(ctx, cx, cy, 1.24);
      } else {
        ctx.fillStyle = '#0a0b0d';
        const isTwoDigit = num >= 10;
        const fontSize = isTwoDigit ? 74 : 90;
        ctx.font = `800 ${fontSize}px "Helvetica Neue", Arial, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        if (isTwoDigit) {
          ctx.save();
          ctx.translate(cx, cy + 2);
          ctx.scale(0.88, 1.0);
          ctx.fillText(String(num), 0, 0);
          ctx.restore();
        } else {
          ctx.fillText(String(num), cx, cy + 2);
        }

        // Authentic tournament bar under 6 and 9
        if (num === 6 || num === 9) {
          ctx.fillStyle = '#0a0b0d';
          ctx.beginPath();
          ctx.roundRect ? ctx.roundRect(cx - 20, cy + 40, 40, 5.5, 2) : ctx.rect(cx - 20, cy + 40, 40, 5.5);
          ctx.fill();
        }
      }
      ctx.restore();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------
// 1b. Authentic High-Gloss Unnumbered Phenolic Snooker Ball Textures (IDs 0..21)
//     0 = Cue ball (6 subtle red dots), 1-15 = Deep crimson red,
//     16 = Yellow, 17 = Green, 18 = Brown, 19 = Blue, 20 = Pink, 21 = Black
// ---------------------------------------------------------------------------
let cachedSnookerRedTex = null;

export function createSnookerBallTexture(id) {
  if (id >= 1 && id <= 15 && cachedSnookerRedTex) {
    return cachedSnookerRedTex;
  }

  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (id === 0) {
    // Authentic Aramith Tournament Snooker cue ball: porcelain ivory with 6 subtle crimson dots
    paintSphericalSixDotCue(ctx, w, h, 0.118, [186, 28, 34], 0.88);
  } else {
    const isRed = id >= 1 && id <= 15;
    const infoColor = CFG.SNOOKER_BALL_INFO?.[id]?.color;
    const baseHex = isRed
      ? SNOOKER_PHENOLIC_PALETTE.red
      : (SNOOKER_PHENOLIC_PALETTE[id] || infoColor || '#b4101a');

    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, w, h);

    // Rich phenolic subsurface tonal gradient + subtle organic resin micro-depth
    const depthGrad = ctx.createLinearGradient(0, 0, 0, h);
    if (id === 21) {
      // Obsidian black with whisper-subtle warm sheen so highlights read deeply
      depthGrad.addColorStop(0.0, 'rgba(255, 248, 236, 0.045)');
      depthGrad.addColorStop(0.5, 'rgba(18, 20, 24, 0.0)');
      depthGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0.18)');
    } else {
      depthGrad.addColorStop(0.0, 'rgba(255, 252, 242, 0.08)');
      depthGrad.addColorStop(0.45, 'rgba(255, 255, 255, 0.0)');
      depthGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0.14)');
    }
    ctx.fillStyle = depthGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle organic resin translucency mottling (avoids flat single-color CG look)
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    const seedOffset = (isRed ? 1 : id) * 13.7;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const n = fbm2D(x * 0.022 + seedOffset, y * 0.022, 2) - 0.5;
        const delta = n * (id === 21 ? 5 : 10);
        const idx = (y * w + x) * 4;
        d[idx]     = Math.max(0, Math.min(255, Math.round(d[idx] + delta)));
        d[idx + 1] = Math.max(0, Math.min(255, Math.round(d[idx + 1] + delta * 0.85)));
        d[idx + 2] = Math.max(0, Math.min(255, Math.round(d[idx + 2] + delta * 0.8)));
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;

  if (id >= 1 && id <= 15) {
    cachedSnookerRedTex = tex;
  }
  return tex;
}

// ---------------------------------------------------------------------------
// 2. Micro-scratch Clearcoat Roughness Map (Photorealistic Phenolic Polish)
// ---------------------------------------------------------------------------
export function createLacquerScratchMap(intensity = 0.65) {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#0a0a0a';
  ctx.fillRect(0, 0, size, size);

  const count = Math.floor(72 * intensity);
  for (let i = 0; i < count; i++) {
    const x = hash2(i, 1.3) * size;
    const y = hash2(i, 4.7) * size;
    const len = 14 + hash2(i, 9.1) * 56;
    const ang = hash2(i, 2.9) * Math.PI * 2;
    const alpha = (0.025 + hash2(i, 7.5) * 0.08) * Math.min(1.2, intensity);
    ctx.strokeStyle = `rgba(180, 184, 182, ${alpha.toFixed(3)})`;
    ctx.lineWidth = 0.5 + hash2(i, 5.2) * 0.7;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(
      x + Math.cos(ang) * len * 0.5 + (hash2(i, 8.2) - 0.5) * 10,
      y + Math.sin(ang) * len * 0.5 + (hash2(i, 3.4) - 0.5) * 10,
      x + Math.cos(ang) * len,
      y + Math.sin(ang) * len
    );
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.anisotropy = 4;
  return tex;
}

// ---------------------------------------------------------------------------
// 3. UPGRADED Tactile Worsted-Wool Baize Textures (8-Ball Simonis 860 & Strachan Snooker)
//    Unmistakable worsted-wool FUZZ / NAP:
//    - High-frequency procedural wool fibers + directional nap diffuse
//    - Detailed micro-fiber normalMap + bumpMap + subtle roughnessMap
//    - '8ball': Simonis 860 tournament emerald + head string & foot spot
//    - 'snooker': Strachan West-of-England emerald baize + crisp white baulk line
//      at SNOOKER_BAULK_X + semi-circle D-zone + 6 color spot markers
// ---------------------------------------------------------------------------
function drawChalkedLine(ctx, x0, y0, x1, y1, width, alpha = 0.74) {
  ctx.save();
  // Soft wool-fiber chalk bleed halo
  ctx.strokeStyle = `rgba(224, 242, 232, ${(alpha * 0.24).toFixed(3)})`;
  ctx.lineWidth = width + 2.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();

  // Core crisp tailor-chalk baize line
  ctx.strokeStyle = `rgba(238, 248, 242, ${alpha.toFixed(3)})`;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
  ctx.restore();
}

export function createClothTextures(variant = '8ball') {
  const isSnooker = variant === 'snooker';
  const spec = getFallbackVariantSpec(isSnooker ? 'snooker' : '8ball');
  const tableW = spec.tableW;
  const tableH = spec.tableH;
  const halfW = spec.halfW;
  const halfH = spec.halfH;

  // --- A. High-frequency tiled worsted-wool fuzz & twill micro-weave (512x512) ---
  // '8ball'   = Simonis 860 worsted (tight isotropic diagonal twill, zero directional nap bias)
  // 'snooker' = Strachan 6811 wool nap (rich directional wool fibers brushed from baulk -X toward black +X)
  const tile = 512;
  const tileColorCanvas = document.createElement('canvas');
  tileColorCanvas.width = tile;
  tileColorCanvas.height = tile;
  const tcCtx = tileColorCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = tile;
  bumpCanvas.height = tile;
  const bCtx = bumpCanvas.getContext('2d');

  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = tile;
  normalCanvas.height = tile;
  const nCtx = normalCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = tile;
  roughCanvas.height = tile;
  const rCtx = roughCanvas.getContext('2d');

  const fiberCanvas = document.createElement('canvas');
  fiberCanvas.width = tile;
  fiberCanvas.height = tile;
  const fCtx = fiberCanvas.getContext('2d');
  fCtx.fillStyle = '#808080';
  fCtx.fillRect(0, 0, tile, tile);

  // Strachan 6811 Snooker baize has longer, denser, strongly +X-aligned brushed wool fibers;
  // Simonis 860 Pool worsted has shorter, tighter, crisper worsted micro-threads.
  const fiberCount = isSnooker ? 3800 : 2500;
  for (let i = 0; i < fiberCount; i++) {
    const fx = hash2(i, 1.13) * tile;
    const fy = hash2(i, 2.71) * tile;
    const len = isSnooker
      ? (5.5 + hash2(i, 4.39) * 13.5)
      : (2.8 + hash2(i, 4.39) * 5.8);
    // Strachan nap strongly aligned along +X (baulk -> black); Simonis more balanced worsted weave
    const ang = isSnooker
      ? (hash2(i, 6.17) - 0.5) * 0.24
      : (hash2(i, 6.17) - 0.5) * 1.15;
    const curl = (hash2(i, 8.93) - 0.5) * (isSnooker ? 1.8 : 2.6);
    const bright = hash2(i, 11.41) > (isSnooker ? 0.42 : 0.47);
    const v = bright ? Math.round(182 + hash2(i, 14.2) * 70) : Math.round(38 + hash2(i, 14.2) * 56);
    const a = (isSnooker ? 0.28 : 0.20) + hash2(i, 17.8) * 0.32;
    fCtx.strokeStyle = `rgba(${v}, ${v}, ${v}, ${a.toFixed(3)})`;
    fCtx.lineWidth = (isSnooker ? 0.85 : 0.65) + hash2(i, 19.6) * 0.85;

    const ex = fx + Math.cos(ang) * len;
    const ey = fy + Math.sin(ang) * len;
    const mx = (fx + ex) * 0.5;
    const my = (fy + ey) * 0.5 + curl;

    for (let ox = -1; ox <= 1; ox++) {
      if (ox === -1 && Math.max(fx, ex) < tile - 20) continue;
      if (ox === 1 && Math.min(fx, ex) > 20) continue;
      for (let oy = -1; oy <= 1; oy++) {
        if (oy === -1 && Math.max(fy, ey) < tile - 20) continue;
        if (oy === 1 && Math.min(fy, ey) > 20) continue;
        fCtx.beginPath();
        fCtx.moveTo(fx + ox * tile, fy + oy * tile);
        fCtx.quadraticCurveTo(mx + ox * tile, my + oy * tile, ex + ox * tile, ey + oy * tile);
        fCtx.stroke();
      }
    }
  }
  const fiberPixels = fCtx.getImageData(0, 0, tile, tile).data;

  const tcImg = tcCtx.createImageData(tile, tile);
  const bImg = bCtx.createImageData(tile, tile);
  const nImg = nCtx.createImageData(tile, tile);
  const rImg = rCtx.createImageData(tile, tile);
  const heightField = new Float32Array(tile * tile);

  // Authentic tournament cloth palette:
  // '8ball'   = Simonis 860 Tournament Green (crisp worsted)
  // 'snooker' = Strachan 6811 West-of-England Tournament Emerald (velvety brushed wool nap)
  const baseR = isSnooker ? 9 : 13;
  const baseG = isSnooker ? 98 : 85;
  const baseB = isSnooker ? 41 : 47;

  for (let y = 0; y < tile; y++) {
    for (let x = 0; x < tile; x++) {
      const pIdx = (y * tile + x) * 4;
      const fiberSignal = (fiberPixels[pIdx] - 128) / 128;

      const twillA = Math.sin((x * 1.65 + y * 1.20) * Math.PI * 0.5);
      const twillB = Math.sin((x * 0.90 - y * 1.50) * Math.PI * 0.5);
      const warpX = Math.sin(y * 1.57) * 0.30;
      const weftY = Math.sin(x * 1.57) * 0.22;
      const woolSpeck = (hash2(x * 1.17, y * 1.31) - 0.5) * 1.12;
      // Strachan directional brushed nap runs strongly along +X; Simonis worsted has tighter twill
      const napStreak = isSnooker
        ? (hash2(Math.floor(x * 0.11), y) - 0.5) * 1.05
        : (hash2(Math.floor(x * 0.24), y) - 0.5) * 0.36;
      const macroNap = (fbm2D(x * (isSnooker ? 0.022 : 0.036), y * 0.048, 3) - 0.5) * (isSnooker ? 1.08 : 0.72);

      const hVal = isSnooker
        ? (
          fiberSignal * 0.72 +
          twillA * 0.14 +
          twillB * 0.08 +
          warpX * 0.12 +
          weftY * 0.06 +
          woolSpeck * 0.32 +
          napStreak * 0.36 +
          macroNap * 0.26
        )
        : (
          fiberSignal * 0.44 +
          twillA * 0.34 +
          twillB * 0.22 +
          warpX * 0.18 +
          weftY * 0.16 +
          woolSpeck * 0.28 +
          napStreak * 0.12 +
          macroNap * 0.16
        );

      heightField[y * tile + x] = hVal;

      const fuzzLight = hVal * (isSnooker ? 22 : 17);
      const tipSheen = Math.max(0, fiberSignal) * (isSnooker ? 16 : 11);
      tcImg.data[pIdx]     = Math.max(0, Math.min(255, Math.round(baseR + fuzzLight * 0.34 + tipSheen * 0.40)));
      tcImg.data[pIdx + 1] = Math.max(0, Math.min(255, Math.round(baseG + fuzzLight * 0.86 + tipSheen * 0.96)));
      tcImg.data[pIdx + 2] = Math.max(0, Math.min(255, Math.round(baseB + fuzzLight * 0.44 + tipSheen * 0.52)));
      tcImg.data[pIdx + 3] = 255;

      const bByte = Math.max(0, Math.min(255, Math.round(128 + hVal * (isSnooker ? 84 : 70))));
      bImg.data[pIdx] = bImg.data[pIdx + 1] = bImg.data[pIdx + 2] = bByte;
      bImg.data[pIdx + 3] = 255;

      const roughByte = Math.max(224, Math.min(252, Math.round((isSnooker ? 236 : 242) - hVal * 16 - fiberSignal * 8)));
      rImg.data[pIdx] = rImg.data[pIdx + 1] = rImg.data[pIdx + 2] = roughByte;
      rImg.data[pIdx + 3] = 255;
    }
  }

  // Sobel tangent-space normalMap (with directional nap bias along +X for Strachan 6811)
  const strength = isSnooker ? 2.75 : 2.15;
  const napTiltX = isSnooker ? 0.095 : 0.0;
  for (let y = 0; y < tile; y++) {
    const ym = (y - 1 + tile) & (tile - 1);
    const yp = (y + 1) & (tile - 1);
    for (let x = 0; x < tile; x++) {
      const xm = (x - 1 + tile) & (tile - 1);
      const xp = (x + 1) & (tile - 1);
      const dx = (
        (heightField[ym * tile + xp] + 2 * heightField[y * tile + xp] + heightField[yp * tile + xp]) -
        (heightField[ym * tile + xm] + 2 * heightField[y * tile + xm] + heightField[yp * tile + xm])
      ) * 0.25 * strength + napTiltX;
      const dy = (
        (heightField[yp * tile + xm] + 2 * heightField[yp * tile + x] + heightField[yp * tile + xp]) -
        (heightField[ym * tile + xm] + 2 * heightField[ym * tile + x] + heightField[ym * tile + xp])
      ) * 0.25 * strength;
      const nz = 1.0;
      const invLen = 1.0 / Math.hypot(dx, dy, nz);
      const idx = (y * tile + x) * 4;
      nImg.data[idx]     = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      nImg.data[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      nImg.data[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      nImg.data[idx + 3] = 255;
    }
  }

  tcCtx.putImageData(tcImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  nCtx.putImageData(nImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // --- B. High-Resolution Full-Table Bed Texture (2048x1024) ---
  const bw = 2048;
  const bh = 1024;
  const bedCanvas = document.createElement('canvas');
  bedCanvas.width = bw;
  bedCanvas.height = bh;
  const bedCtx = bedCanvas.getContext('2d');

  // Tile denser on 12ft Snooker (3.569m) than 9ft Pool (2.54m) so fiber grain matches real scale
  const tileScale = isSnooker ? 0.36 : 0.48;
  const pat = bedCtx.createPattern(tileColorCanvas, 'repeat');
  bedCtx.save();
  bedCtx.scale(tileScale, tileScale);
  bedCtx.fillStyle = pat;
  bedCtx.fillRect(0, 0, bw / tileScale, bh / tileScale);
  bedCtx.restore();

  // Organic macro-scale brushed wool-nap velvet patches
  bedCtx.save();
  for (let i = 0; i < 42; i++) {
    const px = hash2(i, 31.1) * bw;
    const py = hash2(i, 37.9) * bh;
    const rx = (isSnooker ? 130 : 90) + hash2(i, 43.3) * 190;
    const ry = 40 + hash2(i, 47.7) * 90;
    const bright = hash2(i, 53.2) > 0.48;
    const g = bedCtx.createRadialGradient(px, py, 8, px, py, rx);
    if (bright) {
      g.addColorStop(0.0, isSnooker ? 'rgba(104, 198, 134, 0.048)' : 'rgba(92, 185, 126, 0.036)');
      g.addColorStop(1.0, 'rgba(92, 185, 126, 0.0)');
    } else {
      g.addColorStop(0.0, 'rgba(2, 22, 10, 0.044)');
      g.addColorStop(1.0, 'rgba(2, 22, 10, 0.0)');
    }
    bedCtx.save();
    bedCtx.translate(px, py);
    bedCtx.scale(1, ry / rx);
    bedCtx.fillStyle = g;
    bedCtx.beginPath();
    bedCtx.arc(0, 0, rx, 0, Math.PI * 2);
    bedCtx.fill();
    bedCtx.restore();
  }

  // Strachan 6811 subtle directional nap brushing bands (baulk -X -> black +X)
  if (isSnooker) {
    const napSheen = bedCtx.createLinearGradient(0, 0, bw, 0);
    napSheen.addColorStop(0.0, 'rgba(140, 232, 168, 0.035)');
    napSheen.addColorStop(0.5, 'rgba(90, 180, 120, 0.012)');
    napSheen.addColorStop(1.0, 'rgba(6, 36, 16, 0.045)');
    bedCtx.fillStyle = napSheen;
    bedCtx.fillRect(0, 0, bw, bh);

    // Subtle lengthwise brushing lanes characteristic of ironed Strachan tournament baize
    for (let lane = 0; lane < 12; lane++) {
      const ly = (lane / 12) * bh;
      const lh = bh / 12;
      bedCtx.fillStyle = lane % 2 === 0
        ? 'rgba(128, 222, 158, 0.018)'
        : 'rgba(2, 22, 10, 0.016)';
      bedCtx.fillRect(0, ly, bw, lh);
    }
  }

  // Localized directional nap fibers across the full table bed
  const bedFiberCount = isSnooker ? 3200 : 1500;
  for (let i = 0; i < bedFiberCount; i++) {
    const x = hash2(i, 7.1) * bw;
    const y = hash2(i, 11.3) * bh;
    const len = (isSnooker ? 16 : 8) + hash2(i, 15.9) * (isSnooker ? 46 : 24);
    const hLine = 0.75 + hash2(i, 19.7) * 1.05;
    const alpha = (isSnooker ? 0.028 : 0.018) + hash2(i, 23.1) * 0.028;
    bedCtx.fillStyle = hash2(i, 29.4) > 0.45
      ? `rgba(138, 228, 168, ${alpha.toFixed(3)})`
      : `rgba(2, 24, 11, ${alpha.toFixed(3)})`;
    bedCtx.fillRect(x, y, len, hLine);
  }
  bedCtx.restore();

  // Subtle overhead 3-shade tournament lamp illumination pool
  bedCtx.save();
  bedCtx.globalCompositeOperation = 'screen';
  const lampCenters = [0.22, 0.50, 0.78];
  for (const lx of lampCenters) {
    const lg = bedCtx.createRadialGradient(bw * lx, bh * 0.5, bh * 0.06, bw * lx, bh * 0.5, bw * 0.34);
    lg.addColorStop(0.0, isSnooker ? 'rgba(28, 66, 36, 0.24)' : 'rgba(30, 56, 38, 0.22)');
    lg.addColorStop(0.55, 'rgba(16, 34, 21, 0.09)');
    lg.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
    bedCtx.fillStyle = lg;
    bedCtx.fillRect(0, 0, bw, bh);
  }
  bedCtx.restore();

  // Soft perimeter vignette & cushion-underside ambient occlusion shadow along all 4 rails
  bedCtx.save();
  const edgeW = isSnooker ? 36 : 42;
  const topAO = bedCtx.createLinearGradient(0, 0, 0, edgeW);
  topAO.addColorStop(0.0, 'rgba(2, 12, 6, 0.60)');
  topAO.addColorStop(0.45, 'rgba(2, 14, 7, 0.20)');
  topAO.addColorStop(1.0, 'rgba(2, 14, 7, 0.0)');
  bedCtx.fillStyle = topAO;
  bedCtx.fillRect(0, 0, bw, edgeW);

  const botAO = bedCtx.createLinearGradient(0, bh, 0, bh - edgeW);
  botAO.addColorStop(0.0, 'rgba(2, 12, 6, 0.60)');
  botAO.addColorStop(0.45, 'rgba(2, 14, 7, 0.20)');
  botAO.addColorStop(1.0, 'rgba(2, 14, 7, 0.0)');
  bedCtx.fillStyle = botAO;
  bedCtx.fillRect(0, bh - edgeW, bw, edgeW);

  const leftAO = bedCtx.createLinearGradient(0, 0, edgeW, 0);
  leftAO.addColorStop(0.0, 'rgba(2, 12, 6, 0.60)');
  leftAO.addColorStop(0.45, 'rgba(2, 14, 7, 0.20)');
  leftAO.addColorStop(1.0, 'rgba(2, 14, 7, 0.0)');
  bedCtx.fillStyle = leftAO;
  bedCtx.fillRect(0, 0, edgeW, bh);

  const rightAO = bedCtx.createLinearGradient(bw, 0, bw - edgeW, 0);
  rightAO.addColorStop(0.0, 'rgba(2, 12, 6, 0.60)');
  rightAO.addColorStop(0.45, 'rgba(2, 14, 7, 0.20)');
  rightAO.addColorStop(1.0, 'rgba(2, 14, 7, 0.0)');
  bedCtx.fillStyle = rightAO;
  bedCtx.fillRect(bw - edgeW, 0, edgeW, bh);

  const vig = bedCtx.createRadialGradient(bw * 0.5, bh * 0.5, bh * 0.34, bw * 0.5, bh * 0.5, bw * 0.62);
  vig.addColorStop(0.0, 'rgba(0, 0, 0, 0.0)');
  vig.addColorStop(0.76, 'rgba(2, 12, 6, 0.13)');
  vig.addColorStop(1.0, 'rgba(1, 8, 4, 0.34)');
  bedCtx.fillStyle = vig;
  bedCtx.fillRect(0, 0, bw, bh);
  bedCtx.restore();

  // Exact world (wx, wz) -> canvas (cx, cy) mapping matching spec.tableW x spec.tableH!
  // UV in table.js: u = (wx + spec.halfW) / spec.tableW, v = (wz + spec.halfH) / spec.tableH
  // With flipY=true, v=0 is canvas bottom (bh), v=1 is canvas top (0).
  const worldToCanvasX = (wx) => ((wx + halfW) / tableW) * bw;
  const worldToCanvasY = (wz) => (1 - (wz + halfH) / tableH) * bh;
  const pxPerMeterX = bw / tableW;
  const pxPerMeterY = bh / tableH;

  // Subtle authentic play wear & blue chalk smudges
  bedCtx.save();
  const chalkSpots = [
    [0.24, 0.49, 28, 0.024],
    [0.26, 0.56, 22, 0.018],
    [0.44, 0.52, 26, 0.016],
    [0.61, 0.44, 24, 0.018],
    [0.74, 0.50, 26, 0.022],
    [0.80, 0.46, 20, 0.016],
    [0.34, 0.67, 19, 0.014],
    [0.68, 0.30, 20, 0.014],
  ];
  for (const [ux, vy, r, a] of chalkSpots) {
    const cx = ux * bw;
    const cy = vy * bh;
    const cg = bedCtx.createRadialGradient(cx, cy, 1, cx, cy, r);
    cg.addColorStop(0.0, `rgba(176, 214, 232, ${a.toFixed(3)})`);
    cg.addColorStop(0.5, `rgba(164, 204, 224, ${(a * 0.4).toFixed(3)})`);
    cg.addColorStop(1.0, 'rgba(164, 204, 224, 0.0)');
    bedCtx.fillStyle = cg;
    bedCtx.beginPath();
    bedCtx.arc(cx, cy, r, 0, Math.PI * 2);
    bedCtx.fill();
  }
  bedCtx.restore();

  if (isSnooker) {
    // --- OFFICIAL WPBSA 12FT SNOOKER MARKINGS: Baulk line (737mm), D-zone (R=292mm) & 6 spots ---
    const baulkX = worldToCanvasX(spec.baulkX);
    const centerY = worldToCanvasY(0);
    const dRadiusPxX = spec.dRadius * pxPerMeterX;
    const dRadiusPxY = spec.dRadius * pxPerMeterY;

    // 1. Crisp white baulk line spanning full 12ft table width
    drawChalkedLine(bedCtx, baulkX, 10, baulkX, bh - 10, 2.8, 0.80);

    // 2. Crisp white semi-circle D-zone extending into x <= baulkX (exact millimeter radius)
    bedCtx.save();
    bedCtx.strokeStyle = 'rgba(224, 242, 232, 0.22)';
    bedCtx.lineWidth = 5.0;
    bedCtx.beginPath();
    bedCtx.ellipse(baulkX, centerY, dRadiusPxX, dRadiusPxY, 0, Math.PI * 0.5, Math.PI * 1.5, false);
    bedCtx.stroke();

    bedCtx.strokeStyle = 'rgba(240, 250, 244, 0.82)';
    bedCtx.lineWidth = 2.6;
    bedCtx.beginPath();
    bedCtx.ellipse(baulkX, centerY, dRadiusPxX, dRadiusPxY, 0, Math.PI * 0.5, Math.PI * 1.5, false);
    bedCtx.stroke();
    bedCtx.restore();

    // 3. Six official WPBSA color spot markers (Yellow, Brown, Green, Blue, Pink, Black)
    const spots = spec.spots || {};
    const spotEntries = [
      { key: 'yellow', pos: spots.yellow, ring: '#f5d24e' },
      { key: 'brown',  pos: spots.brown,  ring: '#b87243' },
      { key: 'green',  pos: spots.green,  ring: '#3cd070' },
      { key: 'blue',   pos: spots.blue,   ring: '#538cff' },
      { key: 'pink',   pos: spots.pink,   ring: '#f58bb0' },
      { key: 'black',  pos: spots.black,  ring: '#d4dce0' },
    ];
    for (const sp of spotEntries) {
      if (!sp.pos) continue;
      const sx = worldToCanvasX(sp.pos.x);
      const sy = worldToCanvasY(sp.pos.z);

      bedCtx.save();
      bedCtx.fillStyle = 'rgba(8, 16, 11, 0.76)';
      bedCtx.beginPath();
      bedCtx.arc(sx, sy, 6.2, 0, Math.PI * 2);
      bedCtx.fill();

      bedCtx.strokeStyle = 'rgba(242, 250, 245, 0.88)';
      bedCtx.lineWidth = 1.6;
      bedCtx.beginPath();
      bedCtx.arc(sx, sy, 6.5, 0, Math.PI * 2);
      bedCtx.stroke();

      bedCtx.strokeStyle = 'rgba(242, 250, 245, 0.52)';
      bedCtx.lineWidth = 1.1;
      bedCtx.beginPath();
      bedCtx.moveTo(sx - 10.0, sy);
      bedCtx.lineTo(sx - 6.5, sy);
      bedCtx.moveTo(sx + 6.5, sy);
      bedCtx.lineTo(sx + 10.0, sy);
      bedCtx.moveTo(sx, sy - 10.0);
      bedCtx.lineTo(sx, sy - 6.5);
      bedCtx.moveTo(sx, sy + 6.5);
      bedCtx.lineTo(sx, sy + 10.0);
      bedCtx.stroke();

      bedCtx.fillStyle = sp.ring;
      bedCtx.globalAlpha = 0.88;
      bedCtx.beginPath();
      bedCtx.arc(sx, sy, 2.6, 0, Math.PI * 2);
      bedCtx.fill();
      bedCtx.restore();
    }
  } else {
    // --- WPA 9FT 8-BALL MARKINGS: Subtle chalked head string, head spot, foot spot & break wear ---
    const headX = worldToCanvasX(spec.headStringX);
    const footX = worldToCanvasX(spec.footSpot.x);
    const midY = worldToCanvasY(0);

    bedCtx.save();
    const headWear = bedCtx.createRadialGradient(headX, midY, 6, headX, midY, 82);
    headWear.addColorStop(0.0, 'rgba(182, 224, 206, 0.036)');
    headWear.addColorStop(1.0, 'rgba(165, 206, 194, 0.0)');
    bedCtx.fillStyle = headWear;
    bedCtx.beginPath();
    bedCtx.arc(headX, midY, 82, 0, Math.PI * 2);
    bedCtx.fill();

    const rackWear = bedCtx.createRadialGradient(footX + 50, midY, 12, footX + 50, midY, 146);
    rackWear.addColorStop(0.0, 'rgba(186, 224, 204, 0.034)');
    rackWear.addColorStop(1.0, 'rgba(160, 205, 185, 0.0)');
    bedCtx.fillStyle = rackWear;
    bedCtx.beginPath();
    bedCtx.ellipse(footX + 52, midY, 160, 114, 0, 0, Math.PI * 2);
    bedCtx.fill();
    bedCtx.restore();

    drawChalkedLine(bedCtx, headX, 12, headX, bh - 12, 2.2, 0.34);

    bedCtx.save();
    bedCtx.fillStyle = 'rgba(228, 244, 234, 0.42)';
    bedCtx.beginPath();
    bedCtx.arc(worldToCanvasX(spec.cueStart.x), worldToCanvasY(spec.cueStart.z), 4.2, 0, Math.PI * 2);
    bedCtx.fill();

    const fx = worldToCanvasX(spec.footSpot.x);
    const fy = worldToCanvasY(spec.footSpot.z);
    bedCtx.fillStyle = 'rgba(10, 14, 12, 0.82)';
    bedCtx.beginPath();
    bedCtx.arc(fx, fy, 10.5, 0, Math.PI * 2);
    bedCtx.fill();
    bedCtx.fillStyle = 'rgba(240, 235, 220, 0.90)';
    bedCtx.beginPath();
    bedCtx.arc(fx, fy, 3.4, 0, Math.PI * 2);
    bedCtx.fill();
    bedCtx.restore();
  }

  const bedMap = new THREE.CanvasTexture(bedCanvas);
  bedMap.colorSpace = THREE.SRGBColorSpace;
  bedMap.wrapS = bedMap.wrapT = THREE.ClampToEdgeWrapping;
  bedMap.repeat.set(1, 1);
  bedMap.anisotropy = 16;

  const map = new THREE.CanvasTexture(tileColorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(isSnooker ? 8.5 : 6, isSnooker ? 2.6 : 2);
  map.anisotropy = 8;

  const detailRepeatX = isSnooker ? 25 : 18;
  const detailRepeatY = isSnooker ? 12.5 : 9;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(detailRepeatX, detailRepeatY);
  bumpMap.anisotropy = 8;

  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(detailRepeatX, detailRepeatY);
  normalMap.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(detailRepeatX, detailRepeatY);
  roughnessMap.anisotropy = 4;

  return { map, bedMap, bumpMap, normalMap, roughnessMap, variant: isSnooker ? 'snooker' : '8ball' };
}

// Backward-compatible alias
export function createFeltTextures(variant = '8ball') {
  return createClothTextures(variant);
}

// ---------------------------------------------------------------------------
// 4. Procedural Wood & Cue Shaft Textures (Maple, Ash, Carbon Weave, Walnut)
// ---------------------------------------------------------------------------
export function createMapleWoodTexture() {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const v = y / h;
      const wave = Math.sin(u * Math.PI * 10 + Math.sin(v * Math.PI * 2.2) * 1.2);
      const fine = (hash2(Math.floor(x * 0.4), Math.floor(y * 0.14)) - 0.5) * 0.20;
      const ring = 0.5 + 0.5 * Math.sin((u * 13 + wave * 0.75 + v * 1.4) * Math.PI);
      const t = Math.max(0, Math.min(1, ring * 0.68 + fine + 0.20));

      const idx = (y * w + x) * 4;
      d[idx]     = Math.round(196 + t * 40);
      d[idx + 1] = Math.round(166 + t * 40);
      d[idx + 2] = Math.round(122 + t * 36);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

// Authentic English Ash Snooker Shaft grain (distinctive rhythmic chevron darts)
export function createAshWoodTexture() {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const v = y / h;
      const chevron = Math.abs(((u * 2.0) % 1) - 0.5) * 2.0;
      const grain = Math.sin((v * 18 + chevron * 5.2) * Math.PI) * 0.5 + 0.5;
      const pore = hash2(Math.floor(x * 0.5), Math.floor(y * 0.22)) > 0.88 ? 0.18 : 0.0;
      const t = Math.max(0, Math.min(1, grain * 0.58 + 0.34 - pore));

      const idx = (y * w + x) * 4;
      d[idx]     = Math.round(188 + t * 48);
      d[idx + 1] = Math.round(164 + t * 46);
      d[idx + 2] = Math.round(118 + t * 40);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 4);
  tex.anisotropy = 8;
  return tex;
}

// Woven 3K Carbon Fiber Shaft/Butt texture for Carbon Break Cue
export function createCarbonWeaveTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const cellX = Math.floor(x / 8);
      const cellY = Math.floor(y / 8);
      const lx = (x % 8) / 8;
      const ly = (y % 8) / 8;
      const twill = ((cellX + cellY) & 1) === 0;
      const sheen = twill
        ? Math.sin(lx * Math.PI) * 0.72 + 0.28
        : Math.sin(ly * Math.PI) * 0.50 + 0.15;
      const v = Math.round(28 + sheen * 44);
      const idx = (y * size + x) * 4;
      d[idx] = v;
      d[idx + 1] = Math.round(v * 1.04);
      d[idx + 2] = Math.round(v * 1.12);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 14);
  tex.anisotropy = 8;
  return tex;
}

export function createWalnutWoodTextures() {
  const w = 1024;
  const h = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = w;
  colorCanvas.height = h;
  const cCtx = colorCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bCtx = bumpCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = w;
  roughCanvas.height = h;
  const rCtx = roughCanvas.getContext('2d');

  const cImg = cCtx.createImageData(w, h);
  const bImg = bCtx.createImageData(w, h);
  const rImg = rCtx.createImageData(w, h);
  const cd = cImg.data;
  const bd = bImg.data;
  const rd = rImg.data;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const nx = x / w;
      const ny = y / h;
      const warp =
        Math.sin(nx * Math.PI * 2 + Math.sin(ny * Math.PI * 2) * 0.9) * 0.55 +
        (fbm2D(nx * 2.4, ny * 5.0, 3) - 0.5) * 1.15;
      const cathedral = Math.sin((ny * 22.0 + warp * 2.2) * Math.PI) * 0.5 + 0.5;
      const fineLinear = Math.sin((ny * 68.0 + warp * 3.0) * Math.PI) * 0.5 + 0.5;
      const richBand = Math.sin((ny * 5.5 + warp * 0.8) * Math.PI) * 0.5 + 0.5;
      const microFiber = hash2(Math.floor(x * 0.14), y) * 0.14;
      const poreMask = hash2(Math.floor(x * 0.10), Math.floor(y * 1.2)) > 0.905 ? 1.0 : 0.0;

      const t = Math.max(
        0,
        Math.min(1, cathedral * 0.34 + fineLinear * 0.28 + richBand * 0.26 + microFiber)
      );

      const r = Math.max(0, Math.min(255, Math.round(44 + t * 76 + richBand * 14 - poreMask * 20)));
      const g = Math.max(0, Math.min(255, Math.round(21 + t * 40 + richBand * 6 - poreMask * 12)));
      const b = Math.max(0, Math.min(255, Math.round(12 + t * 20 - poreMask * 7)));

      const idx = (y * w + x) * 4;
      cd[idx] = r;
      cd[idx + 1] = g;
      cd[idx + 2] = b;
      cd[idx + 3] = 255;

      const bVal = Math.max(0, Math.min(255, Math.round(132 + (t - 0.5) * 34 - poreMask * 48)));
      bd[idx] = bd[idx + 1] = bd[idx + 2] = bVal;
      bd[idx + 3] = 255;

      const rVal = Math.max(62, Math.min(198, Math.round(90 + (1 - t) * 32 + poreMask * 62)));
      rd[idx] = rd[idx + 1] = rd[idx + 2] = rVal;
      rd[idx + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2.4, 1);
  map.anisotropy = 12;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2.4, 1);
  bumpMap.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(2.4, 1);
  roughnessMap.anisotropy = 8;

  return { map, bumpMap, roughnessMap };
}

// Contract alias
export function createWoodTextures() {
  return createWalnutWoodTextures();
}

export function createDarkWoodTexture() {
  return createWalnutWoodTextures().map;
}

// ---------------------------------------------------------------------------
// 5. Stitched Dark Leather Pocket Shield Texture & Brushed Brass/Bronze Textures
// ---------------------------------------------------------------------------
export function createStitchedLeatherTexture() {
  const w = 512;
  const h = 256;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = w;
  colorCanvas.height = h;
  const cCtx = colorCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bCtx = bumpCanvas.getContext('2d');

  const cImg = cCtx.createImageData(w, h);
  const bImg = bCtx.createImageData(w, h);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const cell = fbm2D(x * 0.16, y * 0.16, 3);
      const pebble = Math.sin(x * 0.42 + cell * 5.0) * Math.sin(y * 0.42 + cell * 5.0);
      const grain = (pebble * 0.5 + 0.5) * 0.65 + hash2(x, y) * 0.15;
      const idx = (y * w + x) * 4;
      cImg.data[idx]     = Math.round(20 + grain * 18);
      cImg.data[idx + 1] = Math.round(15 + grain * 13);
      cImg.data[idx + 2] = Math.round(13 + grain * 11);
      cImg.data[idx + 3] = 255;

      const bv = Math.round(92 + grain * 90);
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;
    }
  }
  cCtx.putImageData(cImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  const stitchYs = [34, 52];
  for (const sy of stitchYs) {
    cCtx.strokeStyle = 'rgba(138, 102, 68, 0.52)';
    cCtx.lineWidth = 2.0;
    cCtx.setLineDash([7, 6]);
    cCtx.beginPath();
    cCtx.moveTo(0, sy);
    cCtx.lineTo(w, sy);
    cCtx.stroke();

    bCtx.strokeStyle = 'rgba(235, 235, 235, 0.72)';
    bCtx.lineWidth = 2.2;
    bCtx.setLineDash([7, 6]);
    bCtx.beginPath();
    bCtx.moveTo(0, sy);
    bCtx.lineTo(w, sy);
    bCtx.stroke();
  }
  cCtx.setLineDash([]);
  bCtx.setLineDash([]);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = 4;

  return { map, bumpMap };
}

// Contract alias
export function createLeatherTextures() {
  return createStitchedLeatherTexture();
}

export function createBrushedBronzeTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;

  for (let y = 0; y < size; y++) {
    const rowStreak = (hash2(1.7, y) - 0.5) * 26;
    for (let x = 0; x < size; x++) {
      const fine = (hash2(Math.floor(x * 0.25), y) - 0.5) * 14;
      const v = Math.max(0, Math.min(255, Math.round(135 + rowStreak + fine)));
      const idx = (y * size + x) * 4;
      d[idx] = d[idx + 1] = d[idx + 2] = v;
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.anisotropy = 4;
  return tex;
}

// Contract export
export function createBrassTextures() {
  const brushed = createBrushedBronzeTexture();
  return {
    map: brushed,
    roughnessMap: brushed,
    bumpMap: brushed,
  };
}

// ---------------------------------------------------------------------------
// 6. Custom Cue Forearm / Butt Texture with Configurable Veneer & Inlay Palette
// ---------------------------------------------------------------------------
export function createCueButtTexture(palette = null) {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  const baseColor = palette?.buttColor || '#141110';
  const accentColor = palette?.ringColor || '#a67b43';
  const inlayColor = palette?.inlayColor || '#e7d9bc';

  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, w, h);

  for (let x = 0; x < w; x += 2) {
    const streak = hash2(x, 7.1);
    ctx.fillStyle = streak > 0.55
      ? `rgba(255, 224, 196, ${(0.05 + streak * 0.06).toFixed(3)})`
      : `rgba(0, 0, 0, 0.22)`;
    ctx.fillRect(x, 0, 2, h);
  }

  // Four traditional inlaid spearhead splice points along the forearm
  const numPoints = 4;
  for (let i = 0; i < numPoints; i++) {
    const cx = (i + 0.5) * (w / numPoints);
    const halfBase = w / (numPoints * 2.55);

    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.moveTo(cx - halfBase, h);
    ctx.lineTo(cx, h * 0.10);
    ctx.lineTo(cx + halfBase, h);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = baseColor;
    ctx.beginPath();
    ctx.moveTo(cx - halfBase * 0.80, h);
    ctx.lineTo(cx, h * 0.17);
    ctx.lineTo(cx + halfBase * 0.80, h);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = inlayColor;
    ctx.beginPath();
    ctx.moveTo(cx - halfBase * 0.62, h);
    ctx.lineTo(cx, h * 0.24);
    ctx.lineTo(cx + halfBase * 0.62, h);
    ctx.closePath();
    ctx.fill();

    // Diamond inlay centered inside each splice point
    const dy = h * 0.66;
    ctx.fillStyle = baseColor;
    ctx.beginPath();
    ctx.moveTo(cx, dy - 26);
    ctx.lineTo(cx + 11, dy);
    ctx.lineTo(cx, dy + 26);
    ctx.lineTo(cx - 11, dy);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.moveTo(cx, dy - 18);
    ctx.lineTo(cx + 7, dy);
    ctx.lineTo(cx, dy + 18);
    ctx.lineTo(cx - 7, dy);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 8;
  return tex;
}

// ---------------------------------------------------------------------------
// 7. Tight Grounded Contact Shadow Disc Texture
// ---------------------------------------------------------------------------
export function createContactShadowTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size / 2;

  const grad = ctx.createRadialGradient(c, c, 2, c, c, c - 2);
  grad.addColorStop(0.00, 'rgba(1, 4, 2, 0.98)');
  grad.addColorStop(0.18, 'rgba(1, 5, 2, 0.92)');
  grad.addColorStop(0.30, 'rgba(1, 7, 3, 0.64)');
  grad.addColorStop(0.46, 'rgba(2, 9, 4, 0.30)');
  grad.addColorStop(0.66, 'rgba(2, 11, 5, 0.11)');
  grad.addColorStop(0.84, 'rgba(2, 12, 6, 0.03)');
  grad.addColorStop(1.00, 'rgba(2, 12, 6, 0.00)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------
// 8. Championship Snooker/Billiard Arena PMREM Studio Environment (v7.1 ONYX)
//    Two parallel elongated high-luminance rectangular overhead LED/fluorescent
//    light banks directly above the table so every ball shows twin curved
//    rectangular white specular highlights that stay world-fixed while rolling.
// ---------------------------------------------------------------------------
export function createBilliardStudioEnv(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x050608);

  const barY = 3.55;
  // Dark center canopy baffle separating the two parallel overhead light banks
  const baffleGeo = new THREE.BoxGeometry(7.2, 0.16, 1.12);
  const baffleMat = new THREE.MeshBasicMaterial({ color: 0x040506 });
  const baffle = new THREE.Mesh(baffleGeo, baffleMat);
  baffle.position.set(0, barY + 0.06, 0);
  envScene.add(baffle);

  // Two parallel elongated overhead rectangular LED/fluorescent light banks
  const diffuserGeo = new THREE.PlaneGeometry(6.6, 0.60);
  const diffuserMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(7.8, 7.6, 7.1),
    side: THREE.DoubleSide,
  });
  const coreGeo = new THREE.PlaneGeometry(6.2, 0.26);
  const coreMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(11.4, 11.1, 10.5),
    side: THREE.DoubleSide,
  });

  for (const sz of [-1.28, 1.28]) {
    const bankPanel = new THREE.Mesh(diffuserGeo, diffuserMat);
    bankPanel.position.set(0, barY, sz);
    bankPanel.rotation.x = Math.PI / 2;
    envScene.add(bankPanel);

    const ledCore = new THREE.Mesh(coreGeo, coreMat);
    ledCore.position.set(0, barY - 0.012, sz);
    ledCore.rotation.x = Math.PI / 2;
    envScene.add(ledCore);
  }

  // Subtle dark-slate architectural upper wall accent strips framing the quiet arena
  const wallStripGeo = new THREE.PlaneGeometry(10.5, 0.45);
  const wallStripMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.18, 0.24, 0.30),
    side: THREE.DoubleSide,
  });
  for (const sz of [-5.8, 5.8]) {
    const strip = new THREE.Mesh(wallStripGeo, wallStripMat);
    strip.position.set(0, 2.35, sz);
    strip.lookAt(0, 0.8, 0);
    envScene.add(strip);
  }

  // Subtle warm backlit amber bar glow along North (-Z) side for equatorial rim depth
  const amberGeo = new THREE.PlaneGeometry(5.8, 1.5);
  const amberMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.15, 0.68, 0.28),
    side: THREE.DoubleSide,
  });
  const amberBarGlow = new THREE.Mesh(amberGeo, amberMat);
  amberBarGlow.position.set(0, 1.0, -5.4);
  amberBarGlow.lookAt(0, 0.2, 0);
  envScene.add(amberBarGlow);

  // Subtle warm tungsten side accent sconces around the arena walls
  const sconceGeo = new THREE.PlaneGeometry(0.46, 0.66);
  const sconceMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.18, 0.82, 0.46),
    side: THREE.DoubleSide,
  });
  const sconcePositions = [
    [ 5.6, 1.45, -2.4],
    [ 5.6, 1.45,  2.4],
    [-5.6, 1.45, -2.4],
    [-5.6, 1.45,  2.4],
    [ 0.0, 1.55,  5.2],
  ];
  for (const [x, y, z] of sconcePositions) {
    const sconce = new THREE.Mesh(sconceGeo, sconceMat);
    sconce.position.set(x, y, z);
    sconce.lookAt(0, 0.4, 0);
    envScene.add(sconce);
  }

  // Subtle emerald + cool-teal baize bounce light from below
  const feltBounceGeo = new THREE.PlaneGeometry(11.5, 6.8);
  const feltBounceMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.022, 0.165, 0.088),
    side: THREE.DoubleSide,
  });
  const feltBounce = new THREE.Mesh(feltBounceGeo, feltBounceMat);
  feltBounce.position.set(0, -2.5, 0);
  feltBounce.rotation.x = -Math.PI / 2;
  envScene.add(feltBounce);

  const tealBounceGeo = new THREE.PlaneGeometry(12.5, 7.6);
  const tealBounceMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.012, 0.085, 0.095),
    side: THREE.DoubleSide,
  });
  const tealBounce = new THREE.Mesh(tealBounceGeo, tealBounceMat);
  tealBounce.position.set(0, -2.55, 0);
  tealBounce.rotation.x = -Math.PI / 2;
  envScene.add(tealBounce);

  // Subtle warm walnut rail perimeter bounce
  const railBounceGeo = new THREE.PlaneGeometry(10, 1.2);
  const railBounceMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.095, 0.048, 0.024),
    side: THREE.DoubleSide,
  });
  for (const sz of [-4.2, 4.2]) {
    const rb = new THREE.Mesh(railBounceGeo, railBounceMat);
    rb.position.set(0, -1.6, sz);
    rb.lookAt(0, 0, 0);
    envScene.add(rb);
  }

  // Tighter blur preserves razor-crisp twin rectangular highlights on phenolic clearcoat
  const renderTarget = pmrem.fromScene(envScene, 0.008);

  // Clean up temporary environment scene geometries and materials
  const disposedGeos = new Set();
  const disposedMats = new Set();
  envScene.traverse((obj) => {
    if (obj.geometry && !disposedGeos.has(obj.geometry)) {
      disposedGeos.add(obj.geometry);
      obj.geometry.dispose();
    }
    if (obj.material && !disposedMats.has(obj.material)) {
      disposedMats.add(obj.material);
      obj.material.dispose();
    }
  });
  pmrem.dispose();
  return renderTarget.texture;
}

// ---------------------------------------------------------------------------
// 9. Seamless Moody Upscale Billiards Club Backdrop Gradient (Fallback Outer Dome)
// ---------------------------------------------------------------------------
export function createClubBackdropTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.00, '#050404');
  grad.addColorStop(0.24, '#0c0907');
  grad.addColorStop(0.42, '#140f0b');
  grad.addColorStop(0.50, '#0e0b08');
  grad.addColorStop(0.58, '#090706');
  grad.addColorStop(1.00, '#060505');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ---------------------------------------------------------------------------
// 10. Master-Style Blue Billiard Chalk Cube Textures (Side Wrapper + Worn Chalk Top)
//     & Soft Blue Chalk Dust Powder Mote Texture
// ---------------------------------------------------------------------------
export function createChalkCubeTextures() {
  const size = 256;

  // Side paper wrapper texture (classic tournament cobalt-blue label with cream frame)
  const sideCanvas = document.createElement('canvas');
  sideCanvas.width = size;
  sideCanvas.height = size;
  const sCtx = sideCanvas.getContext('2d');

  // Deep tournament blue paper label
  sCtx.fillStyle = '#14448c';
  sCtx.fillRect(0, 0, size, size);

  // Subtle top exposed chalk lip
  sCtx.fillStyle = '#3b82d6';
  sCtx.fillRect(0, 0, size, 24);
  for (let i = 0; i < 420; i++) {
    const px = hash2(i, 1.7) * size;
    const py = hash2(i, 3.1) * 30;
    sCtx.fillStyle = hash2(i, 5.9) > 0.45 ? 'rgba(190, 224, 255, 0.34)' : 'rgba(20, 62, 128, 0.28)';
    sCtx.fillRect(px, py, 2.2, 2.2);
  }

  // Crisp vintage cream label border
  sCtx.strokeStyle = '#efe7d2';
  sCtx.lineWidth = 6;
  sCtx.strokeRect(20, 42, size - 40, size - 64);
  sCtx.strokeStyle = 'rgba(239, 231, 210, 0.55)';
  sCtx.lineWidth = 2;
  sCtx.strokeRect(30, 52, size - 60, size - 84);

  // Center oval emblem
  sCtx.fillStyle = '#efe7d2';
  sCtx.beginPath();
  sCtx.ellipse(size * 0.5, size * 0.56, 72, 34, 0, 0, Math.PI * 2);
  sCtx.fill();

  sCtx.fillStyle = '#14448c';
  sCtx.font = '800 32px "Helvetica Neue", Arial, sans-serif';
  sCtx.textAlign = 'center';
  sCtx.textBaseline = 'middle';
  sCtx.fillText('CHALK', size * 0.5, size * 0.565);

  // Powdery blue smudges on paper wrapper
  for (let i = 0; i < 260; i++) {
    const px = hash2(i, 11.3) * size;
    const py = hash2(i, 17.9) * size;
    const r = 1 + hash2(i, 23.1) * 3.5;
    sCtx.fillStyle = 'rgba(140, 198, 255, 0.12)';
    sCtx.beginPath();
    sCtx.arc(px, py, r, 0, Math.PI * 2);
    sCtx.fill();
  }

  // Top worn blue chalk face (concave dimple from cue tips + chalky powder grain)
  const topCanvas = document.createElement('canvas');
  topCanvas.width = size;
  topCanvas.height = size;
  const tCtx = topCanvas.getContext('2d');

  tCtx.fillStyle = '#2d76cc';
  tCtx.fillRect(0, 0, size, size);

  // Subtle paper rim along the 4 edges
  tCtx.strokeStyle = '#d7e6f7';
  tCtx.lineWidth = 10;
  tCtx.strokeRect(5, 5, size - 10, size - 10);

  // Concave worn center well from repeatedly twisting cue tips
  const wellGrad = tCtx.createRadialGradient(size * 0.5, size * 0.5, 6, size * 0.5, size * 0.5, size * 0.38);
  wellGrad.addColorStop(0.0, '#133d78');
  wellGrad.addColorStop(0.55, '#1d59a8');
  wellGrad.addColorStop(0.84, '#4492e8');
  wellGrad.addColorStop(1.0, '#2f78cf');
  tCtx.fillStyle = wellGrad;
  tCtx.beginPath();
  tCtx.arc(size * 0.5, size * 0.5, size * 0.42, 0, Math.PI * 2);
  tCtx.fill();

  // Tactile mineral chalk powder grain
  for (let i = 0; i < 900; i++) {
    const px = hash2(i, 31.4) * size;
    const py = hash2(i, 37.2) * size;
    const bright = hash2(i, 41.8) > 0.48;
    tCtx.fillStyle = bright ? 'rgba(182, 222, 255, 0.24)' : 'rgba(10, 34, 72, 0.20)';
    tCtx.fillRect(px, py, 2.0, 2.0);
  }

  const sideMap = new THREE.CanvasTexture(sideCanvas);
  sideMap.colorSpace = THREE.SRGBColorSpace;
  sideMap.anisotropy = 4;

  const topMap = new THREE.CanvasTexture(topCanvas);
  topMap.colorSpace = THREE.SRGBColorSpace;
  topMap.anisotropy = 4;

  return { sideMap, topMap };
}

export function createChalkDustTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size * 0.5;

  const g = ctx.createRadialGradient(c, c, 2, c, c, c - 2);
  g.addColorStop(0.00, 'rgba(184, 226, 255, 0.96)');
  g.addColorStop(0.26, 'rgba(116, 186, 248, 0.72)');
  g.addColorStop(0.58, 'rgba(72, 148, 228, 0.26)');
  g.addColorStop(1.00, 'rgba(52, 122, 208, 0.00)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  // Subtle speckled powder grain inside the puff
  for (let i = 0; i < 65; i++) {
    const ang = hash2(i, 2.3) * Math.PI * 2;
    const rad = Math.sqrt(hash2(i, 5.7)) * (c * 0.68);
    const px = c + Math.cos(ang) * rad;
    const py = c + Math.sin(ang) * rad;
    ctx.fillStyle = 'rgba(220, 242, 255, 0.36)';
    ctx.beginPath();
    ctx.arc(px, py, 1.0 + hash2(i, 9.1) * 2.0, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createChalkSmudgeTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size * 0.5;

  const g = ctx.createRadialGradient(c, c, 4, c, c, c - 4);
  g.addColorStop(0.00, 'rgba(116, 182, 242, 0.38)');
  g.addColorStop(0.45, 'rgba(92, 160, 228, 0.16)');
  g.addColorStop(1.00, 'rgba(80, 148, 220, 0.00)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 120; i++) {
    const ang = hash2(i, 3.3) * Math.PI * 2;
    const rad = Math.sqrt(hash2(i, 7.1)) * (c * 0.85);
    ctx.fillStyle = 'rgba(176, 218, 252, 0.24)';
    ctx.fillRect(c + Math.cos(ang) * rad, c + Math.sin(ang) * rad, 1.6, 1.6);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------
// 11. Procedural Craft Beer Bottle Label Texture (Green Lager & Amber Ale)
// ---------------------------------------------------------------------------
export function createBeerLabelTexture(style = 'green') {
  const isAmber = typeof style === 'string' && /amber|brown|copper|red|ale/i.test(style);
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const bgTop = isAmber ? '#f6ebd5' : '#f4f0e1';
  const bgBot = isAmber ? '#e4cfa8' : '#e0d9c1';
  const primary = isAmber ? '#8c2318' : '#0f5132';
  const secondary = isAmber ? '#c97a2b' : '#c9a23f';
  const darkInk = isAmber ? '#2d140c' : '#102418';

  // Rich parchment label base wrapping 360 degrees around the bottle cylinder
  const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
  bgGrad.addColorStop(0.0, bgTop);
  bgGrad.addColorStop(0.55, '#fbf6ea');
  bgGrad.addColorStop(1.0, bgBot);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle vintage paper fiber grain
  for (let i = 0; i < 650; i++) {
    const px = hash2(i, 2.13) * w;
    const py = hash2(i, 5.71) * h;
    ctx.fillStyle = hash2(i, 8.91) > 0.5
      ? 'rgba(130, 102, 62, 0.06)'
      : 'rgba(255, 252, 240, 0.14)';
    ctx.fillRect(px, py, 2.2, 1.4);
  }

  // Top & bottom metallic gold bands
  ctx.fillStyle = secondary;
  ctx.fillRect(0, 0, w, 14);
  ctx.fillRect(0, h - 14, w, 14);
  ctx.fillStyle = primary;
  ctx.fillRect(0, 14, w, 7);
  ctx.fillRect(0, h - 21, w, 7);

  // Double-framed front crest panel (centered at x = w * 0.5)
  const fx = 96;
  const fw = 320;
  ctx.strokeStyle = secondary;
  ctx.lineWidth = 4;
  ctx.strokeRect(fx, 30, fw, h - 60);
  ctx.strokeStyle = primary;
  ctx.lineWidth = 1.8;
  ctx.strokeRect(fx + 7, 37, fw - 14, h - 74);

  // Ornamental top diamond star emblem
  const cx = w * 0.5;
  ctx.save();
  ctx.fillStyle = primary;
  ctx.beginPath();
  ctx.moveTo(cx, 44);
  ctx.lineTo(cx + 22, 62);
  ctx.lineTo(cx, 80);
  ctx.lineTo(cx - 22, 62);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = secondary;
  ctx.beginPath();
  ctx.arc(cx, 62, 6.5, 0, Math.PI * 2);
  ctx.fill();

  // Flanking gold barley lines
  ctx.strokeStyle = secondary;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(fx + 26, 62);
  ctx.lineTo(cx - 32, 62);
  ctx.moveTo(cx + 32, 62);
  ctx.lineTo(fx + fw - 26, 62);
  ctx.stroke();

  // Bold Brand Title
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = darkInk;
  ctx.font = '900 44px Georgia, "Times New Roman", serif';
  ctx.fillText(isAmber ? 'VELVET' : 'CLUB 58', cx, 114);

  // Ribbon sash with style subtitle
  ctx.fillStyle = primary;
  ctx.fillRect(fx + 24, 140, fw - 48, 34);
  ctx.strokeStyle = secondary;
  ctx.lineWidth = 1.6;
  ctx.strokeRect(fx + 26, 142, fw - 52, 30);

  ctx.fillStyle = '#fff9eb';
  ctx.font = '800 19px "Helvetica Neue", Arial, sans-serif';
  ctx.fillText(isAmber ? 'AMBER CRAFT ALE' : 'PREMIUM LAGER', cx, 158);

  // Footer vintage stamp
  ctx.fillStyle = darkInk;
  ctx.font = '700 14px "Helvetica Neue", Arial, sans-serif';
  ctx.fillText(isAmber ? 'EST. 1958  ·  5.4% ALC  ·  330ML' : 'EST. 1958  ·  5.0% ALC  ·  330ML', cx, 198);

  // Back side subtle emblem (wraps cleanly around rear seam x ~ 0 / w)
  ctx.fillStyle = primary;
  ctx.font = '700 13px "Helvetica Neue", Arial, sans-serif';
  ctx.fillText('LOUNGE', 48, 112);
  ctx.fillText('BREW', 48, 130);
  ctx.fillText('LOUNGE', w - 48, 112);
  ctx.fillText('BREW', w - 48, 130);
  ctx.strokeStyle = secondary;
  ctx.lineWidth = 2;
  ctx.strokeRect(16, 86, 64, 68);
  ctx.strokeRect(w - 80, 86, 64, 68);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------
// 12. Glowing Pink/Red Heart & Champagne Gold Sparkle Sprite Textures (v5)
// ---------------------------------------------------------------------------
export function createHeartGlowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size * 0.5;

  // Soft radiant rose-pink aura
  const aura = ctx.createRadialGradient(c, c, 4, c, c, c - 2);
  aura.addColorStop(0.00, 'rgba(255, 190, 215, 0.95)');
  aura.addColorStop(0.28, 'rgba(255, 74, 132, 0.68)');
  aura.addColorStop(0.62, 'rgba(235, 28, 92, 0.22)');
  aura.addColorStop(1.00, 'rgba(235, 28, 92, 0.00)');
  ctx.fillStyle = aura;
  ctx.fillRect(0, 0, size, size);

  // Crisp luminous heart silhouette at center
  ctx.save();
  ctx.translate(c, c + 4);
  ctx.scale(1.0, 1.0);
  ctx.beginPath();
  ctx.moveTo(0, 24);
  ctx.bezierCurveTo(-34, 2, -38, -24, -18, -30);
  ctx.bezierCurveTo(-6, -34, 0, -22, 0, -14);
  ctx.bezierCurveTo(0, -22, 6, -34, 18, -30);
  ctx.bezierCurveTo(38, -24, 34, 2, 0, 24);
  ctx.closePath();

  const heartGrad = ctx.createRadialGradient(-6, -12, 2, 0, 0, 34);
  heartGrad.addColorStop(0.0, '#fff4f8');
  heartGrad.addColorStop(0.35, '#ff77a8');
  heartGrad.addColorStop(1.0, '#ff1f5a');
  ctx.fillStyle = heartGrad;
  ctx.shadowColor = '#ff3b7a';
  ctx.shadowBlur = 14;
  ctx.fill();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createSparkleTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size * 0.5;

  // Warm champagne-gold radial glow
  const glow = ctx.createRadialGradient(c, c, 1, c, c, c - 2);
  glow.addColorStop(0.00, 'rgba(255, 253, 238, 1.00)');
  glow.addColorStop(0.18, 'rgba(255, 224, 130, 0.85)');
  glow.addColorStop(0.45, 'rgba(255, 188, 66, 0.30)');
  glow.addColorStop(1.00, 'rgba(255, 170, 40, 0.00)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);

  // Crisp 4-point star flare
  ctx.save();
  ctx.translate(c, c);
  const drawRay = (rot, len, width) => {
    ctx.save();
    ctx.rotate(rot);
    const rg = ctx.createLinearGradient(-len, 0, len, 0);
    rg.addColorStop(0.0, 'rgba(255, 235, 170, 0.0)');
    rg.addColorStop(0.42, 'rgba(255, 245, 210, 0.78)');
    rg.addColorStop(0.5, 'rgba(255, 255, 255, 1.0)');
    rg.addColorStop(0.58, 'rgba(255, 245, 210, 0.78)');
    rg.addColorStop(1.0, 'rgba(255, 235, 170, 0.0)');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.ellipse(0, 0, len, width, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  drawRay(0, 56, 3.6);
  drawRay(Math.PI * 0.5, 56, 3.6);
  drawRay(Math.PI * 0.25, 28, 2.0);
  drawRay(-Math.PI * 0.25, 28, 2.0);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------
// 13. High-Resolution Stylized Patron Face, Hair & Luxury Fabric Textures (v6)
// ---------------------------------------------------------------------------
function parseColorRGB(input, fallback = [226, 180, 148]) {
  if (typeof input === 'number' && Number.isFinite(input)) {
    return [(input >> 16) & 255, (input >> 8) & 255, input & 255];
  }
  if (typeof input === 'string') {
    const clean = input.trim().replace(/^#/, '');
    if (clean.length === 6) {
      const n = parseInt(clean, 16);
      if (Number.isFinite(n)) return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }
    if (clean.length === 3) {
      const r = parseInt(clean[0] + clean[0], 16);
      const g = parseInt(clean[1] + clean[1], 16);
      const b = parseInt(clean[2] + clean[2], 16);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) return [r, g, b];
    }
  }
  return fallback.slice();
}

function rgbStr(rgb, a = 1) {
  const r = Math.max(0, Math.min(255, Math.round(rgb[0])));
  const g = Math.max(0, Math.min(255, Math.round(rgb[1])));
  const b = Math.max(0, Math.min(255, Math.round(rgb[2])));
  return a >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${a.toFixed(3)})`;
}

function mixRGB(a, b, t) {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

// High-resolution 1024x512 equirectangular stylized facial texture calibrated to Three.js
// SphereGeometry UVs (u = 0.25 -> +Z exact front center, 1:1 aspect ratio at face equator).
export function createPatronFaceTexture(options = {}) {
  const {
    isFemale = true,
    skinColor = 0xe2b494,
    hairColor = 0x221612,
    eyeColor = isFemale ? '#5a3d2b' : '#3d2f24',
    lipColor = isFemale ? '#b83c54' : '#a26a5e',
    blushColor = '#e87a8c',
    eyeshadowColor = '#6e454d',
    beautyMark = false,
    stubble = !isFemale,
  } = options;

  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const skin = parseColorRGB(skinColor, [226, 180, 148]);
  const hair = parseColorRGB(hairColor, [34, 22, 18]);
  const iris = parseColorRGB(eyeColor, [90, 61, 43]);
  const lip = parseColorRGB(lipColor, [184, 60, 84]);
  const blush = parseColorRGB(blushColor, [232, 122, 140]);
  const shadowCol = parseColorRGB(eyeshadowColor, [110, 69, 77]);

  const skinLight = mixRGB(skin, [255, 242, 232], isFemale ? 0.30 : 0.20);
  const skinWarmShade = mixRGB(skin, [112, 58, 44], 0.26);
  const skinDeepShade = mixRGB(skin, [72, 36, 28], 0.38);
  const browRGB = mixRGB(hair, [28, 18, 14], 0.35);

  // 1. Base silky skin coat with warm studio tonal gradient
  const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
  baseGrad.addColorStop(0.00, rgbStr(mixRGB(skin, skinWarmShade, 0.28)));
  baseGrad.addColorStop(0.28, rgbStr(skin));
  baseGrad.addColorStop(0.54, rgbStr(mixRGB(skin, skinLight, 0.16)));
  baseGrad.addColorStop(0.78, rgbStr(skin));
  baseGrad.addColorStop(1.00, rgbStr(mixRGB(skin, skinWarmShade, 0.42)));
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  const cx = w * 0.25; // u = 0.25 -> +Z exact front center of SphereGeometry
  const eyeY = h * 0.502; // Right at equator -> zero UV distortion

  // 2. Soft facial beauty sculpting (luminous T-zone, contoured temples & jawline)
  const centerGlow = ctx.createRadialGradient(cx, eyeY + 8, 14, cx, eyeY + 12, 152);
  centerGlow.addColorStop(0.00, rgbStr(skinLight, isFemale ? 0.36 : 0.24));
  centerGlow.addColorStop(0.55, rgbStr(skinLight, isFemale ? 0.14 : 0.08));
  centerGlow.addColorStop(1.00, rgbStr(skinLight, 0.0));
  ctx.fillStyle = centerGlow;
  ctx.fillRect(cx - 170, eyeY - 150, 340, 320);

  for (const side of [-1, 1]) {
    const tx = cx + side * 108;
    const contour = ctx.createRadialGradient(tx, eyeY + 26, 8, tx, eyeY + 26, 78);
    contour.addColorStop(0.0, rgbStr(skinWarmShade, isFemale ? 0.24 : 0.32));
    contour.addColorStop(1.0, rgbStr(skinWarmShade, 0.0));
    ctx.fillStyle = contour;
    ctx.beginPath();
    ctx.arc(tx, eyeY + 26, 78, 0, Math.PI * 2);
    ctx.fill();
  }

  const jawShade = ctx.createRadialGradient(cx, eyeY + 132, 18, cx, eyeY + 148, 136);
  jawShade.addColorStop(0.0, rgbStr(skinDeepShade, 0.34));
  jawShade.addColorStop(0.6, rgbStr(skinWarmShade, 0.16));
  jawShade.addColorStop(1.0, rgbStr(skinWarmShade, 0.0));
  ctx.fillStyle = jawShade;
  ctx.fillRect(cx - 150, eyeY + 55, 300, 175);

  // Subtle masculine groomed stubble shadow around lower jaw/chin
  if (!isFemale && stubble) {
    ctx.save();
    const stubGrad = ctx.createRadialGradient(cx, eyeY + 84, 16, cx, eyeY + 86, 82);
    stubGrad.addColorStop(0.0, rgbStr(mixRGB(hair, skinDeepShade, 0.45), 0.16));
    stubGrad.addColorStop(0.65, rgbStr(mixRGB(hair, skinDeepShade, 0.55), 0.10));
    stubGrad.addColorStop(1.0, 'rgba(40, 28, 22, 0.0)');
    ctx.fillStyle = stubGrad;
    ctx.beginPath();
    ctx.ellipse(cx, eyeY + 86, 74, 52, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 3. Soft Cheek Blush & Luminous Cheekbone Highlight
  if (isFemale) {
    for (const side of [-1, 1]) {
      const bx = cx + side * 56;
      const by = eyeY + 34;
      const blushGrad = ctx.createRadialGradient(bx, by, 4, bx, by, 38);
      blushGrad.addColorStop(0.00, rgbStr(blush, 0.34));
      blushGrad.addColorStop(0.55, rgbStr(blush, 0.14));
      blushGrad.addColorStop(1.00, rgbStr(blush, 0.00));
      ctx.fillStyle = blushGrad;
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(side * -0.22);
      ctx.scale(1.22, 0.82);
      ctx.beginPath();
      ctx.arc(0, 0, 34, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      const hiGrad = ctx.createRadialGradient(bx + side * 4, by - 14, 2, bx + side * 4, by - 14, 22);
      hiGrad.addColorStop(0.0, 'rgba(255, 246, 238, 0.24)');
      hiGrad.addColorStop(1.0, 'rgba(255, 246, 238, 0.0)');
      ctx.fillStyle = hiGrad;
      ctx.beginPath();
      ctx.ellipse(bx + side * 4, by - 14, 20, 10, side * -0.24, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    for (const side of [-1, 1]) {
      const bx = cx + side * 54;
      const by = eyeY + 26;
      const mCheek = ctx.createRadialGradient(bx, by, 4, bx, by, 30);
      mCheek.addColorStop(0.0, rgbStr(skinLight, 0.18));
      mCheek.addColorStop(1.0, rgbStr(skinLight, 0.0));
      ctx.fillStyle = mCheek;
      ctx.beginPath();
      ctx.arc(bx, by, 30, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 4. Delicate Sculpted Nose Shading (pairs cleanly with subtle 3D sculpted nose ridge)
  ctx.save();
  for (const side of [-1, 1]) {
    const nsGrad = ctx.createLinearGradient(cx + side * 5, eyeY + 14, cx + side * 16, eyeY + 14);
    nsGrad.addColorStop(0.0, rgbStr(skinWarmShade, isFemale ? 0.22 : 0.28));
    nsGrad.addColorStop(1.0, rgbStr(skinWarmShade, 0.0));
    ctx.fillStyle = nsGrad;
    ctx.beginPath();
    ctx.ellipse(cx + side * 9.5, eyeY + 18, 6.5, 22, side * -0.08, 0, Math.PI * 2);
    ctx.fill();
  }
  const bridgeGrad = ctx.createLinearGradient(cx, eyeY - 4, cx, eyeY + 38);
  bridgeGrad.addColorStop(0.0, rgbStr(skinLight, 0.0));
  bridgeGrad.addColorStop(0.35, rgbStr(skinLight, 0.42));
  bridgeGrad.addColorStop(0.82, rgbStr(skinLight, 0.48));
  bridgeGrad.addColorStop(1.0, rgbStr(skinLight, 0.0));
  ctx.fillStyle = bridgeGrad;
  ctx.beginPath();
  ctx.ellipse(cx, eyeY + 18, isFemale ? 4.2 : 5.2, 20, 0, 0, Math.PI * 2);
  ctx.fill();

  const underNose = ctx.createRadialGradient(cx, eyeY + 41, 2, cx, eyeY + 42, 14);
  underNose.addColorStop(0.0, rgbStr(skinDeepShade, 0.34));
  underNose.addColorStop(1.0, rgbStr(skinDeepShade, 0.0));
  ctx.fillStyle = underNose;
  ctx.beginPath();
  ctx.ellipse(cx, eyeY + 41, 13, 6.5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = rgbStr(skinDeepShade, 0.44);
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(cx + side * 6.5, eyeY + 39.5, 3.0, 1.5, side * 0.25, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // 5. Expressive Stylized Eyes (Eyeshadow, Crease, Shaded Sclera, Detailed Iris, Catchlights, Lashes)
  const eyeOffsetX = isFemale ? 43 : 44;
  const eyeHalfW = isFemale ? 20.5 : 18.5;
  const eyeHalfH = isFemale ? 11.8 : 8.6;

  function traceEyeOutline(ex, ey, side) {
    const innerX = ex - side * eyeHalfW;
    const outerX = ex + side * eyeHalfW;
    const innerY = ey + (isFemale ? 2.2 : 1.0);
    const outerY = ey - (isFemale ? 2.4 : 0.4);
    const topY = ey - eyeHalfH;
    const botY = ey + eyeHalfH * (isFemale ? 0.78 : 0.72);

    ctx.beginPath();
    ctx.moveTo(innerX, innerY);
    ctx.bezierCurveTo(
      ex - side * (eyeHalfW * 0.36), topY - 1.5,
      ex + side * (eyeHalfW * 0.42), topY - (isFemale ? 2.2 : 0.5),
      outerX, outerY
    );
    ctx.bezierCurveTo(
      ex + side * (eyeHalfW * 0.42), botY + 0.8,
      ex - side * (eyeHalfW * 0.36), botY + 1.4,
      innerX, innerY
    );
    ctx.closePath();
  }

  for (const side of [-1, 1]) {
    const ex = cx + side * eyeOffsetX;
    const ey = eyeY;

    // 5a. Soft upper-lid eyeshadow & socket depth
    if (isFemale) {
      const shGrad = ctx.createRadialGradient(
        ex + side * 4, ey - 8, 4,
        ex + side * 4, ey - 8, 30
      );
      shGrad.addColorStop(0.00, rgbStr(shadowCol, 0.46));
      shGrad.addColorStop(0.55, rgbStr(shadowCol, 0.18));
      shGrad.addColorStop(1.00, rgbStr(shadowCol, 0.00));
      ctx.fillStyle = shGrad;
      ctx.beginPath();
      ctx.ellipse(ex + side * 3, ey - 7, 29, 17, side * -0.14, 0, Math.PI * 2);
      ctx.fill();

      const lidHi = ctx.createRadialGradient(ex - side * 4, ey - 6, 1, ex - side * 4, ey - 6, 13);
      lidHi.addColorStop(0.0, 'rgba(255, 240, 224, 0.28)');
      lidHi.addColorStop(1.0, 'rgba(255, 240, 224, 0.0)');
      ctx.fillStyle = lidHi;
      ctx.beginPath();
      ctx.arc(ex - side * 4, ey - 6, 13, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const socket = ctx.createRadialGradient(ex, ey - 6, 4, ex, ey - 4, 24);
      socket.addColorStop(0.0, rgbStr(skinWarmShade, 0.28));
      socket.addColorStop(1.0, rgbStr(skinWarmShade, 0.0));
      ctx.fillStyle = socket;
      ctx.beginPath();
      ctx.ellipse(ex, ey - 4, 24, 13, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 5b. Clipped eye interior (soft porcelain sclera + rich iris + pupil + dual catchlights)
    ctx.save();
    traceEyeOutline(ex, ey, side);
    ctx.clip();

    const sclGrad = ctx.createLinearGradient(ex, ey - eyeHalfH, ex, ey + eyeHalfH);
    sclGrad.addColorStop(0.00, '#c8bdb9');
    sclGrad.addColorStop(0.28, '#f4efeb');
    sclGrad.addColorStop(0.75, '#faf6f2');
    sclGrad.addColorStop(1.00, '#e3d7d1');
    ctx.fillStyle = sclGrad;
    ctx.fillRect(ex - eyeHalfW - 4, ey - eyeHalfH - 4, eyeHalfW * 2 + 8, eyeHalfH * 2 + 8);

    const tearX = ex - side * (eyeHalfW - 2.5);
    const tearGrad = ctx.createRadialGradient(tearX, ey + 1.8, 0.5, tearX, ey + 1.8, 6.5);
    tearGrad.addColorStop(0.0, 'rgba(222, 138, 144, 0.65)');
    tearGrad.addColorStop(1.0, 'rgba(222, 138, 144, 0.0)');
    ctx.fillStyle = tearGrad;
    ctx.beginPath();
    ctx.arc(tearX, ey + 1.8, 6.5, 0, Math.PI * 2);
    ctx.fill();

    const irisR = isFemale ? 10.6 : 8.4;
    const irisX = ex - side * 0.6;
    const irisY = ey - (isFemale ? 0.6 : 0.4);
    const irisDark = mixRGB(iris, [12, 8, 8], 0.58);
    const irisBright = mixRGB(iris, [255, 232, 196], 0.42);

    const irisGrad = ctx.createRadialGradient(irisX, irisY + 2.5, 1.5, irisX, irisY, irisR);
    irisGrad.addColorStop(0.00, rgbStr(irisBright));
    irisGrad.addColorStop(0.58, rgbStr(iris));
    irisGrad.addColorStop(0.84, rgbStr(irisDark));
    irisGrad.addColorStop(1.00, 'rgb(20, 14, 14)');
    ctx.fillStyle = irisGrad;
    ctx.beginPath();
    ctx.arc(irisX, irisY, irisR, 0, Math.PI * 2);
    ctx.fill();

    const bounceGrad = ctx.createRadialGradient(irisX, irisY + 4.2, 0.8, irisX, irisY + 4.2, irisR * 0.65);
    bounceGrad.addColorStop(0.0, rgbStr(irisBright, 0.55));
    bounceGrad.addColorStop(1.0, rgbStr(irisBright, 0.0));
    ctx.fillStyle = bounceGrad;
    ctx.beginPath();
    ctx.arc(irisX, irisY + 3.2, irisR * 0.65, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = rgbStr(irisBright, 0.22);
    ctx.lineWidth = 0.7;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(irisX + Math.cos(a) * (irisR * 0.45), irisY + Math.sin(a) * (irisR * 0.45));
      ctx.lineTo(irisX + Math.cos(a) * (irisR * 0.85), irisY + Math.sin(a) * (irisR * 0.85));
      ctx.stroke();
    }

    ctx.fillStyle = '#0c090a';
    ctx.beginPath();
    ctx.arc(irisX, irisY, irisR * 0.46, 0, Math.PI * 2);
    ctx.fill();

    const lidCast = ctx.createLinearGradient(ex, ey - eyeHalfH - 1, ex, ey - 1);
    lidCast.addColorStop(0.0, 'rgba(26, 16, 18, 0.42)');
    lidCast.addColorStop(1.0, 'rgba(26, 16, 18, 0.0)');
    ctx.fillStyle = lidCast;
    ctx.fillRect(ex - eyeHalfW - 2, ey - eyeHalfH - 2, eyeHalfW * 2 + 4, eyeHalfH + 3);

    // Crisp dual specular catchlights
    ctx.fillStyle = 'rgba(255, 254, 250, 0.96)';
    ctx.beginPath();
    ctx.ellipse(irisX - 3.0, irisY - 2.8, isFemale ? 2.7 : 2.0, isFemale ? 2.2 : 1.7, -0.35, 0, Math.PI * 2);
    ctx.fill();

    if (isFemale) {
      ctx.fillStyle = 'rgba(255, 250, 244, 0.82)';
      ctx.beginPath();
      ctx.arc(irisX + 3.2, irisY + 2.8, 1.25, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 5c. Upper Eyelid Crease
    const innerX = ex - side * eyeHalfW;
    const outerX = ex + side * eyeHalfW;
    const innerY = ey + (isFemale ? 2.2 : 1.0);
    const outerY = ey - (isFemale ? 2.4 : 0.4);
    const topY = ey - eyeHalfH;

    ctx.strokeStyle = rgbStr(skinDeepShade, isFemale ? 0.36 : 0.30);
    ctx.lineWidth = isFemale ? 1.5 : 1.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(innerX + side * 3, innerY - 7);
    ctx.quadraticCurveTo(ex + side * 2, topY - (isFemale ? 7.5 : 5.5), outerX + side * 2, outerY - 5);
    ctx.stroke();

    // 5d. Rich Upper Lash Line + Winged Eyeliner & Delicate Curved Lashes
    ctx.strokeStyle = '#181112';
    ctx.lineWidth = isFemale ? 3.2 : 2.0;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(innerX + side * 1.5, innerY - 0.5);
    ctx.bezierCurveTo(
      ex - side * (eyeHalfW * 0.36), topY - 1.8,
      ex + side * (eyeHalfW * 0.44), topY - (isFemale ? 2.6 : 0.6),
      outerX + side * (isFemale ? 4.8 : 1.0), outerY - (isFemale ? 2.6 : 0.2)
    );
    ctx.stroke();

    if (isFemale) {
      ctx.strokeStyle = 'rgba(20, 13, 15, 0.90)';
      for (let l = 0; l < 8; l++) {
        const u = 0.28 + (l / 7) * 0.76;
        const lx = innerX + (outerX - innerX) * u;
        const arch = Math.sin(u * Math.PI);
        const ly = ey - eyeHalfH * (0.45 + 0.65 * arch) - (u - 0.5) * 3.5;
        const lashLen = 4.2 + u * 5.2;
        const ang = (side > 0 ? -0.35 : Math.PI + 0.35) + side * (0.28 - u * 0.52);
        ctx.lineWidth = 1.15 + u * 0.55;
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        ctx.quadraticCurveTo(
          lx + Math.cos(ang) * lashLen * 0.55,
          ly + Math.sin(ang) * lashLen * 0.55 - 1.5,
          lx + Math.cos(ang) * lashLen,
          ly + Math.sin(ang) * lashLen - 2.2
        );
        ctx.stroke();
      }
    }

    ctx.strokeStyle = rgbStr(skinDeepShade, isFemale ? 0.34 : 0.22);
    ctx.lineWidth = isFemale ? 1.5 : 1.2;
    ctx.beginPath();
    ctx.moveTo(ex - side * 4, ey + eyeHalfH * 0.80);
    ctx.quadraticCurveTo(ex + side * (eyeHalfW * 0.55), ey + eyeHalfH * 0.72, outerX, outerY + 1.2);
    ctx.stroke();

    // 5e. Sculpted Eyebrows
    ctx.save();
    const browStartX = ex - side * (eyeHalfW + 3);
    const browArchX = ex + side * (eyeHalfW * 0.48);
    const browEndX = ex + side * (eyeHalfW + 10);
    const browStartY = ey - (isFemale ? 22 : 18);
    const browArchY = ey - (isFemale ? 29 : 21);
    const browEndY = ey - (isFemale ? 21 : 17);

    ctx.fillStyle = rgbStr(browRGB, isFemale ? 0.88 : 0.90);
    ctx.beginPath();
    const thickBase = isFemale ? 5.2 : 7.4;
    const thickArch = isFemale ? 3.8 : 6.2;
    ctx.moveTo(browStartX, browStartY + thickBase * 0.55);
    ctx.quadraticCurveTo(browArchX, browArchY + thickArch * 0.45, browEndX, browEndY + 0.5);
    ctx.quadraticCurveTo(browArchX + side * 2, browArchY - thickArch * 0.65, browStartX - side * 1, browStartY - thickBase * 0.55);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = rgbStr(mixRGB(browRGB, [10, 6, 4], 0.3), 0.35);
    ctx.lineWidth = 1.0;
    for (let s = 0; s < 10; s++) {
      const f = s / 9;
      const sx = browStartX + (browEndX - browStartX) * f;
      const sy = browStartY + (browArchY - browStartY) * Math.sin(f * Math.PI * 0.85);
      ctx.beginPath();
      ctx.moveTo(sx, sy + 2.5);
      ctx.lineTo(sx + side * 3.5, sy - 2.2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 6. Sculpted Natural Lips (Cupid's Bow, Gentle Smile, Satin Gloss Highlight)
  const mouthY = eyeY + (isFemale ? 68 : 69);
  const mouthHalfW = isFemale ? 26.5 : 27.5;
  const upperLipCol = mixRGB(lip, [40, 12, 18], 0.16);
  const lowerLipCol = mixRGB(lip, [255, 196, 200], isFemale ? 0.10 : 0.04);
  const lipLineCol = mixRGB(lip, [26, 8, 12], 0.56);

  ctx.save();
  const underLip = ctx.createRadialGradient(cx, mouthY + 17, 2, cx, mouthY + 18, 22);
  underLip.addColorStop(0.0, rgbStr(skinDeepShade, 0.32));
  underLip.addColorStop(1.0, rgbStr(skinDeepShade, 0.0));
  ctx.fillStyle = underLip;
  ctx.beginPath();
  ctx.ellipse(cx, mouthY + 17, 20, 7, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = rgbStr(upperLipCol, isFemale ? 0.94 : 0.72);
  ctx.beginPath();
  ctx.moveTo(cx - mouthHalfW, mouthY + 1.5);
  ctx.bezierCurveTo(cx - mouthHalfW * 0.52, mouthY - 8.5, cx - 8.5, mouthY - (isFemale ? 10.5 : 7.5), cx - 5.5, mouthY - (isFemale ? 8.2 : 6.0));
  ctx.quadraticCurveTo(cx, mouthY - (isFemale ? 5.2 : 4.6), cx + 5.5, mouthY - (isFemale ? 8.2 : 6.0));
  ctx.bezierCurveTo(cx + 8.5, mouthY - (isFemale ? 10.5 : 7.5), cx + mouthHalfW * 0.52, mouthY - 8.5, cx + mouthHalfW, mouthY + 1.5);
  ctx.quadraticCurveTo(cx, mouthY + 4.0, cx - mouthHalfW, mouthY + 1.5);
  ctx.closePath();
  ctx.fill();

  const lowGrad = ctx.createLinearGradient(cx, mouthY, cx, mouthY + 14);
  lowGrad.addColorStop(0.0, rgbStr(lip, isFemale ? 0.94 : 0.70));
  lowGrad.addColorStop(0.65, rgbStr(lowerLipCol, isFemale ? 0.94 : 0.68));
  lowGrad.addColorStop(1.0, rgbStr(mixRGB(lip, skin, 0.35), isFemale ? 0.80 : 0.45));
  ctx.fillStyle = lowGrad;
  ctx.beginPath();
  ctx.moveTo(cx - mouthHalfW + 1.5, mouthY + 1.5);
  ctx.quadraticCurveTo(cx, mouthY + 4.2, cx + mouthHalfW - 1.5, mouthY + 1.5);
  ctx.bezierCurveTo(
    cx + mouthHalfW * 0.62, mouthY + (isFemale ? 14.5 : 10.8),
    cx - mouthHalfW * 0.62, mouthY + (isFemale ? 14.5 : 10.8),
    cx - mouthHalfW + 1.5, mouthY + 1.5
  );
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = rgbStr(lipLineCol, isFemale ? 0.74 : 0.58);
  ctx.lineWidth = isFemale ? 1.8 : 1.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - mouthHalfW - 1.5, mouthY + 0.6);
  ctx.quadraticCurveTo(cx - mouthHalfW * 0.45, mouthY + 3.4, cx, mouthY + 2.6);
  ctx.quadraticCurveTo(cx + mouthHalfW * 0.45, mouthY + 3.4, cx + mouthHalfW + 1.5, mouthY + 0.6);
  ctx.stroke();

  if (isFemale) {
    const gloss = ctx.createRadialGradient(cx, mouthY + 7.2, 1, cx, mouthY + 7.2, 13);
    gloss.addColorStop(0.0, 'rgba(255, 238, 242, 0.60)');
    gloss.addColorStop(0.55, 'rgba(255, 224, 232, 0.22)');
    gloss.addColorStop(1.0, 'rgba(255, 224, 232, 0.0)');
    ctx.fillStyle = gloss;
    ctx.beginPath();
    ctx.ellipse(cx, mouthY + 7.2, 12.5, 3.8, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = rgbStr(skinLight, 0.36);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx - 5.5, mouthY - 9.2);
    ctx.quadraticCurveTo(cx, mouthY - 6.6, cx + 5.5, mouthY - 9.2);
    ctx.stroke();
  }

  if (isFemale && beautyMark) {
    ctx.fillStyle = 'rgba(52, 28, 24, 0.72)';
    ctx.beginPath();
    ctx.arc(cx + 34, mouthY - 8, 2.0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// Luxury dress & suiting fabric textures (satin, velvet, silk, wool) with sheen & weave depth
export function createFabricSheenTexture(options = {}) {
  const {
    style = 'satin',
    color = 0xa6192e,
    accentColor = 0xff6b81,
  } = options;

  const size = 256;
  const cCanvas = document.createElement('canvas');
  cCanvas.width = size;
  cCanvas.height = size;
  const cCtx = cCanvas.getContext('2d');

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d');

  const base = parseColorRGB(color, [166, 25, 46]);
  const accent = parseColorRGB(accentColor, [255, 107, 129]);
  const hi = mixRGB(base, accent, style === 'velvet' ? 0.34 : 0.42);
  const lo = mixRGB(base, [8, 6, 10], style === 'velvet' ? 0.46 : 0.28);

  const cImg = cCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      let val = 0;
      let rough = 128;

      if (style === 'velvet') {
        const macro = fbm2D(x * 0.028, y * 0.028, 3) - 0.5;
        const nap = (hash2(x * 1.13, y * 1.37) - 0.5) * 0.38;
        const brush = Math.sin((y * 0.32 + macro * 6.0)) * 0.16;
        val = macro * 1.15 + nap * 0.5 + brush;
        rough = 178 - val * 58;
      } else if (style === 'wool') {
        const diag = Math.sin((x * 1.4 + y * 1.4) * Math.PI * 0.5) * 0.32;
        const thread = Math.sin(x * 1.57) * 0.18 + Math.sin(y * 1.57) * 0.14;
        const speck = (hash2(x * 1.7, y * 1.9) - 0.5) * 0.24;
        val = diag + thread + speck;
        rough = 204 - val * 28;
      } else {
        const sheenWave = Math.sin((x * 0.049 + y * 0.0245) * Math.PI) * 0.42;
        const twill = Math.sin((x * 1.9 + y * 0.95) * Math.PI * 0.5) * 0.18;
        const micro = (hash2(x * 0.91, y * 1.17) - 0.5) * 0.12;
        val = sheenWave + twill + micro;
        rough = 92 - val * 42;
      }

      const t = Math.max(0, Math.min(1, 0.5 + val * 0.55));
      const rgb = t >= 0.5
        ? mixRGB(base, hi, (t - 0.5) * 2)
        : mixRGB(lo, base, t * 2);

      cImg.data[idx] = Math.max(0, Math.min(255, Math.round(rgb[0])));
      cImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(rgb[1])));
      cImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(rgb[2])));
      cImg.data[idx + 3] = 255;

      const rv = Math.max(40, Math.min(242, Math.round(rough)));
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
    }
  }

  cCtx.putImageData(cImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const map = new THREE.CanvasTexture(cCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3, 3);
  map.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(3, 3);
  roughnessMap.anisotropy = 4;

  return { map, roughnessMap };
}

// Combed multi-tonal hair strand texture with silky anisotropic highlight band
export function createHairStrandTexture(hairColor = 0x221612, highlightColor = null) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const base = parseColorRGB(hairColor, [34, 22, 18]);
  const hi = highlightColor
    ? parseColorRGB(highlightColor, mixRGB(base, [255, 232, 198], 0.42))
    : mixRGB(base, [255, 230, 192], 0.40);
  const lo = mixRGB(base, [6, 4, 4], 0.48);

  ctx.fillStyle = rgbStr(base);
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 420; i++) {
    const x = hash2(i, 1.3) * size;
    const shade = hash2(i, 4.7);
    const col = shade > 0.56 ? mixRGB(base, hi, (shade - 0.56) * 1.45) : mixRGB(lo, base, shade / 0.56);
    ctx.strokeStyle = rgbStr(col, 0.52);
    ctx.lineWidth = 0.8 + hash2(i, 7.9) * 1.8;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    const sway = (hash2(i, 9.1) - 0.5) * 6.0;
    ctx.quadraticCurveTo(x + sway, size * 0.5, x, size);
    ctx.stroke();
  }

  const sheenBand = ctx.createLinearGradient(0, size * 0.16, 0, size * 0.56);
  sheenBand.addColorStop(0.0, rgbStr(hi, 0.0));
  sheenBand.addColorStop(0.42, rgbStr(hi, 0.34));
  sheenBand.addColorStop(0.55, rgbStr(mixRGB(hi, [255, 250, 240], 0.4), 0.40));
  sheenBand.addColorStop(1.0, rgbStr(hi, 0.0));
  ctx.fillStyle = sheenBand;
  ctx.fillRect(0, size * 0.16, size, size * 0.40);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  tex.anisotropy = 4;
  return tex;
}
