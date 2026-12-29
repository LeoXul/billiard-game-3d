// Playing surface, equipment and rack geometry. Distances are in metres.

function tournamentTable(spec) {
  const halfW = spec.tableW / 2, halfH = spec.tableH / 2;
  const pockets = Array.from({ length: 6 }, (_, id) => {
    const sx = id % 3 - 1, sz = id < 3 ? -1 : 1, isSide = sx === 0;
    const x = sx * halfW, z = sz * halfH;
    // The pocket centres mark the rail intersections. The wells sit behind
    // the noses, with a deeper shelf behind the rounded snooker jaws.
    const shelf = spec.variant === 'snooker' ? spec.knuckleR : isSide ? 0.012 : 0;
    const offset = isSide ? shelf : shelf / Math.SQRT2;
    return Object.freeze({ id, x, z, isSide, corner: !isSide,
      mouth: isSide ? spec.pocketMouthSide : spec.pocketMouthCorner,
      captureR: isSide ? spec.pocketCaptureSide : spec.pocketCaptureCorner,
      knuckleR: spec.knuckleR, dropX: x + sx * offset, dropZ: z + sz * offset });
  });
  // The diagonal mouth spans two perpendicular rails.
  return Object.freeze({ ...spec, halfW, halfH, pockets: Object.freeze(pockets),
    cornerMouth: spec.pocketMouthCorner / Math.SQRT2, sideMouthHalf: spec.pocketMouthSide / 2 });
}

const pool = tournamentTable({
  variant: '8ball', tableW: 2.54, tableH: 1.27, ballCount: 16, ballRadius: 0.028575, ballMass: 0.170,
  pocketMouthCorner: 0.114, pocketMouthSide: 0.127, pocketCaptureCorner: 0.059, pocketCaptureSide: 0.063,
  knuckleR: 0.013, cushionCorBase: 0.83, cushionCorFast: 0.76, // K66
  muSlide: 0.20, muRoll: 0.014, muSpin: 0.044, napBias: 0, // Simonis 860
  headStringX: -0.635, cueStart: Object.freeze({ x: -0.635, z: 0 }),
  footSpot: Object.freeze({ x: 0.635, z: 0 }), baulkX: null, dRadius: 0, spots: Object.freeze({}),
});

// Backward-compatible WPA 9 ft defaults.
export const { ballRadius: BALL_RADIUS, tableW: TABLE_W, tableH: TABLE_H, halfW: HALF_W, halfH: HALF_H,
  pocketCaptureCorner: POCKET_CAPTURE_R_CORNER, pocketCaptureSide: POCKET_CAPTURE_R_SIDE,
  pockets: POCKETS, headStringX: HEAD_STRING_X, cueStart: CUE_START, footSpot: FOOT_SPOT } = pool;
export const POCKET_R = pool.pocketMouthCorner / 2;
export const BOTTLE_DEFAULT_RADIUS = 0.036;
export const BOTTLE_DEFAULT_HEIGHT = 0.23;

export const SHOT_SPEED_MIN = 0.45;
export const SHOT_SPEED_MAX = 6.2;
export const ELEVATION_LIMITS = Object.freeze({
  min: 0, max: 75, defaultDeg: 0, masseThresholdDeg: 5, jumpThresholdDeg: 30,
});

export function speedFromPower(power01, maxSpeed = SHOT_SPEED_MAX) {
  const power = (Math.max(0.05, Math.min(1, power01)) - 0.05) / 0.95;
  return SHOT_SPEED_MIN + Math.max(0, maxSpeed - SHOT_SPEED_MIN) * power * (0.85 + 0.15 * power);
}

export const GAME_MODES = {
  AI: 'ai',
  PVP: 'pvp',
  PRACTICE: 'practice',
};

export const CAMERA_MODES = {
  FPV: 'fpv',
  AIM: 'aim',
  TOP: 'top',
  FREE: 'free',
};

export const GAME_VARIANTS = { EIGHT_BALL: '8ball', SNOOKER: 'snooker' };

export const RANK_TIERS = [
  { id: 'bronze', label: '青铜', minPoints: 0, color: '#cd925e', icon: '🥉' },
  { id: 'silver', label: '白银', minPoints: 300, color: '#cbd5e1', icon: '🥈' },
  { id: 'gold', label: '黄金', minPoints: 700, color: '#facc15', icon: '🥇' },
  { id: 'platinum', label: '铂金', minPoints: 1300, color: '#5eead4', icon: '🏅' },
  { id: 'diamond', label: '钻石', minPoints: 2100, color: '#7dd3fc', icon: '💎' },
  { id: 'master', label: '147宗师', minPoints: 3200, color: '#e9b5ff', icon: '👑' },
];

export function getRankTier(points) {
  return RANK_TIERS.findLast(tier => points >= tier.minPoints) ?? RANK_TIERS[0];
}

export const ACHIEVEMENTS = [
  { id: 'first_pot', title: '首次进球', desc: '首次合法打进一颗目标球', icon: '🎱', points: 30 },
  { id: 'streak_3', title: '三连清台', desc: '连续三杆进球', icon: '🔥', points: 60 },
  { id: 'streak_5', title: '五连炸裂', desc: '连续五杆进球', icon: '💥', points: 120 },
  { id: 'masse_bottle', title: '弧线绕瓶大师', desc: '在弧线绕瓶挑战中绕过酒瓶进球', icon: '🌀', points: 100 },
  { id: 'jump_bottle', title: '跳球越障大师', desc: '在跳球越瓶挑战中越过酒瓶进球', icon: '🚀', points: 100 },
  { id: 'snooker_30', title: '斯诺克单杆破30', desc: '斯诺克单杆达到 30 分', icon: '⭐', points: 80 },
  { id: 'snooker_50', title: '斯诺克单杆破50', desc: '斯诺克单杆达到 50 分', icon: '🌟', points: 150 },
  { id: 'chalk_master', title: '巧粉达人', desc: '满巧粉状态下合法进球', icon: '🧊', points: 40 },
  { id: 'spotlight_clutch', title: '聚光灯绝杀', desc: '在聚光灯下打进关键球', icon: '🔦', points: 120 },
  { id: 'online_first_win', title: '联机首胜', desc: '首次赢得联机对局', icon: '🏆', points: 100 },
  { id: 'party_king', title: '派对整活王', desc: '在派对模式中合法进球', icon: '🎉', points: 70 },
  { id: 'challenge_clear', title: '残局挑战者', desc: '完成一次残局挑战', icon: '🎯', points: 90 },
];

export const QUICK_CHAT_PHRASES = [
  { id: 'nice_shot', text: '好球！' },
  { id: 'great_escape', text: '神仙解球' },
  { id: 'go_easy', text: '手下留情' },
  { id: 'rematch', text: '再来一局' },
  { id: 'beautiful', text: '漂亮！' },
];

export const AVATAR_OPTIONS = ['🎱', '🕶️', '👑', '🔥', '🍸', '🦊', '🐉', '💎'];

export const AI_DIFFICULTIES = {
  ROOKIE: 'rookie', AMATEUR: 'amateur', PRO: 'pro', MASTER: 'master',
};
export const AI_DIFFICULTY_PROFILES = {
  rookie: {
    id: 'rookie', name: '新手', label: '新手', aimNoiseRad: 0.048, powerNoise: 0.19,
    spinSkill: 0, safetyProb: 0, maxCutAngleDeg: 30, positionWeight: 0, thinkDelayMs: 480,
  },
  amateur: {
    id: 'amateur', name: '业余', label: '业余', aimNoiseRad: 0.024, powerNoise: 0.11,
    spinSkill: 0.24, safetyProb: 0.15, maxCutAngleDeg: 48, positionWeight: 0.18, thinkDelayMs: 650,
  },
  pro: {
    id: 'pro', name: '职业', label: '职业', aimNoiseRad: 0.009, powerNoise: 0.055,
    spinSkill: 0.68, safetyProb: 0.48, maxCutAngleDeg: 64, positionWeight: 0.52, thinkDelayMs: 850,
  },
  master: {
    id: 'master', name: '大师', label: '大师', aimNoiseRad: 0.0028, powerNoise: 0.02,
    spinSkill: 1, safetyProb: 0.78, maxCutAngleDeg: 77, positionWeight: 0.85, thinkDelayMs: 1050,
  },
};

export const CUES = [
  {
    id: 'house', name: '酒吧公杆', tag: '均衡入门', maxSpeed: 5.8, aimLength: 0.75,
    deflectionLength: 0.22, tangentLength: 0.12, spinControl: 0.72, swayFactor: 1.25,
    squirt: 0.042, chalkRetention: 0.85,
    style: { buttColor: '#5b341c', shaftColor: '#e7d3ad', wrapColor: '#1d1d22',
      ringColor: '#c89d54', tipColor: '#3b6aa0', metallic: 0.18 },
  },
  {
    id: 'carbon_break', name: '碳纤维冲球杆', tag: '暴力开球', maxSpeed: 7.8, aimLength: 0.95,
    deflectionLength: 0.26, tangentLength: 0.16, spinControl: 0.80, swayFactor: 1.05,
    squirt: 0.012, chalkRetention: 0.90,
    style: { buttColor: '#14171d', shaftColor: '#222730', wrapColor: '#0c0e12',
      ringColor: '#38bdf8', tipColor: '#64748b', metallic: 0.55 },
  },
  {
    id: 'pro_maple', name: '职业枫木杆', tag: '精准加塞', maxSpeed: 6.4, aimLength: 1.55,
    deflectionLength: 0.48, tangentLength: 0.28, spinControl: 1, swayFactor: 0.72,
    squirt: 0.024, chalkRetention: 1.00,
    style: { buttColor: '#2d1810', shaftColor: '#f2dfbc', wrapColor: '#27211d',
      ringColor: '#e5c158', tipColor: '#2563eb', metallic: 0.32 },
  },
  {
    id: 'master_custom', name: '大师定制杆', tag: '超长瞄准', maxSpeed: 6.9, aimLength: 2.40,
    deflectionLength: 0.78, tangentLength: 0.44, spinControl: 1.15, swayFactor: 0.45,
    squirt: 0.016, chalkRetention: 1.15,
    style: { buttColor: '#1a1118', shaftColor: '#f6e7c8', wrapColor: '#3b1d2a',
      ringColor: '#f5d061', tipColor: '#0ea5e9', metallic: 0.48 },
  },
  {
    id: 'ash_snooker', name: '斯诺克白蜡杆', tag: '斯诺克专精', maxSpeed: 6.1, aimLength: 2.10,
    deflectionLength: 0.65, tangentLength: 0.36, spinControl: 1.10, swayFactor: 0.52,
    squirt: 0.018, chalkRetention: 1.10,
    style: { buttColor: '#181512', shaftColor: '#efe1bf', wrapColor: '#4a2512',
      ringColor: '#d4af37', tipColor: '#1d4ed8', metallic: 0.38 },
  },
];
export const CUE_MAP = Object.fromEntries(CUES.map(cue => [cue.id, cue]));
export function getCueById(id) {
  return Object.hasOwn(CUE_MAP, id) ? CUE_MAP[id] : CUE_MAP.pro_maple;
}

// Authentic pool ball colors (0 = cue ball, 1-7 = solids, 8 = black 8, 9-15 = stripes)
export const BALL_COLORS = {
  0:  '#f4f1e8',
  1:  '#e8b923',
  2:  '#1d4ed8',
  3:  '#dc2626',
  4:  '#6d28d9',
  5:  '#ea580c',
  6:  '#15803d',
  7:  '#881337',
  8:  '#0b0c0e',
  9:  '#e8b923',
  10: '#1d4ed8',
  11: '#dc2626',
  12: '#6d28d9',
  13: '#ea580c',
  14: '#15803d',
  15: '#881337',
};

// Legal WPA 8-ball rack: 8-ball in center (row 2 col 1), one solid (5) & one stripe (12) on back corners
export const RACK_ORDER = [
  1,
  9, 2,
  10, 8, 3,
  11, 7, 14, 4,
  5, 13, 15, 6, 12,
];

export function isSolid(id) {
  return id >= 1 && id <= 7;
}

export function isStripe(id) {
  return id >= 9 && id <= 15;
}

export function getBallGroup(id) {
  if (isSolid(id)) return 'solid';
  if (isStripe(id)) return 'stripe';
  if (id === 8) return 'eight';
  return 'cue';
}

export const SNOOKER_TABLE_W = 3.569;
export const SNOOKER_TABLE_H = 1.778;
export const SNOOKER_BAULK_X = -1.0475; // 737 mm in from the baulk cushion
export const SNOOKER_D_RADIUS = 0.292;
export const SNOOKER_SPOTS = Object.freeze({
  yellow: Object.freeze({ x: SNOOKER_BAULK_X, z: -SNOOKER_D_RADIUS }),
  green: Object.freeze({ x: SNOOKER_BAULK_X, z: SNOOKER_D_RADIUS }),
  brown: Object.freeze({ x: SNOOKER_BAULK_X, z: 0 }),
  blue: Object.freeze({ x: 0, z: 0 }),
  pink: Object.freeze({ x: SNOOKER_TABLE_W / 4, z: 0 }),
  black: Object.freeze({ x: SNOOKER_TABLE_W / 2 - 0.324, z: 0 }),
});
const snooker = tournamentTable({
  variant: 'snooker', tableW: SNOOKER_TABLE_W, tableH: SNOOKER_TABLE_H,
  ballCount: 22, ballRadius: 0.02625, ballMass: 0.142,
  pocketMouthCorner: 0.088, pocketMouthSide: 0.094, pocketCaptureCorner: 0.045, pocketCaptureSide: 0.047,
  knuckleR: 0.024, cushionCorBase: 0.85, cushionCorFast: 0.79, // L77
  muSlide: 0.19, muRoll: 0.010, muSpin: 0.038, napBias: 0.0022, // Strachan 6811, baulk to black
  headStringX: SNOOKER_BAULK_X, baulkX: SNOOKER_BAULK_X, dRadius: SNOOKER_D_RADIUS,
  spots: SNOOKER_SPOTS, cueStart: Object.freeze({ x: SNOOKER_BAULK_X - 0.12, z: 0.06 }),
  footSpot: SNOOKER_SPOTS.pink,
});
export const { ballRadius: SNOOKER_BALL_RADIUS, pocketCaptureCorner: SNOOKER_POCKET_CAPTURE_R_CORNER,
  pocketCaptureSide: SNOOKER_POCKET_CAPTURE_R_SIDE } = snooker;

export const SNOOKER_RED_IDS = Array.from({ length: 15 }, (_, i) => i + 1);
export const SNOOKER_COLOR_IDS = [16, 17, 18, 19, 20, 21];
const colorNames = ['黄球', '绿球', '棕球', '蓝球', '粉球', '黑球'];
const colorHex = ['#eec114', '#0e783a', '#743b18', '#164cc4', '#ee6392', '#0a0b0e'];
export const SNOOKER_BALL_INFO = {
  0: { id: 0, name: '母球', color: '#f6f1e4', points: 0, isRed: false, isColor: false, spot: null },
};
for (const id of SNOOKER_RED_IDS) {
  SNOOKER_BALL_INFO[id] = { id, name: '红球', color: '#b4101a', points: 1,
    isRed: true, isColor: false, spot: null };
}
for (const [i, id] of SNOOKER_COLOR_IDS.entries()) {
  SNOOKER_BALL_INFO[id] = { id, name: colorNames[i], color: colorHex[i], points: i + 2,
    isRed: false, isColor: true, spot: Object.values(SNOOKER_SPOTS)[i] };
}

export function getVariantSpec(variant = '8ball') {
  return variant === GAME_VARIANTS.SNOOKER ? snooker : pool;
}

// The centre may lie on the line or the arc, irrespective of ball radius.
export function isInsideSnookerD(x, z, r = SNOOKER_BALL_RADIUS) {
  return x <= SNOOKER_BAULK_X && Math.hypot(x - SNOOKER_BAULK_X, z) <= SNOOKER_D_RADIUS + Number.EPSILON;
}

// Hash numeric and text seeds alike, then use a local Mulberry32 stream.
// Racking must never consume randomness used for AI or miscue rolls.
function rackRandom(seed) {
  let state = 2166136261;
  for (const char of String(seed)) state = Math.imul(state ^ char.codePointAt(0), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getInitialRackPositions(variant = '8ball', seed = null) {
  const spec = getVariantSpec(variant), isSnooker = spec === snooker;
  const positions = [{ id: 0, ...spec.cueStart }];
  const diameter = 2 * spec.ballRadius;
  const apex = spec.footSpot.x + (isSnooker ? diameter + 0.004 : 0);
  const order = isSnooker ? SNOOKER_RED_IDS : RACK_ORDER;
  // Jitter the pitch along both diagonals by ±0.3 mm about a 0.3 mm
  // clearance. Even opposing extremes cannot overlap adjacent balls.
  const random = seed === null ? null : rackRandom(seed);
  const left = [0], right = [0];
  const pitch = () => diameter + (random ? 0.0006 * random() : 0);
  for (let i = 1; i < 5; i++) {
    left.push(left[i - 1] + pitch());
    right.push(right[i - 1] + pitch());
  }
  let idx = 0;
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col <= row; col++) {
      const a = left[row - col], b = right[col];
      positions.push({ id: order[idx++], x: apex + (a + b) * Math.sqrt(3) / 2, z: (b - a) / 2 });
    }
  }
  if (isSnooker) {
    for (const id of SNOOKER_COLOR_IDS) positions.push({ id, ...SNOOKER_BALL_INFO[id].spot });
  }
  return positions;
}

const ball = (id, x, z) => ({ id, x, z, pocketed: false });
const bottle = (id, x, z, color = 'green') => ({ id, type: 'bottle', x, z, color,
  radius: BOTTLE_DEFAULT_RADIUS, height: BOTTLE_DEFAULT_HEIGHT });

// Shot hints assume the default pro_maple cue and a vertical spin setting of zero.
export const BOTTLE_CHALLENGES = [
  {
    id: 'bottle_masse', name: '弧线绕瓶 (Massé)', variant: '8ball',
    description: '向右平瞄，抬杆 52°、右塞 85%、力度 32%，绕过双瓶打进右上角袋。',
    recommendedElevation: 52, recommendedSpinX: 0.85,
    balls: [ball(0, 0.03, 0.32), ball(1, 0.95, -0.315), ball(8, 0.3, 0.344), ball(9, -0.87, -0.42)],
    obstacles: [bottle('masse-1', 0.35, 0.099), bottle('masse-2', 0.51, -0.011, 'amber')],
  },
  {
    id: 'bottle_jump', name: '跳球越瓶 (Jump)', variant: '8ball',
    description: '瞄准 3 号球中心，抬杆 58°、力度 75%，越过酒瓶直进右下角袋。',
    recommendedElevation: 58, recommendedSpinX: 0,
    balls: [ball(0, 0.16, -0.475), ball(3, 0.99, 0.355), ball(8, -0.74, -0.407), ball(9, -0.83, 0.38)],
    obstacles: [bottle('jump-1', 0.322, -0.313, 'amber')],
  },
  {
    id: 'bottle_8ball_combo', name: '双瓶夹击黑八', variant: '8ball',
    description: '穿过两瓶之间的窄道，抬杆 45°、力度 35%，直击黑八进左下角袋。',
    recommendedElevation: 45, recommendedSpinX: 0,
    balls: [ball(0, -0.3, -0.335), ball(8, -0.95, 0.315)],
    obstacles: [bottle('eight-1', -0.713, -0.048), bottle('eight-2', -0.587, 0.078, 'amber')],
  },
];

export const PARTY_CARDS = [
  { id: 'blind_shot', name: '盲打一杆', icon: '🕶️', desc: '本杆隐藏瞄准辅助线，全凭手感！' },
  { id: 'tipsy_vision', name: '微醺视野', icon: '🍺', desc: '本杆暖色微醺光晕 + 镜头轻晃！' },
  { id: 'golden_pocket', name: '黄金幸运袋', icon: '✨', desc: '随机一个袋口变为黄金袋，进洞双倍分/奖励继续击球！' },
  { id: 'super_cushion', name: '超级弹库', icon: '⚡', desc: '本杆库边弹性飙升至 0.95，翻袋神器！' },
  { id: 'free_chalk', name: '免费满巧粉', icon: '🧊', desc: '巧粉直接补满 100%，呼吸瞬间平稳！' },
];

export const CHALLENGE_PRESETS = [
  {
    id: 'rail_8ball_bank', name: '贴库黑八翻袋', variant: '8ball',
    description: '黑八贴顶库，母球被阻挡，必须精准翻袋绝杀',
    balls: [ball(0, -0.65, 0.08), ball(8, 0.22, -0.603), ball(9, 0.045, -0.536)],
  },
  {
    id: 'snooker_escape', name: '斯诺克极限解球', variant: 'snooker',
    description: '蓝球后做死斯诺克，一库解红球并防漏球',
    balls: [ball(0, -0.24, 0), ball(1, 1.12, 0), ball(19, 0, 0), ball(20, 0.88, -0.3), ball(21, 1.46, 0)],
  },
  {
    id: 'four_ball_clear', name: '一杆四球清彩', variant: 'snooker',
    description: '最后一颗红球配蓝粉黑三彩球，一杆清台绝杀',
    balls: [ball(0, -0.52, 0.16), ball(1, -1.15, -0.38), ball(19, 0, 0),
      ball(20, 0.89, 0.12), ball(21, 1.46, -0.22)],
  },
  {
    id: 'power_cluster_break', name: '底袋薄切绝杀', variant: '8ball',
    description: '长台 55° 极限薄切黑八入底袋，考验呼吸与加塞控制',
    // The ghost is one diameter behind the eight on the 45° pocket line.
    // From white the ghost is 1.48 m away at -10°.
    balls: [ball(0, -0.777926627, 0.3015881504), ball(8, 0.72, 0.085)],
  },
];

// Reject malformed links before they can put invalid bodies in the CCD solver.
export function isValidBallList(variant, balls) {
  const spec = getVariantSpec(variant);
  if (spec.variant !== variant || !Array.isArray(balls) || !balls.length || balls.length > spec.ballCount) return false;
  const seen = new Set();
  for (const b of balls) {
    if (!b || !Number.isInteger(b.id) || b.id < 0 || b.id >= spec.ballCount || seen.has(b.id) ||
        !Number.isFinite(b.x) || !Number.isFinite(b.z) ||
        (b.pocketed !== undefined && typeof b.pocketed !== 'boolean')) return false;
    if (!b.pocketed && (Math.abs(b.x) > spec.halfW + 0.005 || Math.abs(b.z) > spec.halfH + 0.005 ||
        balls.some(o => o && seen.has(o.id) && !o.pocketed &&
          Math.hypot(o.x - b.x, o.z - b.z) < 2 * spec.ballRadius - 1e-7))) return false;
    seen.add(b.id);
  }
  return true;
}

function isValidObstacleList(obstacles) {
  if (!Array.isArray(obstacles)) return false;
  const ids = new Set();
  for (const o of obstacles) {
    if (!o || typeof o.id !== 'string' || !o.id || ids.has(o.id) || o.type !== 'bottle' ||
        !Number.isFinite(o.x) || !Number.isFinite(o.z) ||
        [o.radius, o.height].some(n => n !== undefined && (!Number.isFinite(n) || n <= 0)) ||
        (o.clearHeight != null && (!Number.isFinite(o.clearHeight) || o.clearHeight < 0)) ||
        (o.color !== undefined && typeof o.color !== 'string') ||
        (o.knocked !== undefined && typeof o.knocked !== 'boolean')) return false;
    ids.add(o.id);
  }
  return true;
}

function challengePayload({ v, variant, seed = null, balls, title, obstacles }) {
  if (v !== 1 || !isValidBallList(variant, balls) ||
      (obstacles !== undefined && !isValidObstacleList(obstacles)) ||
      (seed !== null && !Number.isFinite(seed) && typeof seed !== 'string') ||
      (title !== undefined && typeof title !== 'string')) return null;
  return { v, variant, seed, balls: balls.map(({ id, x, z, pocketed = false }) => ({ id, x, z, pocketed })),
    ...(obstacles === undefined ? {} : { obstacles }),
    ...(title === undefined ? {} : { title }) };
}

export function encodeChallenge(payload) {
  const data = challengePayload({ v: 1, ...payload });
  if (!data) throw new TypeError('Invalid challenge');
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export function decodeChallenge(code) {
  if (typeof code !== 'string' || !/^[\w-]+$/.test(code)) return null;
  try {
    const binary = atob(code.replaceAll('-', '+').replaceAll('_', '/'));
    const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
    return challengePayload(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
  } catch {
    return null;
  }
}
