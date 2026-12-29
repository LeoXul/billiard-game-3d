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
  const shoot = byId('btn-shoot'), center = byId('btn-spin-reset');
  const listeners = new AbortController();
  const bind = (el, type, fn) => el.addEventListener(type, fn, { signal: listeners.signal });
  const keys = new Set();
  let angleRad = 0, power01 = 0.8, spinX = 0, spinY = 0;
  let drag = null, placement = null, strike = null, charge = null;
  let cameraMode = CAMERA_MODES.AIM;
  const orbit = new OrbitControls(camera, canvas);
  orbit.enabled = false;
  orbit.enableDamping = true;
  orbit.enablePan = false;
  orbit.minDistance = 0.45;
  orbit.maxDistance = 15;
  orbit.maxPolarAngle = Math.PI * 0.47;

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
    dot.style.transform = 'translate(-50%, -50%)';
  }

  // The optional shot data lets the computer preview the same cue settings as a player.
  function setAimAngle(rad, shot) {
    if (Number.isFinite(rad)) angleRad = wrap(rad);
    if (shot) {
      power01 = clamp(shot.power01, 0.05, 1);
      showPower();
      setSpin(shot.spinX, shot.spinY);
    }
  }

  function fire() {
    if (canAim() && charge === null) onShoot(angleRad, power01, spinX, spinY);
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
    if (isBreakShot) angleRad = 0;
    power01 = isBreakShot ? 0.8 : 0.55;
    showPower();
    setSpin(0, 0);
  }

  function triggerCueStrikeAnim(power, cb) {
    if (strike) return;
    cancelInput();
    power01 = clamp(power, 0.05, 1);
    showPower();
    strike = { elapsed: 0, cb };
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
          setAimAngle(angleRad + delta * (e.shiftKey ? 0.12 : 1));
        }
      }
    } else {
      const r = drag.el.getBoundingClientRect();
      const u = (x - r.left) / r.width, v = 1 - (y - r.top) / r.height;
      if (drag.el === bar) {
        power01 = clamp(r.height > r.width ? v : u, 0.05, 1);
        showPower();
      } else {
        setSpin((u - 0.5) / 0.43, (v - 0.5) / 0.43);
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
      setAimAngle(angleRad + turnKeys[e.code] * (e.shiftKey ? 0.001 : 0.008));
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

  // Fit the rails at their actual perspective depths, including on narrow screens.
  function desiredPose(cue, moving, inHand) {
    const top = cameraMode === 'top' || (cameraMode === 'aim' && inHand);
    const aim = cameraMode === 'aim' && !top;
    const landscapeAim = aim && camera.aspect > 1.2;
    const weight = aim && !cue.pocketed && !cue.dropping ? (moving ? 0.46 : 0.26) : 0;
    const x = cue.x * weight, z = cue.z * weight;
    const yaw = top ? -Math.PI / 2 : aim ? angleRad : -1.12;
    const aimElevation = (moving ? 0.91 : 0.69) + (landscapeAim ? 0.06 : 0);
    const elevation = top ? Math.PI / 2 - 0.0001 : aim ? aimElevation : 0.82;
    const dx = Math.cos(yaw), dz = Math.sin(yaw);
    const tan = Math.tan(camera.fov * Math.PI / 360);
    let distance = 0;
    for (const i of [-1, 1]) for (const j of [-1, 1]) {
      const u = i * (HALF_W + 0.09) - x, v = j * (HALF_H + 0.09) - z;
      const depth = u * dx + v * dz;
      const horizontal = Math.abs(v * dx - u * dz) / (camera.aspect * 0.86);
      const vertical = Math.abs(depth * Math.sin(elevation)) / 0.76;
      distance = Math.max(distance, Math.max(horizontal, vertical) / tan - depth * Math.cos(elevation));
    }
    // Shift toward the near rail after fitting so it clears the bottom HUD.
    if (landscapeAim) {
      return { x: x - dx * 0.08, z: z - dz * 0.08, yaw, elevation, distance: distance * 1.18 };
    }
    return { x, z, yaw, elevation, distance };
  }

  let pose, blend;
  let time = 0;
  function setCameraMode(mode) {
    if (!Object.values(CAMERA_MODES).includes(mode) || mode === cameraMode) return;
    cancelInput();
    if (orbit.enabled && pose) {
      const offset = camera.position.clone().sub(orbit.target);
      pose.yaw = Math.atan2(-offset.z, -offset.x);
      pose.distance = offset.length();
      pose.elevation = Math.asin(offset.y / pose.distance);
    }
    orbit.enabled = false;
    cameraMode = mode;
    blend?.tween.stop();
    if (!pose) return;
    const fraction = { t: 0 };
    const tween = new Tween(fraction).to({ t: 1 }, 650).easing(Easing.Cubic.InOut).start(time);
    blend = { from: { ...pose }, fraction, tween };
  }

  function updateCamera(dt, cue, moving, inHand) {
    time += dt * 1000;
    if (cameraMode === 'free' && !blend && pose) {
      orbit.enabled = !inHand && byId('help-modal').hidden;
      orbit.update(dt);
      return;
    }
    if (drag?.fromCue && !blend) return;
    const goal = desiredPose(cue, moving, inHand);
    if (!pose) pose = { ...goal };
    blend?.tween.update(time);
    const start = blend?.from ?? pose;
    const factor = blend?.fraction.t ?? (1 - Math.exp(-dt * (moving ? 5 : 11)));
    for (const key of ['x', 'z', 'elevation', 'distance']) {
      pose[key] = THREE.MathUtils.lerp(start[key], goal[key], factor);
    }
    pose.yaw = start.yaw + wrap(goal.yaw - start.yaw) * factor;
    if (blend?.fraction.t === 1) blend = null;
    const horizontal = pose.distance * Math.cos(pose.elevation);
    orbit.target.set(pose.x, BALL_RADIUS, pose.z);
    camera.position.set(
      pose.x - Math.cos(pose.yaw) * horizontal,
      BALL_RADIUS + Math.sin(pose.elevation) * pose.distance,
      pose.z - Math.sin(pose.yaw) * horizontal
    );
    camera.lookAt(orbit.target);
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
        if (turnKeys[key]) setAimAngle(angleRad + turnKeys[key] * dt * (fine ? 0.13 : 1.5));
      }
    }
    if (charge !== null) {
      charge += dt;
      power01 = Math.min(1, 0.05 + charge * 0.78);
      showPower();
    }
    let pullback = 0.008 + power01 * 0.115;
    if (strike) {
      strike.elapsed += dt;
      const progress = Math.min(1, strike.elapsed / 0.18);
      pullback *= 1 - progress ** 3;
      if (progress === 1) {
        const { cb } = strike;
        strike = null;
        cb();
      }
    }
    const cue = physics.getBall(0), moving = physics.isMoving();
    const visible = !moving && !state.gameOver && !state.ballInHand && !cue.pocketed;
    const guide = visible && !strike;
    sceneApi.updateCue({ visible, cueX: cue.x, cueZ: cue.z, angleRad, pullback, spinX, spinY });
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
    update, setCameraMode, getCameraMode: () => cameraMode, setAimAngle,
    getAimState: () => ({ angleRad, power01, spinX, spinY, striking: !!strike }),
    triggerCueStrikeAnim, syncForNewTurn, dispose
  };
}
