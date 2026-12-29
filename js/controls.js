import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Tween, Easing } from 'tween';
import { BALL_RADIUS, HALF_W, HALF_H, CAMERA_MODES } from './config.js';

const clamp = THREE.MathUtils.clamp;
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const byId = id => document.getElementById(id);

export function createControls({ canvas, camera, physics, rules, sceneApi, audio, onShoot }) {
  const bar = byId('power-bar'), fill = byId('power-fill'), label = byId('power-label');
  const pad = byId('spin-pad'), dot = byId('spin-dot');
  const spinLabel = document.querySelector('.spin-header .widget-label');
  const shoot = byId('btn-shoot'), center = byId('btn-spin-reset');
  const listeners = new AbortController();
  const bind = (el, type, fn) => el.addEventListener(type, fn, { signal: listeners.signal });
  const keys = new Set();
  let angleRad = 0, power01 = 0.8, spinX = 0, spinY = 0;
  let aimTarget = 0, pullback = 0;
  let drag = null, placement = null, strike = null, charge = null;
  let cameraMode = CAMERA_MODES.AIM;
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
    return !state.gameOver && !(state.mode === 'ai' && state.currentPlayer === 2) &&
      byId('help-modal').hidden && !strike && !physics.isMoving();
  }

  function canAim() {
    const state = rules.getState();
    return !state.ballInHand && canPlay(state);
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
    if (canAim() && charge === null) onShoot(aimTarget, power01, spinX, spinY);
  }

  function cancelInput() {
    keys.clear();
    charge = null;
    placement = null;
    const old = drag;
    drag = null;
    if (old?.el.hasPointerCapture(old.id)) old.el.releasePointerCapture(old.id);
  }

  function syncForNewTurn() {
    cancelInput();
    strike = null;
    const { isBreakShot } = rules.getState();
    setAimAngle(isBreakShot ? 0 : angleRad);
    power01 = isBreakShot ? 0.8 : 0.55;
    pullback = drawLength();
    showPower();
    setSpin(0, 0);
  }

  function drawLength() {
    return THREE.MathUtils.mapLinear(power01, 0.05, 1, 0.02, 0.32);
  }

  function triggerCueStrikeAnim(power, cb, immediate = false) {
    if (strike) return;
    cancelInput();
    power01 = clamp(power, 0.05, 1);
    showPower();
    const { x, z } = physics.getBall(0);
    const draw = drawLength();
    strike = {
      x, z, cb, elapsed: 0, duration: 0.145 - 0.04 * power01,
      start: pullback, draw, settle: Math.abs(draw - pullback) * 0.3, angle: angleRad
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
    strike.follow = Math.max(0.06, 0.15 / (result?.speed || 2.5));
    return result;
  }

  const cueMeshes = [];
  sceneApi.cueGroup.traverse(mesh => {
    if (!mesh.isMesh) return;
    // Compile the alpha-capable shader before the first strike.
    mesh.material.transparent = true;
    cueMeshes.push(mesh);
  });

  function updateStroke(dt) {
    if (!strike) {
      pullback = THREE.MathUtils.damp(pullback, drawLength(), 24, dt);
      return 1;
    }
    strike.elapsed += dt;
    if (strike.cb) {
      // A quick release can arrive while the power control is still settling.
      if (strike.elapsed < strike.settle) {
        const k = THREE.MathUtils.smoothstep(strike.elapsed, 0, strike.settle);
        pullback = THREE.MathUtils.lerp(strike.start, strike.draw, k);
        return 1;
      }
      const t = Math.min(1, (strike.elapsed - strike.settle) / strike.duration);
      angleRad = strike.angle + wrap(aimTarget - strike.angle) * Easing.Quadratic.Out(t);
      pullback = strike.draw * (1 - t * t);
      if (t === 1) contact();
      return 1;
    }
    const through = Math.min(1, strike.elapsed / strike.follow);
    const retreat = THREE.MathUtils.smoothstep(strike.elapsed - strike.follow, 0.025, 0.24);
    pullback = -0.07 * Easing.Quadratic.Out(through) + 0.24 * retreat;
    if (retreat === 1) strike = null;
    return 1 - retreat;
  }

  function positionCue(cue, visible, opacity) {
    const cueX = strike?.x ?? cue.x, cueZ = strike?.z ?? cue.z;
    sceneApi.updateCue({ visible, cueX, cueZ, angleRad, pullback, spinX, spinY });
    if (!visible) return;
    const group = sceneApi.cueGroup;
    // The scene's resting pose clamps the tip behind the ball. Keep its spin
    // offsets but place the tip along the stroke axis relative to the sphere.
    const dx = Math.cos(angleRad), dz = Math.sin(angleRad);
    const side = (group.position.z - cueZ) * dx - (group.position.x - cueX) * dz;
    const height = group.position.y - BALL_RADIUS;
    const radius = Math.sqrt(Math.max(0, BALL_RADIUS ** 2 - side ** 2 - height ** 2));
    const x = cueX - dx * radius - dz * side, z = cueZ - dz * radius + dx * side;
    // Raise the butt for a short bridge over the near cushion, especially on draw.
    const toRail = Math.min((HALF_W + Math.sign(dx) * x) / Math.abs(dx),
      (HALF_H + Math.sign(dz) * z) / Math.abs(dz));
    const slope = clamp((0.055 - group.position.y) / Math.max(0.06, toRail), -Math.tan(group.rotation.z), 0.48);
    group.rotation.z = -Math.atan(slope);
    group.position.set(x - dx * pullback, Math.max(0.008, group.position.y + pullback * slope), z - dz * pullback);
    for (const mesh of cueMeshes) {
      mesh.material.opacity = opacity;
      mesh.castShadow = opacity > 0.5;
    }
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
    placement = p && {
      x: p.x, z: p.z, valid: physics.canPlaceCueBall(p.x, p.z, rules.getState().kitchenOnly)
    };
  }

  function move(e) {
    if (!drag || drag.id !== e.pointerId) return;
    if (!canPlay()) return cancelInput();
    const x = e.clientX, y = e.clientY;
    if (drag.place) {
      preview(e);
    } else if (drag.el === canvas) {
      // Reproject both points with the same camera to exclude camera motion.
      const a = project(drag.x, drag.y, BALL_RADIUS), b = project(x, y, BALL_RADIUS);
      const cue = physics.getBall(0);
      if (a && b) {
        const ax = a.x - cue.x, az = a.z - cue.z, bx = b.x - cue.x, bz = b.z - cue.z;
        const before = Math.hypot(ax, az), after = Math.hypot(bx, bz);
        drag.fromCue ??= before <= BALL_RADIUS * 1.35;
        if (drag.fromCue && after > BALL_RADIUS && !e.shiftKey) {
          setAimAngle(Math.atan2(bz, bx));
        } else if (Math.min(before, after) > BALL_RADIUS) {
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
      if (drag || e.button !== 0 || !canPlay()) return;
      const place = rules.getState().ballInHand;
      if (el === canvas ? (!place && cameraMode === 'free') : (place || charge !== null)) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      drag = { el, id: e.pointerId, x: e.clientX, y: e.clientY, place };
      move(e);
    });
    bind(el, 'pointermove', e => {
      if (!drag && el === canvas && rules.getState().ballInHand && canPlay()) preview(e);
      else move(e);
    });
    bind(el, 'pointerup', e => {
      if (drag?.id !== e.pointerId) return;
      move(e);
      if (drag?.place && placement?.valid && physics.placeCueBall(placement.x, placement.z)) {
        rules.consumeBallInHand();
        placement = null;
      }
      drag = null;
    });
    for (const type of ['pointercancel', 'lostpointercapture']) {
      bind(el, type, e => { if (drag?.id === e.pointerId) cancelInput(); });
    }
  }
  bind(canvas, 'pointerleave', () => { if (!drag) placement = null; });
  bind(center, 'click', () => { if (canAim()) setSpin(0, 0); });
  bind(shoot, 'click', fire);
  bind(window, 'pointerdown', audio.unlock);
  bind(window, 'pointerup', audio.unlock);
  bind(window, 'keydown', audio.unlock);
  bind(window, 'resize', showPower);
  bind(window, 'blur', cancelInput);
  const turnKeys = { KeyA: -1, ArrowLeft: -1, KeyD: 1, ArrowRight: 1 };
  bind(window, 'keydown', e => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.target.closest?.('select,input,textarea,[contenteditable]')) return;
    if (!canAim()) return;
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') keys.add(e.code);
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
    keys.delete(e.code);
    if (e.code === 'Space' && charge !== null) {
      e.preventDefault();
      charge = null;
      fire();
    }
  });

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
    const weight = cue.dropping || cue.pocketed ? 0 : follow ? 0.035 : 0.1;
    return {
      yaw: angleRad, elevation: follow ? 0.89 : 0.73, zoom: follow ? 1.085 : 1.02,
      x: cue.x * weight, z: cue.z * weight
    };
  }

  let pose, blend, lastView, distance, time = 0;
  function setCameraMode(mode) {
    if (!Object.values(CAMERA_MODES).includes(mode) || mode === cameraMode) return;
    cancelInput();
    orbit.enabled = false;
    if (mode === 'free') orbit.reset();
    cameraMode = mode;
  }

  function updateCamera(dt, cue, moving, inHand) {
    time += dt * 1000;
    const view = cameraMode !== 'aim' ? cameraMode : inHand ? 'top' : moving ? 'follow' : 'aim';
    if (view !== lastView && pose) {
      blend?.tween.stop();
      const fraction = { t: 0 };
      const duration = view === 'follow' ? 460 : 650;
      const tween = new Tween(fraction).to({ t: 1 }, duration).easing(Easing.Sinusoidal.InOut).start(time);
      blend = { from: { ...pose }, fraction, tween };
    }
    lastView = view;
    orbit.enabled = view === 'free' && !blend && !inHand && byId('help-modal').hidden;
    if (orbit.enabled) orbit.update(dt);
    if (drag?.fromCue && !blend) return;

    const goal = desiredPose(view, cue);
    if (!pose) pose = { ...goal };
    blend?.tween.update(time);
    const start = blend?.from ?? pose;
    const factor = blend?.fraction.t ?? (1 - Math.exp(-dt * (moving ? 5 : 13)));
    for (const key of ['x', 'z', 'elevation', 'zoom']) {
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
    const tan = Math.tan(camera.fov * Math.PI / 360);
    const w = HALF_W + 0.14, h = HALF_H + 0.14;
    const depth = Math.abs(dx) * w + Math.abs(dz) * h;
    const bias = depth * Math.min(0.32, usableHeight * tan * cos / sin);
    const x = pose.x - dx * bias, z = pose.z - dz * bias;
    let fit = 0;
    for (const u of [-w - x, w - x]) for (const v of [-h - z, h - z]) {
      const along = u * dx + v * dz;
      const horizontal = Math.abs(v * dx - u * dz) / (camera.aspect * 0.94);
      const vertical = (Math.abs(along * sin) + 0.05 * cos) / usableHeight;
      fit = Math.max(fit, Math.max(horizontal, vertical) / tan - along * cos + 0.05 * sin);
    }
    const targetDistance = fit * pose.zoom;
    distance = Math.max(fit, THREE.MathUtils.damp(distance ?? targetDistance, targetDistance, 16, dt));
    camera.position.set(x - dx * distance * cos, BALL_RADIUS + distance * sin, z - dz * distance * cos);
    camera.lookAt(x, BALL_RADIUS, z);
  }

  function update(dt) {
    const state = rules.getState();
    const enabled = canPlay(state) && !state.ballInHand;
    if (!enabled && (keys.size || charge !== null || (drag && !drag.place))) cancelInput();
    shoot.disabled = !enabled || charge !== null;
    center.disabled = !enabled;
    if (enabled && keys.size) {
      const fine = keys.has('ShiftLeft') || keys.has('ShiftRight');
      for (const key of keys) {
        if (turnKeys[key]) aimTarget = wrap(aimTarget + turnKeys[key] * dt * (fine ? 0.13 : 1.5));
      }
    }
    if (charge !== null) {
      charge += dt;
      power01 = Math.min(1, 0.05 + charge * 0.78);
      showPower();
    }
    if (!strike) angleRad = wrap(angleRad + wrap(aimTarget - angleRad) * (1 - Math.exp(-36 * dt)));
    const opacity = updateStroke(dt);
    const cue = physics.getBall(0), moving = physics.isMoving();
    const guide = !strike && !moving && !state.gameOver && !state.ballInHand && !cue.pocketed;
    positionCue(cue, guide || !!strike, opacity);
    sceneApi.updateAim(guide ? physics.raycastAim(angleRad) : null, guide);
    sceneApi.updatePlacementRing(placement?.x ?? 0, placement?.z ?? 0,
      !!placement?.valid, state.ballInHand && !!placement);
    updateCamera(dt, cue, moving, state.ballInHand);
  }

  function dispose() {
    cancelInput();
    blend?.tween.stop();
    listeners.abort();
    orbit.dispose();
    bar.style.touchAction = pad.style.touchAction = '';
  }

  syncForNewTurn();
  return {
    update, setViewport, setCameraMode, getCameraMode: () => cameraMode, setAimAngle,
    getAimState: () => ({ angleRad, power01, spinX, spinY, striking: !!strike?.cb }),
    triggerCueStrikeAnim, syncForNewTurn, dispose
  };
}
