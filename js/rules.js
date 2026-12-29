import {
  GAME_MODES, getBallGroup, isSolid, getVariantSpec, AI_DIFFICULTY_PROFILES, speedFromPower,
  SNOOKER_BALL_INFO, SNOOKER_COLOR_IDS, SNOOKER_RED_IDS, SNOOKER_SPOTS,
  isInsideSnookerD, PARTY_CARDS,
} from './config.js';

const SOLIDS = [1, 2, 3, 4, 5, 6, 7];
const STRIPES = [9, 10, 11, 12, 13, 14, 15];
const BOTTLE_FOUL = '撞倒酒瓶犯规！';
const reasonPrefix = reason => reason.endsWith('！') ? reason : reason + '，';

const COLOR_KEYS = Object.keys(SNOOKER_SPOTS);
const profileFor = id => Object.hasOwn(AI_DIFFICULTY_PROFILES, id)
  ? AI_DIFFICULTY_PROFILES[id] : AI_DIFFICULTY_PROFILES.amateur;

// A shared position only carries ball IDs, not a game's turn history.
// Reconstruct the opening targets when the first layout is a partial rack.
function challengeOpening(state, live) {
  if (!state.isBreakShot) return null;
  const remaining = ids => ids.filter(id => live.has(id));
  if (state.variant === 'snooker') {
    const reds = remaining(SNOOKER_RED_IDS), colorsRemaining = remaining(SNOOKER_COLOR_IDS);
    if (reds.length + colorsRemaining.length === 21) return null;
    const snookerTarget = reds.length ? 'red' : COLOR_KEYS[SNOOKER_COLOR_IDS.indexOf(colorsRemaining[0])];
    const legalTargets = reds.length ? reds : colorsRemaining.slice(0, 1);
    return { isBreakShot: false, colorsRemaining, snookerTarget, redsRemaining: reds.length,
      legalTargets, snookerTargetIds: legalTargets };
  }
  const remainingSolids = remaining(SOLIDS), remainingStripes = remaining(STRIPES);
  if (remainingSolids.length + remainingStripes.length === 14 && live.has(8)) return null;
  // If one group is cleared, its player is on the eight. The remaining
  // opponent balls can still obstruct the winning shot.
  const groups = { ...state.groups };
  if (live.has(8) && (!remainingSolids.length || !remainingStripes.length)) {
    groups[state.currentPlayer] = remainingSolids.length ? 'stripe' : 'solid';
    groups[3 - state.currentPlayer] = remainingSolids.length ? 'solid' : 'stripe';
  }
  const layout = { isBreakShot: false, remainingSolids, remainingStripes, groups };
  return { ...layout, legalTargets: poolTargets({ ...state, ...layout }) };
}

export function createRulesEngine(initialMode = 'ai', initialVariant = '8ball', initialDifficulty = 'amateur') {
  let state, reds, bottleHit;
  let partyMode = false, activePartyCard = null;
  const name = player => state.mode === GAME_MODES.AI && player === 2 ? '电脑' : '玩家 ' + player;

  function targets() {
    if (state.gameOver) return [];
    if (state.variant === 'snooker') {
      if (state.snookerTarget === 'red') return reds;
      if (state.snookerTarget === 'color') return state.colorsRemaining;
      return state.colorsRemaining.slice(0, 1);
    }
    return poolTargets(state);
  }

  function reset(mode = state?.mode ?? initialMode, variant = state?.variant ?? initialVariant,
                 difficulty = state?.difficulty ?? initialDifficulty) {
    reds = [...SNOOKER_RED_IDS];
    bottleHit = false;
    clearActivePartyCard();
    state = {
      variant: getVariantSpec(variant).variant, difficulty: profileFor(difficulty).id,
      scores: { 1: 0, 2: 0 }, currentBreak: 0, highBreak: { 1: 0, 2: 0 },
      snookerTarget: 'red', colorsRemaining: [...SNOOKER_COLOR_IDS], respotIds: [],
      dZoneOnly: false, foulMessage: '',
      mode, currentPlayer: 1, groups: { 1: null, 2: null }, isBreakShot: true,
      ballInHand: false, kitchenOnly: false, gameOver: false, winner: null,
      winReason: '', foulReason: '', turnMessage: '玩家 1 开球', shotCount: 0,
      remainingSolids: [...SOLIDS], remainingStripes: [...STRIPES], eightPocketed: false,
    };
  }

  function setDifficulty(difficulty) {
    state.difficulty = profileFor(difficulty).id;
  }

  function recordBottleHit(obstacleId) {
    // Multiple bottles in one stroke still count as a single foul.
    bottleHit = true;
  }

  function setPartyMode(enabled) {
    partyMode = Boolean(enabled);
    if (!partyMode) clearActivePartyCard();
  }

  function clearActivePartyCard() {
    activePartyCard = null;
  }

  function getActivePartyCard() {
    return activePartyCard && { ...activePartyCard };
  }

  function setActivePartyCard(card, extra = {}) {
    activePartyCard = card ? { ...card, ...extra } : null;
    return getActivePartyCard();
  }

  function drawPartyCard(forceId = null) {
    const card = forceId === null ? PARTY_CARDS[Math.floor(Math.random() * PARTY_CARDS.length)] :
      PARTY_CARDS.find(c => c.id === forceId);
    return setActivePartyCard(card, card?.id === 'golden_pocket' ?
      { goldenPocketIndex: Math.floor(Math.random() * 6) } : {});
  }

  function getState() {
    const legalTargets = [...targets()];
    return { ...state, groups: { ...state.groups }, legalTargets,
      partyMode, activePartyCard: getActivePartyCard(), shotCounter: state.shotCount,
      scores: { ...state.scores }, highBreak: { ...state.highBreak }, redsRemaining: reds.length,
      snookerTargetIds: state.variant === 'snooker' ? [...legalTargets] : [],
      colorsRemaining: [...state.colorsRemaining], respotIds: [...state.respotIds],
      remainingSolids: [...state.remainingSolids], remainingStripes: [...state.remainingStripes] };
  }

  function isClutchMoment(ballStates) {
    const inactive = { active: false, reason: '' };
    if (state.gameOver) return inactive;
    // Challenges can start with fewer balls than a fresh rules engine.
    const live = ballStates && new Set(ballStates.filter(b => !b.pocketed && !b.dropping).map(b => b.id));
    if (state.variant === 'snooker') {
      const target = live ? [...SNOOKER_RED_IDS, ...SNOOKER_COLOR_IDS].find(id => live.has(id)) : targets()[0];
      if (target === 20 || target === 21) return { active: true, reason: target === 20 ? 'pink' : 'black' };
    } else {
      const on = (live && challengeOpening(state, live))?.legalTargets ?? targets();
      if (live ? live.has(8) && !on.some(id => id !== 8 && live.has(id)) : on[0] === 8) {
        return { active: true, reason: '8ball' };
      }
    }
    return inactive;
  }

  function consumeBallInHand() {
    state.ballInHand = state.kitchenOnly = state.dZoneOnly = false;
    if (!state.gameOver) state.turnMessage = name(state.currentPlayer) + ' 击球';
  }

  function evaluateShot(telemetry, ballStates = []) {
    if (state.gameOver) {
      return { state: getState(), message: state.winReason, isFoul: !!state.foulReason, gameOver: true };
    }
    // Include this stroke's pots when reconstructing the pre-shot layout.
    if (state.isBreakShot && ballStates.length) {
      const live = new Set(telemetry.pocketedIds);
      for (const b of ballStates) if (!b.pocketed && !b.dropping) live.add(b.id);
      const opening = challengeOpening(state, live);
      if (opening) {
        Object.assign(state, opening);
        if (state.variant === 'snooker') reds = reds.filter(id => live.has(id));
      }
    }
    // Determine legality before removing any balls, including simultaneous pots.
    const legal = targets();
    const { currentPlayer: player, isBreakShot: opening } = state;
    const { firstContactBallId: first, pocketedIds = [], cushionHit } = telemetry;
    const sunk = [...new Set(pocketedIds)];
    const down = new Set(sunk);
    for (const b of ballStates) if (b.pocketed || b.dropping) down.add(b.id);
    // Match a real pot against the pre-shot targets. An opponent's ball
    // can go down without being a foul, but cannot earn the bonus.
    const goldenPocket = activePartyCard?.id === 'golden_pocket' &&
      Number.isInteger(activePartyCard.goldenPocketIndex) &&
      (telemetry.pocketedDetails ?? []).some(({ ballId, pocketId }) =>
        pocketId === activePartyCard.goldenPocketIndex && sunk.includes(ballId) && legal.includes(ballId));
    const stroke = { legal, player, opening, opponent: 3 - player, practice: state.mode === GAME_MODES.PRACTICE,
      first, sunk, down, cushionHit, scratch: telemetry.cueScratched || down.has(0), bottleHit, goldenPocket };
    bottleHit = false;
    clearActivePartyCard();
    state.shotCount++;
    state.isBreakShot = false;
    state.ballInHand = state.kitchenOnly = state.dZoneOnly = false;
    state.respotIds = [];
    const { foul, message } = state.variant === 'snooker' ? snooker(stroke) : eightBall(stroke);
    state.foulReason = stroke.bottleHit ? BOTTLE_FOUL : foul;
    state.foulMessage = foul;
    const goldenPocketHit = goldenPocket && !foul;
    return { state: getState(), message, isFoul: !!foul, gameOver: state.gameOver,
      foul: !!foul, foulReason: state.foulReason, bottleHit: stroke.bottleHit,
      goldenPocketHit, bonusHype: goldenPocketHit && state.variant === '8ball' };
  }

  function eightBall({ legal, player, opening, opponent, practice, first, sunk, down, cushionHit, scratch, bottleHit }) {
    state.remainingSolids = state.remainingSolids.filter(id => !down.has(id));
    state.remainingStripes = state.remainingStripes.filter(id => !down.has(id));
    // Partial layouts mark omitted balls as down. Only this shot's pots can end the rack.
    state.eightPocketed = sunk.includes(8);
    let foul = '';
    if (bottleHit) foul = BOTTLE_FOUL;
    else if (scratch) foul = '母球落袋';
    else if (!opening || !state.eightPocketed) {
      if (!first) foul = '未碰到目标球';
      else if (!legal.includes(first)) foul = first === 8 ? '先碰到黑 8' : '首碰球不合法';
      else if (!sunk.length && !cushionHit) foul = '未进球且未碰库';
    }

    let message;
    if (state.eightPocketed) {
      if (!opening && !legal.includes(8) && !scratch && !bottleHit) foul = '提前打进黑 8';
      const reason = scratch && !bottleHit ? '黑 8 与母球同时落袋' : foul || (opening ? '开球打进黑 8' : '合法打进黑 8');
      state.gameOver = true;
      state.winner = practice ? null : foul ? opponent : player;
      message = reasonPrefix(reason) + (practice ? '练习结束' : name(state.winner) + ' 获胜');
      state.turnMessage = state.winReason = message;
    } else if (foul) {
      state.currentPlayer = practice ? 1 : opponent;
      state.ballInHand = !practice || scratch;
      state.kitchenOnly = opening && scratch;
      state.turnMessage = name(state.currentPlayer) + (state.kitchenOnly ? ' 在开球线后摆球' :
        state.ballInHand ? ' 自由摆球' : ' 继续击球');
      message = reasonPrefix(foul) + state.turnMessage;
    } else {
      let assignment = '';
      const made = sunk.find(id => legal.includes(id));
      if (!opening && !state.groups[player] && made && made !== 8) {
        state.groups[player] = getBallGroup(made);
        state.groups[opponent] = isSolid(made) ? 'stripe' : 'solid';
        assignment = name(player) + (isSolid(made) ? ' 打全色球，' : ' 打花色球，');
      }
      state.currentPlayer = practice || made ? player : opponent;
      state.turnMessage = name(state.currentPlayer) + (practice || made ? ' 继续击球' : ' 击球');
      message = assignment + state.turnMessage;
    }
    return { foul, message };
  }

  function snooker({ legal, player, opponent, practice, first, sunk, down, scratch, bottleHit, goldenPocket }) {
    const target = state.snookerTarget;
    const onRed = target === 'red', choice = target === 'color';
    const objects = sunk.filter(id => id !== 0);
    // The first color contacted serves as the nomination on a free choice.
    const on = choice ? first : legal[0];
    const points = id => SNOOKER_BALL_INFO[id]?.points ?? 0;
    let foul = '';
    if (bottleHit) foul = BOTTLE_FOUL;
    else if (scratch) foul = '母球落袋';
    else if (!first) foul = '未碰到目标球';
    else if (!legal.includes(first)) foul = '首碰球不合法';
    else if (objects.some(id => onRed ? !legal.includes(id) : id !== on)) foul = '非目标球落袋';

    // Reds stay down even on a foul. Return colors in descending value so
    // the highest has priority when several spots are occupied.
    reds = reds.filter(id => !down.has(id));
    if (foul || onRed || choice) {
      state.respotIds = objects.filter(id => SNOOKER_BALL_INFO[id]?.isColor).sort((a, b) => b - a);
    }
    const scored = !foul && objects.length > 0;
    let message = '';
    if (scored) {
      const score = (onRed ? objects.length : points(on)) * (goldenPocket ? 2 : 1);
      state.scores[player] += score;
      state.currentBreak += score;
      state.highBreak[player] = Math.max(state.highBreak[player], state.currentBreak);
      if (!choice && !onRed) state.colorsRemaining.shift();
      message = name(player) + ' 得 ' + score + ' 分，';
    } else {
      state.currentBreak = 0;
      state.currentPlayer = practice ? player : opponent;
      if (foul) {
        const penalty = Math.max(4, points(on), points(first), ...objects.map(points));
        state.scores[opponent] += penalty;
        foul = reasonPrefix(foul) + '罚 ' + penalty + ' 分';
        message = foul + '，';
      }
      state.ballInHand = state.dZoneOnly = scratch;
    }

    // With only black left, the first pot or foul decides the frame.
    // A tie starts a separate visit with black respotted and white in hand.
    if (target === 'black' && (scored || foul)) {
      if (state.scores[1] === state.scores[2] && !practice) {
        state.currentPlayer = Math.random() < 0.5 ? 1 : 2;
        state.currentBreak = 0;
        state.colorsRemaining = [21];
        state.respotIds = [21];
        state.ballInHand = state.dZoneOnly = true;
        state.turnMessage = '平分，重置黑球，' + name(state.currentPlayer) + ' 在 D 区摆球';
      } else {
        state.gameOver = true;
        state.winner = practice ? null : state.scores[1] > state.scores[2] ? 1 : 2;
        state.ballInHand = state.dZoneOnly = false;
        state.respotIds = [];
        if (down.has(21)) state.colorsRemaining = [];
        state.winReason = state.turnMessage = state.scores[1] + ' 比 ' + state.scores[2] +
          (practice ? '，练习结束' : '，' + name(state.winner) + ' 获胜');
      }
    } else {
      // The last legal red still earns one choice of color before yellow.
      if (onRed && scored) state.snookerTarget = 'color';
      else if (reds.length) state.snookerTarget = 'red';
      else state.snookerTarget = COLOR_KEYS[SNOOKER_COLOR_IDS.indexOf(state.colorsRemaining[0])];
      const label = state.snookerTarget === 'red' ? '红球' : state.snookerTarget === 'color' ?
        '彩球' : SNOOKER_BALL_INFO[state.colorsRemaining[0]].name;
      state.turnMessage = name(state.currentPlayer) + (scratch ? ' 在 D 区摆球' : ' 击球') + ' · 目标 ' + label;
    }
    return { foul, message: message + state.turnMessage };
  }

  reset();
  return {
    reset, setDifficulty, getState, evaluateShot, consumeBallInHand, isClutchMoment, recordBottleHit,
    setPartyMode, isPartyMode: () => partyMode,
    setActivePartyCard, getActivePartyCard, drawPartyCard, clearActivePartyCard,
    get shotCounter() { return state.shotCount; },
    computeAIShot: (physics, difficulty) => computeAIShot(physics.getBallStates(), getState(), physics, difficulty),
  };
}

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const angle = (a, b) => Math.atan2(b.z - a.z, b.x - a.x);
const clamp = (value, lo, hi) => Math.max(lo, Math.min(value, hi));
// A triangular distribution keeps small execution errors more common than outliers.
const noise = magnitude => (Math.random() + Math.random() - 1) * magnitude;

export function analyzeShotDeviation({ cuePos, angleRad, balls, variant, legalIds }) {
  if (!Number.isFinite(cuePos?.x) || !Number.isFinite(cuePos.z) ||
      !Number.isFinite(angleRad) || !Array.isArray(balls)) return null;
  const { ballRadius, pockets } = getVariantSpec(variant);
  const legal = legalIds == null ? null : new Set(legalIds);
  let best = null;
  for (const ball of balls) {
    if (!ball?.id || ball.pocketed || ball.dropping || (legal && !legal.has(ball.id)) ||
        !Number.isFinite(ball.x) || !Number.isFinite(ball.z)) continue;
    for (const pocket of pockets) {
      const travel = distance(ball, pocket);
      if (!travel) continue;
      // At contact the cue centre is one diameter behind the object on the pocket line.
      const scale = 2 * ballRadius / travel;
      const ghostPos = { x: ball.x - (pocket.x - ball.x) * scale, z: ball.z - (pocket.z - ball.z) * scale };
      // A non-positive projection puts the contact on the far side of the
      // object ball, or gives a grazing hit with no momentum towards the pocket.
      if ((ghostPos.x - cuePos.x) * (pocket.x - ball.x) +
          (ghostPos.z - cuePos.z) * (pocket.z - ball.z) <= 0) continue;
      const idealAngleRad = angle(cuePos, ghostPos);
      const error = angleRad - idealAngleRad;
      // Round away conversion noise at the 0.8° and 35° boundaries.
      const deltaDeg = Number((Math.atan2(Math.sin(error), Math.cos(error)) * 180 / Math.PI).toFixed(12));
      const deviation = Math.abs(deltaDeg);
      if (deviation > 35 || (best && deviation >= Math.abs(best.deltaDeg))) continue;
      best = { targetBallId: ball.id, pocketId: pocket.id, idealAngleRad, deltaDeg, ghostPos,
        pocketPos: { x: pocket.x, z: pocket.z } };
    }
  }
  if (!best) return null;
  const deviation = Math.abs(best.deltaDeg);
  const directionLabel = deviation < 0.8 ? '偏准' : best.deltaDeg < 0 ? '偏左' : '偏右';
  const tipText = `偏差复盘：瞄准 #${best.targetBallId} 号球${directionLabel} ${deviation.toFixed(1)}°`;
  return { ...best, directionLabel, tipText };
}

export function computeSpectatorAssistShot(ballStates, rulesState, physics, persona = null) {
  if (persona === null) persona = Math.random() < 0.7 ? 'pro' : 'drunk';
  if (persona === 'pro') {
    const plan = computeAIShot(ballStates, rulesState, physics, 'master');
    return { persona, name: '隐藏老球痞', angle: plan.angleRad, power: plan.power01,
      spinX: plan.spinX, spinY: plan.spinY, elevationDeg: 4, chalkLevel: 95, forceMiscue: false };
  }

  const spec = physics?.getTableSpec?.() ?? getVariantSpec(rulesState.variant);
  const live = ballStates.filter(b => !b.pocketed && !b.dropping);
  const cue = live.find(b => b.id === 0) ?? spec.cueStart;
  const objects = live.filter(b => b.id !== 0);
  const target = objects[Math.floor(Math.random() * objects.length)] ?? spec.footSpot;
  const error = (Math.random() < 0.5 ? -1 : 1) * (0.18 + Math.random() * 0.2);
  const spinAngle = Math.random() * 2 * Math.PI;
  return { persona: 'drunk', name: '微醺酒鬼', angle: angle(cue, target) + error,
    power: 0.78 + Math.random() * 0.22, spinX: 0.95 * Math.cos(spinAngle), spinY: 0.95 * Math.sin(spinAngle),
    elevationDeg: 8, chalkLevel: 12, forceMiscue: Math.random() < 0.55 };
}

function poolTargets(state) {
  const group = state.groups?.[state.currentPlayer];
  const solids = state.remainingSolids ?? SOLIDS, stripes = state.remainingStripes ?? STRIPES;
  const ids = group === 'solid' ? solids : group === 'stripe' ? stripes : [...solids, ...stripes];
  return ids.length ? ids : [8];
}

// Test a swept disc against a point, including both ends of the segment.
function obstructs(a, b, point, radius) {
  const x = b.x - a.x, z = b.z - a.z;
  const rx = point.x - a.x, rz = point.z - a.z;
  const t = clamp((rx * x + rz * z) / (x * x + z * z || 1), 0, 1);
  return (rx - t * x) ** 2 + (rz - t * z) ** 2 < radius ** 2 - 1e-12;
}

function placementOptions(state, canPlace, spec) {
  const { halfW, halfH, headStringX, baulkX, dRadius, cueStart } = spec;
  const starts = [];
  function add(x, z) {
    if (canPlace({ x, z })) starts.push({ x, z });
  }
  add(cueStart.x, cueStart.z);
  if (state.dZoneOnly) {
    for (let r = 1; r <= 5; r++) {
      for (let i = -2 * r; i <= 2 * r; i++) {
        const a = Math.PI * i / (4 * r), d = r * dRadius / 5;
        add(baulkX - d * Math.cos(a), d * Math.sin(a));
      }
    }
  } else {
    for (let x = state.kitchenOnly ? headStringX : halfW - 0.1; x > -halfW; x -= 0.16) {
      for (let z = -halfH + 0.08; z < halfH; z += 0.16) add(x, z);
    }
  }
  return starts;
}

// Anticipate which balls will be on after the pot when choosing a leave.
function nextObjects(state, objects, ball) {
  if (state.variant === 'snooker') {
    if (ball.id <= 15) return objects.filter(b => b.id > 15);
    if (state.snookerTarget === 'color') {
      return objects.filter(b => state.redsRemaining ? b.id <= 15 : b.id === 16);
    }
    return objects.filter(b => b.id === ball.id + 1);
  }
  if (ball.id === 8) return [];
  const group = objects.filter(b => b !== ball && getBallGroup(b.id) === getBallGroup(ball.id));
  return group.length ? group : objects.filter(b => b.id === 8);
}

// Compare draw, stun and follow. Approximate the post-impact path by the
// tangent velocity plus the rolling component along the line of centres.
function chooseLeave(ghost, ux, uz, sine, next, ball, objects, spec, diameter, skill) {
  const { halfW, halfH, pockets } = spec;
  const run = 0.65 * sine;
  let best = { cost: Infinity };
  for (const spinY of [-0.44 * skill, -0.08 * skill, 0.34 * skill]) {
    const follow = 0.09 + 0.65 * spinY;
    const leave = { x: ghost.x - uz * run + ux * follow, z: ghost.z + ux * run + uz * follow };
    const risk = pockets.some(p => obstructs(ghost, leave, p, p.captureR)) ? 2 : 0;
    const rail = Math.max(0, Math.abs(leave.x) - halfW + 0.1, Math.abs(leave.z) - halfH + 0.1);
    let route = next.length ? Infinity : 0;
    for (const b of next) {
      const blocked = objects.some(o => o !== b && o !== ball && obstructs(leave, b, o, diameter));
      route = Math.min(route, Math.abs(distance(leave, b) - 0.34) + (blocked ? 0.6 : 0));
    }
    const cost = risk + rail * 1.4 + route + 0.08 * Math.abs(spinY);
    if (cost < best.cost) best = { cost, spinY };
  }
  return best;
}

export function computeAIShot(ballStates, rulesState, physics, difficulty) {
  const profile = profileFor(difficulty ?? rulesState.difficulty ?? 'amateur');
  const { spinSkill, positionWeight, safetyProb } = profile;
  const spec = physics?.getTableSpec?.() ?? getVariantSpec(rulesState.variant);
  const snooker = spec.variant === 'snooker';
  const R = spec.ballRadius, diameter = 2 * R;
  const { halfW, halfH, headStringX, pockets } = spec;
  const inside = p => Math.abs(p.x) <= halfW - R && Math.abs(p.z) <= halfH - R &&
    pockets.every(h => distance(p, h) > h.captureR);
  const active = ballStates.filter(b => !b.pocketed && !b.dropping && Number.isFinite(b.x) && Number.isFinite(b.z));
  const cue = active.find(b => !b.id);
  const objects = active.filter(b => b.id);
  const state = { ...rulesState, variant: spec.variant };
  if (state.isBreakShot) Object.assign(state, challengeOpening(state, new Set(objects.map(b => b.id))));
  const ids = snooker ? state.snookerTargetIds ?? state.legalTargets ?? SNOOKER_RED_IDS :
    state.legalTargets ?? poolTargets(state);
  const targets = objects.filter(b => ids.includes(b.id));
  const placing = state.ballInHand || !cue;
  const canPlace = p => inside(p) && (!state.kitchenOnly || p.x <= headStringX) &&
    (!state.dZoneOnly || isInsideSnookerD(p.x, p.z)) && objects.every(b => distance(b, p) > diameter) &&
    (physics?.canPlaceCueBall?.(p.x, p.z, state.kitchenOnly, state.dZoneOnly) ?? true);
  const starts = placing ? placementOptions(state, canPlace, spec) : [cue];
  const clear = (a, b, target) => objects.every(o => o === target || !obstructs(a, b, o, diameter)) &&
    pockets.every(p => p === b || !obstructs(a, b, p, p.captureR));

  function shot(type, start, dir, power, ball, pocket = null, spinX = 0, spinY = 0, precision = 1) {
    const placePos = placing && start ? { x: start.x, z: start.z } : null;
    const aim = dir + noise(profile.aimNoiseRad * precision);
    const power01 = clamp(power * (1 + noise(profile.powerNoise)), 0.05, 1);
    const speed = speedFromPower(power01);
    // Aim through the cue's deflection so the simulated path follows the plan.
    const angleRad = aim + spinX * 0.02 * Math.min(1, speed / 4.5);
    return { shotType: type, placePos, placeCue: placePos, targetBallId: ball?.id ?? null, pocketId: pocket?.id ?? null,
      angleRad, power01, speed, spinX, spinY, chalkLevel: 1 };
  }

  if (!starts.length || !targets.length) {
    const start = starts[0] ?? spec.cueStart;
    return shot('safety', starts[0], angle(start, targets[0] ?? spec.footSpot), 0.24, targets[0]);
  }
  if (state.isBreakShot && !snooker) {
    const apex = targets.find(b => b.id === 1) ?? targets[0];
    return shot('break', starts[0], angle(starts[0], apex), 0.87 + 0.11 * spinSkill,
      apex, null, 0, -0.12 * spinSkill, 0.45);
  }

  const minCos = Math.cos(profile.maxCutAngleDeg * Math.PI / 180);
  let pot = null;
  const potTargets = state.isBreakShot ? [] : targets;
  for (const ball of potTargets) {
    const next = nextObjects(state, objects, ball);
    for (const pocket of pockets) {
      const travel = distance(ball, pocket);
      if (travel <= pocket.captureR || !clear(ball, pocket, ball)) continue;
      const ux = (pocket.x - ball.x) / travel, uz = (pocket.z - ball.z) / travel;
      // Project the narrower jaw clearance onto the object ball's route.
      // Snooker needs additional room to clear its rounded shoulders.
      const clearance = pocket.isSide ? spec.sideMouthHalf * Math.abs(uz)
        : spec.cornerMouth * Math.min(Math.abs(ux), Math.abs(uz));
      if (clearance < R + (snooker ? 0.003 : 0)) continue;
      const ghost = { x: ball.x - diameter * ux, z: ball.z - diameter * uz };
      if (!inside(ghost)) continue;
      let positions = starts;
      if (placing && !state.dZoneOnly) {
        let gap = 0.22;
        if (state.kitchenOnly && ux > 0) gap = Math.max(gap, (ghost.x - headStringX + 0.002) / ux);
        const straight = { x: ghost.x - gap * ux, z: ghost.z - gap * uz };
        if (canPlace(straight)) positions = [straight, ...starts];
      }
      for (const start of positions) {
        const approach = distance(start, ghost);
        if (approach < 0.001) continue;
        const dx = (ghost.x - start.x) / approach, dz = (ghost.z - start.z) / approach;
        const cosine = dx * ux + dz * uz, sine = dz * ux - dx * uz;
        if (cosine < minCos) continue;
        const risk = 1.8 * (1 - cosine) + 0.42 * approach + 0.65 * travel + 0.3 * approach * travel;
        const value = snooker && state.snookerTarget === 'color' ? SNOOKER_BALL_INFO[ball.id].points : 0;
        const cost = risk - value * (0.025 + 0.045 * spinSkill);
        if (cost >= (pot?.cost ?? Infinity) || !clear(start, ghost, ball)) continue;
        const leave = positionWeight ? chooseLeave(ghost, ux, uz, sine, next, ball, objects, spec, diameter, spinSkill)
          : { spinY: 0, cost: 0 };
        const total = cost + positionWeight * leave.cost;
        if (!pot || total < pot.cost) {
          pot = { cost: total, risk, start, ball, pocket, ghost, approach, travel, cosine, sine, spinY: leave.spinY };
        }
      }
    }
  }

  // Decline a marginal pot more often when there is a viable defensive line.
  if (pot && (pot.risk < 1.35 || Math.random() >= safetyProb)) {
    const { start, ball, pocket, ghost, approach, travel, cosine, sine, spinY } = pot;
    const power = 0.09 + 0.065 * approach + (0.085 + 0.09 * travel) / cosine;
    // Outside English offsets cut-induced throw. Aim slightly fuller/thinner
    // for residual tangential impulse, bounded by the contact friction cone.
    const spinX = -spinSkill * sine * 0.38;
    const slip = sine + 2.2 * spinX * Math.exp(-0.32 * approach);
    const throwAngle = clamp(0.19 * slip / cosine, -0.05, 0.05) * spinSkill;
    const correction = throwAngle * diameter * cosine / approach;
    return shot('pot', start, angle(start, ghost) + correction, power, ball, pocket, spinX, spinY,
      0.55 + 0.35 * approach + 0.2 * Math.abs(sine));
  }

  // A thin safety can send white back towards baulk or hide it behind a
  // non-target. Consider the opponent's next legal balls, not just ours.
  const opponentIds = snooker ? (state.redsRemaining ? SNOOKER_RED_IDS : state.colorsRemaining?.slice(0, 1) ?? ids)
    : poolTargets({ ...state, currentPlayer: 3 - state.currentPlayer });
  const opponent = objects.filter(b => opponentIds.includes(b.id));
  const blockers = objects.filter(b => !opponentIds.includes(b.id));
  const opening = state.isBreakShot;
  const offsets = opening ? [0.78, -0.78, 0.48, -0.48, 0] : [0, -0.55, 0.55, -0.88, 0.88];
  let safety;
  for (const start of starts) {
    for (const ball of targets) {
      const d = distance(start, ball), center = angle(start, ball);
      for (const offset of offsets) {
        const dir = center + Math.asin(Math.min(1, diameter / d) * offset);
        const t = d * Math.cos(dir - center) - diameter * Math.sqrt(1 - offset * offset);
        const dx = Math.cos(dir), dz = Math.sin(dir);
        const end = { x: start.x + t * dx, z: start.z + t * dz };
        if (!inside(end) || !clear(start, end, ball)) continue;
        const nx = (ball.x - end.x) / diameter, nz = (ball.z - end.z) / diameter;
        const normal = dx * nx + dz * nz;
        const run = opening ? 1.15 : 0.78;
        const leave = { x: clamp(end.x + run * (dx - normal * nx), R - halfW, halfW - R),
          z: clamp(end.z + run * (dz - normal * nz), R - halfH, halfH - R) };
        const hidden = opponent.length && opponent.every(b =>
          blockers.some(o => o !== ball && obstructs(leave, b, o, diameter)));
        const scratch = pockets.some(p => obstructs(end, leave, p, p.captureR + 0.01));
        const separation = distance(leave, ball);
        const cost = 0.45 * d + 0.32 * Math.abs(offset) + (scratch ? 2 : 0) +
          positionWeight * (0.25 * Math.abs(leave.x) - separation - (hidden ? 0.8 : 0)) -
          (opening ? 0.8 * Math.abs(offset) : 0);
        if (!safety || cost < safety.cost) safety = { cost, start, dir, ball, d, offset };
      }
    }
  }
  const type = opening ? 'break' : safetyProb ? 'safety' : 'pot';
  if (safety) {
    const { start, dir, ball, d, offset } = safety;
    const power = opening ? 0.54 - 0.14 * spinSkill : (snooker ? 0.18 : 0.27) + 0.065 * d;
    return shot(type, start, dir, power, ball, null, offset * 0.42 * spinSkill, -0.24 * spinSkill, 0.45);
  }

  // Snookered: reflect the object across each cushion's center-contact line.
  const start = starts[0];
  let kick;
  for (const ball of targets) {
    for (const axis of ['x', 'z']) {
      const other = axis === 'x' ? 'z' : 'x';
      for (const sign of [-1, 1]) {
        const edge = sign * ((axis === 'x' ? halfW : halfH) - R);
        const span = 2 * edge - start[axis] - ball[axis];
        if (Math.abs(span) < 1e-6) continue;
        const fraction = (edge - start[axis]) / span;
        const bank = { [axis]: edge, [other]: start[other] + fraction * (ball[other] - start[other]) };
        if (pockets.some(p => distance(p, bank) < p.captureR + R)) continue;
        if (!clear(start, bank, null) || !clear(bank, ball, ball)) continue;
        const path = distance(start, bank) + distance(bank, ball);
        if (!kick || path < kick.path) kick = { path, ball, bank };
      }
    }
  }
  const target = kick?.ball ?? targets[0];
  return shot(type, start, angle(start, kick?.bank ?? target), kick ? 0.48 : 0.36, target);
}
