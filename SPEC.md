# 3D American 8-Ball Billiard Game — Parallel Agent Contract (SPEC.md)

## Tech Stack & Zero-CDN Rule
- 100% local ES modules via `./vendor/` (already copied):
  - `three` -> `./vendor/three.module.js`
  - `three/addons/` -> `./vendor/three-addons/`
  - `animejs` -> `./vendor/animejs/index.js`
  - `tween` -> `./vendor/tween.esm.js`
  - `./vendor/ammo.js` -> UMD global `Ammo()` loaded dynamically by `js/physics.js`
- **Zero external URLs, zero CDN fonts, zero external images.**
- Shared constants live in `js/config.js` (DO NOT modify `js/config.js`).

## Strict File Ownership (3 Parallel Agents)
1. **`codex1`** owns ONLY:
   - `js/physics.js`
   - `js/rules.js`
2. **`codex2`** owns ONLY:
   - `js/controls.js`
   - `js/audio.js`
   - `js/app.js`
3. **`agy`** owns ONLY:
   - `js/textures.js`
   - `js/table.js`
   - `index.html`
   - `styles.css`

---

## Module Contracts

### 1. `js/physics.js` (owned by `codex1`)
Exports: `export async function createPhysicsWorld()`

- Loads `./vendor/ammo.js` cleanly (injects `<script src="./vendor/ammo.js">` if `window.Ammo` is not yet defined, then awaits `window.Ammo()`).
- Creates a 16-ball rigid-body Ammo.js world on a flat bed (`y = 0`, ball centers at `y = BALL_RADIUS`) with 6 segmented cushion walls leaving pocket openings at `POCKETS`.
- Fixed-timestep accumulator (`FIXED_DT = 1 / 240`, max 10 substeps per `step(dt)`).
- Realistic cloth rolling drag, spin/english coupling (follow/draw/side-spin), cushion restitution (~0.82), ball-to-ball restitution (~0.95), and crisp rest threshold (`linSpeed < 0.014 && angSpeed < 0.14` -> snap to 0) so balls settle cleanly.
- Pocket capture: when an active ball's 2D distance to a pocket center `<= pocket.captureR`, mark `dropping = true`, disable its physics collision, smoothly animate `y` dropping from `BALL_RADIUS` to `-0.085` over ~0.35s while pulling toward pocket center, then mark `pocketed = true, dropping = false`.
- Shot telemetry tracked per shot: `firstContactBallId` (first non-0 ball hit by ball 0), `pocketedIds` (array of ball ids pocketed during this shot, including 0 if scratched), `cushionHit` (boolean: any ball hit a cushion after first contact or during break), `cueScratched` (boolean).

Returned object methods:
- `resetRack()`
- `shootCueBall(angleRad, power01, spinX = 0, spinY = 0)` -> `{ speed }`
  - `angleRad`: radians in XZ plane, direction `(Math.cos(angleRad), Math.sin(angleRad))`.
  - `power01`: clamped `[0.05, 1.0]`.
  - `spinX`: `[-1, 1]` (left/right english), `spinY`: `[-1, 1]` (draw < 0, follow > 0).
- `step(dt, onEvent)`
  - `onEvent` optional callback: `({ type: 'ball'|'cushion'|'pocket', intensity: 0..1, ballA, ballB, pocketId, x, z })`.
- `isMoving()` -> `boolean` (true if any active ball has speed > 0 or is currently dropping)
- `getBallStates()` -> array of 16 objects sorted by `id` 0..15:
  `{ id, x, y, z, qx, qy, qz, qw, pocketed, dropping, speed }`
- `getBall(id)` -> single ball state object
- `getShotTelemetry()` -> `{ firstContactBallId, pocketedIds, cushionHit, cueScratched }`
- `canPlaceCueBall(x, z, kitchenOnly = false)` -> `boolean`
- `placeCueBall(x, z)` -> `boolean`
- `raycastAim(angleRad)` -> returns null if cue ball is pocketed, else:
  `{ hitType: 'ball'|'cushion', cueX, cueZ, contactX, contactZ, cueDirX, cueDirZ, hitBallId: number|null, hitBallX: number|null, hitBallZ: number|null, objectDirX: number|null, objectDirZ: number|null, tangentDirX: number|null, tangentDirZ: number|null, distance: number }`

---

### 2. `js/rules.js` (owned by `codex1`)
Exports: `export function createRulesEngine(initialMode = 'ai')`

Returned object methods:
- `reset(mode?)`
- `getState()` -> plain object:
  `{ mode, currentPlayer, groups: { 1: null|'solid'|'stripe', 2: null|'solid'|'stripe' }, isBreakShot, ballInHand, kitchenOnly, gameOver, winner, winReason, foulReason, turnMessage, shotCount, remainingSolids: number[], remainingStripes: number[], eightPocketed: boolean, legalTargets: number[] }`
- `evaluateShot(telemetry, ballStates)` -> `{ state, message, isFoul, gameOver }`
  - Implements full American 8-Ball rules:
    - Break shot: 8-ball without scratch = win; 8-ball + scratch = loss; scratch on break = foul + opponent ball-in-hand behind head string (`kitchenOnly = true`). Table stays open after break.
    - Open table: first legal non-8 ball pocketed assigns `'solid'` (1–7) or `'stripe'` (9–15) to `currentPlayer`.
    - Foul: scratch, no ball hit, wrong group hit first, or neither pocketed nor cushion hit. Gives opponent `ballInHand = true` (in `'practice'` mode, Player 1 keeps turn & gets `ballInHand = true` on scratch).
    - 8-ball: legal pocket when `legalTargets` is `[8]` and no foul => win; early 8-ball or scratch on 8-ball => loss (in `'practice'` mode, announce finish).
    - Turn retention: legal shot that pockets at least one of `currentPlayer`'s target balls keeps turn; otherwise switches player (in `'practice'` mode, always stays Player 1).
- `consumeBallInHand()` -> clears `ballInHand` and `kitchenOnly`.
- `computeAIShot(physics)` -> `{ placeCue: { x, z } | null, angleRad, power01, spinX, spinY, targetBallId: number|null, pocketId: number|null }`
  - Evaluates legal target balls & all 6 pockets, checks line-of-sight obstructions, cut angle, and distance, adds subtle human-like aim variance, handles break shot & ball-in-hand placement, and always returns a safe valid shot (never null/NaN).

---

### 3. `js/textures.js` & `js/table.js` (owned by `agy`)
- `js/textures.js`: procedural Canvas/Data textures for emerald baize felt, lacquered wood frame, maple cue wood, glossy 1–15 solid/stripe numbered balls + crisp Black-8 + 6-red-dot cue ball, radial contact shadow, and PMREM studio environment. (May reference techniques from `/workspace/billiard-anim-agy/js/textures.js`.)
- `js/table.js` exports: `export function createBilliardScene(scene, renderer)`
  - Builds dark billiards club environment, lighting + shadows, emerald baize playing surface with subtle head-string line & foot spot, beveled K66 felt cushions, rounded dark wood rails with inlaid diamond sights, 6 deep black recessed pockets.
  - Builds 16 glossy ball meshes + 16 grounded contact shadow planes.
  - Builds tapered maple cue stick (`cueGroup`): tip at local origin, shaft along `-X`.
  - Builds 3D aiming guide (`aimGroup`): glowing dashed cue-to-ghost line, translucent white ghost ball, object-ball predicted direction line, subtle cue-ball tangent line.
  - Builds ball-in-hand `placementRing` mesh on `y = 0.002`.
  - Returns:
    `{ tableGroup, ballMeshes, shadowMeshes, cueGroup, aimGroup, placementRing, updateBalls(ballStates), updateCue(cueState), updateAim(aimData, visible), updatePlacementRing(x, z, valid, visible) }`
    - `cueState`: `{ visible: boolean, cueX: number, cueZ: number, angleRad: number, pullback: number, spinX: number, spinY: number }`
    - `aimData`: result from `physics.raycastAim(angleRad)` or `null`.

---

### 4. `index.html` & `styles.css` (owned by `agy`)
Required DOM IDs (used by `codex2` in `js/controls.js` & `js/app.js`):
- `#webgl-canvas` (full-viewport WebGL canvas)
- `#loading-overlay` (hidden once initialized)
- `#p1-card`, `#p1-name`, `#p1-group`, `#p1-balls` (container for remaining ball dots)
- `#p2-card`, `#p2-name`, `#p2-group`, `#p2-balls`
- `#turn-banner` (compact center turn status text)
- `#mode-select` (`<select>` with options `ai`="人机对战", `pvp`="双人同屏", `practice`="自由练习")
- `#btn-camera` (cycles camera mode, text shows current mode)
- `#btn-audio` (toggles mute)
- `#btn-restart` (restarts game)
- `#btn-help` & `#help-modal` + `#btn-help-close` (controls cheat-sheet modal)
- `#spin-pad` (circular interactive cue-ball tip-offset pad), `#spin-dot` (red dot indicator inside pad), `#btn-spin-reset`
- `#power-bar` (interactive power track), `#power-fill` (filled bar), `#power-label` (percentage text), `#btn-shoot` (click/tap to shoot button)
- `#toast-banner` (floating animated status/foul/group toast)
- `#gameover-modal`, `#gameover-title`, `#gameover-desc`, `#btn-play-again`

Must include exact `importmap`:
```html
<script type="importmap">
{
  "imports": {
    "three": "./vendor/three.module.js",
    "three/addons/": "./vendor/three-addons/",
    "animejs": "./vendor/animejs/index.js",
    "tween": "./vendor/tween.esm.js"
  }
}
</script>
```
And load `<script type="module" src="./js/app.js"></script>`.

---

### 5. `js/audio.js`, `js/controls.js`, `js/app.js` (owned by `codex2`)
- `js/audio.js` exports: `export function createAudioEngine()`
  - `{ unlock(), setMuted(m), isMuted(), playCueStrike(power01), playBallClack(intensity), playCushionThud(intensity), playPocketDrop(intensity) }`
- `js/controls.js` exports: `export function createControls({ canvas, camera, physics, rules, sceneApi, audio, onShoot })`
  - Handles mouse/touch drag aiming, Shift fine-aim, A/D & Left/Right arrow aiming, `#power-bar` drag, Spacebar hold-and-release shot, `#btn-shoot` click, `#spin-pad` drag + `#btn-spin-reset`, ball-in-hand table placement raycasting, and Tween.js camera mode transitions (`'aim'` / `'top'` / `'free'` with OrbitControls).
  - Returns `{ update(dt), setCameraMode(mode), getCameraMode(), getAimState(), setAimAngle(rad), triggerCueStrikeAnim(power01, cb), syncForNewTurn(), dispose() }`.
- `js/app.js`:
  - Initializes renderer, scene, physics, rules, audio, controls; hides `#loading-overlay`.
  - Runs `requestAnimationFrame` loop; updates HUD & ball icons; handles AI turn automatically; exposes `window.__game`:
    `{ ready: true, getState(), shoot(angleRad, power01, spinX, spinY), stepPhysics(seconds), setMode(mode), setCamera(mode), reset() }`.
