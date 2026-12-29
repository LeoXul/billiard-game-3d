import * as THREE from 'three';
import { BALL_COLORS, GAME_MODES, CAMERA_MODES, isStripe } from './config.js';
import { createBilliardScene } from './table.js';
import { createPhysicsWorld } from './physics.js';
import { createRulesEngine } from './rules.js';
import { createControls } from './controls.js';
import { createAudioEngine } from './audio.js';

const $ = id => document.getElementById(id);
const cameraNames = { aim: '瞄准视角', top: '俯视全局', free: '自由环绕' };
const computerTurn = s => s.mode === GAME_MODES.AI && s.currentPlayer === 2;
const playerName = (s, n) => n === 2 && s.mode === GAME_MODES.AI ? '电脑' : '玩家 ' + n;

function show(el, visible) {
  if (el.getAttribute('role') === 'dialog') el.hidden = !visible;
  el.classList.toggle('hidden', !visible);
  el.setAttribute('aria-hidden', String(!visible));
}

function ballDot(id) {
  const dot = document.createElement('span');
  const color = BALL_COLORS[id];
  dot.className = 'ball-dot ' + (isStripe(id) ? 'stripe' : id === 8 ? 'eight' : 'solid');
  dot.dataset.ballId = id;
  dot.textContent = id;
  dot.title = id + ' 号球';
  Object.assign(dot.style, {
    color: 'white', textShadow: '0 1px 2px #000',
    background: isStripe(id) ? 'linear-gradient(white 19%, ' + color + ' 20% 80%, white 81%)' : color
  });
  return dot;
}

window.__game = { ready: false };

async function init() {
  const canvas = $('webgl-canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.015, 80);
  camera.position.set(-2, 2, 0);

  function resize() {
    const width = canvas.clientWidth || innerWidth, height = canvas.clientHeight || innerHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }
  resize();
  window.addEventListener('resize', resize);
  const sceneApi = createBilliardScene(scene, renderer);
  // r188 warns and replaces soft PCF with PCF when rendering the first shadow.
  if (Number(THREE.REVISION) >= 188) renderer.shadowMap.type = THREE.PCFShadowMap;
  const physics = await createPhysicsWorld();
  const rules = createRulesEngine(GAME_MODES.AI);
  const audio = createAudioEngine();
  const help = $('help-modal'), gameover = $('gameover-modal'), toast = $('toast-banner');
  show(help, false);
  show(gameover, false);
  show(toast, false);
  const controls = createControls({ canvas, camera, physics, rules, sceneApi, audio, onShoot });
  const header = document.querySelector('.hud-top');
  const dock = document.querySelector('.control-dock');
  function frameTable() {
    const height = canvas.clientHeight;
    if (!height || !canvas.clientWidth) return;
    // Reserve the toast lane even when empty so announcements never move the camera.
    const top = Math.max(header.getBoundingClientRect().bottom, toast.offsetTop + 40);
    const bottom = height - dock.getBoundingClientRect().top;
    controls.setViewport(canvas.clientWidth, height, top + 10, bottom + 16);
  }
  const hudObserver = new ResizeObserver(frameTable);
  for (const element of [canvas, header, dock]) hudObserver.observe(element);

  let inFlight = false, ai = null, toastTimer, hudKey;
  function announce(message, foul = false) {
    clearTimeout(toastTimer);
    toast.textContent = message || '';
    toast.classList.toggle('foul', foul);
    show(toast, !!message);
    if (message) toastTimer = setTimeout(() => show(toast, false), 2600);
  }

  function updateHUD() {
    const s = rules.getState();
    const key = [s.mode, s.shotCount, s.currentPlayer, s.ballInHand, s.gameOver, inFlight].join('/');
    if (key === hudKey) return;
    hudKey = key;
    const practice = s.mode === GAME_MODES.PRACTICE;
    $('mode-select').value = s.mode;
    $('p2-card').hidden = practice;
    for (const n of [1, 2]) {
      const prefix = 'p' + n + '-';
      const group = s.groups[n];
      const solids = group ? group === 'solid' : n === 1;
      let ids = solids ? s.remainingSolids : s.remainingStripes;
      let title = group ? (solids ? '全色球' : '花色球') : '未分组';
      if (practice && n === 1) {
        ids = [...s.remainingSolids, ...s.remainingStripes];
        title = '自由练习';
      }
      if (!ids.length && !s.eightPocketed && (group || practice)) {
        ids = [8];
        title = '黑 8';
      }
      $(prefix + 'name').textContent = playerName(s, n);
      $(prefix + 'group').textContent = title;
      $(prefix + 'card').classList.toggle('active', n === s.currentPlayer && !s.gameOver);
      $(prefix + 'balls').replaceChildren(...ids.map(ballDot));
    }
    const actor = playerName(s, s.currentPlayer);
    let banner = s.turnMessage || actor + ' 击球';
    if (s.gameOver) banner = '本局结束';
    else if (inFlight) banner = actor + ' · 击球中';
    else if (computerTurn(s)) banner = '电脑正在瞄准…';
    else if (s.ballInHand) banner = actor + (s.kitchenOnly ? ' · 在开球线后放置母球' : ' · 放置母球');
    else if (s.isBreakShot) banner = actor + ' · 开球';
    $('turn-banner').textContent = banner;
    if (s.gameOver) {
      $('gameover-title').textContent = practice || !s.winner ? '本局结束' : playerName(s, s.winner) + ' 获胜';
      $('gameover-desc').textContent = s.winReason || s.turnMessage || '';
      show(help, false);
    }
    show(gameover, s.gameOver);
  }

  function impact({ type, intensity }) {
    if (type === 'ball') audio.playBallClack(intensity);
    if (type === 'cushion') audio.playCushionThud(intensity);
    if (type === 'pocket') audio.playPocketDrop(intensity);
  }

  function hit(angleRad, power01, spinX, spinY) {
    const result = physics.shootCueBall(angleRad, power01, spinX, spinY);
    inFlight = true;
    ai = null;
    audio.playCueStrike(power01);
    return result;
  }

  function onShoot(angleRad, power01, spinX, spinY) {
    if (inFlight || physics.isMoving() || rules.getState().gameOver) return;
    controls.triggerCueStrikeAnim(power01, () => hit(angleRad, power01, spinX, spinY));
  }

  function updateAI(dt, state) {
    if (!ai) {
      ai = { plan: rules.computeAIShot(physics), start: controls.getAimState(), elapsed: 0 };
    }
    ai.elapsed += dt;
    if (ai.elapsed < 0.35) return;
    const { plan, start } = ai;
    if (state.ballInHand) {
      const p = plan.placeCue;
      if (!p || !physics.canPlaceCueBall(p.x, p.z, state.kitchenOnly) || !physics.placeCueBall(p.x, p.z)) {
        ai = null;
        return;
      }
      rules.consumeBallInHand();
    }
    const progress = Math.min(1, (ai.elapsed - 0.35) / 0.85);
    const k = progress * progress * (3 - 2 * progress);
    const delta = plan.angleRad - start.angleRad;
    controls.setAimAngle(start.angleRad + k * Math.atan2(Math.sin(delta), Math.cos(delta)), {
      power01: THREE.MathUtils.lerp(start.power01, plan.power01, k),
      spinX: plan.spinX * k, spinY: plan.spinY * k
    });
    if (ai.elapsed >= 1.48) {
      ai = null;
      onShoot(plan.angleRad, plan.power01, plan.spinX, plan.spinY);
    }
  }

  function advance(dt) {
    if (inFlight) {
      physics.step(dt, impact);
      if (!physics.isMoving()) {
        inFlight = false;
        const outcome = rules.evaluateShot(physics.getShotTelemetry(), physics.getBallStates());
        controls.syncForNewTurn();
        announce(outcome.message || outcome.state.foulReason, outcome.isFoul);
      }
    } else {
      const state = rules.getState();
      if (!state.gameOver && computerTurn(state) && !controls.getAimState().striking) updateAI(dt, state);
    }
    controls.update(dt);
    updateHUD();
  }

  function draw() {
    sceneApi.updateBalls(physics.getBallStates());
    renderer.render(scene, camera);
  }

  function reset(mode = rules.getState().mode) {
    if (!Object.values(GAME_MODES).includes(mode)) return false;
    ai = null;
    inFlight = false;
    hudKey = null;
    physics.resetRack();
    rules.reset(mode);
    controls.syncForNewTurn();
    announce('');
    show(help, false);
    updateHUD();
    frameTable();
    advance(0);
    draw();
    return true;
  }

  function setCamera(mode) {
    if (!Object.values(CAMERA_MODES).includes(mode)) return false;
    controls.setCameraMode(mode);
    $('btn-camera').textContent = cameraNames[mode];
    return true;
  }

  function updateAudioButton() {
    const button = $('btn-audio');
    button.textContent = audio.isMuted() ? '音效关' : '音效开';
    button.setAttribute('aria-pressed', String(!audio.isMuted()));
  }
  $('btn-audio').onclick = () => {
    audio.setMuted(!audio.isMuted());
    if (!audio.isMuted()) audio.unlock();
    updateAudioButton();
  };
  $('btn-camera').onclick = () => {
    const modes = Object.values(CAMERA_MODES);
    setCamera(modes[(modes.indexOf(controls.getCameraMode()) + 1) % modes.length]);
  };
  $('mode-select').onchange = e => { reset(e.target.value); e.target.blur(); };
  $('btn-restart').onclick = $('btn-play-again').onclick = () => reset();
  $('btn-help').onclick = () => show(help, true);
  $('btn-help-close').onclick = () => show(help, false);
  help.onclick = e => { if (e.target === help) show(help, false); };
  window.addEventListener('keydown', e => { if (e.key === 'Escape') show(help, false); });

  function getState() {
    const state = rules.getState();
    return structuredClone({
      ...state, rules: state, balls: physics.getBallStates(), telemetry: physics.getShotTelemetry(),
      moving: physics.isMoving(), inFlight, aim: controls.getAimState(),
      cameraMode: controls.getCameraMode(), muted: audio.isMuted()
    });
  }

  function shoot(angleRad, power01, spinX = 0, spinY = 0) {
    const state = rules.getState();
    if (inFlight || physics.isMoving() || controls.getAimState().striking || state.gameOver ||
        state.ballInHand || computerTurn(state) || ![angleRad, power01, spinX, spinY].every(Number.isFinite)) return false;
    controls.setAimAngle(angleRad, { power01, spinX, spinY });
    const aim = controls.getAimState();
    // The debug API returns speed synchronously and skips only the wind-up.
    const result = controls.triggerCueStrikeAnim(aim.power01,
      () => hit(aim.angleRad, aim.power01, aim.spinX, aim.spinY), true);
    controls.update(0);
    updateHUD();
    return result;
  }

  function stepPhysics(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) throw new RangeError('Invalid time interval');
    // Same turn pipeline as live play, always below the ten-substep physics limit.
    while (seconds > 1e-9) {
      const dt = Math.min(seconds, 1 / 60);
      advance(dt);
      seconds -= dt;
    }
    draw();
    return getState();
  }

  updateAudioButton();
  setCamera(CAMERA_MODES.AIM);
  reset(GAME_MODES.AI);
  Object.assign(window.__game, { ready: true, getState, shoot, stepPhysics, setMode: reset, setCamera, reset: () => reset() });
  show($('loading-overlay'), false);
  let previous = performance.now();
  function frame(now) {
    const dt = Math.max(0, Math.min((now - previous) / 1000, 10 / 240));
    previous = now;
    advance(dt);
    draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

init().catch(error => {
  $('loading-overlay').textContent = '初始化失败 · ' + error.message;
  console.error(error);
});
