import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(import.meta.dirname, '..');
const THREE = await import(pathToFileURL(path.join(root, 'vendor/three.module.js')).href);

function readBlockNums(src, constName) {
  const m = src.match(new RegExp(`export const ${constName} = Object\\.freeze\\(\\{([\\s\\S]*?)\\}\\);`));
  assert.ok(m, `${constName} must be exported`);
  const block = m[1];
  return (key) => {
    const km = block.match(new RegExp(`${key}:\\s*([0-9.]+)`));
    assert.ok(km, `${constName}.${key} missing`);
    return Number(km[1]);
  };
}

function testSlimmerCueGeometry() {
  const table = fs.readFileSync(path.join(root, 'js/table.js'), 'utf8');
  const readGeo = readBlockNums(table, 'CUE_GEOMETRY');

  const tipR = readGeo('tipRadius');
  const leatherR = readGeo('leatherRadius');
  const ferruleR = readGeo('ferruleRadius');
  const frontMidR = readGeo('frontShaftMidRadius');
  const frontEndR = readGeo('frontShaftEndRadius');
  const buttEndR = readGeo('buttEndRadius');

  // Compare against v7.2 radii: tip=0.00615, leather=0.00622, ferrule=0.00642, frontMid=0.00685, frontEnd=0.007725
  const pctDrop = (prev, next) => (prev - next) / prev;
  const tipDrop = pctDrop(0.00615, tipR);
  const ferruleDrop = pctDrop(0.00642, ferruleR);
  const frontMidDrop = pctDrop(0.00685, frontMidR);
  const frontEndDrop = pctDrop(0.007725, frontEndR);

  assert.ok(tipDrop >= 0.28 && tipDrop <= 0.35, `tipRadius reduction ${(tipDrop * 100).toFixed(1)}% must be 28-35%`);
  assert.ok(ferruleDrop >= 0.28 && ferruleDrop <= 0.35, `ferruleRadius reduction ${(ferruleDrop * 100).toFixed(1)}% must be 28-35%`);
  assert.ok(frontMidDrop >= 0.28 && frontMidDrop <= 0.35, `frontShaftMidRadius reduction ${(frontMidDrop * 100).toFixed(1)}% must be 28-35%`);
  assert.ok(frontEndDrop >= 0.28 && frontEndDrop <= 0.35, `frontShaftEndRadius reduction ${(frontEndDrop * 100).toFixed(1)}% must be 28-35%`);
  assert.ok(tipR < leatherR && leatherR < ferruleR && ferruleR < frontMidR && frontMidR < frontEndR && frontEndR < buttEndR,
    'cue radii must taper monotonically from tip to butt');
  assert.ok(buttEndR >= 0.0135 && buttEndR <= 0.016, `buttEndRadius ${buttEndR} should remain proportional`);

  // Verify buildCueStick uses CUE_GEOMETRY, keeps joint overlaps, and contact offset uses ball radius
  assert.match(table, /CUE_GEOMETRY\.tipRadius/);
  assert.match(table, /CUE_GEOMETRY\.ferruleRadius/);
  assert.match(table, /0\.3825/);
  assert.match(table, /0\.7725/);
  assert.match(table, /const tipDist = Math\.max\(minTipDist, r \+ 0\.014 \+ \(pullback \|\| 0\)\);/);

  console.log(`PASS  Slimmer cue   tip=${(tipR * 2000).toFixed(2)}mm (-${(tipDrop * 100).toFixed(1)}%), ferrule=${(ferruleR * 2000).toFixed(2)}mm (-${(ferruleDrop * 100).toFixed(1)}%), front=${(frontEndR * 2000).toFixed(2)}mm (-${(frontEndDrop * 100).toFixed(1)}%)`);
}

function testPostShotHoldAndTremor() {
  const controls = fs.readFileSync(path.join(root, 'js/controls.js'), 'utf8');
  const table = fs.readFileSync(path.join(root, 'js/table.js'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  const readPost = readBlockNums(controls, 'POST_STRIKE');

  // Verify post-shot cue visibility hold logic
  assert.match(controls, /positionCue\(cue,\s*aiming \|\| !!strike,\s*opacity,\s*progress\)/);
  assert.match(controls, /const holdFpvStrike = cameraMode === CAMERA_MODES\.FPV && !!strike;/);
  assert.match(controls, /retreat = THREE\.MathUtils\.smoothstep\(followElapsed,\s*holdDur,\s*holdDur \+ retractDur\);/);
  assert.match(controls, /const opacity = 1 - THREE\.MathUtils\.smoothstep\(retreat,\s*0\.35,\s*1\.0\);/);
  // Verify constructive sign alignment in table.js (negative Y rot swings +X toward +Z)
  assert.match(table, /cueMidShaftGroup\.rotation\.set\(0,\s*-flexYaw \* 0\.42,\s*flexPitch \* 0\.42\);/);
  assert.match(table, /cueTipShaftGroup\.rotation\.set\(0,\s*-flexYaw \* 0\.58,\s*flexPitch \* 0\.58\);/);
  // Verify haptics and reduced-motion camera pulse remain intact
  assert.match(app, /navigator\.vibrate\(Math\.round\(8 \+ clamp\(power01, 0, 1\) \* 14\)\)/);
  assert.match(controls, /cameraPulse = reducedMotion \? null : \{/);

  const freqMin = readPost('vibFreqMinHz');
  const freqSpan = readPost('vibFreqSpanHz');
  const vibDurMin = readPost('vibDurMin');
  const vibDurSpan = readPost('vibDurSpan');
  const holdDurMin = readPost('holdDurMin');
  const holdDurSpan = readPost('holdDurSpan');
  const retractDur = readPost('retractDur');
  const flexBase = readPost('flexAmpBase');
  const flexPower = readPost('flexAmpPower');
  const vibBase = readPost('vibAmpBase');
  const vibPower = readPost('vibAmpPower');

  // Check frequency & duration bands across power range
  for (const p of [0.05, 0.5, 0.8, 1.0]) {
    const f = freqMin + freqSpan * p;
    const vibDur = vibDurMin + vibDurSpan * p;
    const impactDur = 0.022 + 0.012 * p;
    const holdDur = holdDurMin + holdDurSpan * p;
    const totalHold = impactDur + holdDur + retractDur;
    assert.ok(f >= 24 && f <= 34, `power=${p}: freq ${f}Hz outside 24-34Hz`);
    assert.ok(vibDur >= 0.35 && vibDur <= 0.48, `power=${p}: vibDur ${vibDur}s outside 0.35-0.48s`);
    assert.ok(totalHold >= 0.50 && totalHold <= 0.65, `power=${p}: total post-strike duration ${totalHold.toFixed(3)}s outside 0.50-0.65s`);
  }

  // Simulate exact Three.js CueStick -> CueMidShaft -> CueTipShaft world kinematics at 60 FPS
  function simulateShot(power01) {
    const cueGroup = new THREE.Group();
    cueGroup.rotation.order = 'YXZ';
    const cueMidShaftGroup = new THREE.Group();
    cueMidShaftGroup.position.set(-0.770, 0, 0);
    const cueTipShaftGroup = new THREE.Group();
    cueTipShaftGroup.position.set(0.390, 0, 0);
    cueMidShaftGroup.add(cueTipShaftGroup);
    cueGroup.add(cueMidShaftGroup);

    const tipLocal = new THREE.Vector3(0.380, 0, 0);
    const jointLocalMid = new THREE.Vector3(0.390, 0, 0);
    const jointLocalTip = new THREE.Vector3(0, 0, 0);
    const tipWorld = new THREE.Vector3();
    const midJointWorld = new THREE.Vector3();
    const tipJointWorld = new THREE.Vector3();

    const impactDur = 0.022 + 0.012 * power01;
    const vibDur = vibDurMin + vibDurSpan * power01;
    const holdDur = holdDurMin + holdDurSpan * power01;
    const freqHz = freqMin + freqSpan * power01;
    const omegaLat = 2 * Math.PI * freqHz;
    const omegaVert = 2 * Math.PI * (freqHz * 0.87);
    const powerCurve = Math.pow(power01, 1.05);
    const flexAmp = flexBase + flexPower * powerCurve;
    const vibAmpM = vibBase + vibPower * powerCurve;

    let maxTotalFlex = 0;
    let maxVibSide = 0;
    let maxTipDispLat = 0;
    let maxTipDispVert = 0;
    let maxJointGap = 0;
    let visibleAt040 = false;
    let finishedAt = 0;

    for (let step = 1; step <= 60; step++) {
      const elapsed = step / 60;
      const followElapsed = Math.max(0, elapsed - impactDur);
      const retreat = THREE.MathUtils.smoothstep(followElapsed, holdDur, holdDur + retractDur);
      const opacity = 1 - THREE.MathUtils.smoothstep(retreat, 0.35, 1.0);
      if (Math.abs(elapsed - 0.40) < 0.01) visibleAt040 = opacity > 0.95;

      const vibElapsed = Math.max(0, elapsed - impactDur * 0.25);
      const onset = THREE.MathUtils.smoothstep(elapsed, 0, impactDur * 0.55);
      const uVib = THREE.MathUtils.clamp(vibElapsed / vibDur, 0, 1);
      const env = onset * (1 - uVib * 0.85) * Math.exp(-uVib * 2.4) * (1 - retreat);

      const flexYaw = THREE.MathUtils.clamp(flexAmp * env * Math.sin(omegaLat * vibElapsed + 0.45), -0.12, 0.12);
      const flexPitch = THREE.MathUtils.clamp(flexAmp * 0.72 * env * Math.sin(omegaVert * vibElapsed + 0.40), -0.12, 0.12);
      const vibSide = THREE.MathUtils.clamp(vibAmpM * env * Math.sin(omegaLat * vibElapsed + 0.50), -0.025, 0.025);
      const vibUp = THREE.MathUtils.clamp(vibAmpM * 0.68 * env * Math.cos(omegaVert * vibElapsed + 0.25), -0.025, 0.025);

      cueMidShaftGroup.position.set(-0.770, vibUp, vibSide);
      cueMidShaftGroup.rotation.set(0, -flexYaw * 0.42, flexPitch * 0.42);
      cueTipShaftGroup.rotation.set(0, -flexYaw * 0.58, flexPitch * 0.58);
      cueGroup.updateMatrixWorld(true);

      tipWorld.copy(tipLocal).applyMatrix4(cueTipShaftGroup.matrixWorld);
      midJointWorld.copy(jointLocalMid).applyMatrix4(cueMidShaftGroup.matrixWorld);
      tipJointWorld.copy(jointLocalTip).applyMatrix4(cueTipShaftGroup.matrixWorld);

      maxTotalFlex = Math.max(maxTotalFlex, Math.abs(cueMidShaftGroup.rotation.y) + Math.abs(cueTipShaftGroup.rotation.y));
      maxVibSide = Math.max(maxVibSide, Math.abs(vibSide));
      maxTipDispLat = Math.max(maxTipDispLat, Math.abs(tipWorld.z));
      maxTipDispVert = Math.max(maxTipDispVert, Math.abs(tipWorld.y));
      maxJointGap = Math.max(maxJointGap, midJointWorld.distanceTo(tipJointWorld));

      if (retreat === 1 && !finishedAt) {
        finishedAt = elapsed;
        break;
      }
    }
    return { maxTotalFlex, maxVibSide, maxTipDispLat, maxTipDispVert, maxJointGap, visibleAt040, finishedAt };
  }

  const med = simulateShot(0.50);
  const full = simulateShot(0.95);

  assert.equal(med.visibleAt040, true, 'cue must remain visible at t=0.40s after 50% shot');
  assert.equal(full.visibleAt040, true, 'cue must remain visible at t=0.40s after 95% shot');
  assert.ok(med.finishedAt >= 0.50 && med.finishedAt <= 0.65, `50% retract finished at ${med.finishedAt.toFixed(3)}s`);
  assert.ok(full.finishedAt >= 0.50 && full.finishedAt <= 0.65, `95% retract finished at ${full.finishedAt.toFixed(3)}s`);

  assert.ok(med.maxTotalFlex >= 0.030 && med.maxTotalFlex <= 0.065, `50% rendered flex ${med.maxTotalFlex.toFixed(4)} rad out of 0.03-0.065`);
  assert.ok(full.maxTotalFlex >= 0.045 && full.maxTotalFlex <= 0.065, `95% rendered flex ${full.maxTotalFlex.toFixed(4)} rad out of 0.045-0.065`);
  assert.ok(med.maxVibSide >= 0.0045 && med.maxVibSide <= 0.0095, `50% shaft shudder ${(med.maxVibSide * 1000).toFixed(2)}mm out of ~5-9mm`);
  assert.ok(full.maxVibSide >= 0.0070 && full.maxVibSide <= 0.0095, `95% shaft shudder ${(full.maxVibSide * 1000).toFixed(2)}mm out of ~7-9.5mm`);
  assert.ok(med.maxTipDispLat >= 0.018 && full.maxTipDispLat > med.maxTipDispLat,
    `world tip lateral displacement must be large and power-scaled (50%=${(med.maxTipDispLat * 1000).toFixed(1)}mm, 95%=${(full.maxTipDispLat * 1000).toFixed(1)}mm)`);
  assert.ok(med.maxTipDispVert >= 0.010 && full.maxTipDispVert > med.maxTipDispVert,
    `world tip vertical displacement must be clear (50%=${(med.maxTipDispVert * 1000).toFixed(1)}mm, 95%=${(full.maxTipDispVert * 1000).toFixed(1)}mm)`);
  assert.ok(med.maxJointGap < 1e-6 && full.maxJointGap < 1e-6, 'CueMidShaft/CueTipShaft pivot must stay seamless');

  console.log(`PASS  Cue tremor    50%: flex=${med.maxTotalFlex.toFixed(4)}rad shudder=${(med.maxVibSide * 1000).toFixed(1)}mm tip=${(med.maxTipDispLat * 1000).toFixed(1)}mm hold=${med.finishedAt.toFixed(2)}s | 95%: flex=${full.maxTotalFlex.toFixed(4)}rad shudder=${(full.maxVibSide * 1000).toFixed(1)}mm tip=${(full.maxTipDispLat * 1000).toFixed(1)}mm hold=${full.finishedAt.toFixed(2)}s`);
}

function testFpZoomAndForeshortening() {
  const controls = fs.readFileSync(path.join(root, 'js/controls.js'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');

  const readFpv = readBlockNums(controls, 'FPV_CAMERA');
  const eyeD = readFpv('eyeHeightDiameters');
  const eyeBack = readFpv('eyeBack');
  const fovDesktop = readFpv('fovDesktop');
  const fovMobile = readFpv('fovMobile');
  const near = readFpv('near');
  const zoomMin = readFpv('zoomMin');
  const zoomMax = readFpv('zoomMax');
  const zoomDefault = readFpv('zoomDefault');

  assert.equal(zoomMin, 0.65, 'FPV_CAMERA.zoomMin must be 0.65');
  assert.equal(zoomMax, 1.65, 'FPV_CAMERA.zoomMax must be 1.65');
  assert.equal(zoomDefault, 1.0, 'FPV_CAMERA.zoomDefault must be 1.0');
  assert.ok(eyeD >= 1.65 && eyeD <= 1.75, `eyeHeightDiameters ${eyeD} must be 1.65-1.75`);
  assert.ok(eyeBack >= 0.44 && eyeBack <= 0.48, `eyeBack ${eyeBack} must be 0.44-0.48m`);
  assert.ok(fovDesktop >= 69 && fovDesktop <= 72, `fovDesktop ${fovDesktop}° should be ~70°`);
  assert.ok(fovMobile >= 70 && fovMobile <= 74, `fovMobile ${fovMobile}° should be ~72°`);
  assert.ok(near >= 0.02 && near <= 0.03, `near ${near}m should avoid clipping`);

  // Verify FPV-only zoom distance, wall/cue-ball clamping, FOV coupling, wheel & two-finger pinch
  assert.match(controls, /const rawEyeBack = \(FPV_CAMERA\.eyeBack \/ fpZoomSmooth\) \* ballScale;/);
  assert.match(controls, /const minEyeBack = Math\.max\(r \* 4\.5,\s*0\.22 \* ballScale\);/);
  assert.match(controls, /const wallHalfX = 6\.35,\s*wallHalfZ = 5\.75;/);
  assert.match(controls, /const zoomFovOffset = \(fpZoomSmooth - FPV_CAMERA\.zoomDefault\) \* 7\.0;/);
  assert.match(controls, /bind\(canvas,\s*'wheel',[\s\S]*?cameraMode !== CAMERA_MODES\.FPV[\s\S]*?passive:\s*false/);
  assert.match(controls, /pinch\s*=\s*\{\s*ids:/);

  // Verify API exposure on controls & window.__game
  assert.match(controls, /getFpZoom,\s*setFpZoom,/);
  assert.match(app, /getFpZoom:\s*controls\.getFpZoom,\s*setFpZoom:\s*controls\.setFpZoom,/);
  assert.match(app, /fpZoom:\s*controls\.getFpZoom\(\)/);

  // Verify compact HUD pill in HTML & CSS, visible only in FPV
  assert.match(html, /id="fp-zoom-pill"[\s\S]*?hidden/);
  assert.match(html, /id="btn-fp-zoom-out"/);
  assert.match(html, /id="fp-zoom-value">1\.0×/);
  assert.match(html, /id="btn-fp-zoom-in"/);
  assert.match(controls, /const visible = cameraMode === CAMERA_MODES\.FPV && !replayActive;/);
  assert.match(css, /#fp-zoom-pill\s*\{/);

  console.log(`PASS  FPV zoom/FOV  zoom=${zoomMin}-${zoomMax}x (default ${zoomDefault}x), eye=${eyeD}D back=${eyeBack}m, FOV=${fovDesktop}°/${fovMobile}° + closer=wider coupling + HUD pill`);
}

testSlimmerCueGeometry();
testPostShotHoldAndTremor();
testFpZoomAndForeshortening();
console.log('All v7.3 first-person feel & perspective checks passed.');
