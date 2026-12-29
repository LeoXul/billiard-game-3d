// Procedural photorealistic textures & studio PMREM environment for 3D American 8-Ball Billiards.
// Zero external URLs, zero CDN fonts, 100% locally generated CanvasTextures.

import * as THREE from 'three';
import { BALL_COLORS } from './config.js';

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
  ctx.ellipse(0, -17.5, 20.5, 19.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(0, 17.0, 24.2, 22.2, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#f5efe0';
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
  1:  '#e8b41c',
  2:  '#1746b8',
  3:  '#cc2020',
  4:  '#55209e',
  5:  '#e05310',
  6:  '#136e36',
  7:  '#78142b',
  8:  '#07080a',
  9:  '#e8b41c',
  10: '#1746b8',
  11: '#cc2020',
  12: '#55209e',
  13: '#e05310',
  14: '#136e36',
  15: '#78142b',
};

// ---------------------------------------------------------------------------
// 1. Aramith Phenolic Resin Pool Ball Textures
//    0 = Pro-Cup 6-Red-Dot Cue Ball, 1-7 = Solids, 8 = Black-8, 9-15 = Stripes
// ---------------------------------------------------------------------------
export function createBallTexture(num) {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  const ivoryBase = '#f6f0e2';
  const ivoryCircle = '#f5efe0';

  if (num === 0) {
    // Aramith Pro-Cup measles cue ball: warm porcelain-ivory resin with 6 exact spherical
    // orthogonal crimson orientation dots (slightly tilted orthonormal octahedron so dots
    // are immediately legible at rest and vividly show topspin, backspin, and sidespin).
    const img = ctx.createImageData(w, h);
    const d = img.data;

    // Orthonormal 3-axis basis tilted slightly from world axes so spots avoid the zenith highlight
    const ax1 = new THREE.Vector3(0.88, 0.34, 0.33).normalize();
    const tmp = new THREE.Vector3(-0.32, 0.92, -0.22).normalize();
    const ax3 = new THREE.Vector3().crossVectors(ax1, tmp).normalize();
    const ax2 = new THREE.Vector3().crossVectors(ax3, ax1).normalize();
    const axes = [ax1, ax2, ax3];

    const spotRad = 0.168; // ~9.6mm authentic Pro-Cup dot diameter on a 57.15mm ball
    const edgeSoft = 0.012;
    const cosInner = Math.cos(spotRad - edgeSoft);
    const cosOuter = Math.cos(spotRad + edgeSoft);

    for (let y = 0; y < h; y++) {
      const phi = ((y + 0.5) / h) * Math.PI;
      const sinPhi = Math.sin(phi);
      const py = Math.cos(phi);
      // Subtle organic phenolic ivory warmth from top to bottom
      const shade = 1.0 - (y / h) * 0.032;
      const baseR = 247 * shade;
      const baseG = 241 * shade;
      const baseB = 228 * shade;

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
          t = t * t * (3 - 2 * t);
          r = baseR * (1 - t) + 194 * t;
          g = baseG * (1 - t) + 22 * t;
          b = baseB * (1 - t) + 28 * t;
        }

        const idx = (y * w + x) * 4;
        d[idx] = Math.round(r);
        d[idx + 1] = Math.round(g);
        d[idx + 2] = Math.round(b);
        d[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  } else {
    const isStripe = num >= 9;
    const baseColor = PHENOLIC_PALETTE[num] || BALL_COLORS[num] || '#141416';

    if (isStripe) {
      // Warm-ivory resin poles with crisp tournament equatorial stripe band
      ctx.fillStyle = ivoryBase;
      ctx.fillRect(0, 0, w, h);

      const stripeTop = Math.round(h * 0.225);
      const stripeH = Math.round(h * 0.55);
      ctx.fillStyle = baseColor;
      ctx.fillRect(0, stripeTop, w, stripeH);

      // Subtle depth variation across phenolic color band
      const bandGrad = ctx.createLinearGradient(0, stripeTop, 0, stripeTop + stripeH);
      bandGrad.addColorStop(0.0, 'rgba(0, 0, 0, 0.10)');
      bandGrad.addColorStop(0.12, 'rgba(255, 255, 255, 0.05)');
      bandGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.0)');
      bandGrad.addColorStop(0.88, 'rgba(255, 255, 255, 0.04)');
      bandGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0.12)');
      ctx.fillStyle = bandGrad;
      ctx.fillRect(0, stripeTop, w, stripeH);

      // Crisp clean stripe borders
      ctx.fillStyle = 'rgba(22, 16, 12, 0.22)';
      ctx.fillRect(0, stripeTop, w, 2);
      ctx.fillRect(0, stripeTop + stripeH - 2, w, 2);
      ctx.fillStyle = 'rgba(255, 252, 245, 0.35)';
      ctx.fillRect(0, stripeTop - 1.5, w, 1.5);
      ctx.fillRect(0, stripeTop + stripeH, w, 1.5);
    } else {
      ctx.fillStyle = baseColor;
      ctx.fillRect(0, 0, w, h);

      // Subtle phenolic tonal depth
      const depthGrad = ctx.createLinearGradient(0, 0, 0, h);
      depthGrad.addColorStop(0.0, 'rgba(255, 255, 255, 0.04)');
      depthGrad.addColorStop(0.5, 'rgba(0, 0, 0, 0.0)');
      depthGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0.08)');
      ctx.fillStyle = depthGrad;
      ctx.fillRect(0, 0, w, h);
    }

    // Opposite-hemisphere warm-ivory cream medallions (u = 0.25, u = 0.75)
    const centers = [w * 0.25, w * 0.75];
    const circleR = num === 8 ? 82 : 70;

    for (const cx of centers) {
      const cy = h * 0.5;
      ctx.save();

      // Subtle phenolic ring border around medallion
      ctx.beginPath();
      ctx.arc(cx, cy, circleR + 1.8, 0, Math.PI * 2);
      ctx.fillStyle = num === 8 ? 'rgba(245, 239, 224, 0.18)' : 'rgba(0, 0, 0, 0.18)';
      ctx.fill();

      // Warm-ivory cream circle
      const medGrad = ctx.createRadialGradient(cx - 10, cy - 10, 6, cx, cy, circleR);
      medGrad.addColorStop(0.0, '#fbf7ec');
      medGrad.addColorStop(0.75, ivoryCircle);
      medGrad.addColorStop(1.0, '#ebe3cf');
      ctx.beginPath();
      ctx.arc(cx, cy, circleR, 0, Math.PI * 2);
      ctx.fillStyle = medGrad;
      ctx.fill();

      // Fine Aramith hairline accent ring inside medallion on numbered balls
      ctx.beginPath();
      ctx.arc(cx, cy, circleR - 3.5, 0, Math.PI * 2);
      ctx.strokeStyle = num === 8 ? 'rgba(12, 12, 14, 0.08)' : 'rgba(20, 18, 16, 0.10)';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      if (num === 8) {
        drawCrispEight(ctx, cx, cy, 1.24);
      } else {
        ctx.fillStyle = '#0b0c0e';
        const isTwoDigit = num >= 10;
        const fontSize = isTwoDigit ? 72 : 88;
        ctx.font = `800 ${fontSize}px "Helvetica Neue", Arial, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        if (isTwoDigit) {
          // Slightly tighten kerning for 10–15 so both digits stay comfortably centered
          ctx.save();
          ctx.translate(cx, cy + 2);
          ctx.scale(0.90, 1.0);
          ctx.fillText(String(num), 0, 0);
          ctx.restore();
        } else {
          ctx.fillText(String(num), cx, cy + 2);
        }

        // Authentic tournament bar under 6 and 9
        if (num === 6 || num === 9) {
          ctx.fillStyle = '#0b0c0e';
          ctx.fillRect(cx - 19, cy + 41, 38, 5.5);
        }
      }
      ctx.restore();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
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
// 3. Simonis 860 Worsted-Wool Emerald Baize Textures
//    - bedMap (2048x1024, repeat 1x1): directional worsted weave, subtle overhead
//      3-shade light pool, faint chalk dust smudges, head-string & foot-spot wear,
//      and subtle cushion-edge ambient occlusion.
//    - map (512x512, tiled): matching emerald worsted cloth for cushions & jaws.
//    - normalMap / bumpMap / roughnessMap (512x512, high-freq tiled micro-weave).
// ---------------------------------------------------------------------------
export function createFeltTextures() {
  // --- A. High-frequency tiled worsted-twill micro-weave (512x512) ---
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

  const tcImg = tcCtx.createImageData(tile, tile);
  const bImg = bCtx.createImageData(tile, tile);
  const nImg = nCtx.createImageData(tile, tile);
  const rImg = rCtx.createImageData(tile, tile);
  const heightField = new Float32Array(tile * tile);

  for (let y = 0; y < tile; y++) {
    for (let x = 0; x < tile; x++) {
      // Simonis 860 directional worsted twill: tight diagonal 2x2 rib + subtle nap along X
      const twillA = Math.sin((x * 1.55 + y * 1.15) * Math.PI * 0.5);
      const twillB = Math.sin((x * 0.85 - y * 1.45) * Math.PI * 0.5);
      const warpX = Math.sin(y * 1.57) * 0.35;
      const weftY = Math.sin(x * 1.57) * 0.25;
      const microFiber = (hash2(x, y) - 0.5) * 0.9;
      const napStreak = (hash2(Math.floor(x * 0.25), y) - 0.5) * 0.55;
      const macroMottle = (fbm2D(x * 0.035, y * 0.035, 3) - 0.5) * 0.8;

      const hVal =
        twillA * 0.30 +
        twillB * 0.16 +
        warpX * 0.18 +
        weftY * 0.12 +
        microFiber * 0.26 +
        napStreak * 0.22 +
        macroMottle * 0.20;

      heightField[y * tile + x] = hVal;

      const idx = (y * tile + x) * 4;
      const g = hVal * 15;
      // Deep Simonis 860 tournament emerald baize (rich woven wool, zero flat plastic look)
      tcImg.data[idx]     = Math.max(0, Math.min(255, Math.round(11 + g * 0.30)));
      tcImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(80 + g * 0.72)));
      tcImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(41 + g * 0.40)));
      tcImg.data[idx + 3] = 255;

      const bByte = Math.max(0, Math.min(255, Math.round(128 + hVal * 62)));
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bByte;
      bImg.data[idx + 3] = 255;

      // Roughness variation: 0.80 (sheen on tight fibers) to 0.96 (deep weave troughs)
      const roughByte = Math.max(198, Math.min(248, Math.round(224 - hVal * 18)));
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = roughByte;
      rImg.data[idx + 3] = 255;
    }
  }

  // Sobel-derived tangent-space normal map for crisp cloth micro-lighting
  const strength = 1.65;
  for (let y = 0; y < tile; y++) {
    const ym = (y - 1 + tile) & (tile - 1);
    const yp = (y + 1) & (tile - 1);
    for (let x = 0; x < tile; x++) {
      const xm = (x - 1 + tile) & (tile - 1);
      const xp = (x + 1) & (tile - 1);
      const dx = (heightField[y * tile + xp] - heightField[y * tile + xm]) * strength;
      const dy = (heightField[yp * tile + x] - heightField[ym * tile + x]) * strength;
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

  // --- B. Full-Table Simonis 860 Bed Texture (1536x768, repeat 1x1) ---
  // Combines crisp directional worsted cloth with subtle overhead light pool,
  // ultra-subtle chalk dust smudges, head-string & foot-spot wear marks, and cushion edge AO.
  const bw = 1536;
  const bh = 768;
  const bedCanvas = document.createElement('canvas');
  bedCanvas.width = bw;
  bedCanvas.height = bh;
  const bedCtx = bedCanvas.getContext('2d');

  // Tile the worsted weave cleanly across the full bed (6x3 tiles -> crisp weave)
  const pat = bedCtx.createPattern(tileColorCanvas, 'repeat');
  bedCtx.save();
  bedCtx.scale(0.5, 0.5);
  bedCtx.fillStyle = pat;
  bedCtx.fillRect(0, 0, bw * 2, bh * 2);
  bedCtx.restore();

  // Subtle organic worsted-wool directional nap streaks (short localized fibers, zero scanline banding)
  bedCtx.save();
  for (let i = 0; i < 650; i++) {
    const x = hash2(i, 7.1) * bw;
    const y = hash2(i, 11.3) * bh;
    const len = 28 + hash2(i, 15.9) * 95;
    const hLine = 0.9 + hash2(i, 19.7) * 1.4;
    const alpha = 0.008 + hash2(i, 23.1) * 0.012;
    bedCtx.fillStyle = hash2(i, 29.4) > 0.5
      ? `rgba(115, 205, 148, ${alpha.toFixed(3)})`
      : `rgba(2, 20, 9, ${alpha.toFixed(3)})`;
    bedCtx.fillRect(x, y, len, hLine);
  }
  bedCtx.restore();

  // Subtle overhead 3-shade tournament lamp illumination pool (brighter warm-neutral center, soft rail falloff)
  bedCtx.save();
  bedCtx.globalCompositeOperation = 'screen';
  const lampCenters = [0.26, 0.50, 0.74];
  for (const lx of lampCenters) {
    const lg = bedCtx.createRadialGradient(bw * lx, bh * 0.5, bh * 0.06, bw * lx, bh * 0.5, bw * 0.38);
    lg.addColorStop(0.0, 'rgba(30, 56, 38, 0.22)');
    lg.addColorStop(0.55, 'rgba(16, 34, 21, 0.09)');
    lg.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
    bedCtx.fillStyle = lg;
    bedCtx.fillRect(0, 0, bw, bh);
  }
  bedCtx.restore();

  // Soft perimeter vignette & K66 cushion-underside ambient occlusion shadow along all 4 rails
  bedCtx.save();
  const edgeW = 36;
  const topAO = bedCtx.createLinearGradient(0, 0, 0, edgeW);
  topAO.addColorStop(0.0, 'rgba(2, 12, 6, 0.62)');
  topAO.addColorStop(0.42, 'rgba(2, 14, 7, 0.22)');
  topAO.addColorStop(1.0, 'rgba(2, 14, 7, 0.0)');
  bedCtx.fillStyle = topAO;
  bedCtx.fillRect(0, 0, bw, edgeW);

  const botAO = bedCtx.createLinearGradient(0, bh, 0, bh - edgeW);
  botAO.addColorStop(0.0, 'rgba(2, 12, 6, 0.62)');
  botAO.addColorStop(0.42, 'rgba(2, 14, 7, 0.22)');
  botAO.addColorStop(1.0, 'rgba(2, 14, 7, 0.0)');
  bedCtx.fillStyle = botAO;
  bedCtx.fillRect(0, bh - edgeW, bw, edgeW);

  const leftAO = bedCtx.createLinearGradient(0, 0, edgeW, 0);
  leftAO.addColorStop(0.0, 'rgba(2, 12, 6, 0.62)');
  leftAO.addColorStop(0.42, 'rgba(2, 14, 7, 0.22)');
  leftAO.addColorStop(1.0, 'rgba(2, 14, 7, 0.0)');
  bedCtx.fillStyle = leftAO;
  bedCtx.fillRect(0, 0, edgeW, bh);

  const rightAO = bedCtx.createLinearGradient(bw, 0, bw - edgeW, 0);
  rightAO.addColorStop(0.0, 'rgba(2, 12, 6, 0.62)');
  rightAO.addColorStop(0.42, 'rgba(2, 14, 7, 0.22)');
  rightAO.addColorStop(1.0, 'rgba(2, 14, 7, 0.0)');
  bedCtx.fillStyle = rightAO;
  bedCtx.fillRect(bw - edgeW, 0, edgeW, bh);

  // Subtle corner/edge table darkening so overhead center glow pops naturally
  const vig = bedCtx.createRadialGradient(bw * 0.5, bh * 0.5, bh * 0.34, bw * 0.5, bh * 0.5, bw * 0.62);
  vig.addColorStop(0.0, 'rgba(0, 0, 0, 0.0)');
  vig.addColorStop(0.75, 'rgba(2, 12, 6, 0.14)');
  vig.addColorStop(1.0, 'rgba(1, 8, 4, 0.36)');
  bedCtx.fillStyle = vig;
  bedCtx.fillRect(0, 0, bw, bh);
  bedCtx.restore();

  // Faint head-string & foot-spot wear marks + subtle break-shot track
  bedCtx.save();
  // Head string at u = 0.25 (x = -0.56), Foot spot at u = 0.75 (x = +0.56)
  const headX = bw * 0.25;
  const footX = bw * 0.75;
  const midY = bh * 0.5;

  // Faint circular wear around the break zone (head spot)
  const headWear = bedCtx.createRadialGradient(headX, midY, 4, headX, midY, 64);
  headWear.addColorStop(0.0, 'rgba(180, 220, 206, 0.036)');
  headWear.addColorStop(0.5, 'rgba(165, 206, 194, 0.018)');
  headWear.addColorStop(1.0, 'rgba(165, 206, 194, 0.0)');
  bedCtx.fillStyle = headWear;
  bedCtx.beginPath();
  bedCtx.arc(headX, midY, 64, 0, Math.PI * 2);
  bedCtx.fill();

  // Subtle rack triangle footprint & foot-spot burnishing around u = 0.75..0.86
  const rackWear = bedCtx.createRadialGradient(footX + 38, midY, 10, footX + 38, midY, 114);
  rackWear.addColorStop(0.0, 'rgba(184, 222, 202, 0.034)');
  rackWear.addColorStop(0.6, 'rgba(160, 205, 185, 0.016)');
  rackWear.addColorStop(1.0, 'rgba(160, 205, 185, 0.0)');
  bedCtx.fillStyle = rackWear;
  bedCtx.beginPath();
  bedCtx.ellipse(footX + 40, midY, 124, 88, 0, 0, Math.PI * 2);
  bedCtx.fill();

  // Faint break-line cloth track from head spot toward foot spot
  const trackGrad = bedCtx.createLinearGradient(headX, midY, footX, midY);
  trackGrad.addColorStop(0.0, 'rgba(182, 220, 206, 0.022)');
  trackGrad.addColorStop(0.5, 'rgba(182, 220, 206, 0.012)');
  trackGrad.addColorStop(1.0, 'rgba(182, 220, 206, 0.020)');
  bedCtx.fillStyle = trackGrad;
  bedCtx.fillRect(headX, midY - 10, footX - headX, 20);

  // Ultra-subtle Master-blue chalk dust smudges & micro ball-impact marks
  const chalkSpots = [
    [0.24, 0.49, 24, 0.028],
    [0.26, 0.56, 20, 0.022],
    [0.22, 0.38, 18, 0.018],
    [0.44, 0.52, 24, 0.018],
    [0.61, 0.44, 22, 0.020],
    [0.74, 0.50, 22, 0.026],
    [0.80, 0.46, 18, 0.018],
    [0.82, 0.55, 20, 0.018],
    [0.34, 0.67, 17, 0.016],
    [0.68, 0.30, 18, 0.016],
    [0.52, 0.24, 16, 0.014],
    [0.14, 0.22, 15, 0.014],
    [0.89, 0.78, 16, 0.014],
  ];
  for (const [ux, vy, r, a] of chalkSpots) {
    const cx = ux * bw;
    const cy = vy * bh;
    const cg = bedCtx.createRadialGradient(cx, cy, 1, cx, cy, r);
    cg.addColorStop(0.0, `rgba(176, 212, 232, ${a.toFixed(3)})`);
    cg.addColorStop(0.45, `rgba(164, 204, 224, ${(a * 0.45).toFixed(3)})`);
    cg.addColorStop(1.0, 'rgba(164, 204, 224, 0.0)');
    bedCtx.fillStyle = cg;
    bedCtx.beginPath();
    bedCtx.arc(cx, cy, r, 0, Math.PI * 2);
    bedCtx.fill();
  }

  // Ultra-faint white phenolic break-burn micro-specks near head & foot spots
  for (let i = 0; i < 18; i++) {
    const nearHead = i < 10;
    const bx = (nearHead ? 0.25 : 0.75) * bw + (hash2(i, 41.2) - 0.5) * 95;
    const by = 0.5 * bh + (hash2(i, 53.8) - 0.5) * (nearHead ? 120 : 80);
    const br = 1.2 + hash2(i, 61.4) * 1.5;
    const ba = 0.018 + hash2(i, 73.1) * 0.022;
    bedCtx.fillStyle = `rgba(225, 240, 234, ${ba.toFixed(3)})`;
    bedCtx.beginPath();
    bedCtx.arc(bx, by, br, 0, Math.PI * 2);
    bedCtx.fill();
  }
  bedCtx.restore();

  const bedMap = new THREE.CanvasTexture(bedCanvas);
  bedMap.colorSpace = THREE.SRGBColorSpace;
  bedMap.wrapS = bedMap.wrapT = THREE.ClampToEdgeWrapping;
  bedMap.repeat.set(1, 1);
  bedMap.anisotropy = 16;

  const map = new THREE.CanvasTexture(tileColorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(6, 2);
  map.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(16, 8);
  bumpMap.anisotropy = 8;

  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(16, 8);
  normalMap.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(16, 8);
  roughnessMap.anisotropy = 4;

  return { map, bedMap, bumpMap, normalMap, roughnessMap };
}

// ---------------------------------------------------------------------------
// 4. Procedural Wood Grain Textures (Hard-Rock Maple & Rich Warm Walnut/Mahogany)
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

  // Multi-tone fine quarter-sawn American walnut / mahogany heartwood with subtle linear figure & pores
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

      // Rich deep warm walnut / mahogany palette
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

      // Hand-rubbed satin-lacquer walnut finish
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

export function createDarkWoodTexture() {
  return createWalnutWoodTextures().map;
}

// ---------------------------------------------------------------------------
// 5. Stitched Dark Leather Pocket Shield Texture & Brushed Bronze Metal Texture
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

  // Pebbled dark espresso leather grain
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

  // Subtle warm-tan saddle double-stitching along upper leather rim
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

// ---------------------------------------------------------------------------
// 6. Custom Ebony Cue Butt Texture with Inlaid Maple/Ivory Points & Ringwork
// ---------------------------------------------------------------------------
export function createCueButtTexture() {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  // Deep Macassar ebony base with subtle warm charcoal-brown grain streaks
  ctx.fillStyle = '#141110';
  ctx.fillRect(0, 0, w, h);

  for (let x = 0; x < w; x += 2) {
    const streak = hash2(x, 7.1);
    ctx.fillStyle = streak > 0.55
      ? `rgba(48, 32, 22, ${(0.12 + streak * 0.14).toFixed(3)})`
      : `rgba(8, 7, 7, 0.25)`;
    ctx.fillRect(x, 0, 2, h);
  }

  // Four traditional inlaid maple/ivory spearhead splice points along the forearm
  const numPoints = 4;
  for (let i = 0; i < numPoints; i++) {
    const cx = (i + 0.5) * (w / numPoints);
    const halfBase = w / (numPoints * 2.55);

    // Outer brass/amber veneer
    ctx.fillStyle = '#a67b43';
    ctx.beginPath();
    ctx.moveTo(cx - halfBase, h);
    ctx.lineTo(cx, h * 0.10);
    ctx.lineTo(cx + halfBase, h);
    ctx.closePath();
    ctx.fill();

    // Inner dark ebony hairline veneer
    ctx.fillStyle = '#151210';
    ctx.beginPath();
    ctx.moveTo(cx - halfBase * 0.80, h);
    ctx.lineTo(cx, h * 0.17);
    ctx.lineTo(cx + halfBase * 0.80, h);
    ctx.closePath();
    ctx.fill();

    // Cream-ivory & curly-maple inner spearhead
    ctx.fillStyle = '#e7d9bc';
    ctx.beginPath();
    ctx.moveTo(cx - halfBase * 0.62, h);
    ctx.lineTo(cx, h * 0.24);
    ctx.lineTo(cx + halfBase * 0.62, h);
    ctx.closePath();
    ctx.fill();

    // Small ivory diamond inlay centered inside each point
    const dy = h * 0.66;
    ctx.fillStyle = '#1b1512';
    ctx.beginPath();
    ctx.moveTo(cx, dy - 26);
    ctx.lineTo(cx + 11, dy);
    ctx.lineTo(cx, dy + 26);
    ctx.lineTo(cx - 11, dy);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#f3ebda';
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
//    Dual-lobe: crisp dark core right at ball-cloth contact point + soft ambient skirt
// ---------------------------------------------------------------------------
export function createContactShadowTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const c = size / 2;

  const grad = ctx.createRadialGradient(c, c, 2, c, c, c - 2);
  grad.addColorStop(0.00, 'rgba(1, 6, 3, 0.96)');
  grad.addColorStop(0.16, 'rgba(1, 7, 3, 0.88)');
  grad.addColorStop(0.32, 'rgba(2, 9, 4, 0.56)');
  grad.addColorStop(0.50, 'rgba(2, 11, 5, 0.24)');
  grad.addColorStop(0.72, 'rgba(2, 12, 6, 0.08)');
  grad.addColorStop(0.88, 'rgba(2, 12, 6, 0.02)');
  grad.addColorStop(1.00, 'rgba(2, 12, 6, 0.00)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------
// 8. Dark Upscale Billiards Club PMREM Studio Environment
//    Explicit bright overhead rectangular 3-shade billiard light bar (4200K)
//    so every glossy phenolic ball displays crisp overhead rectangular lamp reflections!
// ---------------------------------------------------------------------------
export function createBilliardStudioEnv(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x040605);

  // Overhead rectangular 3-shade billiard light bar housing (dark silhouette frame)
  const barY = 3.85;
  const housing = new THREE.Mesh(
    new THREE.BoxGeometry(6.8, 0.14, 1.42),
    new THREE.MeshBasicMaterial({ color: 0x050605 })
  );
  housing.position.set(0, barY + 0.10, 0);
  envScene.add(housing);

  // 3 bright rectangular warm-white 4200K diffuser light panels along the X table axis
  // RGB ~(1.0, 0.94, 0.85) boosted to HDR intensity for razor-crisp phenolic clearcoat reflections
  const shadeLightMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(6.4, 6.02, 5.44),
    side: THREE.DoubleSide,
  });
  const shadeXs = [-2.08, 0.0, 2.08];
  for (const sx of shadeXs) {
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(1.78, 0.96), shadeLightMat);
    panel.position.set(sx, barY, 0);
    panel.rotation.x = Math.PI / 2;
    envScene.add(panel);

    // Inner warmer bulb core inside each shade for realistic luminance depth
    const bulbCore = new THREE.Mesh(
      new THREE.PlaneGeometry(1.22, 0.42),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(8.6, 8.15, 7.35),
        side: THREE.DoubleSide,
      })
    );
    bulbCore.position.set(sx, barY - 0.01, 0);
    bulbCore.rotation.x = Math.PI / 2;
    envScene.add(bulbCore);
  }

  // Subtle brass shade rim glow strips flanking the 3-shade bar
  const trimGlowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.45, 1.24, 0.88),
    side: THREE.DoubleSide,
  });
  for (const sz of [-0.66, 0.66]) {
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 0.07), trimGlowMat);
    strip.position.set(0, barY - 0.02, sz);
    strip.rotation.x = Math.PI / 2;
    envScene.add(strip);
  }

  // Distant warm tungsten billiards-club wall sconces (subtle warm catchlights on rails & balls)
  const sconceMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.65, 1.22, 0.78),
    side: THREE.DoubleSide,
  });
  const sconcePositions = [
    [ 5.6, 1.45, -2.4],
    [ 5.6, 1.45,  2.4],
    [-5.6, 1.45, -2.4],
    [-5.6, 1.45,  2.4],
    [ 0.0, 1.55, -5.2],
    [ 0.0, 1.55,  5.2],
  ];
  for (const [x, y, z] of sconcePositions) {
    const sconce = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.62), sconceMat);
    sconce.position.set(x, y, z);
    sconce.lookAt(0, 0.4, 0);
    envScene.add(sconce);
  }

  // Subtle emerald baize lower-hemisphere bounce so lower curved sides of phenolic balls glow realistically
  const feltBounce = new THREE.Mesh(
    new THREE.PlaneGeometry(11, 6.5),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.015, 0.115, 0.052),
      side: THREE.DoubleSide,
    })
  );
  feltBounce.position.set(0, -2.8, 0);
  feltBounce.rotation.x = -Math.PI / 2;
  envScene.add(feltBounce);

  // Subtle warm walnut rail perimeter bounce
  const railBounceMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.075, 0.038, 0.020),
    side: THREE.DoubleSide,
  });
  for (const sz of [-4.2, 4.2]) {
    const rb = new THREE.Mesh(new THREE.PlaneGeometry(10, 1.2), railBounceMat);
    rb.position.set(0, -1.6, sz);
    rb.lookAt(0, 0, 0);
    envScene.add(rb);
  }

  // Tight sigma (0.014) preserves crisp rectangular 3-shade reflections on glossy phenolic clearcoat
  const renderTarget = pmrem.fromScene(envScene, 0.014);
  pmrem.dispose();
  return renderTarget.texture;
}

// ---------------------------------------------------------------------------
// 9. Seamless Moody Upscale Billiards Club Backdrop Gradient (Dome)
// ---------------------------------------------------------------------------
export function createClubBackdropTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  // Top = dark club ceiling, Mid = warm-charcoal club horizon matching scene fog (#060807), Bottom = floor
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.00, '#030404');
  grad.addColorStop(0.24, '#070a09');
  grad.addColorStop(0.42, '#0c120e');
  grad.addColorStop(0.49, '#080b09');
  grad.addColorStop(0.55, '#060807');
  grad.addColorStop(1.00, '#050706');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
