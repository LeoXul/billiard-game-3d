import * as THREE from 'three';
import {
  BALL_COLORS, GAME_MODES, CAMERA_MODES, GAME_VARIANTS, AI_DIFFICULTY_PROFILES,
  CUES, getCueById, isStripe, SNOOKER_BALL_INFO, getVariantSpec,
  CHALLENGE_PRESETS, encodeChallenge, decodeChallenge
} from './config.js';
import { createBilliardScene } from './table.js';
import { createPhysicsWorld } from './physics.js';
import { createRulesEngine, computeAIShot } from './rules.js';
import { createControls } from './controls.js';
import { createAudioEngine } from './audio.js';

const $ = id => document.getElementById(id);
const cameraNames = { fpv: '第一人称', aim: '瞄准视角', top: '俯视全局', free: '自由环绕' };
const computerTurn = s => s.mode === GAME_MODES.AI && s.currentPlayer === 2;
const playerName = (s, n) => n === 2 && s.mode === GAME_MODES.AI ? '电脑' : '玩家 ' + n;

function show(el, visible) {
  el.hidden = !visible;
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
  dot.style.setProperty('--ball', color);
  return dot;
}

const sampleRate = 60;
const { lerp, smoothstep, clamp } = THREE.MathUtils;

function classifyHighlight(telemetry, rulesBefore, rulesAfter, pocketEvents) {
  const pots = pocketEvents.filter(e => e.ballId !== 0);
  if (!pots.length) return null;
  const highlight = (label, event) => ({ label, event });
  const last = pots.at(-1);
  if (rulesBefore.variant === GAME_VARIANTS.EIGHT_BALL) {
    const eight = pots.find(e => e.ballId === 8);
    if (eight) return highlight(rulesAfter.winner === rulesBefore.currentPlayer ? '黑八绝杀' : '黑八进袋', eight);
  } else {
    if (rulesAfter.gameOver && !rulesAfter.foulMessage) return highlight('黑球制胜', last);
    const color = pots.find(e => [19, 20, 21].includes(e.ballId));
    if (color) return highlight('高分彩球', color);
  }
  if (pots.length >= 2) return highlight(pots.length === 2 ? '一杆双响' : '连进多球', last);
  const info = telemetry.pocketedDetails.find(p => p.ballId === last.ballId);
  if (info?.bankHit || info?.comboHit) return highlight('翻袋/传球神技', last);
  if (info?.cutAngleDeg >= 48) return highlight('薄切神球', last);
  if (info?.travelDist >= 1.15 || telemetry.firstContactDistance >= 1.15) return highlight('远台长进', last);
  return null;
}

// Only the current shot is retained. Replay interpolates into a separate pool,
// leaving the live physics world (including any respotted colors) untouched.
function snapshot(t, states) {
  const balls = states.map(({ id, x, y, z, qx, qy, qz, qw, pocketed }) =>
    ({ id, x, y, z, qx, qy, qz, qw, pocketed }));
  return { t, balls };
}

function interpolate(frames, t, output) {
  const i = Math.min(Math.floor(t * sampleRate), frames.length - 2);
  const a = frames[i], b = frames[i + 1];
  const k = clamp((t - a.t) / (b.t - a.t), 0, 1);
  const q = new THREE.Quaternion(), end = new THREE.Quaternion();
  for (let j = 0; j < output.length; j++) {
    const from = a.balls[j], to = b.balls[j], ball = output[j];
    ball.x = lerp(from.x, to.x, k);
    ball.y = lerp(from.y, to.y, k);
    ball.z = lerp(from.z, to.z, k);
    ball.pocketed = k < 1 ? from.pocketed : to.pocketed;
    q.set(from.qx, from.qy, from.qz, from.qw);
    q.slerp(end.set(to.qx, to.qy, to.qz, to.qw), k);
    ball.qx = q.x; ball.qy = q.y; ball.qz = q.z; ball.qw = q.w;
  }
}

function frameReplay(camera, replay, dt) {
  const { event, balls, t, direction, tracking, spec } = replay;
  if (!replay.closeUp) {
    // Orient the long rail along the longest screen dimension.
    const portrait = camera.aspect < 1;
    const w = spec.halfW + 0.17, h = spec.halfH + 0.17;
    const dist = Math.max((portrait ? h : w) / camera.aspect, (portrait ? w : h) / 0.71);
    camera.position.set(portrait ? -0.001 : 0, dist / Math.tan(camera.fov * Math.PI / 360), portrait ? 0 : 0.001);
    camera.lookAt(0, 0, 0);
    return;
  }
  const pocket = spec.pockets[event.pocketId];
  const ball = balls.find(b => b.id === event.ballId);
  const drop = smoothstep(t - event.t, -0.075, 0.16);
  const x = lerp(ball.x, pocket.x, drop), z = lerp(ball.z, pocket.z, drop);
  const push = smoothstep(t - event.t, -1.6, 0.14);
  const finish = smoothstep(t - event.t, 0, 0.7);
  const back = lerp(0.51, 0.275, push) - 0.04 * finish;
  const side = lerp(0.16, 0.075, push) - 0.05 * finish;
  const { x: dx, y: dz } = direction;
  // Ease the camera through banks without delaying the point of interest.
  if (!tracking) replay.tracking = new THREE.Vector2(x, z);
  else {
    tracking.x = THREE.MathUtils.damp(tracking.x, x, 18, dt);
    tracking.y = THREE.MathUtils.damp(tracking.y, z, 18, dt);
  }
  camera.position.set(replay.tracking.x - back * dx - side * dz, lerp(0.21, 0.128, push),
    replay.tracking.y - back * dz + side * dx);
  const lead = (1 - drop) * 0.05;
  camera.lookAt(x + dx * lead, lerp(0.028, 0, drop), z + dz * lead);
}

window.__game = { ready: false };

async function init() {
  const canvas = $('webgl-canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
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
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const physics = await createPhysicsWorld();
  const rules = createRulesEngine(GAME_MODES.AI);
  const audio = createAudioEngine();
  const help = $('help-modal'), gameover = $('gameover-modal'), toast = $('toast-banner');
  show(help, false);
  show(gameover, false);
  show(toast, false);
  const controls = createControls({ canvas, camera, physics, rules, sceneApi, audio, onShoot,
    onChalkComplete: () => setChalkLevel(1) });
  const cuePanel = $('cue-panel'), replayOverlay = $('replay-overlay');
  const challengePanel = $('challenge-modal'), distractions = $('distractions-enabled');
  const getTableSpec = () => physics.getTableSpec?.() ?? getVariantSpec(physics.getVariant());
  const coatings = { 1: 1, 2: 1 };
  let challenge = null, spotlight = false, hype = 0, streak = 0;
  let jawRattle = false, miscue = false, lastEventMessage = '';
  let inFlight = false, ai = null, toastTimer, hudKey, replay = null;
  let lastShotFrames = [], pocketEvents = [], shotTime = 0, rulesBefore, highlight;
  let breakAttack = null;
  const header = document.querySelector('.hud-top');
  const dock = document.querySelector('.play-panel');
  function frameTable() {
    const height = canvas.clientHeight;
    if (!height || !canvas.clientWidth || replay) return;
    // Reserve the toast lane even when empty so announcements never move the camera.
    const top = header.getBoundingClientRect().bottom + 32;
    const bottom = height - dock.getBoundingClientRect().top;
    controls.setViewport(canvas.clientWidth, height, top + 6, bottom + 18);
  }
  const hudObserver = new ResizeObserver(frameTable);
  for (const element of [canvas, header, dock]) hudObserver.observe(element);

  function announce(message, foul = false) {
    clearTimeout(toastTimer);
    toast.textContent = message || '';
    toast.classList.toggle('foul', foul);
    show(toast, !!message);
    if (message) toastTimer = setTimeout(() => show(toast, false), 2600);
  }

  function getChalkLevel() {
    return coatings[rules.getState().currentPlayer];
  }

  function setChalkLevel(value) {
    if (!Number.isFinite(value)) return false;
    coatings[rules.getState().currentPlayer] = clamp(value, 0, 1);
    updateChalk();
    return true;
  }

  function updateChalk() {
    const level = getChalkLevel();
    $('chalk-gauge').value = 100 * level;
    $('chalk-label').textContent = controls.getAimState().chalking ? '上粉中' : Math.round(100 * level) + '%';
    $('btn-chalk').classList.toggle('low', level < 0.25);
  }

  function updateBio() {
    const { bpm, breathPhase, holdingBreath, hypoxia01 } = controls.getBioState();
    const label = hypoxia01 > 0 ? '缺氧抖动' : holdingBreath ? '屏息' :
      { inhale: '吸气', exhale: '呼气', pause: '静息' }[breathPhase];
    if ($('bpm-value').textContent !== String(bpm)) $('bpm-value').textContent = bpm;
    if ($('breath-label').textContent !== label) $('breath-label').textContent = label;
    $('btn-focus').classList.toggle('hypoxia', hypoxia01 > 0);
  }

  function updateSpotlight() {
    const balls = physics.getBallStates();
    const clutch = rules.isClutchMoment?.(balls);
    spotlight = Boolean(clutch?.active ?? clutch);
    audio.setBgmDucked(spotlight || !!replay);
    const id = clutch?.reason === 'pink' ? 20 : clutch?.reason === 'black' ? 21 : 8;
    const target = spotlight && balls.find(b => b.id === id && !b.pocketed);
    sceneApi.setSpotlightMode?.(spotlight, target ? new THREE.Vector3(target.x, target.y, target.z) : null);
    $('clutch-badge').hidden = !spotlight;
  }

  function setHype(level, count) {
    hype = clamp(level, 0, 1);
    streak = count;
    sceneApi.barScene?.setHypeLevel?.(hype);
    $('hype-gauge').value = hype;
    $('streak-label').textContent = streak >= 4 ? 'ON FIRE' : '×' + streak;
    $('hype-meter').classList.toggle('hot', streak >= 4);
  }

  function bubble(message, pos) {
    if (!message) return;
    const layer = $('lounge-bubbles'), el = document.createElement('span');
    if (layer.childElementCount >= 6) layer.firstElementChild.remove();
    const p = pos && new THREE.Vector3(pos.x, pos.y ?? 0.8, pos.z).project(camera);
    const visible = p && Math.abs(p.z) <= 1 && Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1;
    const x = visible ? (1 + p.x) * 50 : 36 + (layer.childElementCount % 3) * 14;
    const y = visible ? (1 - p.y) * 50 : 65;
    el.style.left = clamp(x, 20, 80) + '%';
    el.style.top = clamp(y, 32, 70) + '%';
    el.textContent = message;
    layer.append(el);
    setTimeout(() => el.remove(), 2200);
  }

  function triggerEmote(id) {
    const button = [...$('emote-bar').children].find(el => el.dataset.emote === id);
    if (!button) return false;
    const reaction = sceneApi.barEvents?.triggerEmote?.(id);
    bubble(reaction?.text ? [reaction.icon, reaction.text].join(' ') : button.textContent, reaction?.worldPos);
    audio.playEmotePop();
    return reaction ?? true;
  }

  function triggerDance() {
    if (!distractions.checked) return false;
    return handleBarEvent(sceneApi.barEvents?.triggerDanceEasterEgg?.());
  }

  function triggerDistraction() {
    if (!distractions.checked) return false;
    const angle = controls.getAimState().effectiveAngle;
    return handleBarEvent(sceneApi.barEvents?.triggerOpponentDistraction?.(physics.getBall(0), angle));
  }

  function handleBarEvent(event) {
    const message = event?.message || '';
    if (message && message !== lastEventMessage) bubble(message, event.worldPos);
    lastEventMessage = message;
    controls.setExternalStress({ bpmBoost: (event?.bpmBoost || 0) + (spotlight ? 18 : 0),
      swayBoost: event?.swayBoost || 0 });
    return event ?? false;
  }

  function reactToShot(telemetry, outcome) {
    const pots = telemetry.pocketedIds.filter(id => id !== 0);
    const scored = rulesBefore.variant === GAME_VARIANTS.SNOOKER || !rulesBefore.groups[rulesBefore.currentPlayer] ||
      pots.some(id => rulesBefore.legalTargets.includes(id));
    const legalPot = pots.length > 0 && scored && !outcome.isFoul && !miscue;
    const isClutchPot = spotlight && legalPot && pots.some(id => [8, 20, 21].includes(id));
    const isGreatShot = legalPot && !!highlight;
    const pot = pocketEvents.findLast(e => e.ballId !== 0);
    const potPos = pot && new THREE.Vector3(pot.x, 0, pot.z);
    sceneApi.barEvents?.onShotResult?.({ pottedCount: pots.length, isGreatShot, isClutchPot,
      isFoul: outcome.isFoul, isMiscue: miscue, isJawRattle: jawRattle, potPos });
    if (legalPot) {
      setHype(hype + 0.24 + (isGreatShot ? 0.15 : 0) + (isClutchPot ? 0.35 : 0), streak + 1);
      audio.playCrowdCheer(0.3 + hype * 0.7);
      if (streak === 3 || isClutchPot) triggerDance();
    } else {
      setHype(hype * 0.45, 0);
      if (outcome.isFoul || miscue || jawRattle) audio.playCrowdGroan();
    }
  }

  function updateHUD() {
    const s = rules.getState();
    const { striking, chalking } = controls.getAimState();
    const key = [s.mode, s.variant, s.difficulty, s.shotCount, s.currentPlayer, s.ballInHand,
      s.gameOver, inFlight, !!replay, striking, chalking].join('/');
    if (key === hudKey) return;
    hudKey = key;
    const practice = s.mode === GAME_MODES.PRACTICE;
    const snooker = s.variant === GAME_VARIANTS.SNOOKER;
    updateChalk();
    if (!inFlight) updateSpotlight();
    // Rules reconstruct partial racks on their first evaluation. Show the
    // actual starting layout while the player lines up that first shot.
    if (challenge && !s.shotCount) {
      const live = challenge.balls.filter(b => !b.pocketed && b.id).map(b => b.id).sort((a, b) => a - b);
      s.remainingSolids = live.filter(id => id < 8);
      s.remainingStripes = live.filter(id => id > 8);
      if (snooker) s.snookerTargetIds = live;
    }
    $('mode-select').value = s.mode;
    $('variant-select').value = s.variant;
    $('difficulty-select').value = s.difficulty;
    $('difficulty-select').disabled = s.mode !== GAME_MODES.AI;
    $('p2-card').hidden = practice;
    $('btn-replay').disabled = inFlight || lastShotFrames.length < 2 || striking || chalking;
    $('btn-cue').disabled = $('btn-challenge').disabled = inFlight || striking || chalking;
    $('shot-number').textContent = '第 ' + (s.shotCount + (s.gameOver ? 0 : 1)) + ' 杆';
    for (const n of [1, 2]) {
      const prefix = 'p' + n + '-';
      $(prefix + 'name').textContent = playerName(s, n);
      $(prefix + 'card').classList.toggle('active', n === s.currentPlayer && !s.gameOver);
      $(prefix + 'balls').hidden = snooker;
      $(prefix + 'break').hidden = !snooker;
      if (snooker) {
        $(prefix + 'group').textContent = s.scores[n] + ' 分';
        $(prefix + 'break').textContent = '单杆 ' + (n === s.currentPlayer ? s.currentBreak : 0) +
          ' · 最高 ' + s.highBreak[n];
        continue;
      }
      const group = s.groups[n];
      const solids = group ? group === 'solid' : n === 1;
      let ids = solids ? s.remainingSolids : s.remainingStripes;
      let title = group ? (solids ? '全色球' : '花色球') : '未分组';
      if (practice && n === 1 && !spotlight) {
        ids = [...s.remainingSolids, ...s.remainingStripes];
        title = '自由练习';
      }
      if ((!ids.length || (spotlight && n === s.currentPlayer)) && !s.eightPocketed && (group || practice)) {
        ids = [8];
        title = '黑 8';
      }
      $(prefix + 'group').textContent = title;
      $(prefix + 'balls').replaceChildren(...ids.map(ballDot));
    }
    const target = $('target-badge');
    target.hidden = !snooker || s.gameOver;
    $('shot-number').hidden = !target.hidden;
    if (!target.hidden) {
      const ball = SNOOKER_BALL_INFO[s.snookerTargetIds[0]];
      const choice = s.snookerTarget === 'color';
      target.textContent = '目标 ' + (choice ? '彩球' : ball?.name ?? '红球');
      target.style.setProperty('--target', choice ? 'linear-gradient(120deg,#faa618,#df5988,#426ae9)' : ball?.color ?? '#da2328');
    }
    const actor = playerName(s, s.currentPlayer);
    let banner = actor + ' 击球';
    if (s.gameOver) banner = '本局结束';
    else if (inFlight) banner = actor + ' · 击球中';
    else if (computerTurn(s)) banner = '电脑瞄准中';
    else if (s.ballInHand) banner = s.dZoneOnly ? 'D 区摆球' : s.kitchenOnly ? '开球线后摆球' : '自由摆球';
    else if (challenge && !s.shotCount) banner = '残局挑战';
    else if (s.isBreakShot) banner = actor + ' 开球';
    $('turn-banner').textContent = banner;
    if (s.gameOver) {
      $('gameover-title').textContent = practice || !s.winner ? '本局结束' : playerName(s, s.winner) + ' 获胜';
      $('gameover-desc').textContent = s.winReason || s.turnMessage || '';
      show(help, false);
    }
    show(gameover, s.gameOver && !replay);
  }

  function panAt(x) {
    return clamp((x ?? 0) / getTableSpec().halfW, -1, 1);
  }

  function impact({ type, intensity, speed, jaw, ballA, ballB, pocketId, x, z }) {
    intensity ??= 1 - Math.exp(-(speed ?? 0) / 2);
    const panX = panAt(x);
    if (type === 'ball') {
      // A second distinct contact in the rack confirms a break, even across frames.
      let rackHit = false;
      if (breakAttack) {
        if (breakAttack.t === undefined) {
          breakAttack = { t: shotTime, ballA, ballB, intensity };
        } else if (shotTime - breakAttack.t > 0.08) {
          breakAttack = null;
        } else if (ballA !== breakAttack.ballA || ballB !== breakAttack.ballB) {
          rackHit = breakAttack.intensity >= 0.65;
          if (rackHit) intensity = Math.max(breakAttack.intensity, intensity);
          breakAttack = null;
        }
      }
      audio.playBallClack(intensity, panX, rackHit);
    }
    if (type === 'cushion') {
      if (jaw) {
        jawRattle = true;
        audio.playJawRattle(intensity, panX);
      } else audio.playCushionThud(intensity, panX);
    }
    if (type === 'pocket') {
      audio.playPocketDrop(intensity, panX);
      pocketEvents.push({ t: shotTime, ballId: ballA, pocketId, x, z });
    }
  }

  function hit(angleRad, power01, spinX, spinY, elevationDeg) {
    const cue = getCueById(controls.getCueId());
    const state = rules.getState();
    const computer = computerTurn(state);
    const chalkLevel = computer ? 1 : getChalkLevel();
    const result = physics.shootCueBall(angleRad, power01, spinX, spinY,
      { maxSpeed: cue.maxSpeed, spinScale: cue.spinControl, chalkLevel, squirt: cue.squirt, cueId: cue.id, elevationDeg });
    if (!result.speed) return result;
    rulesBefore = state;
    lastShotFrames = [snapshot(0, physics.getBallStates())];
    pocketEvents = [];
    shotTime = 0;
    highlight = null;
    inFlight = true;
    ai = null;
    jawRattle = false;
    miscue = !!result.miscue;
    breakAttack = state.isBreakShot && !challenge && !miscue && power01 >= 0.78 ? {} : null;
    if (!computer) {
      const wear = (0.075 + power01 * 0.12 + Math.hypot(spinX, spinY) * 0.15) / (cue.chalkRetention ?? 1);
      setChalkLevel(chalkLevel - wear);
      try { navigator.vibrate?.(Math.round(8 + power01 * 24)); } catch { /* Embedded browser policy. */ }
    }
    if (miscue) {
      audio.playMiscue();
      announce('呲杆！请按 C 打巧粉', true);
    } else audio.playCueStrike(power01, panAt(physics.getBall(0).x));
    return result;
  }

  function onShoot(angleRad, power01, spinX, spinY, elevationDeg = 0) {
    if (replay || inFlight || physics.isMoving() || rules.getState().gameOver) return;
    controls.triggerCueStrikeAnim(power01, () => hit(angleRad, power01, spinX, spinY, elevationDeg));
  }

  function updateAI(dt, state) {
    if (!ai) {
      const plan = computeAIShot(physics.getBallStates(), state, physics, state.difficulty);
      ai = { plan, start: controls.getAimState(), elapsed: 0 };
    }
    ai.elapsed += dt;
    const delay = AI_DIFFICULTY_PROFILES[state.difficulty].thinkDelayMs / 1000;
    if (ai.elapsed < delay) return;
    const { plan, start } = ai;
    if (state.ballInHand) {
      const p = plan.placePos;
      if (!p || !physics.placeCueBall(p.x, p.z, state.kitchenOnly, state.dZoneOnly)) {
        ai = null;
        return;
      }
      rules.consumeBallInHand();
    }
    const k = smoothstep(ai.elapsed - delay, 0, 0.68);
    const delta = plan.angleRad - start.angleRad;
    controls.setAimAngle(start.angleRad + k * Math.atan2(Math.sin(delta), Math.cos(delta)), {
      power01: lerp(start.power01, plan.power01, k), spinX: plan.spinX * k, spinY: plan.spinY * k
    });
    if (ai.elapsed >= delay + 0.88) {
      ai = null;
      onShoot(plan.angleRad, plan.power01, plan.spinX, plan.spinY);
    }
  }

  function startReplay(info, automatic = false) {
    const { striking, chalking } = controls.getAimState();
    if (replay || inFlight || lastShotFrames.length < 2 || striking || chalking) return false;
    const spec = getTableSpec();
    const event = info?.event ?? pocketEvents.find(e => e.ballId !== 0) ?? pocketEvents[0];
    const closeStart = event ? Math.max(0, event.t - 1.8) : Infinity;
    const closeEnd = event ? event.t + 0.7 : Infinity;
    const start = automatic ? closeStart : 0;
    const end = automatic ? closeEnd : Math.max(shotTime, event ? closeEnd : 0);
    const direction = new THREE.Vector2();
    if (event) {
      const earlier = lastShotFrames[Math.max(0, Math.floor((event.t - 0.14) * sampleRate))];
      const before = earlier.balls.find(b => b.id === event.ballId);
      const pocket = spec.pockets[event.pocketId];
      direction.set(pocket.x - before.x, pocket.z - before.z).normalize();
    }
    replay = { start, end, t: start, event, direction, spec, closeStart, closeEnd, closeUp: start >= closeStart,
      balls: lastShotFrames[0].balls.map(b => ({ ...b })) };
    controls.setReplayActive(true);
    camera.clearViewOffset();
    $('replay-tag').textContent = info?.label ?? (event ? '进袋回放' : '上一杆');
    document.body.classList.add('replaying');
    document.querySelector('.hud-root').inert = true;
    show(replayOverlay, true);
    show(help, false);
    show(cuePanel, false);
    show(challengePanel, false);
    announce('');
    updateHUD();
    updateReplay(0);
    return true;
  }

  function stopReplay() {
    if (!replay) return false;
    replay = null;
    document.body.classList.remove('replaying');
    document.querySelector('.hud-root').inert = false;
    show(replayOverlay, false);
    controls.setReplayActive(false);
    updateHUD();
    frameTable();
    controls.update(0);
    sceneApi.updateBalls(physics.getBallStates());
    const s = rules.getState();
    if (!s.gameOver) announce(s.foulMessage || s.turnMessage, !!s.foulMessage);
    return true;
  }

  function updateReplay(dt) {
    const r = replay;
    const t0 = r.t;
    r.t += dt * (r.closeUp ? 0.35 : 1);
    if (r.t >= r.end) return stopReplay();
    r.closeUp = r.t >= r.closeStart && r.t < r.closeEnd;
    if (r.event && t0 < r.event.t && r.t >= r.event.t) audio.playPocketDrop(0.65, panAt(r.event.x));
    interpolate(lastShotFrames, r.t, r.balls);
    frameReplay(camera, r, dt);
    $('replay-speed').textContent = r.closeUp ? '0.35×' : '1.0×';
    $('replay-progress').style.transform = 'scaleX(' + (r.t - r.start) / (r.end - r.start) + ')';
  }

  function finishShot() {
    inFlight = false;
    const telemetry = physics.getShotTelemetry();
    const outcome = rules.evaluateShot(telemetry, physics.getBallStates());
    const rulesState = rules.getState();
    if (rulesState.variant === GAME_VARIANTS.SNOOKER && rulesState.respotIds?.length) {
      for (const id of rulesState.respotIds) physics.respotBall(id);
    }
    controls.syncForNewTurn();
    highlight = classifyHighlight(telemetry, rulesBefore, rulesState, pocketEvents);
    reactToShot(telemetry, outcome);
    if (highlight) startReplay(highlight, true);
    else if (!miscue) announce(outcome.message || rulesState.foulMessage, outcome.isFoul);
  }

  function advance(dt) {
    if (replay) {
      controls.update(dt);
      return updateReplay(dt);
    }
    dt = controls.consumeHitStop(dt);
    if (inFlight) {
      // Split at sample boundaries even on slower displays. Never advance the
      // simulation twice or retain a second full physics world for playback.
      let dtRemaining = dt;
      while (dtRemaining > 1e-9 && inFlight) {
        const next = lastShotFrames.length / sampleRate;
        const step = Math.min(next - shotTime, dtRemaining);
        shotTime += step;
        physics.step(step, impact);
        dtRemaining -= step;
        const stopped = !physics.isMoving();
        if (stopped || shotTime >= next - 1e-9) lastShotFrames.push(snapshot(shotTime, physics.getBallStates()));
        if (stopped) finishShot();
      }
    } else {
      const state = rules.getState();
      if (!state.gameOver && computerTurn(state) && !controls.getAimState().striking &&
          help.hidden && cuePanel.hidden && challengePanel.hidden) updateAI(dt, state);
    }
    controls.update(dt);
    updateBio();
    updateHUD();
  }

  function draw(dt = 0) {
    sceneApi.updateBalls(replay?.balls ?? physics.getBallStates());
    const { halfW, halfH } = getTableSpec(), state = rules.getState();
    const { speedSum = 0, napDir = 0 } = inFlight ? physics.getRollingSpeedSum?.() ?? {} : {};
    audio.updateRollingSound(speedSum, napDir);
    sceneApi.updateEnvironment(dt, camera.position, {
      tableHalfW: halfW, tableHalfH: halfH, cueBallPos: physics.getBall(0),
      aimAngle: controls.getAimState().effectiveAngle, isPlayerTurn: !replay && !state.gameOver && !computerTurn(state),
      isClutch: spotlight, hypeLevel: hype, distractionsEnabled: distractions.checked, isMoving: inFlight || !!replay
    });
    handleBarEvent(distractions.checked && sceneApi.barEvents?.getActiveEvent?.());
    renderer.render(scene, camera);
  }

  function playable(layout) {
    return Array.isArray(layout?.balls) && layout.balls.some(b => b.id === 0 && !b.pocketed) &&
      layout.balls.some(b => b.id !== 0 && !b.pocketed);
  }

  function reset(mode = rules.getState().mode, variant = rules.getState().variant, layout = null) {
    if (!Object.values(GAME_MODES).includes(mode) || !Object.values(GAME_VARIANTS).includes(variant)) return false;
    const changed = variant !== physics.getVariant();
    if (layout && (!playable(layout) || !physics.loadCustomState)) return false;
    stopReplay();
    if (layout && physics.loadCustomState(variant, layout.balls) === false) return false;
    challenge = layout;
    coatings[1] = coatings[2] = 1;
    setHype(0, 0);
    $('lounge-bubbles').replaceChildren();
    ai = null;
    inFlight = false;
    lastShotFrames = [];
    pocketEvents = [];
    highlight = null;
    hudKey = null;
    if (!layout) physics.resetRack(variant);
    if (changed) sceneApi.setVariant?.(variant);
    rules.reset(mode, variant, rules.getState().difficulty);
    controls.syncForNewTurn();
    if (layout) controls.setAimAngle(0);
    announce(layout?.title || layout?.name || '');
    show(help, false);
    show(cuePanel, false);
    show(challengePanel, false);
    updateHUD();
    frameTable();
    advance(0);
    draw();
    return true;
  }

  function loadChallengePreset(id) {
    const preset = CHALLENGE_PRESETS.find(p => p.id === id);
    return !!preset && reset(GAME_MODES.PRACTICE, preset.variant, preset);
  }

  function getChallengeUrl() {
    if (inFlight || replay || controls.getAimState().striking) return null;
    const layout = physics.exportState?.();
    if (!playable(layout)) return null;
    try {
      const url = new URL(location.href);
      url.searchParams.set('challenge', encodeChallenge({ v: 1, ...layout, seed: challenge?.seed ?? null,
        title: challenge?.title ?? challenge?.name }));
      return url.href;
    } catch {
      return null;
    }
  }

  for (const preset of CHALLENGE_PRESETS) {
    const item = document.createElement('button');
    item.dataset.id = preset.id;
    const title = document.createElement('strong'), description = document.createElement('span');
    title.textContent = preset.name;
    description.textContent = preset.description;
    item.append(title, description);
    item.onclick = () => loadChallengePreset(preset.id);
    $('challenge-list').append(item);
  }

  $('btn-copy-challenge').onclick = async () => {
    const url = getChallengeUrl(), status = $('challenge-status'), field = $('challenge-url');
    field.hidden = true;
    if (!url) {
      status.textContent = '请先摆好母球，等球停稳后再分享。';
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      status.textContent = '已复制挑战链接';
    } catch {
      field.value = url;
      field.hidden = false;
      field.select();
      status.textContent = '请手动复制上方挑战链接。';
    }
  };

  for (const button of $('emote-bar').children) button.onclick = () => triggerEmote(button.dataset.emote);
  distractions.onchange = () => {
    sceneApi.barEvents?.setDistractionsEnabled?.(distractions.checked);
    if (!distractions.checked) handleBarEvent(null);
  };
  distractions.onchange();

  function setVariant(variant) {
    return reset(rules.getState().mode, variant);
  }

  function setDifficulty(difficulty) {
    if (!Object.hasOwn(AI_DIFFICULTY_PROFILES, difficulty)) return false;
    rules.setDifficulty(difficulty);
    ai = null;
    updateHUD();
    return true;
  }

  function setCamera(mode) {
    if (!Object.values(CAMERA_MODES).includes(mode)) return false;
    controls.setCameraMode(mode);
    $('camera-label').textContent = cameraNames[mode];
    return true;
  }

  function setCue(id) {
    if (!controls.setCue(id)) return false;
    $('cue-label').textContent = getCueById(id).name;
    for (const item of $('cue-list').children) item.setAttribute('aria-pressed', String(item.dataset.id === id));
    show(cuePanel, false);
    return true;
  }

  for (const cue of CUES) {
    const item = document.createElement('button');
    item.className = 'cue-choice';
    item.dataset.id = cue.id;
    const stats = { 力度: cue.maxSpeed / 7.8, 瞄准: cue.aimLength / 2.4,
      加塞: cue.spinControl / 1.15, 稳定: 0.45 / cue.swayFactor };
    for (const [key, color] of Object.entries(cue.style)) item.style.setProperty('--' + key, color);
    item.innerHTML = '<strong>' + cue.name + '</strong><small>' + cue.tag + '</small>' +
      '<i class="cue-preview"></i><span class="cue-stats">' + Object.entries(stats).map(([name, value]) =>
        '<span>' + name + '<meter min="0" max="1" value="' + value + '"></meter></span>').join('') + '</span>';
    item.onclick = () => setCue(cue.id);
    $('cue-list').append(item);
  }

  function updateAudioButton() {
    const button = $('btn-audio');
    button.setAttribute('aria-pressed', String(!audio.isMuted()));
    button.title = audio.isMuted() ? '开启所有声音' : '静音';
    button.setAttribute('aria-label', button.title);
  }
  $('btn-audio').onclick = () => {
    audio.setMuted(!audio.isMuted());
    if (!audio.isMuted()) audio.unlock();
    updateAudioButton();
  };
  const bgmButton = $('btn-bgm'), trackSelect = $('bgm-track-select'), volume = $('bgm-volume');
  for (const { id, name } of audio.BGM_TRACKS) trackSelect.add(new Option(name, id));
  function setBgmEnabled(on) {
    const enabled = audio.setBgmEnabled(on);
    bgmButton.setAttribute('aria-pressed', String(enabled));
    bgmButton.title = enabled ? '关闭背景音乐与环境音' : '开启背景音乐与环境音';
    return enabled;
  }
  function setBgmTrack(indexOrId) {
    if (!audio.setBgmTrack(indexOrId)) return false;
    trackSelect.selectedIndex = audio.getBgmTrack();
    return true;
  }
  bgmButton.onclick = () => setBgmEnabled(!audio.isBgmEnabled());
  trackSelect.onchange = () => {
    setBgmTrack(trackSelect.value);
    trackSelect.blur();
  };
  volume.value = Math.round(audio.getBgmVolume() * 100);
  volume.oninput = () => {
    audio.setBgmVolume(volume.valueAsNumber / 100);
    volume.style.setProperty('--progress', volume.value + '%');
    volume.title = '背景音量 ' + volume.value + '%';
    volume.setAttribute('aria-valuetext', volume.value + '%');
  };
  volume.oninput();
  setBgmEnabled(audio.isBgmEnabled());
  $('btn-camera').onclick = () => {
    const modes = [CAMERA_MODES.FPV, CAMERA_MODES.AIM, CAMERA_MODES.TOP, CAMERA_MODES.FREE];
    setCamera(modes[(modes.indexOf(controls.getCameraMode()) + 1) % modes.length]);
  };
  for (const [id, change] of [['variant-select', setVariant], ['mode-select', reset], ['difficulty-select', setDifficulty]]) {
    $(id).onchange = e => { change(e.target.value); e.target.blur(); };
  }
  $('btn-restart').onclick = $('btn-play-again').onclick = () => reset(undefined, undefined, challenge);
  $('btn-replay').onclick = $('btn-final-replay').onclick = () => startReplay(highlight);
  $('btn-skip-replay').onclick = stopReplay;
  for (const [panel, open, close] of [[help, 'btn-help', 'btn-help-close'], [cuePanel, 'btn-cue', 'btn-cue-close'],
    [challengePanel, 'btn-challenge', 'btn-challenge-close']]) {
    $(open).onclick = () => {
      if (panel === challengePanel) {
        $('challenge-url').hidden = true;
        $('challenge-status').textContent = '分享链接后，对方可以从相同的球位开始练习。';
      }
      show(panel, true);
      $(close).focus();
    };
    $(close).onclick = () => show(panel, false);
    panel.onclick = e => { if (e.target === panel) show(panel, false); };
  }
  window.addEventListener('keydown', e => {
    if (replay && (e.code === 'Space' || e.key === 'Escape')) {
      e.preventDefault();
      if (!e.repeat) stopReplay();
    } else if (e.key === 'Escape') {
      show(help, false);
      show(cuePanel, false);
      show(challengePanel, false);
    }
  });

  function getState() {
    const state = rules.getState();
    return structuredClone({
      ...state, rules: state, balls: physics.getBallStates(), telemetry: physics.getShotTelemetry(),
      moving: physics.isMoving(), inFlight, aim: controls.getAimState(), cueId: controls.getCueId(),
      cameraMode: controls.getCameraMode(), muted: audio.isMuted(), replaying: !!replay,
      chalkLevel: getChalkLevel(), bio: controls.getBioState(), hype, streak, spotlight,
      distractionsEnabled: distractions.checked,
      recordedFrames: lastShotFrames.length, highlight: highlight?.label ?? null, pocketEvents
    });
  }

  function shoot(angleRad, power01, spinX = 0, spinY = 0) {
    const state = rules.getState();
    const { striking, chalking } = controls.getAimState();
    if (replay || inFlight || physics.isMoving() || striking || chalking || state.gameOver ||
        state.ballInHand || computerTurn(state) || ![angleRad, power01, spinX, spinY].every(Number.isFinite)) return false;
    controls.setAimAngle(angleRad, { power01, spinX, spinY });
    const aim = controls.getAimState();
    const result = controls.triggerCueStrikeAnim(aim.power01,
      () => hit(aim.angleRad, aim.power01, aim.spinX, aim.spinY, aim.elevationDeg), true);
    controls.update(0);
    updateHUD();
    return result;
  }

  function stepPhysics(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) throw new RangeError('Invalid time interval');
    const elapsed = seconds;
    while (seconds > 1e-9) {
      const dt = Math.min(seconds, 1 / sampleRate);
      advance(dt);
      seconds -= dt;
    }
    draw(elapsed);
    return getState();
  }

  updateAudioButton();
  setCue(controls.getCueId());
  setCamera(CAMERA_MODES.AIM);
  const code = new URL(location.href).searchParams.get('challenge');
  if (code === null) reset(GAME_MODES.AI);
  else if (!loadChallengePreset(code)) {
    const layout = decodeChallenge(code);
    if (!layout || !reset(GAME_MODES.PRACTICE, layout.variant, layout)) {
      reset(GAME_MODES.AI);
      announce('挑战码无效，已重新开局', true);
    }
  }
  Object.assign(window.__game, {
    ready: true, getState, shoot, stepPhysics, setMode: reset, setVariant, setDifficulty, setCue, setCamera,
    reset: () => reset(), triggerReplay: () => startReplay(highlight), skipReplay: stopReplay,
    isReplaying: () => !!replay, getPatronCount: () => sceneApi.getPatronCount?.() ?? 0,
    getChalkLevel, setChalkLevel, chalkCue: controls.triggerChalk, getBioState: controls.getBioState,
    setElevation: controls.setElevation, getElevation: controls.getElevation,
    getAudioStatus: audio.getAudioStatus, setBgmEnabled, setBgmTrack,
    loadChallengePreset, getChallengeUrl, triggerDance, triggerDistraction, triggerEmote,
    getTableSpec, getHype: () => hype, isSpotlightActive: () => spotlight
  });
  show($('loading-overlay'), false);
  let previous = performance.now();
  function frame(now) {
    const dt = clamp((now - previous) / 1000, 0, 0.1);
    previous = now;
    advance(dt);
    draw(dt);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

init().catch(error => {
  $('loading-overlay').textContent = '初始化失败 · ' + error.message;
  console.error(error);
});
