// Articulated 3D Player Hands (Left Bridge Hand + Right Grip Hand)
// Smooth PBR skin shading, tailored forearm cuffs, felt/rail bridge adaptation,
// animated cue-tip chalking motion, and zero FPV/AIM sightline obstruction.

import * as THREE from 'three';
import { createChalkCubeTextures } from './textures.js';

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const smoothstep = THREE.MathUtils.smoothstep;

// Subtle procedural skin micro-variation (warm knuckles & palm tint, zero external assets)
function createSkinTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0.0, '#e3ae8c');
  grad.addColorStop(0.5, '#d9a07c');
  grad.addColorStop(1.0, '#cc906c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle organic skin pore & warm subsurface blush speckles
  for (let i = 0; i < 650; i++) {
    const x = ((Math.sin(i * 127.1) * 43758.5453) % 1 + 1) % 1 * size;
    const y = ((Math.sin(i * 311.7) * 43758.5453) % 1 + 1) % 1 * size;
    const r = 1.0 + (((Math.sin(i * 74.7) * 43758.5453) % 1 + 1) % 1) * 2.5;
    ctx.fillStyle = i % 2 === 0
      ? 'rgba(255, 214, 190, 0.065)'
      : 'rgba(155, 92, 66, 0.055)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

// Refined dark charcoal-navy suiting wool micro-weave for tailored player sleeves
function createSuitSleeveTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#1b2029';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y += 2) {
    for (let x = 0; x < size; x += 4) {
      const diag = ((x + y) % 8 === 0) ? 1 : 0;
      ctx.fillStyle = diag ? 'rgba(66, 78, 98, 0.18)' : 'rgba(10, 12, 18, 0.22)';
      ctx.fillRect(x, y, 2, 2);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  return tex;
}

// Smooth vertical alpha-fade map so extended upper-arm sleeves dissolve organically toward the shoulder
// (UV v=0 near elbow -> 100% opaque; v=1 near shoulder tip -> smoothly fades to 0% with zero severed seam)
function createSleeveFadeAlphaMap() {
  const w = 32;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    // Canvas y=0 maps to UV v=1 (shoulder end); Canvas y=h-1 maps to UV v=0 (elbow end)
    const v = 1.0 - y / (h - 1);
    let alpha = 1.0;
    if (v > 0.34) {
      const t = clamp((v - 0.34) / 0.62, 0, 1);
      // Smooth cubic fade-out toward shoulder end
      alpha = 1.0 - t * t * (3 - 2 * t);
    }
    const byte = Math.round(clamp(alpha, 0, 1) * 255);
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      img.data[idx] = byte;
      img.data[idx + 1] = byte;
      img.data[idx + 2] = byte;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

// Build a smooth articulated 3-phalanx finger chain anchored at its base knuckle (points[0])
// so the finger can articulate cleanly around its knuckle with zero joint dislocation.
function buildArticulatedFinger(points, radii, skinMat, nailMat, geometries) {
  const fingerGroup = new THREE.Group();
  const origin = points[0];
  fingerGroup.position.copy(origin);
  const localPts = points.map((p) => p.clone().sub(origin));
  const up = new THREE.Vector3(0, 1, 0);
  const segVec = new THREE.Vector3();
  const mid = new THREE.Vector3();

  for (let i = 0; i < localPts.length - 1; i++) {
    const a = localPts[i];
    const b = localPts[i + 1];
    segVec.subVectors(b, a);
    const len = segVec.length();
    if (len < 1e-5) continue;

    const rAvg = (radii[i] + radii[i + 1]) * 0.5;
    const capGeo = new THREE.CapsuleGeometry(rAvg, Math.max(0.001, len - rAvg * 0.35), 8, 14);
    geometries.push(capGeo);
    const segMesh = new THREE.Mesh(capGeo, skinMat);
    mid.addVectors(a, b).multiplyScalar(0.5);
    segMesh.position.copy(mid);
    segMesh.quaternion.setFromUnitVectors(up, segVec.clone().normalize());
    segMesh.castShadow = true;
    segMesh.receiveShadow = true;
    fingerGroup.add(segMesh);

    // Rounded knuckle/interphalangeal joint sphere for seamless smooth joints
    const jGeo = new THREE.SphereGeometry(radii[i] * 1.03, 12, 10);
    geometries.push(jGeo);
    const jMesh = new THREE.Mesh(jGeo, skinMat);
    jMesh.position.copy(a);
    jMesh.castShadow = true;
    fingerGroup.add(jMesh);
  }

  // Smooth rounded fingertip + subtle fingernail
  const tip = localPts[localPts.length - 1];
  const prev = localPts[localPts.length - 2];
  const tipR = radii[radii.length - 1];
  const tipGeo = new THREE.SphereGeometry(tipR, 12, 10);
  geometries.push(tipGeo);
  const tipMesh = new THREE.Mesh(tipGeo, skinMat);
  tipMesh.position.copy(tip);
  fingerGroup.add(tipMesh);

  if (nailMat && prev) {
    const dir = new THREE.Vector3().subVectors(tip, prev).normalize();
    const nailGeo = new THREE.BoxGeometry(tipR * 1.25, tipR * 0.28, tipR * 1.45);
    geometries.push(nailGeo);
    const nail = new THREE.Mesh(nailGeo, nailMat);
    nail.position.copy(tip).addScaledVector(dir, -tipR * 0.32);
    nail.position.y += tipR * 0.72;
    nail.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    fingerGroup.add(nail);
  }

  return fingerGroup;
}

// Build wrist + crisp white shirt cuff + full tapered forearm sleeve + smooth elbow bend
// + extended upper-arm tailored jacket sleeve with organic tapered & soft-blended ending.
// Pivoted cleanly at wristPos so forearm pitch articulates naturally with zero gaps.
function buildForearmWithCuff(
  wristPos,
  elbowPos,
  shoulderPos,
  skinMat,
  shirtMat,
  sleeveMat,
  sleeveFadeMat,
  brassMat,
  geometries,
  isLeft
) {
  const armGroup = new THREE.Group();
  armGroup.position.copy(wristPos);

  const localElbow = elbowPos.clone().sub(wristPos);
  const localShoulder = shoulderPos.clone().sub(wristPos);
  const foreLen = localElbow.length();
  const foreUnit = localElbow.clone().normalize();
  const up = new THREE.Vector3(0, 1, 0);
  const foreQ = new THREE.Quaternion().setFromUnitVectors(up, foreUnit);

  // 1. Bare skin wrist section (first 22% of forearm length, gently contoured)
  const wristLen = foreLen * 0.22;
  const wristPts = [
    new THREE.Vector2(0.0245, 0.0),
    new THREE.Vector2(0.0258, wristLen * 0.45),
    new THREE.Vector2(0.0295, wristLen),
  ];
  const wristGeo = new THREE.LatheGeometry(wristPts, 18);
  geometries.push(wristGeo);
  const wristMesh = new THREE.Mesh(wristGeo, skinMat);
  wristMesh.quaternion.copy(foreQ);
  wristMesh.scale.set(1.08, 1, 0.76);
  wristMesh.castShadow = true;
  wristMesh.receiveShadow = true;
  armGroup.add(wristMesh);

  // Rounded wrist joint sphere for seamless wrist pitch articulation
  const wristJointGeo = new THREE.SphereGeometry(0.0255, 14, 12);
  geometries.push(wristJointGeo);
  const wristJoint = new THREE.Mesh(wristJointGeo, skinMat);
  wristJoint.scale.set(1.06, 0.82, 0.78);
  wristJoint.castShadow = true;
  armGroup.add(wristJoint);

  // 2. Crisp white tailored shirt cuff peeking out beneath jacket sleeve
  const cuffStart = wristLen * 0.84;
  const cuffLen = 0.028;
  const cuffGeo = new THREE.CylinderGeometry(0.0345, 0.0322, cuffLen, 20);
  geometries.push(cuffGeo);
  const cuffMesh = new THREE.Mesh(cuffGeo, shirtMat);
  cuffMesh.position.copy(foreUnit).multiplyScalar(cuffStart + cuffLen * 0.5);
  cuffMesh.quaternion.copy(foreQ);
  cuffMesh.scale.set(1.08, 1, 0.80);
  cuffMesh.castShadow = true;
  armGroup.add(cuffMesh);

  // Subtle brushed brass cufflink on the outer side of the shirt cuff
  const linkGeo = new THREE.CylinderGeometry(0.0042, 0.0042, 0.004, 12);
  geometries.push(linkGeo);
  const linkMesh = new THREE.Mesh(linkGeo, brassMat);
  const sideOffset = isLeft ? -0.030 : 0.030;
  linkMesh.position.copy(foreUnit).multiplyScalar(cuffStart + cuffLen * 0.45);
  linkMesh.position.z += sideOffset;
  linkMesh.rotation.x = Math.PI * 0.5;
  armGroup.add(linkMesh);

  // 3. Full tailored dark wool forearm jacket sleeve extending smoothly to the elbow
  const sleeveStart = cuffStart + cuffLen * 0.62;
  const sleeveLen = Math.max(0.14, foreLen - sleeveStart);
  const foreSleevePts = [
    new THREE.Vector2(0.0365, 0.0),
    new THREE.Vector2(0.0390, sleeveLen * 0.14),
    new THREE.Vector2(0.0435, sleeveLen * 0.48),
    new THREE.Vector2(0.0485, sleeveLen * 0.80),
    new THREE.Vector2(0.0505, sleeveLen),
  ];
  const sleeveGeo = new THREE.LatheGeometry(foreSleevePts, 22);
  geometries.push(sleeveGeo);
  const sleeveMesh = new THREE.Mesh(sleeveGeo, sleeveMat);
  sleeveMesh.position.copy(foreUnit).multiplyScalar(sleeveStart);
  sleeveMesh.quaternion.copy(foreQ);
  sleeveMesh.scale.set(1.08, 1, 0.85);
  sleeveMesh.castShadow = true;
  sleeveMesh.receiveShadow = true;
  armGroup.add(sleeveMesh);

  // Subtle pair of tailored blazer cuff buttons on outer wrist edge
  const btnGeo = new THREE.CylinderGeometry(0.0036, 0.0036, 0.003, 10);
  geometries.push(btnGeo);
  for (let b = 0; b < 2; b++) {
    const btn = new THREE.Mesh(btnGeo, brassMat);
    btn.position.copy(foreUnit).multiplyScalar(sleeveStart + 0.016 + b * 0.015);
    btn.position.z += isLeft ? -0.035 : 0.035;
    btn.rotation.x = Math.PI * 0.5;
    armGroup.add(btn);
  }

  // 4. Sculpted rounded elbow joint seamlessly bridging forearm -> upper arm
  const elbowJointGeo = new THREE.SphereGeometry(0.050, 18, 14);
  geometries.push(elbowJointGeo);
  const elbowJoint = new THREE.Mesh(elbowJointGeo, sleeveMat);
  elbowJoint.position.copy(localElbow);
  elbowJoint.scale.set(1.06, 0.94, 0.86);
  elbowJoint.castShadow = true;
  elbowJoint.receiveShadow = true;
  armGroup.add(elbowJoint);

  // 5. Extended Upper-Arm Tailored Sleeve with smooth anatomical taper & blended shoulder fade
  const upperArmGroup = new THREE.Group();
  upperArmGroup.name = isLeft ? 'BridgeUpperArmSleeve' : 'GripUpperArmSleeve';
  upperArmGroup.position.copy(localElbow);

  const upperVec = localShoulder.clone().sub(localElbow);
  const upperLen = Math.max(0.18, upperVec.length());
  const upperUnit = upperVec.clone().normalize();
  const upperQ = new THREE.Quaternion().setFromUnitVectors(up, upperUnit);

  // Smoothly contoured bicep -> gracefully tapered & closed shoulder silhouette (never hollow/severed!)
  const upperPts = [
    new THREE.Vector2(0.0495, 0.000),
    new THREE.Vector2(0.0535, upperLen * 0.22),
    new THREE.Vector2(0.0555, upperLen * 0.45),
    new THREE.Vector2(0.0510, upperLen * 0.68),
    new THREE.Vector2(0.0410, upperLen * 0.84),
    new THREE.Vector2(0.0255, upperLen * 0.94),
    new THREE.Vector2(0.0020, upperLen),
  ];
  const upperGeo = new THREE.LatheGeometry(upperPts, 22);
  geometries.push(upperGeo);
  const upperMesh = new THREE.Mesh(upperGeo, sleeveFadeMat);
  upperMesh.quaternion.copy(upperQ);
  upperMesh.scale.set(1.06, 1.0, 0.86);
  upperMesh.renderOrder = 2;
  upperArmGroup.add(upperMesh);

  armGroup.add(upperArmGroup);

  return { armGroup, upperArmGroup };
}

export function createPlayerHands() {
  const group = new THREE.Group();
  group.name = 'PlayerHands';
  group.visible = false;

  const geometries = [];
  const materials = [];
  const textures = [];

  const skinTex = createSkinTexture();
  const sleeveWoolTex = createSuitSleeveTexture();
  const sleeveFadeAlphaTex = createSleeveFadeAlphaMap();
  textures.push(skinTex, sleeveWoolTex, sleeveFadeAlphaTex);

  const skinMat = new THREE.MeshPhysicalMaterial({
    map: skinTex,
    color: new THREE.Color(0xf2ccb0),
    roughness: 0.54,
    metalness: 0.0,
    sheen: 0.30,
    sheenRoughness: 0.72,
    sheenColor: new THREE.Color(0xffd2b8),
    clearcoat: 0.07,
    clearcoatRoughness: 0.45,
    envMapIntensity: 0.55,
  });

  const nailMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0xebd2c4),
    roughness: 0.24,
    metalness: 0.0,
    clearcoat: 0.65,
    clearcoatRoughness: 0.16,
  });

  const shirtMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xede9df),
    roughness: 0.82,
    metalness: 0.0,
  });

  const sleeveMat = new THREE.MeshPhysicalMaterial({
    map: sleeveWoolTex,
    color: new THREE.Color(0xffffff),
    roughness: 0.84,
    metalness: 0.02,
    sheen: 0.38,
    sheenRoughness: 0.78,
    sheenColor: new THREE.Color(0x4a586e),
  });

  const sleeveFadeMat = new THREE.MeshPhysicalMaterial({
    map: sleeveWoolTex,
    alphaMap: sleeveFadeAlphaTex,
    color: new THREE.Color(0xffffff),
    roughness: 0.84,
    metalness: 0.02,
    sheen: 0.38,
    sheenRoughness: 0.78,
    sheenColor: new THREE.Color(0x4a586e),
    transparent: true,
    depthWrite: false,
  });

  const brassMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xd2ad62),
    roughness: 0.28,
    metalness: 0.88,
  });

  // Master-style blue chalk cube textures for chalking animation
  const chalkTex = createChalkCubeTextures();
  textures.push(chalkTex.sideMap, chalkTex.topMap);

  const chalkSideMat = new THREE.MeshStandardMaterial({
    map: chalkTex.sideMap,
    roughness: 0.82,
    metalness: 0.0,
  });
  const chalkTopMat = new THREE.MeshStandardMaterial({
    map: chalkTex.topMap,
    roughness: 0.94,
    metalness: 0.0,
  });
  const chalkBottomMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0x14448c),
    roughness: 0.85,
  });

  materials.push(skinMat, nailMat, shirtMat, sleeveMat, sleeveFadeMat, brassMat, chalkSideMat, chalkTopMat, chalkBottomMat);

  // =========================================================================
  // 1. LEFT BRIDGE HAND (左手架杆手)
  //    Local frame: +X forward toward cue ball, +Y up, +Z player's right
  //    Origin (0, 0, 0) = cue shaft cradle center
  // =========================================================================
  const bridgeRoot = new THREE.Group();
  bridgeRoot.name = 'BridgeHandRoot';

  const bridgeHand = new THREE.Group();
  bridgeHand.name = 'BridgeHandMesh';
  bridgeRoot.add(bridgeHand);

  // Arched palm / metacarpal bridge body (sculpted smooth rounded dome sitting to the left & below shaft)
  const palmGeo = new THREE.SphereGeometry(0.036, 18, 14);
  geometries.push(palmGeo);
  const palmMesh = new THREE.Mesh(palmGeo, skinMat);
  palmMesh.position.set(-0.042, -0.020, -0.028);
  palmMesh.scale.set(1.22, 0.44, 0.96);
  palmMesh.rotation.set(0.08, 0.16, -0.10);
  palmMesh.castShadow = true;
  palmMesh.receiveShadow = true;
  bridgeHand.add(palmMesh);

  // Thenar (thumb-base) fleshy pad curving under the shaft from left toward right
  const padGeo = new THREE.SphereGeometry(0.022, 14, 12);
  geometries.push(padGeo);
  const padMesh = new THREE.Mesh(padGeo, skinMat);
  padMesh.position.set(-0.024, -0.021, -0.008);
  padMesh.scale.set(1.18, 0.62, 0.88);
  padMesh.castShadow = true;
  bridgeHand.add(padMesh);

  // Thumb forming the raised inner/right V-groove cradle wall (stays low at y <= +0.004!)
  const bridgeThumb = buildArticulatedFinger(
    [
      new THREE.Vector3(-0.026, -0.022, -0.014),
      new THREE.Vector3(-0.006, -0.011,  0.004),
      new THREE.Vector3( 0.016, -0.006,  0.014),
      new THREE.Vector3( 0.032, -0.012,  0.018),
    ],
    [0.0115, 0.0096, 0.0084, 0.0072],
    skinMat,
    nailMat,
    geometries
  );
  bridgeHand.add(bridgeThumb);

  // Index finger arching smoothly beside the left side of the cue shaft (classic low-profile pro bridge loop)
  // Highest point stays below y = +0.008 so it NEVER obscures FPV or AIM sightline!
  const bridgeIndex = buildArticulatedFinger(
    [
      new THREE.Vector3(-0.014, -0.014, -0.022),
      new THREE.Vector3( 0.008, -0.004, -0.013),
      new THREE.Vector3( 0.028, -0.015, -0.004),
      new THREE.Vector3( 0.044, -0.031,  0.003),
    ],
    [0.0092, 0.0082, 0.0072, 0.0062],
    skinMat,
    nailMat,
    geometries
  );
  bridgeHand.add(bridgeIndex);

  // Middle finger splayed forward-left as primary tripod support onto felt/rail
  const bridgeMiddle = buildArticulatedFinger(
    [
      new THREE.Vector3(-0.016, -0.015, -0.034),
      new THREE.Vector3( 0.012, -0.012, -0.034),
      new THREE.Vector3( 0.036, -0.023, -0.030),
      new THREE.Vector3( 0.052, -0.034, -0.026),
    ],
    [0.0090, 0.0080, 0.0070, 0.0060],
    skinMat,
    nailMat,
    geometries
  );
  bridgeHand.add(bridgeMiddle);

  // Ring finger splayed gently outward-left resting on felt/rail
  const bridgeRing = buildArticulatedFinger(
    [
      new THREE.Vector3(-0.024, -0.017, -0.044),
      new THREE.Vector3( 0.002, -0.018, -0.048),
      new THREE.Vector3( 0.024, -0.027, -0.049),
      new THREE.Vector3( 0.038, -0.034, -0.048),
    ],
    [0.0084, 0.0074, 0.0065, 0.0056],
    skinMat,
    nailMat,
    geometries
  );
  bridgeHand.add(bridgeRing);

  // Pinky finger stabilizing outer-left tripod edge on felt/rail
  const bridgePinky = buildArticulatedFinger(
    [
      new THREE.Vector3(-0.034, -0.020, -0.052),
      new THREE.Vector3(-0.014, -0.024, -0.060),
      new THREE.Vector3( 0.004, -0.030, -0.065),
      new THREE.Vector3( 0.016, -0.035, -0.066),
    ],
    [0.0074, 0.0064, 0.0056, 0.0048],
    skinMat,
    nailMat,
    geometries
  );
  bridgeHand.add(bridgePinky);

  // Left wrist, full tapered forearm, elbow & upper-arm tailored sleeve angled cleanly back-left
  // (converges naturally toward player's left shoulder while staying strictly left of cue centerline!)
  const { armGroup: bridgeForearm, upperArmGroup: bridgeUpperArm } = buildForearmWithCuff(
    new THREE.Vector3(-0.070, -0.020, -0.034),
    new THREE.Vector3(-0.315,  0.075, -0.190),
    new THREE.Vector3(-0.560,  0.225, -0.255),
    skinMat,
    shirtMat,
    sleeveMat,
    sleeveFadeMat,
    brassMat,
    geometries,
    true
  );
  bridgeHand.add(bridgeForearm);

  // Held Blue Chalk Cube (visible ONLY during chalkingProgress > 0, pinched near thumb/index tips)
  const chalkCubeGeo = new THREE.BoxGeometry(0.023, 0.023, 0.023);
  geometries.push(chalkCubeGeo);
  const heldChalk = new THREE.Mesh(chalkCubeGeo, [
    chalkSideMat, // +X
    chalkSideMat, // -X
    chalkTopMat,  // +Y (worn blue concave face)
    chalkBottomMat, // -Y
    chalkSideMat, // +Z
    chalkSideMat, // -Z
  ]);
  heldChalk.name = 'HeldChalkCube';
  // Oriented so the worn concave chalk face (-X in local chalk twist) meets the cue tip squarely
  heldChalk.position.set(0.024, -0.004, 0.002);
  heldChalk.rotation.z = Math.PI * 0.5;
  heldChalk.castShadow = true;
  heldChalk.visible = false;
  bridgeHand.add(heldChalk);

  group.add(bridgeRoot);

  // =========================================================================
  // 2. RIGHT GRIP HAND (右手握杆手)
  //    Local frame: +X forward along cue, +Y up, +Z player's right
  //    Origin (0, 0, 0) = cue butt grip center
  // =========================================================================
  const gripRoot = new THREE.Group();
  gripRoot.name = 'GripHandRoot';

  const gripHand = new THREE.Group();
  gripHand.name = 'GripHandMesh';
  gripRoot.add(gripHand);

  // Palm & back of hand wrapped gracefully along the right-upper contour of the cue butt
  const gripPalmGeo = new THREE.SphereGeometry(0.038, 18, 14);
  geometries.push(gripPalmGeo);
  const gripPalm = new THREE.Mesh(gripPalmGeo, skinMat);
  gripPalm.position.set(-0.006, 0.006, 0.023);
  gripPalm.scale.set(1.18, 0.88, 0.56);
  gripPalm.rotation.set(-0.18, 0.06, 0.12);
  gripPalm.castShadow = true;
  gripPalm.receiveShadow = true;
  gripHand.add(gripPalm);

  // Thumb curving over top-left side of cue butt
  const gripThumb = buildArticulatedFinger(
    [
      new THREE.Vector3( 0.014,  0.014,  0.018),
      new THREE.Vector3( 0.028,  0.020,  0.004),
      new THREE.Vector3( 0.032,  0.014, -0.012),
      new THREE.Vector3( 0.026,  0.003, -0.018),
    ],
    [0.0115, 0.0098, 0.0085, 0.0074],
    skinMat,
    nailMat,
    geometries
  );
  gripHand.add(gripThumb);

  // Four curled fingers gripping naturally around the bottom & left side of the cue butt
  const gripFingerSpecs = [
    { x:  0.024, r: [0.0092, 0.0082, 0.0072, 0.0062] }, // Index
    { x:  0.004, r: [0.0094, 0.0084, 0.0074, 0.0064] }, // Middle
    { x: -0.016, r: [0.0088, 0.0078, 0.0068, 0.0058] }, // Ring
    { x: -0.034, r: [0.0076, 0.0068, 0.0058, 0.0050] }, // Pinky
  ];
  for (const fs of gripFingerSpecs) {
    const f = buildArticulatedFinger(
      [
        new THREE.Vector3(fs.x, -0.006,  0.024),
        new THREE.Vector3(fs.x, -0.022,  0.012),
        new THREE.Vector3(fs.x, -0.020, -0.010),
        new THREE.Vector3(fs.x, -0.005, -0.018),
      ],
      fs.r,
      skinMat,
      nailMat,
      geometries
    );
    gripHand.add(f);
  }

  // Right wrist, vertical pendulum forearm, elbow & forward-angled upper-arm tailored sleeve
  // (converges naturally toward player's right shoulder while staying strictly right of cue centerline!)
  const { armGroup: gripForearm, upperArmGroup: gripUpperArm } = buildForearmWithCuff(
    new THREE.Vector3(-0.026, 0.026, 0.028),
    new THREE.Vector3(-0.088, 0.305, 0.092),
    new THREE.Vector3( 0.165, 0.395, 0.072),
    skinMat,
    shirtMat,
    sleeveMat,
    sleeveFadeMat,
    brassMat,
    geometries,
    false
  );
  gripHand.add(gripForearm);

  group.add(gripRoot);

  // Reusable scratch objects to keep update() 100% allocation-free at 60fps
  const basisMat = new THREE.Matrix4();
  const xAxis = new THREE.Vector3();
  const yAxis = new THREE.Vector3();
  const zAxis = new THREE.Vector3();
  const bridgePos = new THREE.Vector3();
  const chalkTargetPos = new THREE.Vector3();
  const gripPos = new THREE.Vector3();
  const flatDir = new THREE.Vector3();
  const worldUp = new THREE.Vector3(0, 1, 0);

  function update(params = {}) {
    const {
      cueBallPos,
      angleRad = 0,
      pullback = 0,
      thrust = 0,
      swayYaw = 0,
      swayPitch = 0,
      elevation,
      elevationDeg,
      visible = false,
      cameraMode = 'aim',
      tableHalfW = 1.27,
      tableHalfH = 0.635,
      chalkingProgress = 0,
    } = params;

    if (
      !visible ||
      !cueBallPos ||
      !Number.isFinite(cueBallPos.x) ||
      !Number.isFinite(cueBallPos.z) ||
      !Number.isFinite(angleRad)
    ) {
      group.visible = false;
      bridgeRoot.visible = false;
      gripRoot.visible = false;
      heldChalk.visible = false;
      return;
    }

    const isFpv = cameraMode === 'fpv';
    if (isFpv) {
      group.visible = false;
      bridgeRoot.visible = false;
      gripRoot.visible = false;
      heldChalk.visible = false;
      return;
    }

    group.visible = true;
    bridgeRoot.visible = true;
    bridgeUpperArm.visible = true;
    gripRoot.visible = true;
    gripUpperArm.visible = true;
    const ballR = Number.isFinite(cueBallPos.y) && cueBallPos.y > 0.01 ? cueBallPos.y : 0.028575;
    const effAngle = angleRad + (Number.isFinite(swayYaw) ? swayYaw : 0);

    const hasElevDeg = Number.isFinite(elevationDeg);
    const clampedElevDeg = hasElevDeg ? clamp(elevationDeg, 0, 75) : null;
    const baseElevFromDeg = hasElevDeg ? 0.058 + (clampedElevDeg * Math.PI) / 180 : null;
    let elev;
    if (hasElevDeg) {
      const providedRad = Number.isFinite(elevation) ? clamp(elevation, 0.018, 1.42) : baseElevFromDeg;
      elev = clampedElevDeg > 0 ? Math.max(baseElevFromDeg, providedRad) : providedRad;
    } else {
      elev = clamp(Number.isFinite(elevation) ? elevation : 0.058, 0.018, 1.42);
    }
    const effectiveElevDeg = hasElevDeg
      ? clampedElevDeg
      : clamp(((elev - 0.058) * 180) / Math.PI, 0, 75);
    const elevDegRad = (effectiveElevDeg * Math.PI) / 180;

    const dirX = Math.cos(effAngle);
    const dirZ = Math.sin(effAngle);
    const rightX = -dirZ;
    const rightZ = dirX;

    // Cue axis unit vectors (xAxis points forward & downward along shaft toward cue ball;
    // yAxis is perpendicular up; zAxis points to player's right)
    const cosE = Math.cos(elev);
    const sinE = Math.sin(elev);
    xAxis.set(dirX * cosE, -sinE, dirZ * cosE).normalize();
    zAxis.set(rightX, 0, rightZ).normalize();
    yAxis.crossVectors(zAxis, xAxis).normalize();

    // Exact cue tip world coordinates matching table.js across 0..75 deg elevation
    const draw = Math.max(0, pullback || 0) - Math.max(0, thrust || 0);
    const tipDist = Math.max(ballR * 0.92, ballR + 0.014 + draw);
    const cosDeg = Math.cos(elevDegRad);
    const sinDeg = Math.sin(elevDegRad);
    const elevTipBlend = smoothstep(effectiveElevDeg, 0, 8);

    const flatTipY = Math.max(0.012, ballR + Math.max(0, draw) * Math.tan(Math.min(elev, 0.48)) * 0.65 + (swayPitch || 0) * 0.08);
    const elevTipY = Math.max(0.012, ballR + sinDeg * tipDist + (swayPitch || 0) * 0.08);
    const tipX = cueBallPos.x - dirX * (cosDeg * tipDist) + rightX * (swayYaw * 0.045);
    const tipZ = cueBallPos.z - dirZ * (cosDeg * tipDist) + rightZ * (swayYaw * 0.045);
    const tipY = lerp(flatTipY, elevTipY, elevTipBlend);

    // -----------------------------------------------------------------------
    // A. Bridge Hand Placement + Smooth Elevated Tripod/Rail Bridge (> 12 deg)
    // -----------------------------------------------------------------------
    const p = clamp(chalkingProgress || 0, 0, 1);
    const liftEnv = p > 0.001
      ? smoothstep(p, 0.0, 0.22) * (1 - smoothstep(p, 0.78, 1.0))
      : 0;

    // Smoothly transition into an elevated tripod/rail bridge when elevationDeg > 12 deg
    const tripodT = smoothstep(effectiveElevDeg, 12, 52) * (1 - liftEnv);
    const steepT = smoothstep(effectiveElevDeg, 35, 75) * (1 - liftEnv);

    // Slide bridge slightly closer along shaft at high elevation so tripod reaches felt/rail cleanly
    const bridgeAlongShaft = clamp(
      lerp(0.25 + (isFpv ? 0.015 : 0), 0.148, tripodT),
      0.135,
      0.28
    );
    const bridgeHoriz = bridgeAlongShaft * cosE;
    const bx = cueBallPos.x - dirX * bridgeHoriz;
    const bz = cueBallPos.z - dirZ * bridgeHoriz;

    // Detect if bridge hand or its left fingers/palm sit over a cushion/rail so it adapts cleanly!
    const distPastW = Math.max(
      Math.abs(bx) - (tableHalfW - 0.025),
      Math.abs(bx - rightX * 0.065) - (tableHalfW - 0.015)
    );
    const distPastH = Math.max(
      Math.abs(bz) - (tableHalfH - 0.025),
      Math.abs(bz - rightZ * 0.065) - (tableHalfH - 0.015)
    );
    const railBlend = clamp(Math.max(distPastW, distPastH) / 0.055, 0, 1);

    // Natural cue shaft height at bridgeAlongShaft behind cue ball
    const dAlongShaftAtBridge = Math.max(0.06, bridgeAlongShaft - tipDist);
    const shaftYFlat = tipY + dAlongShaftAtBridge * Math.sin(elev);
    const shaftYElev = ballR + bridgeAlongShaft * sinE;
    const shaftYAtBridge = lerp(shaftYFlat, shaftYElev, elevTipBlend);

    // Surface height beneath bridge fingers: y=0.002 on felt, y=0.048 on rail top
    const surfaceY = lerp(0.002, 0.048, railBlend);
    // Tripod posture and rail tilt extend fingertips downward, so add exact clearance
    const minBridgeClearance = lerp(0.0425, 0.086, tripodT) + steepT * 0.008 + railBlend * 0.007;
    const cradleY = Math.max(surfaceY + minBridgeClearance, shaftYAtBridge - (isFpv ? 0.005 : 0.001));

    // Slight left/down tuck in FPV guarantees the bridge hand NEVER blocks the sightline or cue ball
    const fpvLateralTuck = isFpv ? -0.004 : 0;
    bridgePos.set(
      bx + rightX * fpvLateralTuck,
      cradleY,
      bz + rightZ * fpvLateralTuck
    );

    // Base horizontal bridge orientation aligned to cue yaw
    flatDir.set(dirX, 0, dirZ);
    basisMat.makeBasis(flatDir, worldUp, zAxis);
    bridgeRoot.quaternion.setFromRotationMatrix(basisMat);
    bridgeRoot.position.copy(bridgePos);

    // Articulate palm, wrist, forearm & individual fingers for elevated tripod/rail bridge (> 12 deg)
    palmMesh.position.set(
      lerp(-0.042, -0.034, tripodT),
      lerp(-0.020, -0.005, tripodT),
      -0.028
    );
    palmMesh.rotation.set(
      lerp(0.08, 0.16, tripodT),
      0.16,
      lerp(-0.10, 0.14, tripodT)
    );
    padMesh.position.set(-0.024, lerp(-0.021, -0.011, tripodT), -0.008);

    // Tripod support fingers pitch steeply downward onto felt/rail with slight outward splay
    bridgeMiddle.position.y = lerp(-0.015, -0.006, tripodT);
    bridgeMiddle.rotation.set(0, tripodT * 0.06, -tripodT * 0.56 - steepT * 0.10);

    bridgeRing.position.y = lerp(-0.017, -0.008, tripodT);
    bridgeRing.rotation.set(-tripodT * 0.10, tripodT * 0.10, -tripodT * 0.54 - steepT * 0.08);

    bridgePinky.position.y = lerp(-0.020, -0.011, tripodT);
    bridgePinky.rotation.set(-tripodT * 0.16, tripodT * 0.14, -tripodT * 0.50 - steepT * 0.06);

    // Index & thumb form an elevated cradle loop aligned to the pitched cue shaft
    bridgeIndex.position.y = lerp(-0.014, -0.005, tripodT);
    bridgeIndex.rotation.set(0, 0, -tripodT * 0.28 + steepT * 0.08);

    bridgeThumb.position.y = lerp(-0.022, -0.013, tripodT);
    bridgeThumb.rotation.set(tripodT * 0.18, 0, tripodT * 0.22 + steepT * 0.12);

    // Raise left wrist & forearm smoothly above felt/rail/table across all elevations
    bridgeForearm.position.set(-0.070, lerp(-0.008, -0.001, tripodT), -0.034);
    bridgeForearm.rotation.set(
      -tripodT * 0.10,
      0,
      -(0.22 + tripodT * 0.20 + steepT * 0.16 + railBlend * 0.14)
    );
    // Keep FPV camera eye 100% clear of the extended upper-arm sleeve while showing it in Free/AIM
    bridgeUpperArm.visible = !isFpv;

    // Reset local chalk animation offsets (subtle pitch for rail & steep massé bridge)
    bridgeHand.position.set(0, 0, 0);
    bridgeHand.rotation.set(0, 0, -railBlend * 0.12 - steepT * 0.18);

    // -----------------------------------------------------------------------
    // B. Animated Chalking Motion (chalkingProgress: 0 -> 1)
    //    Bridge hand lifts holding the blue chalk cube and twists/brushes it onto the cue tip!
    // -----------------------------------------------------------------------
    if (p > 0.001) {
      const rubEnv = smoothstep(p, 0.18, 0.30) * (1 - smoothstep(p, 0.72, 0.84));

      // Place chalk cube directly onto the cue tip (slightly offset in FPV so sightline stays clean)
      const tipForwardOffset = isFpv ? -0.014 : -0.010;
      const tipSideOffset = isFpv ? -0.012 : 0.0;
      chalkTargetPos.set(
        tipX + dirX * tipForwardOffset + rightX * tipSideOffset,
        tipY + (isFpv ? -0.006 : 0.004),
        tipZ + dirZ * tipForwardOffset + rightZ * tipSideOffset
      );

      bridgeRoot.position.lerpVectors(bridgePos, chalkTargetPos, liftEnv);

      // Lively twisting + circular brushing wrist motion across the leather tip
      const twistPhase = p * Math.PI * 5.0; // 2.5 rhythmic chalk twists
      const wristRoll = Math.sin(twistPhase) * 0.42 * rubEnv;
      const scrubY = Math.cos(twistPhase * 2.0) * 0.0055 * rubEnv;
      const scrubZ = Math.sin(twistPhase) * 0.0065 * rubEnv;
      const scrubX = Math.sin(twistPhase * 1.5) * 0.004 * rubEnv;

      bridgeHand.position.set(scrubX, scrubY, scrubZ);
      bridgeHand.rotation.set(
        -0.55 * liftEnv + wristRoll, // twist wrist around cue shaft axis (+X)
         0.28 * liftEnv,             // angle palm inward so chalk faces tip
        -0.18 * liftEnv              // natural ergonomic wrist pitch
      );

      heldChalk.visible = liftEnv > 0.08;
      const cubeScale = 0.4 + 0.6 * liftEnv;
      heldChalk.scale.setScalar(cubeScale);
      heldChalk.rotation.x = Math.sin(twistPhase) * 0.35 * rubEnv;
    } else {
      heldChalk.visible = false;
    }

    // -----------------------------------------------------------------------
    // C. Right Grip Hand Placement (synced with pullback, thrust, sway & elevation)
    //    Hidden in FPV since grip hand sits behind/inside the FPV camera eye!
    // -----------------------------------------------------------------------
    gripRoot.visible = !isFpv;
    gripUpperArm.visible = !isFpv;
    if (gripRoot.visible) {
      // Grip wrap sits ~1.10m behind cue tip on flat shots, choking slightly forward on steep massé/jump
      const gripDistAlongCue = lerp(1.10, 0.94, steepT);
      gripPos.set(tipX, tipY, tipZ).addScaledVector(xAxis, -gripDistAlongCue);

      // Safety rail/table clearance guard so curled grip fingers never clip rails or felt
      const overTableFootprint =
        Math.abs(gripPos.x) <= tableHalfW + 0.16 &&
        Math.abs(gripPos.z) <= tableHalfH + 0.16;
      if (overTableFootprint) {
        gripPos.y = Math.max(gripPos.y, 0.078);
      }
      gripRoot.position.copy(gripPos);

      basisMat.makeBasis(xAxis, yAxis, zAxis);
      gripRoot.quaternion.setFromRotationMatrix(basisMat);

      // Subtle natural wrist flex during pullback & forward thrust follow-through
      const strokePitch = clamp((pullback || 0) * 0.25 - (thrust || 0) * 0.45, -0.18, 0.16);
      gripHand.rotation.set(0, 0, strokePitch);

      // Pitch right forearm smoothly along the elevated cue shaft toward the player's shoulder
      // so the forearm & sleeve stay ergonomically aligned and never clip the table or felt
      const elevAboveBase = Math.max(0, elev - 0.058);
      gripForearm.rotation.set(
        -clamp(elevAboveBase * 0.16, 0, 0.22),
        0,
        clamp(elevAboveBase * 0.78, 0, 1.05)
      );
    }
  }

  function dispose() {
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
    for (const t of textures) t.dispose();
    geometries.length = 0;
    materials.length = 0;
    textures.length = 0;
  }

  return {
    group,
    update,
    updateHands: update,
    dispose,
  };
}
