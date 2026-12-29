import {
  BALL_RADIUS as R, CUE_START, FOOT_SPOT, GAME_MODES, HALF_H, HALF_W,
  HEAD_STRING_X, POCKETS, getBallGroup, isSolid,
} from './config.js';

const DIAMETER = 2 * R;
const SOLIDS = [1, 2, 3, 4, 5, 6, 7];
const STRIPES = [9, 10, 11, 12, 13, 14, 15];

export function createRulesEngine(initialMode = 'ai') {
  let state;
  const name = player => state.mode === GAME_MODES.AI && player === 2 ? '电脑' : '玩家 ' + player;

  function targets() {
    if (state.gameOver) return [];
    const group = state.groups[state.currentPlayer];
    const ids = group === 'solid' ? state.remainingSolids : group === 'stripe' ?
      state.remainingStripes : [...state.remainingSolids, ...state.remainingStripes];
    return ids.length ? ids : [8];
  }

  function reset(mode = state?.mode ?? initialMode) {
    state = {
      mode, currentPlayer: 1, groups: { 1: null, 2: null }, isBreakShot: true,
      ballInHand: false, kitchenOnly: false, gameOver: false, winner: null,
      winReason: '', foulReason: '', turnMessage: '玩家 1 开球', shotCount: 0,
      remainingSolids: [...SOLIDS], remainingStripes: [...STRIPES], eightPocketed: false,
    };
  }

  function getState() {
    return { ...state, groups: { ...state.groups }, legalTargets: [...targets()],
      remainingSolids: [...state.remainingSolids], remainingStripes: [...state.remainingStripes] };
  }

  function consumeBallInHand() {
    state.ballInHand = state.kitchenOnly = false;
    if (!state.gameOver) state.turnMessage = name(state.currentPlayer) + ' 击球';
  }

  function evaluateShot(telemetry, ballStates = []) {
    if (state.gameOver) {
      return { state: getState(), message: state.winReason, isFoul: !!state.foulReason, gameOver: true };
    }
    // Legality is fixed before the shot, including when the last group ball and 8 fall together.
    const legal = targets();
    const { currentPlayer: player, isBreakShot: opening, mode } = state;
    const practice = mode === GAME_MODES.PRACTICE;
    const opponent = 3 - player;
    const { firstContactBallId: first, pocketedIds: sunk = [], cushionHit } = telemetry;
    const scratch = telemetry.cueScratched || sunk.includes(0);
    const down = new Set(sunk);
    for (const b of ballStates) if (b.pocketed || b.dropping) down.add(b.id);
    state.remainingSolids = state.remainingSolids.filter(id => !down.has(id));
    state.remainingStripes = state.remainingStripes.filter(id => !down.has(id));
    state.eightPocketed = down.has(8);
    state.shotCount++;
    state.isBreakShot = false;
    state.ballInHand = state.kitchenOnly = false;
    let foul = '';
    if (scratch) foul = '母球落袋';
    else if (!opening || !state.eightPocketed) {
      if (!first) foul = '未碰到目标球';
      else if (!legal.includes(first)) foul = first === 8 ? '先碰到黑 8' : '首碰球不合法';
      else if (!sunk.length && !cushionHit) foul = '未进球且未碰库';
    }

    let message;
    if (state.eightPocketed) {
      if (!opening && !legal.includes(8) && !scratch) foul = '提前打进黑 8';
      const reason = scratch ? '黑 8 与母球同时落袋' : foul || (opening ? '开球打进黑 8' : '合法打进黑 8');
      state.gameOver = true;
      state.winner = practice ? null : foul ? opponent : player;
      message = reason + (practice ? '，练习结束' : '，' + name(state.winner) + ' 获胜');
      state.turnMessage = state.winReason = message;
    } else if (foul) {
      state.currentPlayer = practice ? 1 : opponent;
      state.ballInHand = !practice || scratch;
      state.kitchenOnly = opening && scratch;
      state.turnMessage = name(state.currentPlayer) + (state.kitchenOnly ? ' 在开球线后摆球' :
        state.ballInHand ? ' 自由摆球' : ' 继续击球');
      message = foul + '，' + state.turnMessage;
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
    state.foulReason = foul;
    return { state: getState(), message, isFoul: !!foul, gameOver: state.gameOver };
  }

  reset(initialMode);
  return {
    reset, getState, evaluateShot, consumeBallInHand,
    computeAIShot: physics => planShot(physics, getState()),
  };
}

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const angle = (a, b) => Math.atan2(b.z - a.z, b.x - a.x);
const noise = magnitude => (Math.random() * 2 - 1) * magnitude;
const inside = p => Math.abs(p.x) <= HALF_W - R && Math.abs(p.z) <= HALF_H - R &&
  POCKETS.every(h => distance(p, h) > h.captureR);

function planShot(physics, state) {
  const active = physics.getBallStates().filter(b => !b.pocketed && !b.dropping &&
    Number.isFinite(b.x) && Number.isFinite(b.z));
  const cue = active.find(b => b.id === 0);
  const objects = active.filter(b => b.id !== 0);
  const targets = objects.filter(b => state.legalTargets.includes(b.id));
  const placing = state.ballInHand || !cue;
  const canPlace = p => inside(p) && (!state.kitchenOnly || p.x <= HEAD_STRING_X) &&
    objects.every(b => distance(b, p) >= DIAMETER) &&
    physics.canPlaceCueBall(p.x, p.z, state.kitchenOnly);

  const starts = [];
  if (placing) {
    if (canPlace(CUE_START)) starts.push({ ...CUE_START });
    for (let x = state.kitchenOnly ? HEAD_STRING_X : HALF_W - 0.1; x > -HALF_W + R; x -= 0.18) {
      for (let z = -HALF_H + 0.1; z < HALF_H - R; z += 0.18) {
        if (canPlace({ x, z })) starts.push({ x, z });
      }
    }
  } else starts.push(cue);

  function shot(start, aim, power01, target = null, pocket = null, spinY = 0) {
    return { placeCue: placing && start ? { x: start.x, z: start.z } : null,
      angleRad: aim, power01, spinX: 0, spinY, targetBallId: target?.id ?? null,
      pocketId: pocket?.id ?? null };
  }

  if (state.isBreakShot || !targets.length || !starts.length) {
    const apex = targets.find(b => b.id === 1) ?? targets[0];
    const dir = angle(starts[0] ?? CUE_START, apex ?? FOOT_SPOT);
    return shot(starts[0], dir + noise(0.003), apex ? 0.95 : 0.3, apex);
  }

  // Project every other center onto the finite swept path, including both endpoints.
  function clear(a, b, target) {
    const x = b.x - a.x, z = b.z - a.z;
    const d2 = x * x + z * z || 1;
    function misses(point, radius) {
      const rx = point.x - a.x, rz = point.z - a.z;
      const t = Math.max(0, Math.min(1, (rx * x + rz * z) / d2));
      return (rx - t * x) ** 2 + (rz - t * z) ** 2 >= radius ** 2;
    }
    return objects.every(ball => ball === target || misses(ball, DIAMETER)) &&
      POCKETS.every(p => p === b || misses(p, p.captureR));
  }

  let best, cost = Infinity;
  for (const ball of targets) {
    for (const pocket of POCKETS) {
      const travel = distance(ball, pocket);
      if (travel <= pocket.captureR || !clear(ball, pocket, ball)) continue;
      const ux = (pocket.x - ball.x) / travel, uz = (pocket.z - ball.z) / travel;
      if (!pocket.corner && Math.abs(uz) < 0.46) continue;
      const ghost = { x: ball.x - DIAMETER * ux, z: ball.z - DIAMETER * uz };
      if (!inside(ghost)) continue;
      const positions = placing ? [...starts] : starts;
      if (placing) {
        // Include straight-in shots from behind the ghost, even for kitchen placements.
        let gap = 0.22;
        if (state.kitchenOnly && ux > 0) gap = Math.max(gap, (ghost.x - HEAD_STRING_X + 0.002) / ux);
        const p = { x: ghost.x - gap * ux, z: ghost.z - gap * uz };
        if (canPlace(p)) positions.push(p);
      }
      for (const start of positions) {
        const approach = distance(start, ghost);
        if (approach < 0.001) continue;
        const cosine = ((ghost.x - start.x) * ux + (ghost.z - start.z) * uz) / approach;
        if (cosine < 0.32) continue;
        const score = 1.8 * (1 - cosine) + 0.42 * approach + 0.65 * travel + 0.3 * approach * travel;
        if (score >= cost || !clear(start, ghost, ball)) continue;
        best = { start, ball, pocket, ghost, approach, travel, cosine };
        cost = score;
      }
    }
  }
  if (best) {
    const { start, ball, pocket, ghost, approach, travel, cosine } = best;
    const error = 0.0025 * cosine / (0.5 + approach * travel);
    const power = 0.1 + 0.06 * approach + (0.08 + 0.08 * travel) / cosine;
    return shot(start, angle(start, ghost) + noise(error), Math.min(0.83, power), ball, pocket, -0.08);
  }

  // Prefer a clear legal contact, checking both thin cuts if the center is blocked.
  let fallback;
  for (const start of starts) {
    for (const ball of targets) {
      const d = distance(start, ball);
      const center = angle(start, ball);
      for (const offset of [0, -0.55, 0.55, -0.9, 0.9]) {
        const dir = center + Math.asin(Math.min(1, DIAMETER / d) * offset);
        const t = d * Math.cos(dir - center) - DIAMETER * Math.sqrt(1 - offset * offset);
        const end = { x: start.x + t * Math.cos(dir), z: start.z + t * Math.sin(dir) };
        if (!clear(start, end, ball)) continue;
        const score = d + Math.abs(offset);
        if (score < cost) {
          cost = score;
          fallback = shot(start, dir + noise(0.001), 0.36 + 0.06 * d, ball);
        }
      }
    }
  }
  if (fallback) return fallback;

  // Snookered: reflect the object across each cushion's center-contact line.
  const start = starts[0];
  for (const ball of targets) {
    for (const axis of ['x', 'z']) {
      const other = axis === 'x' ? 'z' : 'x';
      for (const sign of [-1, 1]) {
        const edge = sign * ((axis === 'x' ? HALF_W : HALF_H) - R);
        const span = 2 * edge - start[axis] - ball[axis];
        if (Math.abs(span) < 1e-6) continue;
        const fraction = (edge - start[axis]) / span;
        const bank = { [axis]: edge, [other]: start[other] + fraction * (ball[other] - start[other]) };
        if (POCKETS.some(p => distance(p, bank) < p.captureR + R)) continue;
        if (!clear(start, bank, null) || !clear(bank, ball, ball)) continue;
        const path = distance(start, bank) + distance(bank, ball);
        if (path < cost) {
          cost = path;
          fallback = shot(start, angle(start, bank), 0.54, ball);
        }
      }
    }
  }
  return fallback ?? shot(start, angle(start, targets[0]), 0.42, targets[0]);
}
