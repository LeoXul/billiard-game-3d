import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(import.meta.dirname, '..');

function testSourceAndConstants() {
  const hands = fs.readFileSync(path.join(root, 'js/hands.js'), 'utf8');
  const controls = fs.readFileSync(path.join(root, 'js/controls.js'), 'utf8');
  const table = fs.readFileSync(path.join(root, 'js/table.js'), 'utf8');

  // 1. Hands completely hidden in FPV (group, bridgeRoot, gripRoot, heldChalk)
  assert.match(hands, /if\s*\(\s*isFpv\s*\)\s*\{[\s\S]*?group\.visible\s*=\s*false;[\s\S]*?bridgeRoot\.visible\s*=\s*false;[\s\S]*?gripRoot\.visible\s*=\s*false;[\s\S]*?heldChalk\.visible\s*=\s*false;[\s\S]*?return;[\s\S]*?\}/);
  assert.match(hands, /if\s*\(\s*!visible\s*\|\|[\s\S]*?bridgeRoot\.visible\s*=\s*false;[\s\S]*?gripRoot\.visible\s*=\s*false;[\s\S]*?heldChalk\.visible\s*=\s*false;/);
  assert.match(hands, /group\.visible\s*=\s*true;[\s\S]*?bridgeRoot\.visible\s*=\s*true;[\s\S]*?bridgeUpperArm\.visible\s*=\s*true;[\s\S]*?gripRoot\.visible\s*=\s*true;[\s\S]*?gripUpperArm\.visible\s*=\s*true;/);
  assert.match(controls, /visible:\s*visible\s*&&\s*cameraMode\s*!==\s*CAMERA_MODES\.FPV/);
  console.log('PASS  Hands FPV     PlayerHands, BridgeHandRoot, GripHandRoot & HeldChalkCube hidden in FPV, restored outside FPV');

  // 2. FPV_CAMERA constants: 1.5-2.0 ball diameters, wide chin-on-cue FOV (60-75°), 0.02-0.04 near plane
  const fpvMatch = controls.match(/export const FPV_CAMERA = Object\.freeze\(\{([\s\S]*?)\}\);/);
  assert.ok(fpvMatch, 'FPV_CAMERA constant must be exported from js/controls.js');
  const block = fpvMatch[1];
  const readNum = (name) => {
    const m = block.match(new RegExp(`${name}:\\s*([0-9.]+)`));
    assert.ok(m, `FPV_CAMERA.${name} missing`);
    return Number(m[1]);
  };
  const eyeD = readNum('eyeHeightDiameters');
  const eyeBack = readNum('eyeBack');
  const targetAhead = readNum('targetAhead');
  const targetD = readNum('targetHeightDiameters');
  const fovDesktop = readNum('fovDesktop');
  const fovMobile = readNum('fovMobile');
  const near = readNum('near');

  assert.ok(eyeD >= 1.5 && eyeD <= 2.0, `eyeHeightDiameters ${eyeD} must be within 1.5-2.0`);
  const r8 = 0.028575, rSnooker = 0.02625;
  const eyeY8 = eyeD * 2 * r8;
  const eyeYSn = eyeD * 2 * rSnooker;
  assert.ok(eyeY8 >= 0.085 && eyeY8 <= 0.115, `8-ball FPV eyeY ${eyeY8.toFixed(4)}m out of 0.086-0.114m band`);
  assert.ok(eyeYSn >= 0.078 && eyeYSn <= 0.106, `snooker FPV eyeY ${eyeYSn.toFixed(4)}m out of 1.5-2.0D band`);
  assert.ok(fovDesktop >= 60 && fovDesktop <= 75, `fovDesktop ${fovDesktop} must be within 60-75`);
  assert.ok(fovMobile >= 60 && fovMobile <= 76, `fovMobile ${fovMobile} must be within 60-76`);
  assert.ok(near >= 0.02 && near <= 0.04, `near ${near} must be within 0.02-0.04`);
  assert.ok(eyeBack > 0.3 && eyeBack < 0.7, `eyeBack ${eyeBack} unreasonable`);
  assert.ok(targetAhead > 0.4, `targetAhead ${targetAhead} unreasonable`);
  assert.ok(targetD >= 0.5 && targetD <= 1.8, `targetHeightDiameters ${targetD} unreasonable`);

  // Verify FPV FOV & near restoration outside FPV and during replay
  assert.match(controls, /const fpvBlend = replayActive \? 0 : \(pose\?\.fpv \?\? 0\);/);
  assert.match(controls, /const restingFov = THREE\.MathUtils\.lerp\(baseFov, fpvTargetFov\(\), fpvBlend\);/);
  assert.match(controls, /const near = THREE\.MathUtils\.lerp\(baseNear, FPV_CAMERA\.near, fpvBlend\);/);
  console.log(`PASS  FPV camera    eye=${eyeD}D (${eyeY8.toFixed(4)}m 8-ball / ${eyeYSn.toFixed(4)}m snooker), FOV=${fovDesktop}°/${fovMobile}°, near=${near}m`);

  // 3. Cue mesh continuity, raised flex clamps, and local shudder offsets
  assert.match(table, /0\.3825/, 'cueTipShaftGroup overlap extension prevents gap on flex');
  assert.match(table, /0\.7725/, 'cueMidShaftGroup overlap extension prevents gap on flex');
  const flexClampMatch = table.match(/clamp\(Number\.isFinite\(swayOffset\?\.flexYaw\)[\s\S]*?-([0-9.]+),\s*([0-9.]+)\)/);
  assert.ok(flexClampMatch, 'flexYaw clamp missing in table.js');
  const flexMax = Number(flexClampMatch[2]);
  assert.ok(flexMax >= 0.08, `flexYaw clamp ${flexMax} must be >= 0.08 rad`);
  assert.match(table, /cueRearGroup\.position\.set\(-0\.770,\s*vibUp,\s*vibSide\)/);
  assert.match(table, /cueMidShaftGroup\.position\.set\(-0\.770,\s*vibUp,\s*vibSide\)/);
  console.log(`PASS  Cue rig       Joint overlap + flex clamp ±${flexMax} rad + local (vibUp, vibSide) shudder`);

  // 4. Vibration frequency (24-42 Hz), duration (0.35-0.48s), reduced-motion handling & impact sync
  const postMatch = controls.match(/export const POST_STRIKE = Object\.freeze\(\{([\s\S]*?)\}\);/);
  assert.ok(postMatch, 'POST_STRIKE constant must be exported from js/controls.js');
  const postBlock = postMatch[1];
  const readPost = (name) => {
    const m = postBlock.match(new RegExp(`${name}:\\s*([0-9.]+)`));
    assert.ok(m, `POST_STRIKE.${name} missing`);
    return Number(m[1]);
  };
  const fLow = readPost('vibFreqMinHz') + readPost('vibFreqSpanHz') * 0.05;
  const fHigh = readPost('vibFreqMinHz') + readPost('vibFreqSpanHz') * 1.0;
  const vibMin = readPost('vibDurMin');
  const vibMax = vibMin + readPost('vibDurSpan');
  assert.ok(fLow >= 24 && fHigh <= 42, `vibration frequency ${fLow.toFixed(1)}-${fHigh.toFixed(1)} Hz must be inside 24-42 Hz`);
  assert.ok(vibMin >= 0.35 && vibMax <= 0.50, `vibration duration ${vibMin}-${vibMax}s out of range`);
  assert.match(controls, /const motionScale = reducedMotion \? 0\.45 : 1\.0;/);
  assert.match(controls, /cameraPulse = reducedMotion \? null : \{/);
  assert.match(controls, /if \(cameraPulse && view !== 'free' && !orbit\.enabled\)/, 'camera pulse must fire immediately on impact without !blend gate');

  // Verify peak effective tip lateral displacement at medium (0.55) and break (0.90) power
  const flexBase = readPost('flexAmpBase'), flexPower = readPost('flexAmpPower');
  const vibBase = readPost('vibAmpBase'), vibPower = readPost('vibAmpPower');
  const peakFlex = (p) => flexBase + flexPower * Math.pow(p, 1.05);
  const peakVib = (p) => vibBase + vibPower * Math.pow(p, 1.05);
  const effTipDisp = (p) => peakVib(p) + 0.5438 * peakFlex(p);

  const medFlex = peakFlex(0.55), brkFlex = peakFlex(0.90);
  const medDisp = effTipDisp(0.55), brkDisp = effTipDisp(0.90);
  assert.ok(medFlex >= 0.03, `medium power flex ${medFlex.toFixed(4)} rad too weak`);
  assert.ok(brkFlex >= 0.05, `break power flex ${brkFlex.toFixed(4)} rad too weak`);
  assert.ok(medDisp >= 0.020 && brkDisp > medDisp, `expected visible lateral tip displacement (med=${(medDisp * 1000).toFixed(1)}mm, break=${(brkDisp * 1000).toFixed(1)}mm)`);
  console.log(`PASS  Cue vibration ${fLow.toFixed(1)}-${fHigh.toFixed(1)} Hz, ${Math.round(vibMin * 1000)}-${Math.round(vibMax * 1000)}ms, flex=${medFlex.toFixed(4)}/${brkFlex.toFixed(4)} rad, envelope tip disp=${(medDisp * 1000).toFixed(1)}/${(brkDisp * 1000).toFixed(1)} mm`);
}

function testReducedMotionRespect() {
  const controls = fs.readFileSync(path.join(root, 'js/controls.js'), 'utf8');
  assert.match(controls, /const vibAmpM[\s\S]*?motionScale/);
  assert.match(controls, /flexYaw = flexAmp \*[\s\S]*?vibElapsed/);
  console.log('PASS  Accessibility prefers-reduced-motion disables camera shake and softens cue vibration');
}

testSourceAndConstants();
testReducedMotionRespect();
console.log('All v7.2 first-person polish checks passed.');
