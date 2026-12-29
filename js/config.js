// Shared constants & initial rack geometry for 3D American 8-Ball Billiard Game
// Owned by scaffold (read-only contract for codex1, codex2, agy)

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
  AIM: 'aim',
  TOP: 'top',
  FREE: 'free',
};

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

export function getInitialRackPositions() {
  const positions = [{ id: 0, x: CUE_START.x, z: CUE_START.z }];
  const spacing = BALL_RADIUS * 2.012;
  const dx = spacing * Math.sqrt(3) / 2;
  let idx = 0;
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col <= row; col++) {
      const id = RACK_ORDER[idx++];
      const x = FOOT_SPOT.x + row * dx;
      const z = (col - row / 2) * spacing;
      positions.push({ id, x, z });
    }
  }
  return positions;
}
