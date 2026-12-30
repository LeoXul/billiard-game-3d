import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Tween, Easing } from 'tween';
import { HALF_W, HALF_H, CAMERA_MODES, ELEVATION_LIMITS, getCueById, speedFromPower } from './config.js';

const clamp = THREE.MathUtils.clamp;
const wrap = a => Math.abs(a) <= Math.PI ? a : Math.atan2(Math.sin(a), Math.cos(a));
const byId = id => document.getElementById(id);

export const FPV_CAMERA = Object.freeze({
  eyeHeightDiameters: 1.70,    // 1.65-1.75 ball diameters above cloth (~0.097m 8-ball, ~0.089m snooker)
  eyeBack: 0.46,               // meters behind cue ball at 8-ball scale (0.44-0.48m, scales by ball radius)
  targetAhead: 1.00,           // meters ahead of cue ball at 8-ball scale
  targetHeightDiameters: 1.18, // gaze target height in ball diameters (chin-on-cue horizon)
  fovDesktop: 70,              // vertical FOV in landscape desktop (~70° for strong perspective foreshortening)
  fovMobile: 72,               // vertical FOV in portrait mobile (~72° for strong perspective foreshortening)
  near: 0.022,                 // near plane in FPV to avoid cue clipping; restored outside FPV
  zoomMin: 0.65,               // farthest FPV zoom-out factor
  zoomMax: 1.65,               // closest FPV zoom-in factor
  zoomDefault: 1.0,            // default FPV zoom factor
});

export const POST_STRIKE = Object.freeze({
  vibFreqMinHz: 24.0,
  vibFreqSpanHz: 4.2,          // 24.2-28.2 Hz damped elastic tremor (stays clear of 30 Hz Nyquist at 60 FPS)
  vibDurMin: 0.35,
  vibDurSpan: 0.13,            // 0.356-0.48s tremor duration
  holdDurMin: 0.36,
  holdDurSpan: 0.09,           // 0.365-0.45s post-impact hold before smooth retract
  retractDur: 0.15,            // 0.15s smooth retract (total post-strike ~0.54-0.63s)
  flexAmpBase: 0.024,
  flexAmpPower: 0.048,         // rendered two-segment flex ~0.035-0.060 rad on medium-to-full shots
  vibAmpBase: 0.0040,
  vibAmpPower: 0.0062,         // rendered shudder ~5.5-8.8 mm on medium-to-full shots
});

export function editingField(event) {
  const selector = 'input,textarea,select,[contenteditable]';
  return event.isComposing || !!event.target?.closest?.(selector) || !!document.activeElement?.closest(selector);
}

export function createControls({ canvas, camera, physics, rules, sceneApi, audio, onShoot, onChalkComplete }) {
  const bar = byId('power-bar'), fill = byId('power-fill'), label = byId('power-label');
  const pad = byId('spin-pad'), dot = byId('spin-dot');
  const elevationSlider = byId('elevation-slider'), elevationValue = byId('elevation-value');
  const spinLabel = document.querySelector('.spin-header .widget-label');
  const shoot = byId('btn-shoot'), center = byId('btn-spin-reset');
  const focus = byId('btn-focus'), meter = byId('focus-fill'), sway = byId('sway-indicator');
  const chalk = byId('btn-chalk');
  const fpZoomPill = byId('fp-zoom-pill'), fpZoomVal = byId('fp-zoom-value');
  const fpZoomOutBtn = byId('btn-fp-zoom-out'), fpZoomInBtn = byId('btn-fp-zoom-in'), fpZoomResetBtn = byId('btn-fp-zoom-reset');
  const panels = [...document.querySelectorAll('.modal-backdrop'), byId('assist-prompt')];
  const panelOpen = () => panels.some(panel => panel && !panel.hidden);
  const tableSpec = () => physics.getTableSpec?.() ?? { halfW: HALF_W, halfH: HALF_H };
  const listeners = new AbortController();
  const bind = (el, type, fn, opts) => el.addEventListener(type, fn, { ...opts, signal: listeners.signal });
  const keys = new Set();
  const canvasPointers = new Map();
  let angleRad = 0, power01 = 0.8, spinX = 0, spinY = 0;
  let elevationDeg = ELEVATION_LIMITS.defaultDeg;
  let aimTarget = 0, pullback = 0;
  let drag = null, placement = null, strike = null, charge = null, pinch = null, pinchCooldownUntil = 0;
  let cameraMode = CAMERA_MODES.AIM;
  let fpZoom = FPV_CAMERA.zoomDefault, fpZoomSmooth = FPV_CAMERA.zoomDefault;
  let activeCue = getCueById('pro_maple'), replayActive = false;
  let focusPointer = null, focusLocked = false, focusDownAt = 0, focusShotFired = false, shootPointerDown = false;
  let focus01 = 1, holdingBreath = false, steadiness = 0;
  let phase = 0, breathTime = 0, holdTime = 0, hypoxia01 = 0, heartRateBpm = 68;
  let bpmBoost = 0, swayBoost = 0, swayYaw = 0, swayPitch = 0, bob = 0;
  let chalkTime = null, hitStop = 0, cameraPulse = null;
  let featherBlend = 0, featherPhase = 0, featherOffset = 0, flexYaw = 0, flexPitch = 0, vibSide = 0, vibUp = 0;
  let blind = false, tipsy = false, locked = false, spike = 0, calm = 0;
  let remote = null, remotePitch = 0, remoteCue = null;
  const baseFov = camera.fov;
  const baseNear = camera.near;
  const effectiveAngle = () => angleRad + swayYaw;
  const shiftDown = () => keys.has('ShiftLeft') || keys.has('ShiftRight');
  const focusActive = () => shiftDown() || keys.has('Focus') || focusPointer !== null || focusLocked;

  function syncFocusUi(enabled = canAim()) {
    holdingBreath = enabled && focusActive();
    focus.disabled = !enabled;
    focus.setAttribute('aria-pressed', String(holdingBreath));
    focus.classList.toggle('locked', enabled && focusLocked);
  }

  function setCue(id) {
    const cue = getCueById(id);
    if (cue.id !== id || strike?.cb || chalkTime !== null) return false;
    activeCue = cue;
    sceneApi.setCueStyle(id);
    return true;
  }

  function setExternalStress(stress) {
    const level = Number.isFinite(stress) ? clamp(stress, 0, 1) : 0;
    bpmBoost = clamp(Number(stress?.bpmBoost) || 28 * level, 0, 50);
    swayBoost = clamp(Number(stress?.swayBoost) || level, 0, 2);
  }

  function addHeartRateSpike(delta) {
    if (!Number.isFinite(delta)) return;
    spike = clamp(spike + delta, 0, 50);
    heartRateBpm = clamp(heartRateBpm + delta, 68, 130);
    calm = 0;
  }

  function calmBreath() {
    cancelInput();
    spike = swayYaw = swayPitch = 0;
    heartRateBpm = 68;
    steadiness = focus01 = 1;
    breathTime = 4.2;
    calm = 2.4;
  }

  function setInputLocked(value) {
    if (value && !locked) cancelInput();
    locked = !!value;
  }

  function getAimSnapshot() {
    return { angle: effectiveAngle(), spinX, spinY, elevationDeg, pullback, cueId: activeCue.id };
  }

  function applyRemoteAim(snapshot) {
    if (!snapshot) {
      if (remoteCue) sceneApi.setCueStyle(activeCue.id);
      remote = remoteCue = null;
      return;
    }
    if (strike || replayActive || !Number.isFinite(snapshot.angle)) return;
    if (!remote) remotePitch = elevationDeg;
    const bounded = (v, fallback, min, max) => Number.isFinite(v) ? clamp(v, min, max) : fallback;
    remote = {
      spinX: bounded(snapshot.spinX, spinX, -1, 1), spinY: bounded(snapshot.spinY, spinY, -1, 1),
      pullback: bounded(snapshot.pullback, pullback, 0, 0.32),
      elevationDeg: bounded(snapshot.elevationDeg, elevationDeg, ELEVATION_LIMITS.min, ELEVATION_LIMITS.max)
    };
    aimTarget = wrap(snapshot.angle);
    const cue = getCueById(snapshot.cueId);
    if (cue.id === snapshot.cueId && cue !== remoteCue) {
      remoteCue = cue;
      sceneApi.setCueStyle(cue.id);
    }
  }

  function getBioState() {
    return { bpm: Math.round(heartRateBpm), breathPhase: breathTime < 1.6 ? 'inhale' : breathTime < 4.2 ? 'exhale' : 'pause',
      holdTime, hypoxia01, steadiness01: steadiness, holdingBreath };
  }

  function updateBreath(dt, enabled) {
    holdingBreath = enabled && focusActive();
    holdTime = holdingBreath ? holdTime + dt : 0;
    hypoxia01 = THREE.MathUtils.smoothstep(holdTime, 2.4, 3.65);
    focus01 = holdingBreath ? Math.max(0, 1 - holdTime / 2.4) : Math.min(1, focus01 + dt * 0.8);
    if (focusLocked && (!enabled || focus01 <= 0.01 || hypoxia01 > 0)) {
      focusLocked = false;
      holdingBreath = enabled && focusActive();
      if (!holdingBreath) holdTime = hypoxia01 = 0;
    }
    spike *= Math.exp(-dt * 2.2);
    calm = Math.max(0, calm - dt);
    steadiness = THREE.MathUtils.damp(steadiness, holdingBreath || calm ? 1 - hypoxia01 : 0, 22, dt);
    if (!holdingBreath) breathTime = (breathTime + dt) % 4.8;
    phase += dt;
    const t = phase;
    const fill = breathTime < 1.6 ? THREE.MathUtils.smoothstep(breathTime, 0, 1.6) :
      1 - THREE.MathUtils.smoothstep(breathTime, 1.6, 4.2);
    const breath = 2 * fill - 1;
    // Equal energy per octave approximates pink (1/f) drift without
    // tying the noise spectrum to frame rate or the physics RNG.
    const drift = (Math.sin(t * 0.27) + Math.sin(t * 0.57 + 2) + Math.sin(t * 1.11 + 4) +
      Math.sin(t * 2.21 + 1) + Math.sin(t * 4.51 + 5)) * 0.16;
    const pulse = 68 + 5 * fill + 6 * power01 ** 2 + 2 * Math.sin(0.7 * t) + bpmBoost + 45 * hypoxia01;
    heartRateBpm = THREE.MathUtils.damp(heartRateBpm, calm ? 68 : clamp(pulse + spike, 68, 118), hypoxia01 ? 5 : 1.6, dt);
    if (enabled && (holdingBreath || heartRateBpm > 90)) audio.playHeartbeat?.(heartRateBpm);
    const scale = 1 - 0.82 * steadiness + 1.4 * hypoxia01;
    const amplitude = activeCue.swayFactor * scale * (1 + swayBoost + spike / 14) *
      (0.0036 + power01 ** 2 * 0.0052 + Math.hypot(spinX, spinY) * 0.004);
    const tremor = 0.09 + 0.51 * hypoxia01;
    swayYaw = enabled ? amplitude * (0.66 * breath + drift +
      tremor * (Math.sin(t * 43) + 0.6 * Math.sin(t * 63.1 + 1))) : 0;
    swayPitch = enabled ? amplitude * (0.58 * breath - drift * 0.55 + tremor * Math.sin(t * 54)) : 0;
    bob = enabled ? 0.003 * breath * scale : 0;
    if (tipsy && enabled) {
      swayYaw += 0.004 * Math.sin(t * 1.65);
      swayPitch += 0.003 * Math.cos(t * 1.25);
    }
    syncFocusUi(enabled);
    meter.style.transform = 'scaleX(' + focus01 + ')';
    sway.textContent = Math.abs(THREE.MathUtils.radToDeg(swayYaw)).toFixed(2) + '°';
  }

  // Orbit changes the desired orientation and zoom. The same framing pass
  // positions the render camera in every mode, including during handovers.
  const orbitCamera = camera.clone();
  orbitCamera.position.set(-0.32, 0.82, 0.68);
  const orbit = new OrbitControls(orbitCamera, canvas);
  orbit.enabled = false;
  orbit.enableDamping = true;
  orbit.enablePan = false;
  orbit.minDistance = 1;
  orbit.maxDistance = 1.65;
  orbit.maxPolarAngle = Math.PI * 0.38;
  orbit.dampingFactor = 0.1;
  orbit.saveState();

  function canPlay(state = rules.getState()) {
    return !locked && !remote && !replayActive && !panelOpen() && !state.gameOver && !(state.mode === 'ai' && state.currentPlayer === 2) &&
      chalkTime === null && !strike && !physics.isMoving();
  }

  function canAim() {
    const state = rules.getState();
    return !state.ballInHand && canPlay(state);
  }

  // Gyro is a bounded offset, not a velocity. Apply only its change so that
  // keyboard adjustments and a new drag never snap back to an old heading.
  let gyroEnabled = false, baseline = null, sample = null, gyroOffset = 0;
  function recenterGyro() {
    baseline = sample;
    gyroOffset = 0;
    return gyroEnabled;
  }

  function injectGyroSample({ alpha, beta, gamma } = {}) {
    if (!gyroEnabled || ![alpha, beta, gamma].some(Number.isFinite)) return false;
    const screenAngle = window.screen.orientation?.angle ?? window.orientation ?? 0;
    sample = { alpha, beta, gamma, screenAngle };
    if (!baseline || baseline.screenAngle !== screenAngle || drag || !canAim()) recenterGyro();
    return true;
  }

  function setGyroEnabled(value) {
    gyroEnabled = !!value;
    sample = null;
    recenterGyro();
    window.removeEventListener('deviceorientation', injectGyroSample);
    if (gyroEnabled) bind(window, 'deviceorientation', injectGyroSample);
    byId('btn-gyro').setAttribute('aria-pressed', String(gyroEnabled));
    byId('btn-gyro-recenter').hidden = !gyroEnabled;
    return gyroEnabled;
  }

  function updateGyro(dt, enabled) {
    if (!gyroEnabled || !sample) return;
    if (!enabled || drag || document.activeElement?.matches('input,textarea,select')) {
      recenterGyro();
      return;
    }
    const delta = axis => Number.isFinite(sample[axis]) && Number.isFinite(baseline[axis])
      ? (sample[axis] - baseline[axis] + 540) % 360 - 180 : 0;
    const rotation = THREE.MathUtils.degToRad(sample.screenAngle);
    const tilt = delta('gamma') * Math.cos(rotation) + delta('beta') * Math.sin(rotation);
    const degrees = tilt - delta('alpha') * 0.6;
    const target = Math.sign(degrees) * Math.min(5, Math.max(0, Math.abs(degrees) - 0.45) * 0.16);
    const next = THREE.MathUtils.damp(gyroOffset, THREE.MathUtils.degToRad(target), 12, dt);
    aimTarget = wrap(aimTarget + next - gyroOffset);
    gyroOffset = next;
  }

  function showPower() {
    const percent = Math.round(power01 * 100);
    const vertical = bar.clientHeight > bar.clientWidth;
    fill.style.height = vertical ? percent + '%' : '100%';
    fill.style.width = vertical ? '100%' : percent + '%';
    label.textContent = percent + '%';
    bar.setAttribute('aria-valuenow', percent);
  }

  function setSpin(x, y) {
    const scale = Math.max(1, Math.hypot(x, y));
    spinX = x / scale;
    spinY = y / scale;
    dot.style.left = (50 + spinX * 43) + '%';
    dot.style.top = (50 - spinY * 43) + '%';
    const vertical = spinY > 0 ? '高杆' : spinY < 0 ? '低杆' : '中杆';
    const side = spinX > 0 ? '右塞' : spinX < 0 ? '左塞' : '';
    spinLabel.textContent = spinY ? (side ? side[0] : '') + vertical : side || '加塞';
    const description = vertical + (spinY ? ' ' + Math.round(Math.abs(spinY) * 100) + '%' : '') +
      (side ? ' · ' + side + ' ' + Math.round(Math.abs(spinX) * 100) + '%' : '');
    pad.title = description;
    pad.setAttribute('aria-valuetext', description);
    pad.setAttribute('aria-valuenow', Math.round(Math.hypot(spinX, spinY) * 100));
  }

  function setElevation(deg) {
    if (!Number.isFinite(deg) || strike || replayActive) return false;
    elevationDeg = clamp(Math.round(deg), ELEVATION_LIMITS.min, ELEVATION_LIMITS.max);
    elevationSlider.value = elevationDeg;
    elevationSlider.style.setProperty('--progress', 100 * elevationDeg / ELEVATION_LIMITS.max + '%');
    // The badge names typical angle ranges. The guide also considers power and spin.
    const mode = elevationDeg <= ELEVATION_LIMITS.masseThresholdDeg ? '平杆' : elevationDeg < 45 ? '弧线' : '跳球';
    elevationValue.textContent = elevationDeg + '° ' + mode;
    elevationSlider.setAttribute('aria-valuetext', elevationValue.textContent);
    return true;
  }

  // The optional shot data lets the computer preview the same cue settings as a player.
  function setAimAngle(rad, shot) {
    if (Number.isFinite(rad)) angleRad = aimTarget = wrap(rad);
    if (shot) {
      power01 = clamp(shot.power01, 0.05, 1);
      showPower();
      setSpin(shot.spinX, shot.spinY);
    }
  }

  function fire() {
    if (!canAim() || charge !== null) return;
    focusLocked = false;
    if (focusPointer !== null) focusShotFired = true;
    syncFocusUi();
    onShoot(effectiveAngle(), power01, spinX, spinY, elevationDeg);
  }

  function triggerChalk() {
    if (!canAim() || charge !== null) return false;
    cancelInput();
    chalkTime = 0;
    audio.playChalkRub?.();
    return true;
  }

  function syncFpZoomUi() {
    if (fpZoomPill) {
      const visible = cameraMode === CAMERA_MODES.FPV && !replayActive;
      fpZoomPill.hidden = !visible;
      fpZoomPill.setAttribute('aria-hidden', String(!visible));
    }
    if (fpZoomVal) {
      const rounded = Math.round(fpZoom * 100);
      fpZoomVal.textContent = (rounded % 10 === 0 ? fpZoom.toFixed(1) : fpZoom.toFixed(2)) + '×';
    }
    if (fpZoomOutBtn) fpZoomOutBtn.disabled = fpZoom <= FPV_CAMERA.zoomMin + 1e-4;
    if (fpZoomInBtn) fpZoomInBtn.disabled = fpZoom >= FPV_CAMERA.zoomMax - 1e-4;
  }

  function getFpZoom() {
    return fpZoom;
  }

  function setFpZoom(value, { smooth = false } = {}) {
    if (!Number.isFinite(value)) return fpZoom;
    fpZoom = clamp(Math.round(value * 1000) / 1000, FPV_CAMERA.zoomMin, FPV_CAMERA.zoomMax);
    if (!smooth) fpZoomSmooth = fpZoom;
    syncFpZoomUi();
    updateFov(0);
    return fpZoom;
  }

  function cancelInput() {
    keys.clear();
    canvasPointers.clear();
    pinch = null;
    const oldFocus = focusPointer;
    focusPointer = null;
    focusLocked = false;
    focusShotFired = false;
    holdingBreath = false;
    holdTime = hypoxia01 = 0;
    charge = null;
    placement = null;
    if (oldFocus !== null && focus.hasPointerCapture?.(oldFocus)) focus.releasePointerCapture(oldFocus);
    const old = drag;
    drag = null;
    if (old?.el.hasPointerCapture(old.id)) old.el.releasePointerCapture(old.id);
    syncFocusUi(canAim());
  }

  function syncForNewTurn() {
    shootPointerDown = false;
    cancelInput();
    recenterGyro();
    applyRemoteAim(null);
    calm = spike = 0;
    strike = null;
    chalkTime = null;
    hitStop = 0;
    cameraPulse = null;
    featherBlend = featherOffset = flexYaw = flexPitch = vibSide = vibUp = 0;
    updateFov(0);
    swayYaw = swayPitch = steadiness = bob = 0;
    const { isBreakShot } = rules.getState();
    if (isBreakShot) focus01 = 1;
    setAimAngle(isBreakShot ? 0 : angleRad);
    power01 = isBreakShot ? 0.8 : 0.55;
    pullback = drawLength();
    showPower();
    setSpin(0, 0);
    setElevation(ELEVATION_LIMITS.defaultDeg);
  }

  function drawLength() {
    return THREE.MathUtils.mapLinear(power01, 0.05, 1, 0.02, 0.32);
  }

  function triggerCueStrikeAnim(power, cb, immediate = false) {
    if (strike?.cb || chalkTime !== null) return;
    // Latch the angle shown on the last aiming frame through impact.
    setAimAngle(immediate ? angleRad : effectiveAngle());
    swayYaw = 0;
    cancelInput();
    power01 = clamp(power, 0.05, 1);
    showPower();
    const { x, z } = physics.getBall(0);
    const draw = drawLength();
    const isBreak = rules.getState().isBreakShot && !physics.getBallStates?.().some(b => b.pocketed);
    strike = {
      x, z, cb, isBreak, elapsed: 0, duration: 0.138 - 0.052 * power01,
      exp: 2.0 + 1.15 * power01,
      spinX, spinY,
      start: pullback, draw, settle: Math.abs(draw - pullback) * 0.3
    };
    if (immediate) return contact();
  }

  function contact() {
    // Render one frame at contact even if the frame straddles impact. Physics
    // starts advancing on the next frame, in step with the follow-through.
    angleRad = aimTarget;
    pullback = 0;
    const result = strike.cb();
    strike.cb = null;
    strike.elapsed = 0;
    strike.impactDur = 0.022 + 0.012 * power01;
    strike.vibDur = POST_STRIKE.vibDurMin + POST_STRIKE.vibDurSpan * power01;
    strike.holdDur = POST_STRIKE.holdDurMin + POST_STRIKE.holdDurSpan * power01;
    strike.retractDur = POST_STRIKE.retractDur;
    strike.followDepth = 0.056 + 0.062 * power01 + Math.abs(strike.spinY || 0) * 0.018;
    strike.follow = 0.095 + 0.045 * power01;
    if (result?.speed) {
      const reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
      cameraPulse = reducedMotion ? null : {
        elapsed: 0,
        duration: 0.145,
        power: power01,
        dirX: Math.cos(angleRad),
        dirZ: Math.sin(angleRad),
      };
      if (strike.isBreak && power01 >= 0.78 && !result.miscue) hitStop = 0.045;
      updateFov(0);
    }
    return result;
  }

  // Deduct the same pause from the stroke and the live physics clock.
  function consumeHitStop(dt) {
    const paused = Math.min(dt, hitStop);
    hitStop -= paused;
    return dt - paused;
  }

  function pulseEnvelope(pulse) {
    if (!pulse) return 0;
    const t = pulse.elapsed, d = pulse.duration;
    if (t >= d) return 0;
    return THREE.MathUtils.smoothstep(t, 0, 0.018) * (1 - t / d) ** 2 * Math.exp(-(t / d) * 1.2);
  }

  function fpvTargetFov() {
    const t = THREE.MathUtils.clamp((camera.aspect - 0.75) / (1.25 - 0.75), 0, 1);
    const baseFpvFov = THREE.MathUtils.lerp(FPV_CAMERA.fovMobile, FPV_CAMERA.fovDesktop, t);
    // Closer FPV distance (higher fpZoom) widens vertical FOV slightly for stronger foreshortening.
    const zoomFovOffset = (fpZoomSmooth - FPV_CAMERA.zoomDefault) * 7.0;
    return THREE.MathUtils.clamp(baseFpvFov + zoomFovOffset, 62, 78);
  }

  function updateFov(dt) {
    if (cameraPulse) {
      cameraPulse.elapsed += dt;
      if (cameraPulse.elapsed >= cameraPulse.duration) cameraPulse = null;
    }
    const fpvBlend = replayActive ? 0 : (pose?.fpv ?? 0);
    const restingFov = THREE.MathUtils.lerp(baseFov, fpvTargetFov(), fpvBlend);
    const env = pulseEnvelope(cameraPulse);
    const punchPct = cameraPulse ? (0.004 + 0.008 * Math.pow(cameraPulse.power, 1.25)) : 0;
    const fov = restingFov * (1 - punchPct * env);
    const near = THREE.MathUtils.lerp(baseNear, FPV_CAMERA.near, fpvBlend);
    if (Math.abs(camera.fov - fov) <= 1e-6 && Math.abs(camera.near - near) <= 1e-6) return;
    camera.fov = fov;
    camera.near = near;
    camera.updateProjectionMatrix();
  }

  function updateStroke(dt) {
    if (!strike) {
      flexYaw = 0;
      flexPitch = 0;
      vibSide = 0;
      vibUp = 0;
      pullback = THREE.MathUtils.damp(pullback, remote?.pullback ?? drawLength(), 24, dt);
      return 1;
    }
    strike.elapsed += dt;
    if (strike.cb) {
      flexYaw = 0;
      flexPitch = 0;
      vibSide = 0;
      vibUp = 0;
      // A quick release can arrive while the power control is still settling.
      if (strike.elapsed < strike.settle) {
        const k = THREE.MathUtils.smoothstep(strike.elapsed, 0, strike.settle);
        pullback = THREE.MathUtils.lerp(strike.start, strike.draw, k);
        return 1;
      }
      const t = Math.min(1, (strike.elapsed - strike.settle) / strike.duration);
      pullback = strike.draw * (1 - Math.pow(t, strike.exp));
      if (t === 1) contact();
      return 1;
    }
    // Phase 3: perceptible tip-to-cue-ball contact compression/resistance (~22-34ms)
    const impactDur = strike.impactDur ?? 0.028;
    const vibDur = strike.vibDur ?? 0.42;
    const holdDur = strike.holdDur ?? 0.41;
    const retractDur = strike.retractDur ?? POST_STRIKE.retractDur;
    const compress = 0.007 + 0.005 * power01;
    let retreat = 0;
    if (strike.elapsed < impactDur) {
      const u = strike.elapsed / impactDur;
      pullback = -compress * Easing.Cubic.Out(u);
    } else {
      // Phase 4: follow-through hold while elastic tremor plays out, then smooth retract out of frame
      const followElapsed = strike.elapsed - impactDur;
      const through = Math.min(1, followElapsed / strike.follow);
      const followDepth = strike.followDepth ?? 0.085;
      retreat = THREE.MathUtils.smoothstep(followElapsed, holdDur, holdDur + retractDur);
      pullback = THREE.MathUtils.lerp(-compress, -followDepth, Easing.Cubic.Out(through)) +
        (followDepth + 0.36) * Easing.Cubic.InOut(retreat);
    }

    // Damped elastic tremor (~25-33.5 Hz, 0.35-0.48s) scaled by shot power
    const vibElapsed = Math.max(0, strike.elapsed - impactDur * 0.25);
    const onset = THREE.MathUtils.smoothstep(strike.elapsed, 0, impactDur * 0.55);
    const uVib = clamp(vibElapsed / vibDur, 0, 1);
    const env = onset * (1 - uVib * 0.85) * Math.exp(-uVib * 2.4) * (1 - retreat);
    const reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const motionScale = reducedMotion ? 0.45 : 1.0;
    const stiffness = activeCue.id === 'carbon_break' ? 0.84 : (activeCue.id === 'ash_snooker' ? 1.12 : 1.0);
    const powerCurve = Math.pow(power01, 1.05);
    const spinMag = Math.hypot(strike.spinX || 0, strike.spinY || 0);
    const freqHz = POST_STRIKE.vibFreqMinHz + POST_STRIKE.vibFreqSpanHz * power01;
    const omegaLat = 2 * Math.PI * freqHz;
    const omegaVert = 2 * Math.PI * (freqHz * 0.87);
    const screwBoost = (strike.spinY || 0) < -0.15 ? 1.22 : 1.0;
    const latDir = Math.sign(strike.spinX || 0) || 1;

    const flexAmp = stiffness * motionScale * (POST_STRIKE.flexAmpBase + POST_STRIKE.flexAmpPower * powerCurve) * (1 + 0.22 * spinMag);
    flexYaw = flexAmp * env * Math.sin(omegaLat * vibElapsed + 0.45) * latDir;
    flexPitch = flexAmp * 0.72 * screwBoost * env * Math.sin(omegaVert * vibElapsed + 0.40);

    const vibAmpM = stiffness * motionScale * (POST_STRIKE.vibAmpBase + POST_STRIKE.vibAmpPower * powerCurve) * (1 + 0.18 * spinMag);
    vibSide = vibAmpM * env * Math.sin(omegaLat * vibElapsed + 0.50) * latDir;
    vibUp = vibAmpM * 0.68 * env * Math.cos(omegaVert * vibElapsed + 0.25);

    const opacity = 1 - THREE.MathUtils.smoothstep(retreat, 0.35, 1.0);
    if (retreat === 1) {
      strike = null;
      flexYaw = 0;
      flexPitch = 0;
      vibSide = 0;
      vibUp = 0;
    }
    return opacity;
  }

  function positionCue(cue, visible, opacity, chalkingProgress = 0) {
    const cueX = strike?.x ?? cue.x, cueZ = strike?.z ?? cue.z;
    const angle = effectiveAngle();
    const { halfW, halfH } = tableSpec();
    const draw = pullback + featherOffset + 0.09 * Math.sin(Math.PI * chalkingProgress);
    sceneApi.updateCue({ x: cueX, z: cueZ, spinX, spinY, elevationDeg }, angle, draw, visible, opacity,
      { yaw: 0, pitch: swayPitch, handX: swayYaw * 0.055, handY: swayPitch * 0.12, flexYaw, flexPitch, vibSide, vibUp });
    const group = sceneApi.cueGroup, r = physics.getBallRadius();
    // Raised strokes already have their pullback projected along the pitched shaft.
    if (visible && group && !elevationDeg) alignCue(group, cueX, cueZ, angle, draw, r, halfW, halfH);
    sceneApi.updateHands?.({
      cueBallPos: { x: cueX, y: r, z: cueZ }, angleRad, pullback: Math.max(0, draw), thrust: Math.max(0, -draw),
      swayYaw, swayPitch, elevationDeg, elevation: -(group?.rotation.z ?? -0.058),
      visible: visible && cameraMode !== CAMERA_MODES.FPV, cameraMode,
      tableHalfW: halfW, tableHalfH: halfH, chalkingProgress
    });
  }

  function alignCue(group, cueX, cueZ, angle, draw, r, halfW, halfH) {
    // Preserve the scene's tip offsets, lifting the bridge over a nearby rail
    // and allowing the follow-through to pass the original centre of the ball.
    const dx = Math.cos(angle), dz = Math.sin(angle);
    const side = (group.position.z - cueZ) * dx - (group.position.x - cueX) * dz;
    const height = group.position.y - r;
    const radius = Math.sqrt(Math.max(0, r * r - side * side - height * height));
    const x = cueX - dx * radius - dz * side, z = cueZ - dz * radius + dx * side;
    const toRail = Math.min((halfW + Math.sign(dx) * x) / Math.abs(dx),
      (halfH + Math.sign(dz) * z) / Math.abs(dz));
    const slope = clamp((0.055 - group.position.y) / Math.max(0.06, toRail), -Math.tan(group.rotation.z), 0.48);
    group.rotation.z = -Math.atan(slope);
    group.position.set(x - dx * draw, Math.max(0.008, group.position.y + draw * slope), z - dz * draw);
  }

  const ray = new THREE.Raycaster(), pointer = new THREE.Vector2();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0));
  function project(x, y, height) {
    const rect = canvas.getBoundingClientRect();
    pointer.set(2 * (x - rect.left) / rect.width - 1, 1 - 2 * (y - rect.top) / rect.height);
    camera.updateMatrixWorld();
    ray.setFromCamera(pointer, camera);
    plane.constant = -height;
    return ray.ray.intersectPlane(plane, new THREE.Vector3());
  }

  function preview(e) {
    const p = project(e.clientX, e.clientY, 0);
    const { kitchenOnly, dZoneOnly } = rules.getState();
    placement = p && {
      x: p.x, z: p.z, valid: physics.canPlaceCueBall(p.x, p.z, kitchenOnly, dZoneOnly)
    };
  }

  function move(e) {
    if (!drag || drag.id !== e.pointerId) return;
    if (!canPlay()) return cancelInput();
    const x = e.clientX, y = e.clientY;
    if (drag.place) {
      preview(e);
    } else if (drag.el === canvas && cameraMode === CAMERA_MODES.FPV) {
      setAimAngle(aimTarget + (x - drag.x) * (e.shiftKey || focusPointer !== null || focusLocked ? 0.00035 : 0.002));
    } else if (drag.el === canvas) {
      const r = physics.getBallRadius();
      // Reproject both points with the same camera to exclude camera motion.
      const a = project(drag.x, drag.y, r), b = project(x, y, r);
      const cue = physics.getBall(0);
      if (a && b) {
        const ax = a.x - cue.x, az = a.z - cue.z, bx = b.x - cue.x, bz = b.z - cue.z;
        const before = Math.hypot(ax, az), after = Math.hypot(bx, bz);
        drag.fromCue ??= before <= r * 1.35;
        if (drag.fromCue && after > r && !e.shiftKey) {
          setAimAngle(Math.atan2(bz, bx));
        } else if (Math.min(before, after) > r) {
          const delta = Math.atan2(ax * bz - az * bx, ax * bx + az * bz);
          if (e.shiftKey) aimTarget = wrap(aimTarget + delta * 0.12);
          else setAimAngle(aimTarget + delta);
        }
      }
    } else {
      const r = drag.el.getBoundingClientRect();
      const u = (x - r.left) / r.width, v = 1 - (y - r.top) / r.height;
      if (drag.el === bar) {
        power01 = clamp(r.height > r.width ? v : u, 0.05, 1);
        showPower();
      } else {
        // Small centre lines make pure follow, draw and side spin easy on touch.
        const axis = value => Math.abs(value - 0.5) < 0.035 ? 0 : (value - 0.5) / 0.43;
        setSpin(axis(u), axis(v));
      }
    }
    drag.x = x;
    drag.y = y;
  }

  for (const el of [canvas, bar, pad]) {
    el.style.touchAction = 'none';
    bind(el, 'pointerdown', e => {
      if (el === canvas) {
        canvasPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (cameraMode === CAMERA_MODES.FPV && !replayActive && !panelOpen() && !rules.getState().ballInHand && canvasPointers.size >= 2) {
          e.preventDefault();
          if (drag?.el === canvas) {
            if (performance.now() - drag.downAt < 140 && Number.isFinite(drag.startAim)) setAimAngle(drag.startAim);
            if (canvas.hasPointerCapture?.(drag.id)) canvas.releasePointerCapture(drag.id);
            drag = null;
          }
          const entries = [...canvasPointers.entries()];
          const [id1, p1] = entries[0], [id2, p2] = entries[1];
          pinch = { ids: [id1, id2], startDist: Math.max(12, Math.hypot(p1.x - p2.x, p1.y - p2.y)), startZoom: fpZoom };
          return;
        }
        if (pinch || performance.now() < pinchCooldownUntil) return;
      }
      if (drag || e.button !== 0 || !canPlay()) return;
      const place = rules.getState().ballInHand;
      if (el === canvas ? (!place && cameraMode === 'free') : (place || charge !== null)) return;
      if (document.activeElement?.matches('input,textarea,select')) document.activeElement.blur();
      recenterGyro();
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      drag = { el, id: e.pointerId, x: e.clientX, y: e.clientY, place, startAim: aimTarget, downAt: performance.now() };
      move(e);
    });
    bind(el, 'pointermove', e => {
      if (el === canvas && canvasPointers.has(e.pointerId)) {
        canvasPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pinch) {
          const p1 = canvasPointers.get(pinch.ids[0]), p2 = canvasPointers.get(pinch.ids[1]);
          if (p1 && p2) {
            const dist = Math.hypot(p1.x - p2.x, p1.y - p2.y);
            if (dist > 8) setFpZoom(pinch.startZoom * (dist / pinch.startDist), { smooth: true });
          }
          return;
        }
      }
      if (!drag && el === canvas && rules.getState().ballInHand && canPlay()) preview(e);
      else move(e);
    });
    bind(el, 'pointerup', e => {
      if (el === canvas) {
        canvasPointers.delete(e.pointerId);
        if (pinch && pinch.ids.includes(e.pointerId)) {
          pinch = null;
          pinchCooldownUntil = performance.now() + 180;
          return;
        }
      }
      if (drag?.id !== e.pointerId) return;
      move(e);
      const { kitchenOnly, dZoneOnly } = rules.getState();
      if (drag?.place && placement?.valid && physics.placeCueBall(placement.x, placement.z, kitchenOnly, dZoneOnly)) {
        rules.consumeBallInHand();
        placement = null;
      }
      drag = null;
    });
    for (const type of ['pointercancel', 'lostpointercapture']) {
      bind(el, type, e => {
        if (el === canvas) {
          canvasPointers.delete(e.pointerId);
          if (pinch && pinch.ids.includes(e.pointerId)) {
            pinch = null;
            pinchCooldownUntil = performance.now() + 180;
          }
        }
        if (drag?.id === e.pointerId) cancelInput();
      });
    }
  }
  bind(canvas, 'wheel', e => {
    if (cameraMode !== CAMERA_MODES.FPV || replayActive || panelOpen() || rules.getState().ballInHand) return;
    e.preventDefault();
    const delta = clamp(-e.deltaY, -120, 120) * 0.001;
    setFpZoom(fpZoom + delta, { smooth: true });
  }, { passive: false });
  if (fpZoomOutBtn) bind(fpZoomOutBtn, 'click', () => setFpZoom(fpZoom - 0.1, { smooth: true }));
  if (fpZoomInBtn) bind(fpZoomInBtn, 'click', () => setFpZoom(fpZoom + 0.1, { smooth: true }));
  if (fpZoomResetBtn) bind(fpZoomResetBtn, 'click', () => setFpZoom(FPV_CAMERA.zoomDefault, { smooth: true }));
  bind(canvas, 'pointerleave', () => { if (!drag) placement = null; });
  bind(elevationSlider, 'input', () => {
    if (canAim()) setElevation(elevationSlider.valueAsNumber);
    else elevationSlider.value = elevationDeg;
  });
  bind(center, 'click', () => {
    if (!canAim()) return;
    setSpin(0, 0);
    setElevation(ELEVATION_LIMITS.defaultDeg);
  });
  bind(shoot, 'pointerdown', e => {
    if (e.button !== 0 || !canAim() || charge !== null) return;
    e.preventDefault();
    shootPointerDown = true;
    fire();
  });
  bind(shoot, 'pointerup', () => {
    setTimeout(() => { shootPointerDown = false; }, 50);
  });
  bind(shoot, 'pointercancel', () => {
    shootPointerDown = false;
  });
  bind(shoot, 'click', e => {
    if (shootPointerDown) {
      shootPointerDown = false;
      return;
    }
    if (e.detail === 0) fire();
  });
  bind(shoot, 'contextmenu', e => e.preventDefault());
  bind(chalk, 'click', triggerChalk);
  bind(focus, 'pointerdown', e => {
    if (!canAim() || e.button !== 0 || focusPointer !== null) return;
    e.preventDefault();
    focusPointer = e.pointerId;
    focusDownAt = performance.now();
    focusShotFired = false;
    try { focus.setPointerCapture?.(e.pointerId); } catch {}
    syncFocusUi();
  });
  bind(focus, 'pointerup', e => {
    if (focusPointer !== e.pointerId) return;
    focusPointer = null;
    const shortTap = performance.now() - focusDownAt < 260 && !focusShotFired;
    focusLocked = shortTap ? !focusLocked : false;
    if (focus.hasPointerCapture?.(e.pointerId)) focus.releasePointerCapture(e.pointerId);
    syncFocusUi();
  });
  for (const type of ['pointercancel', 'lostpointercapture']) {
    bind(focus, type, e => {
      if (focusPointer !== e.pointerId) return;
      focusPointer = null;
      syncFocusUi();
    });
  }
  bind(focus, 'contextmenu', e => e.preventDefault());
  bind(focus, 'keydown', e => {
    if (editingField(e)) return;
    if (e.code === 'Space' || e.code === 'Enter') {
      e.preventDefault();
      if (canAim()) {
        keys.add('Focus');
        syncFocusUi();
      }
    }
  });
  bind(focus, 'blur', () => {
    keys.delete('Focus');
    syncFocusUi();
  });
  bind(window, 'pointerdown', audio.unlock);
  bind(window, 'pointerup', audio.unlock);
  bind(window, 'keydown', audio.unlock);
  bind(window, 'resize', showPower);
  bind(window, 'blur', cancelInput);
  bind(document, 'focusin', e => {
    if (editingField(e)) cancelInput();
  });
  const turnKeys = { KeyA: -1, ArrowLeft: -1, KeyD: 1, ArrowRight: 1 };
  const elevationKeys = { KeyQ: -5, BracketLeft: -5, KeyE: 5, BracketRight: 5 };
  bind(window, 'keydown', e => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || editingField(e)) return;
    if (!canAim()) return;
    if (elevationKeys[e.code]) {
      e.preventDefault();
      setElevation(elevationDeg + elevationKeys[e.code]);
      return;
    }
    if (e.code === 'KeyC') {
      if (!e.repeat) triggerChalk();
      return;
    }
    if ((e.target === pad || e.target === bar) && e.code.startsWith('Arrow')) {
      e.preventDefault();
      const delta = ['ArrowLeft', 'ArrowDown'].includes(e.code) ? -1 : 1;
      if (e.target === pad) {
        const horizontal = e.code === 'ArrowLeft' || e.code === 'ArrowRight';
        setSpin(spinX + (horizontal ? delta * 0.05 : 0), spinY + (horizontal ? 0 : delta * 0.05));
      } else {
        power01 = clamp(power01 + delta * 0.01, 0.05, 1);
        showPower();
      }
      return;
    }
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      keys.add(e.code);
      syncFocusUi();
    }
    if (e.code !== 'Space' && !turnKeys[e.code]) return;
    e.preventDefault();
    if (e.repeat) return;
    if (e.code === 'Space') {
      charge = 0;
      power01 = 0.05;
      showPower();
    } else {
      keys.add(e.code);
      aimTarget = wrap(aimTarget + turnKeys[e.code] * (e.shiftKey ? 0.001 : 0.008));
    }
  });
  bind(window, 'keyup', e => {
    if (editingField(e)) return;
    keys.delete(e.code);
    if (e.code === 'Space' || e.code === 'Enter') keys.delete('Focus');
    if (e.code === 'Space' && charge !== null) {
      e.preventDefault();
      charge = null;
      fire();
    } else {
      syncFocusUi();
    }
  });

  // Half-extents of rails, cabinet and inset feet, with clearance for trim.
  function tableBounds(w, h) {
    return [
      [w + 0.14, h + 0.14, 0.065],
      [w + 0.14, h + 0.14, -0.16],
      [w + 0.108, h + 0.108, -0.31],
      [w * 0.9 + 0.08, h * 0.9 + 0.08, -0.81]
    ];
  }
  let usableHeight = 1;
  function setViewport(width, height, top, bottom) {
    // Place the optical centre between the HUD edges. Raycaster uses this
    // same projection, so picking and ball-in-hand placement stay aligned.
    usableHeight = Math.max(0.3, 1 - (top + bottom) / height);
    camera.setViewOffset(width, height, 0, (bottom - top) / 2, width, height);
    orbitCamera.aspect = camera.aspect;
    orbitCamera.updateProjectionMatrix();
  }

  function desiredPose(view, cue) {
    if (view === 'free') {
      return {
        yaw: -Math.PI / 2 - orbit.getAzimuthalAngle(),
        elevation: Math.PI / 2 - orbit.getPolarAngle(),
        zoom: orbit.getDistance(), x: 0, z: 0
      };
    }
    if (view === 'top') {
      return {
        yaw: camera.aspect < usableHeight ? 0 : -Math.PI / 2,
        elevation: Math.PI / 2 - 0.0001, zoom: 1.02, x: 0, z: 0
      };
    }
    const follow = view === 'follow';
    const weight = cue.dropping || cue.pocketed ? 0 : follow ? 0.02 : 0.05;
    return {
      yaw: angleRad - (view !== CAMERA_MODES.FPV && camera.aspect > 1.2 ? Math.PI / 2 : 0),
      elevation: follow ? 0.97 : 0.82, zoom: follow ? 1.075 : 1.025,
      x: cue.x * weight, z: cue.z * weight
    };
  }

  let pose, blend, lastView, distance, time = 0;
  function setCameraMode(mode) {
    if (!Object.values(CAMERA_MODES).includes(mode) || mode === cameraMode) {
      syncFpZoomUi();
      return;
    }
    cancelInput();
    orbit.enabled = false;
    if (mode === 'free') orbit.reset();
    if (cameraMode === CAMERA_MODES.FPV && mode !== CAMERA_MODES.FPV && strike && !strike.cb) {
      strike = null;
      flexYaw = flexPitch = vibSide = vibUp = 0;
    }
    cameraMode = mode;
    syncFpZoomUi();
  }

  function updateCamera(dt, cue, moving, inHand) {
    time += dt * 1000;
    const tracksCue = cameraMode === CAMERA_MODES.AIM || cameraMode === CAMERA_MODES.FPV;
    const holdFpvStrike = cameraMode === CAMERA_MODES.FPV && !!strike;
    const view = inHand ? 'top' : (tracksCue && moving && !holdFpvStrike) ? 'follow' : cameraMode;
    if (view !== lastView && pose) {
      blend?.tween.stop();
      const fraction = { t: 0 };
      const duration = view === 'follow' ? 460 : 650;
      const tween = new Tween(fraction).to({ t: 1 }, duration).easing(Easing.Sinusoidal.InOut).start(time);
      blend = { from: { ...pose }, fraction, tween };
    }
    lastView = view;
    orbit.enabled = view === 'free' && !blend && !inHand && !panelOpen();
    if (orbit.enabled) orbit.update(dt);
    if (drag?.fromCue && !blend) return;

    const goal = desiredPose(view, cue);
    goal.fpv = view === CAMERA_MODES.FPV ? 1 : 0;
    if (!pose) pose = { ...goal };
    blend?.tween.update(time);
    const start = blend?.from ?? pose;
    const factor = blend?.fraction.t ?? (1 - Math.exp(-dt * (moving ? 5 : 13)));
    for (const key of ['x', 'z', 'elevation', 'zoom', 'fpv']) {
      pose[key] = THREE.MathUtils.lerp(start[key], goal[key], factor);
    }
    // Unwrap against the previous goal when the player crosses +/- pi mid-tween.
    const reference = blend?.yaw ?? pose.yaw;
    const yaw = reference + wrap(goal.yaw - reference);
    if (blend) blend.yaw = yaw;
    pose.yaw = THREE.MathUtils.lerp(start.yaw, yaw, factor);
    if (blend?.fraction.t === 1) blend = null;

    // Fit the actual intermediate orientation: a diagonal table needs more
    // space than either endpoint of an aim-to-overhead transition.
    const dx = Math.cos(pose.yaw), dz = Math.sin(pose.yaw);
    const sin = Math.sin(pose.elevation), cos = Math.cos(pose.elevation);
    // Fit using the resting FOV so framing doesn't cancel the impact kick.
    const tan = Math.tan(baseFov * Math.PI / 360);
    const { halfW, halfH } = tableSpec();
    const scale = halfW / 1.27;
    const r = physics.getBallRadius();
    const vertical = tan * usableHeight;
    const horizontal = tan * camera.aspect * 0.94;
    // Solve the two vertical frustum constraints separately. Moving the look
    // point toward the near rail leaves room for the feet below the cloth.
    let upper = -Infinity, lower = -Infinity, side = 0;
    for (const [w, h, y] of tableBounds(halfW, halfH)) {
      const dy = y - r;
      for (const u of [-w - pose.x, w - pose.x]) for (const v of [-h - pose.z, h - pose.z]) {
        const along = u * dx + v * dz;
        const up = (along * sin + dy * cos) / vertical;
        const depth = along * cos - dy * sin;
        upper = Math.max(upper, up - depth);
        lower = Math.max(lower, -up - depth);
        side = Math.max(side, Math.abs(v * dx - u * dz) / horizontal - depth);
      }
    }
    const bias = (lower - upper) * vertical / (2 * sin);
    const x = pose.x - dx * bias, z = pose.z - dz * bias;
    const fit = Math.max(side, (upper + lower) / 2) - bias * cos;
    const targetDistance = fit * pose.zoom;
    distance = Math.max(fit, THREE.MathUtils.damp(distance ?? targetDistance, targetDistance, 16, dt));
    camera.position.set(x - dx * distance * cos, r + distance * sin, z - dz * distance * cos);
    lookAt.set(x, r, z);
    fpZoomSmooth = THREE.MathUtils.damp(fpZoomSmooth, fpZoom, 14, dt);
    if (pose.fpv > 0) {
      if (view === CAMERA_MODES.FPV) {
        const fx = Math.cos(angleRad), fz = Math.sin(angleRad);
        const anchorX = strike?.x ?? cue.x, anchorZ = strike?.z ?? cue.z;
        const ballScale = r / 0.028575;
        const ballD = 2 * r;
        const rawEyeBack = (FPV_CAMERA.eyeBack / fpZoomSmooth) * ballScale;
        const minEyeBack = Math.max(r * 4.5, 0.22 * ballScale);
        const wallHalfX = 6.35, wallHalfZ = 5.75;
        let maxEyeBack = 1.25 * ballScale;
        if (Math.abs(fx) > 1e-5) {
          const tx = fx > 0 ? (anchorX + wallHalfX) / fx : (wallHalfX - anchorX) / -fx;
          if (tx > 0) maxEyeBack = Math.min(maxEyeBack, tx);
        }
        if (Math.abs(fz) > 1e-5) {
          const tz = fz > 0 ? (anchorZ + wallHalfZ) / fz : (wallHalfZ - anchorZ) / -fz;
          if (tz > 0) maxEyeBack = Math.min(maxEyeBack, tz);
        }
        const eyeBack = clamp(rawEyeBack, minEyeBack, Math.max(minEyeBack, maxEyeBack));
        const targetAhead = FPV_CAMERA.targetAhead * ballScale;
        let eyeY = ballD * FPV_CAMERA.eyeHeightDiameters + bob;
        if (elevationDeg > 5) {
          const elevRad = elevationDeg * Math.PI / 180;
          eyeY = Math.max(eyeY, r + (eyeBack + 0.05) * Math.tan(Math.min(elevRad, 1.15)) + 0.045);
        }
        const targetY = ballD * FPV_CAMERA.targetHeightDiameters + swayPitch * 0.12;
        eye.set(anchorX - eyeBack * fx, eyeY, anchorZ - eyeBack * fz);
        target.set(anchorX + targetAhead * fx, targetY, anchorZ + targetAhead * fz);
      }
      camera.position.lerp(eye, pose.fpv);
      // Keep a world-space point on the cloth in frame throughout the descent.
      lookAt.lerp(target, pose.fpv);
    }
    camera.lookAt(lookAt);
    if (cameraPulse && view !== 'free' && !orbit.enabled) {
      const env = pulseEnvelope(cameraPulse);
      const amp = (0.0014 + 0.0042 * Math.pow(cameraPulse.power, 1.4)) * env;
      const osc = Math.sin(cameraPulse.elapsed * 240);
      pulseDir.set(cameraPulse.dirX, 0, cameraPulse.dirZ);
      camFwd.subVectors(lookAt, camera.position).normalize();
      camRight.crossVectors(camFwd, camera.up).normalize();
      const sideBias = pulseDir.dot(camRight);
      const fwdBias = pulseDir.dot(camFwd);
      camera.position.addScaledVector(camRight, amp * (sideBias * 0.65 + osc * 0.45));
      camera.position.addScaledVector(camFwd, -amp * fwdBias * 0.55);
      camera.position.y += amp * 0.30 * osc;
      camera.lookAt(lookAt);
    }
    if (tipsy) {
      camera.rotateZ(0.013 * Math.sin(phase * 1.38));
      camera.rotateX(0.005 * Math.cos(phase * 1.8));
    }
  }

  const eye = new THREE.Vector3(), target = new THREE.Vector3();
  const lookAt = new THREE.Vector3();
  const camRight = new THREE.Vector3(), camFwd = new THREE.Vector3(), pulseDir = new THREE.Vector3();

  function setReplayActive(active) {
    replayActive = active;
    syncFpZoomUi();
    if (!active) return;
    cancelInput();
    cameraPulse = null;
    featherBlend = featherOffset = flexYaw = flexPitch = vibSide = vibUp = 0;
    updateFov(0);
    orbit.enabled = false;
    positionCue(physics.getBall(0), false, 0);
    sceneApi.updateAim(null, false, activeCue);
    sceneApi.updatePlacementRing(0, 0, false, false);
  }

  function update(dt) {
    if (replayActive) return positionCue(physics.getBall(0), false, 0);
    const state = rules.getState();
    const enabled = canPlay(state) && !state.ballInHand;
    updateGyro(dt, enabled);
    if (!enabled && (focusPointer !== null || focusLocked || keys.size || charge !== null || (drag && !drag.place))) cancelInput();
    shoot.disabled = !enabled || charge !== null;
    chalk.disabled = shoot.disabled;
    center.disabled = elevationSlider.disabled = !enabled;
    if (enabled && keys.size) {
      const fine = shiftDown() || focusPointer !== null || focusLocked;
      for (const key of keys) {
        if (turnKeys[key]) aimTarget = wrap(aimTarget + turnKeys[key] * dt * (fine ? 0.13 : 1.5));
      }
    }
    if (charge !== null) {
      charge += dt;
      power01 = Math.min(1, 0.05 + charge * 0.78);
      showPower();
    }
    if (remote && !strike) {
      const k = 1 - Math.exp(-16 * dt);
      remotePitch = THREE.MathUtils.lerp(remotePitch, remote.elevationDeg, k);
      if (Math.round(remotePitch) !== elevationDeg) setElevation(remotePitch);
      setSpin(THREE.MathUtils.lerp(spinX, remote.spinX, k), THREE.MathUtils.lerp(spinY, remote.spinY, k));
      power01 = clamp(0.05 + (remote.pullback - 0.02) * 0.95 / 0.3, 0.05, 1);
      showPower();
    }
    if (!strike) angleRad = wrap(angleRad + wrap(aimTarget - angleRad) * (1 - Math.exp(-(remote ? 16 : 36) * dt)));
    updateBreath(dt, enabled);
    const opacity = updateStroke(dt);
    const cue = physics.getBall(0), moving = physics.isMoving();
    const aiming = !strike && !moving && !state.gameOver && !state.ballInHand && !cue.pocketed;
    const shouldFeather = aiming && chalkTime === null && !remote && charge === null && drag?.el !== bar;
    featherBlend = THREE.MathUtils.damp(featherBlend, shouldFeather ? (1 - 0.72 * steadiness) : 0, shouldFeather ? 6 : 18, dt);
    featherPhase += dt;
    featherOffset = featherBlend * (0.007 + 0.011 * power01) * (0.5 + 0.5 * Math.sin(featherPhase * 5.2) - 0.14 * Math.sin(featherPhase * 10.4));
    const guide = aiming && !blind && chalkTime === null;
    const progress = chalkTime === null ? 0 : Math.min(1, (chalkTime + dt) / 0.95);
    positionCue(cue, aiming || !!strike, opacity, progress);
    if (chalkTime !== null) {
      if (chalkTime < 0.47 && chalkTime + dt >= 0.47) {
        const tip = sceneApi.cueGroup?.position ?? cue;
        sceneApi.triggerChalkDust?.(new THREE.Vector3(tip.x, tip.y, tip.z), 1);
      }
      chalkTime += dt;
      if (progress >= 1) {
        chalkTime = null;
        onChalkComplete?.();
      }
    }
    const cueStyle = remoteCue ?? activeCue;
    let guideAngle = effectiveAngle();
    if (state.difficulty === 'rookie' || state.difficulty === 'novice') {
      const speed = speedFromPower(power01, cueStyle.maxSpeed);
      guideAngle -= spinX * (cueStyle.squirt ?? 0.02) * Math.min(1, speed / 4.5);
    }
    const aim = guide ? physics.raycastAim(guideAngle, {
      elevationDeg, spinX, spinY, power01, maxSpeed: cueStyle.maxSpeed, spinScale: cueStyle.spinControl
    }) : null;
    sceneApi.updateAim(aim, guide, cueStyle);
    sceneApi.updatePlacementRing(placement?.x ?? 0, placement?.z ?? 0,
      !!placement?.valid, state.ballInHand && !!placement);
    updateCamera(dt, cue, moving, state.ballInHand);
    updateFov(dt);
  }

  function dispose() {
    cancelInput();
    blend?.tween.stop();
    listeners.abort();
    orbit.dispose();
    bar.style.touchAction = pad.style.touchAction = '';
  }

  setCue(activeCue.id);
  syncForNewTurn();
  syncFpZoomUi();
  return {
    setBlindMode(value) {
      blind = !!value;
      if (blind) sceneApi.updateAim(null, false, activeCue);
    },
    setTipsyMode(value) { tipsy = !!value; },
    addHeartRateSpike, calmBreath, getAimSnapshot, applyRemoteAim, setInputLocked,
    setGyroEnabled, recenterGyro, injectGyroSample, hasGyroSample: () => !!sample,
    setCue, getCueId: () => activeCue.id, setReplayActive,
    setElevation, getElevation: () => elevationDeg,
    getFpZoom, setFpZoom,
    update, setViewport, setCameraMode, getCameraMode: () => cameraMode, setAimAngle,
    getAimState: () => ({ angleRad, effectiveAngle: effectiveAngle(), swayYaw, swayPitch, blind, tipsy, pullback, gyroEnabled,
      swayDeg: THREE.MathUtils.radToDeg(swayYaw), focus01, holdingBreath,
      power01, spinX, spinY, elevationDeg, cueId: activeCue.id, striking: !!strike?.cb,
      postStrike: !!strike && !strike.cb, fpZoom,
      flexYaw, flexPitch, vibSide, vibUp,
      chalking: chalkTime !== null, chalkingProgress: (chalkTime ?? 0) / 0.95 }),
    triggerChalk, setExternalStress, getBioState, consumeHitStop,
    triggerCueStrikeAnim, syncForNewTurn, dispose
  };
}
