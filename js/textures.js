// Procedural textures & studio PMREM environment for 3D American 8-Ball Billiards.
// Zero external URLs, zero CDN fonts, 100% locally generated CanvasTextures.

import * as THREE from 'three';
import { BALL_COLORS } from './config.js';

function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

// Pure-geometry crisp "8" numeral (font/OS independent, classic tournament proportion)
function drawCrispEight(ctx, cx, cy, scale = 1.0) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  ctx.fillStyle = '#080809';
  ctx.beginPath();
  ctx.ellipse(0, -18.5, 21.5, 20.0, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(0, 17.5, 25.0, 23.0, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#f2efe5';
  ctx.beginPath();
  ctx.ellipse(0, -18.5, 9.8, 9.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(0, 17.5, 12.2, 11.2, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

// ---------------------------------------------------------------------------
// 1. Glossy Phenolic Pool Ball Textures (0 = 6-Red-Dot Cue Ball, 1-15 = Solids/8/Stripes)
// ---------------------------------------------------------------------------
export function createBallTexture(num) {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  if (num === 0) {
    // Tournament pro-cup cue ball: luminous warm porcelain ivory with 6 crisp red spots
    ctx.fillStyle = '#faf7f0';
    ctx.fillRect(0, 0, w, h);

    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.08)');
    grad.addColorStop(0.5, 'rgba(0, 0, 0, 0)');
    grad.addColorStop(1, 'rgba(225, 218, 204, 0.10)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = '#c81e24';
    const dotR = 23;
    // 4 equatorial red dots (wrap seamlessly at u=0 and u=1)
    const eqXs = [0, w * 0.25, w * 0.5, w * 0.75, w];
    for (const cx of eqXs) {
      ctx.beginPath();
      ctx.arc(cx, h * 0.5, dotR, 0, Math.PI * 2);
      ctx.fill();
    }
    // 2 polar red dots (in equirectangular projection, polar caps span dotR from top/bottom)
    ctx.fillRect(0, 0, w, dotR);
    ctx.fillRect(0, h - dotR, w, dotR);
  } else {
    const isStripe = num >= 9;
    const baseColor = num === 8 ? '#050608' : (BALL_COLORS[num] || '#141416');

    if (isStripe) {
      // Warm cream-ivory poles with bold saturated equatorial band
      ctx.fillStyle = '#f6f3ea';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = baseColor;
      ctx.fillRect(0, h * 0.22, w, h * 0.56);

      // Subtle crisp stripe border transition
      ctx.fillStyle = 'rgba(0, 0, 0, 0.08)';
      ctx.fillRect(0, h * 0.22, w, 2);
      ctx.fillRect(0, h * 0.78 - 2, w, 2);
    } else {
      ctx.fillStyle = baseColor;
      ctx.fillRect(0, 0, w, h);
    }

    // Cream-white circular medallions on opposite hemispheres (u = 0.25 and u = 0.75)
    const centers = [w * 0.25, w * 0.75];
    const circleR = num === 8 ? 88 : 74;

    for (const cx of centers) {
      const cy = h * 0.5;
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, circleR, 0, Math.PI * 2);
      ctx.fillStyle = num === 8 ? '#f2efe5' : '#f6f3eb';
      ctx.fill();

      if (num !== 8) {
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.12)';
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }

      if (num === 8) {
        drawCrispEight(ctx, cx, cy, 1.32);
      } else {
        ctx.fillStyle = '#0c0d10';
        const fontSize = num >= 10 ? 78 : 94;
        ctx.font = `800 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(num), cx, cy + 2);

        // Tournament bar under 6 and 9
        if (num === 6 || num === 9) {
          ctx.fillRect(cx - 21, cy + 44, 42, 6);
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
export function createLacquerScratchMap(intensity = 0.85) {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#080808';
  ctx.fillRect(0, 0, size, size);

  const count = Math.floor(96 * intensity);
  for (let i = 0; i < count; i++) {
    const x = hash2(i, 1.3) * size;
    const y = hash2(i, 4.7) * size;
    const len = 18 + hash2(i, 9.1) * 68;
    const ang = hash2(i, 2.9) * Math.PI * 2;
    const alpha = (0.035 + hash2(i, 7.5) * 0.11) * Math.min(1.4, intensity);
    ctx.strokeStyle = `rgba(190, 196, 194, ${alpha.toFixed(3)})`;
    ctx.lineWidth = 0.55 + hash2(i, 5.2) * 0.85;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(
      x + Math.cos(ang) * len * 0.5 + (hash2(i, 8.2) - 0.5) * 12,
      y + Math.sin(ang) * len * 0.5 + (hash2(i, 3.4) - 0.5) * 12,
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
// 3. Tournament Emerald Worsted-Wool Baize Felt (Color + Bump)
// ---------------------------------------------------------------------------
export function createFeltTextures() {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cctx = colorCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d');

  const cImg = cctx.createImageData(size, size);
  const bImg = bctx.createImageData(size, size);
  const cd = cImg.data;
  const bd = bImg.data;

  // Deep tournament emerald baize (#0b5d2e) with subtle worsted twill weave
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const n1 = hash2(x, y);
      const n2 = hash2(Math.floor(x / 3), Math.floor(y / 3));
      const n3 = hash2(Math.floor(x / 11), Math.floor(y / 11));
      const weave = Math.sin((x + y) * 1.25) * 0.5 + 0.5;
      const cross = Math.sin((x - y) * 1.25) * 0.5 + 0.5;
      const grain =
        (n1 - 0.5) * 14 +
        (n2 - 0.5) * 9 +
        (n3 - 0.5) * 6 +
        (weave * 0.55 + cross * 0.45 - 0.5) * 7;

      cd[idx]     = Math.max(0, Math.min(255, Math.round(10 + grain * 0.28)));
      cd[idx + 1] = Math.max(0, Math.min(255, Math.round(88 + grain * 0.72)));
      cd[idx + 2] = Math.max(0, Math.min(255, Math.round(42 + grain * 0.40)));
      cd[idx + 3] = 255;

      const bVal = Math.max(0, Math.min(255, Math.round(128 + grain * 4.2)));
      bd[idx] = bd[idx + 1] = bd[idx + 2] = bVal;
      bd[idx + 3] = 255;
    }
  }

  cctx.putImageData(cImg, 0, 0);
  bctx.putImageData(bImg, 0, 0);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(7, 3.5);
  map.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(7, 3.5);
  bumpMap.anisotropy = 4;

  return { map, bumpMap };
}

// ---------------------------------------------------------------------------
// 4. Procedural Wood Grain Textures (Honey Maple Shaft & Dark Varnished Walnut Rails)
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
      const wave = Math.sin(u * Math.PI * 12 + Math.sin(v * Math.PI * 2.5) * 1.4);
      const fine = (hash2(Math.floor(x * 0.5), Math.floor(y * 0.15)) - 0.5) * 0.24;
      const ring = 0.5 + 0.5 * Math.sin((u * 14 + wave * 0.8 + v * 1.6) * Math.PI);
      const t = Math.max(0, Math.min(1, ring * 0.72 + fine + 0.16));

      const idx = (y * w + x) * 4;
      d[idx]     = Math.round(188 + t * 42);
      d[idx + 1] = Math.round(154 + t * 44);
      d[idx + 2] = Math.round(108 + t * 38);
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

export function createDarkWoodTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;

  // Rich varnished American walnut grain for luxury pool table rails
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const warp = Math.sin(x * 0.025 + Math.sin(y * 0.015) * 2.0) * 2.4;
      const grain = Math.sin(y * 0.18 + warp) * 0.5 + 0.5;
      const streak = Math.sin(y * 0.52 + warp * 1.6) * 0.5 + 0.5;
      const figure = Math.sin(y * 0.065 + warp * 0.7) * 0.5 + 0.5;
      const pore = hash2(Math.floor(x * 0.18), y) > 0.88 ? 1.0 : 0.0;
      const fine = hash2(Math.floor(x * 0.25), y) * 0.18;
      const val = Math.max(0, Math.min(1, grain * 0.44 + streak * 0.24 + figure * 0.20 + fine));

      const idx = (y * size + x) * 4;
      d[idx]     = Math.max(0, Math.min(255, Math.round(62 + val * 84 - pore * 16))); // warm walnut R
      d[idx + 1] = Math.max(0, Math.min(255, Math.round(36 + val * 50 - pore * 10))); // G
      d[idx + 2] = Math.max(0, Math.min(255, Math.round(20 + val * 28 - pore * 6)));  // B
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 1);
  tex.anisotropy = 8;
  return tex;
}

// ---------------------------------------------------------------------------
// 5. Grounded Contact Shadow Disc Texture
// ---------------------------------------------------------------------------
export function createContactShadowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0.0,  'rgba(0, 0, 0, 0.92)');
  grad.addColorStop(0.28, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.52, 'rgba(0, 0, 0, 0.28)');
  grad.addColorStop(0.78, 'rgba(0, 0, 0, 0.05)');
  grad.addColorStop(1.0,  'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------
// 6. Dark Billiards Club PMREM Studio Environment
// ---------------------------------------------------------------------------
export function createBilliardStudioEnv(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x060807);

  // Primary overhead tournament pool-table softbox chandelier
  const lampGeo = new THREE.PlaneGeometry(5.2, 0.86);
  const lampMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(4.8, 4.65, 4.35),
    side: THREE.DoubleSide,
  });
  const mainLamp = new THREE.Mesh(lampGeo, lampMat);
  mainLamp.position.set(0, 4.4, -1.4);
  mainLamp.lookAt(0, 0, 0);
  envScene.add(mainLamp);

  // Secondary front-overhead softbox so reflections stay crisp from every angle
  const frontLamp = new THREE.Mesh(
    new THREE.PlaneGeometry(4.4, 0.55),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(3.1, 3.0, 2.85),
      side: THREE.DoubleSide,
    })
  );
  frontLamp.position.set(0, 4.5, 1.8);
  frontLamp.lookAt(0, 0, 0);
  envScene.add(frontLamp);

  // Thin high rim strip for glossy specular edge definition
  const rimStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(4.2, 0.16),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.4, 2.35, 2.2),
      side: THREE.DoubleSide,
    })
  );
  rimStrip.position.set(0, 4.8, -3.4);
  rimStrip.lookAt(0, 0, 0);
  envScene.add(rimStrip);

  // Warm club flank catchlights on balls and lacquered rails
  const flankMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(2.1, 1.95, 1.75),
    side: THREE.DoubleSide,
  });
  const rightFlank = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.24), flankMat);
  rightFlank.position.set(4.3, 1.1, 0.35);
  rightFlank.lookAt(0, 0, 0);
  envScene.add(rightFlank);

  const leftFlank = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.22), flankMat);
  leftFlank.position.set(-4.3, 1.25, 0.45);
  leftFlank.lookAt(0, 0, 0);
  envScene.add(leftFlank);

  // Very subtle emerald baize under-bounce
  const feltBounce = new THREE.Mesh(
    new THREE.PlaneGeometry(10, 10),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.004, 0.024, 0.011),
      side: THREE.DoubleSide,
    })
  );
  feltBounce.position.set(0, -3.6, 0);
  feltBounce.rotation.x = -Math.PI / 2;
  envScene.add(feltBounce);

  const renderTarget = pmrem.fromScene(envScene, 0.025);
  pmrem.dispose();
  return renderTarget.texture;
}

// ---------------------------------------------------------------------------
// 7. Seamless Moody Dark Billiards Club Backdrop Gradient (Dome)
// ---------------------------------------------------------------------------
export function createClubBackdropTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  // Top (0.0) = zenith, Mid (0.5) = horizon (exact match to fog #060908), Bottom (1.0) = nadir
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.00, '#040605');
  grad.addColorStop(0.28, '#090f0c');
  grad.addColorStop(0.42, '#0b130f');
  grad.addColorStop(0.52, '#060908');
  grad.addColorStop(1.00, '#060908');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
