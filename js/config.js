// Playing surface, equipment and rack geometry. Distances are in metres.

export const BALL_RADIUS = 0.028575; // Standard 57.15 mm pool ball radius (meters)
export const TABLE_W = 2.24;         // Playing surface X length (-1.12 to +1.12)
export const TABLE_H = 1.12;         // Playing surface Z width  (-0.56 to +0.56)
export const HALF_W = TABLE_W / 2;   // 1.12
export const HALF_H = TABLE_H / 2;   // 0.56

export const POCKET_R = 0.056;
export const POCKET_CAPTURE_R_CORNER = 0.068;
export const POCKET_CAPTURE_R_SIDE = 0.060;

export const POCKETS = [
  { id: 0, x: -HALF_W, z: -HALF_H,        corner: true,  captureR: POCKET_CAPTURE_R_CORNER },
  { id: 1, x: 0,       z: -HALF_H - 0.012, corner: false, captureR: POCKET_CAPTURE_R_SIDE },
  { id: 2, x: HALF_W,  z: -HALF_H,        corner: true,  captureR: POCKET_CAPTURE_R_CORNER },
  { id: 3, x: -HALF_W, z: HALF_H,         corner: true,  captureR: POCKET_CAPTURE_R_CORNER },
  { id: 4, x: 0,       z: HALF_H + 0.012, corner: false, captureR: POCKET_CAPTURE_R_SIDE },
  { id: 5, x: HALF_W,  z: HALF_H,         corner: true,  captureR: POCKET_CAPTURE_R_CORNER },
];

export const HEAD_STRING_X = -0.56;
export const CUE_START = { x: -0.56, z: 0 };
export const FOOT_SPOT = { x: 0.56, z: 0 };

export const SHOT_SPEED_MIN = 0.45;
export const SHOT_SPEED_MAX = 6.2;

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
    style: { buttColor: '#5b341c', shaftColor: '#e7d3ad', wrapColor: '#1d1d22',
      ringColor: '#c89d54', tipColor: '#3b6aa0', metallic: 0.18 },
  },
  {
    id: 'carbon_break', name: '碳纤维冲球杆', tag: '暴力开球', maxSpeed: 7.8, aimLength: 0.95,
    deflectionLength: 0.26, tangentLength: 0.16, spinControl: 0.80, swayFactor: 1.05,
    style: { buttColor: '#14171d', shaftColor: '#222730', wrapColor: '#0c0e12',
      ringColor: '#38bdf8', tipColor: '#64748b', metallic: 0.55 },
  },
  {
    id: 'pro_maple', name: '职业枫木杆', tag: '精准加塞', maxSpeed: 6.4, aimLength: 1.55,
    deflectionLength: 0.48, tangentLength: 0.28, spinControl: 1, swayFactor: 0.72,
    style: { buttColor: '#2d1810', shaftColor: '#f2dfbc', wrapColor: '#27211d',
      ringColor: '#e5c158', tipColor: '#2563eb', metallic: 0.32 },
  },
  {
    id: 'master_custom', name: '大师定制杆', tag: '超长瞄准', maxSpeed: 6.9, aimLength: 2.40,
    deflectionLength: 0.78, tangentLength: 0.44, spinControl: 1.15, swayFactor: 0.45,
    style: { buttColor: '#1a1118', shaftColor: '#f6e7c8', wrapColor: '#3b1d2a',
      ringColor: '#f5d061', tipColor: '#0ea5e9', metallic: 0.48 },
  },
  {
    id: 'ash_snooker', name: '斯诺克白蜡杆', tag: '斯诺克专精', maxSpeed: 6.1, aimLength: 2.10,
    deflectionLength: 0.65, tangentLength: 0.36, spinControl: 1.10, swayFactor: 0.52,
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

export const SNOOKER_TABLE_W = TABLE_W;
export const SNOOKER_TABLE_H = TABLE_H;
export const SNOOKER_BALL_RADIUS = 0.02625; // 52.5 mm diameter
export const SNOOKER_POCKET_CAPTURE_R_CORNER = 0.056;
export const SNOOKER_POCKET_CAPTURE_R_SIDE = 0.050;
export const SNOOKER_BAULK_X = -0.64;
export const SNOOKER_D_RADIUS = 0.185;
export const SNOOKER_SPOTS = {
  yellow: { x: SNOOKER_BAULK_X, z: SNOOKER_D_RADIUS },
  green: { x: SNOOKER_BAULK_X, z: -SNOOKER_D_RADIUS },
  brown: { x: SNOOKER_BAULK_X, z: 0 },
  blue: { x: 0, z: 0 },
  pink: { x: 0.52, z: 0 },
  black: { x: 0.92, z: 0 },
};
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
  if (variant === GAME_VARIANTS.SNOOKER) {
    return { variant, ballRadius: SNOOKER_BALL_RADIUS, ballCount: 22,
      pocketCaptureCorner: SNOOKER_POCKET_CAPTURE_R_CORNER, pocketCaptureSide: SNOOKER_POCKET_CAPTURE_R_SIDE,
      cornerMouth: 0.071, sideMouthHalf: 0.055 };
  }
  return { variant: '8ball', ballRadius: BALL_RADIUS, ballCount: 16,
    pocketCaptureCorner: POCKET_CAPTURE_R_CORNER, pocketCaptureSide: POCKET_CAPTURE_R_SIDE,
    cornerMouth: 0.084, sideMouthHalf: 0.066 };
}

// The centre may lie on the line or the arc, irrespective of ball radius.
export function isInsideSnookerD(x, z, r = SNOOKER_BALL_RADIUS) {
  return x <= SNOOKER_BAULK_X && Math.hypot(x - SNOOKER_BAULK_X, z) <= SNOOKER_D_RADIUS + Number.EPSILON;
}

export function getInitialRackPositions(variant = '8ball') {
  const snooker = variant === GAME_VARIANTS.SNOOKER;
  const start = snooker ? { x: SNOOKER_BAULK_X - 0.08, z: 0.06 } : CUE_START;
  const positions = [{ id: 0, ...start }];
  const spacing = snooker ? 2 * SNOOKER_BALL_RADIUS : BALL_RADIUS * 2.012;
  const apex = snooker ? SNOOKER_SPOTS.pink.x + spacing + 0.004 : FOOT_SPOT.x;
  const order = snooker ? SNOOKER_RED_IDS : RACK_ORDER;
  const dx = spacing * Math.sqrt(3) / 2;
  let idx = 0;
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col <= row; col++) {
      const id = order[idx++];
      const x = apex + row * dx;
      const z = (col - row / 2) * spacing;
      positions.push({ id, x, z });
    }
  }
  if (snooker) {
    for (const id of SNOOKER_COLOR_IDS) positions.push({ id, ...SNOOKER_BALL_INFO[id].spot });
  }
  return positions;
}
