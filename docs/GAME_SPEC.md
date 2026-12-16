# GAME_SPEC.md — Stack-Quake Foundry (`stack-quake-foundry`)

## 1. Overview & Player-First Design
- **Title:** Stack-Quake Foundry
- **Slug:** `stack-quake-foundry`
- **Genre:** Tactile Physics-Balance & Color-Weld Arcade Puzzler
- **Stack:** `TypeScript + Vite + Phaser 3` (100% procedural Canvas/Graphics visuals & Web Audio API SFX; zero external `.png`, `.mp3`, `.json`, or font assets).
- **Target Metrics:** 60 FPS desktop & mobile, `< 5 MB` production bundle, `< 3s` boot-to-action, `< 0.5s` instant retry.
- **Core Hook:** Drop molten alloy blocks onto a swaying magma barge, then slam a hydraulic hammer to fuse adjacent same-color blocks into dense ingots before the barge tips past `30°` into the lava.

---

## 2. Project Architecture
```text
stack-quake-foundry/
├── docs/
│   └── GAME_SPEC.md
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── .gitignore
└── src/
    ├── config.ts       # All gameplay, physics, palette, timing & difficulty constants
    ├── audio.ts        # 100% procedural Web Audio API synthesizer + mute toggle
    ├── portal.ts       # Poki / CrazyGames SDK wrapper (gameplayStart/Stop, rewarded ads)
    ├── physics.ts      # Barge torque/buoyancy solver, 48px snap-grid, flood-fill weld & center pull
    ├── gameScene.ts    # Phaser 3 main gameplay scene (crane, barge, hammer, particles, camera juice)
    ├── uiScene.ts      # Minimal HUD, tilt gauge, mobile thumb zones, Tempering buff cards, Game Over
    └── main.ts         # Phaser.Game entry point & Scale.FIT setup
```

---

## 3. Visual & Audio Specification (100% Procedural)

### 3.1 Color Palette (`src/config.ts`)
- `BG_OBSIDIAN`: `#0D0E14` (Foundry cavern background with subtle vertical steel girders)
- `STEEL_DARK`: `#1E2430` (Barge hull, gantry crane, hydraulic hammer)
- `MAGMA_ORANGE`: `#FF4D1A` (Multi-layer sine-wave molten lava, critical tilt flash)
- `WELD_GOLD`: `#FFB800` (Superheated sparks, magnetic weld seams, amber warning)
- `ALLOY_COLORS`:
  1. `COBALT`: `#38BDF8`
  2. `TITANIUM`: `#A855F7`
  3. `JADE_BRONZE`: `#10B981`
  4. `CRIMSON_IRON`: `#F43F5E` (Unlocks at Wave 2 / 10th weld)

### 3.2 Procedural Visuals & Camera Juice
- **Logical Resolution:** `900 x 1200` (`Phaser.Scale.FIT`, `Phaser.Scale.CENTER_BOTH`).
- **First-Frame Action:** Boots directly into the active foundry (`GameScene` + `UiScene`). No blocking title screen. Overhead crane glides with a suspended alloy block and a dotted vertical laser alignment line. First input starts the run timer and calls `portal.gameplayStart()`.
- **Tilt Danger Keel:** Glowing hydraulic keel bar beneath the barge shifts color by angle $|\theta|$:
  - `0°–12°`: `#38BDF8` (Stable)
  - `13°–22°`: `#FFB800` (Caution)
  - `23°–29.9°`: `#FF4D1A` pulsing + edge magma sparks (Danger)
- **Weld-Ready Telegraph:** Orthogonal clusters (`>= 2` blocks of same color) display pulsing `#FFB800`/`#FFFFFF` magnetic arc seams between touching edges and gently bounce the HUD `SMASH` button.
- **Dynamic Camera:** Smoothly zooms out from `1.0x` to `0.86x` as stack height increases; `60ms` hit-stop freeze frame and `6px` vertical shake (`140ms`) on Hammer Smash.

### 3.3 Procedural Web Audio (`src/audio.ts`)
- Unlock `AudioContext` safely on first user gesture; include top-right mute toggle (`M` key or button).
- **Block Land:** Triangle wave pitch drop (`180Hz -> 95Hz`, `90ms`) + short bandpass-filtered metallic clank.
- **Hammer Smash:** Sub-bass sine drop (`110Hz -> 32Hz`, `220ms`) + white-noise steam burst (`180ms`).
- **Weld Chime:** Harmonic sine/triangle ping scaling with combo $n$: $f = 330 \times 1.12^{\min(n, 12)}\text{ Hz}$.
- **Magma Tip / Fail:** Low rumble (`75Hz -> 28Hz`) + prolonged filtered noise sizzle (`500ms`).

---

## 4. Core Mechanics, Physics Math & Controls

### 4.1 Barge Physics & Magnetic Snap-Grid (`src/physics.ts`)
- **Barge Grid:** `8` columns (`col` `0..7`, local offsets `[-3.5, -2.5, -1.5, -0.5, +0.5, +1.5, +2.5, +3.5] * 48px`), max stack height `12` rows.
- **Forgiving Hitboxes:** Visual block `48px x 44px`; physics collision box `92%` (`44px x 40px`) snapping cleanly to column centers.
- **Rotational Equation of Motion:**
  $$\tau = \sum_{i} (m_i \cdot x_i \cdot g) - k_{\text{buoyancy}} \cdot \theta - c_{\text{magma}} \cdot \dot{\theta}$$
  - $x_i = \text{col}_i - 3.5$ (lever arm), $m_i = 1.0$ (standard) or $1.6$ (welded ingot).
  - Defaults in `config.ts`: $g = 1.45$, $k_{\text{buoyancy}} = 14.0$, $c_{\text{magma}} = 4.2$, base inertia $I_0 = 3.2$.
  - **Fail Condition:** $|\theta| \ge 30^\circ$ (`0.5236 rad`) or any block dropped above row `12`.

### 4.2 Hydraulic Hammer Smash & Weld Relief
- **Cooldown:** `0.65s` (displayed as a radial fill on the `SMASH` button).
- **On Smash:**
  1. Pneumatic anvil slams onto the top of the stack (`110ms` drop).
  2. Find all 4-connected same-color clusters with `size >= 2`.
  3. **If clusters found:**
     - Fuse each cluster into compact welded ingots occupying the cluster's lowest available cells (compressing stack height by `~40%`).
     - Apply gravity settlement so upper blocks drop cleanly into vacated spaces.
     - Apply **25% Center-of-Mass Pull**: shift outer unblocked columns 1 column inward toward center (`3.5`) where adjacent inner cells are empty.
     - Apply active stabilizing angular velocity impulse: $\dot{\theta} \leftarrow \dot{\theta} - 0.55 \cdot \theta$.
     - Award `100 * totalWeldedBlocks * combo` points and increment `combo` (`1..10`).
  4. **If no clusters found:**
     - Settle vertical gaps, apply minor stabilization $\dot{\theta} \leftarrow \dot{\theta} - 0.18 \cdot \theta$, and reset `combo = 1`.

### 4.3 Difficulty Ramp & Tempering Waves
- **Auto-Drop Timer:** $T_{\text{drop}}(t) = \max(1.15, 2.6 - 0.012 \cdot t)$ seconds; crane horizontal sweep speed scales proportionally.
- **Alloy Color Progression:** Starts with `2` colors (`COBALT`, `TITANIUM`), adds `JADE_BRONZE` at Weld `5`, adds `CRIMSON_IRON` at Weld `10`.
- **Tempering Wave (Every 5 Welds):** Briefly pauses gameplay and presents **2 one-tap buff cards** (icon + 2-word label):
  - `WIDE KEEL`: `+15%` $k_{\text{buoyancy}}$
  - `COOLANT VENT`: Instant $\theta = 0^\circ$ + `2x` score multiplier for `10s`
  - `MAG-CLAMP`: Stronger inward center pull on hammer smash
  - `TURBO ANVIL`: `-25%` hammer cooldown

### 4.4 Controls & Portal SDK (`src/portal.ts`)
- **Desktop:**
  - Move Crane: `A` / `D`, `Left` / `Right` Arrow, or Pointer X hover.
  - Drop Block: `S`, `Down` Arrow, or `Left-Click` in upper arena.
  - Hammer Smash: `Space`, `W`, `Up` Arrow, or `Right-Click` / clicking `SMASH` button.
  - Retry on Game Over: `Space` or `Enter` (`< 0.4s` scene restart).
- **Mobile Touch:**
  - Top `76%` of screen: Drag horizontally to position crane, release to drop block.
  - Bottom `24%` of screen: Full-width thumb-friendly `SMASH` button with cooldown ring.
- **Portal Hooks:** Safe window-feature-detected adapter for Poki / CrazyGames (`gameplayStart()`, `gameplayStop()`, `requestRewardedAd(type)` with instant local fallback if no SDK is present):
  - Rewarded Ad 1 (`revive`, max 1 per run): *Emergency Stabilizer* (levels barge to `0°` and clears top 2 rows).
  - Rewarded Ad 2 (`doubleScore`, on Game Over): Doubles final score and updates high score.

---

## 5. Execution Milestones & Auto-Git Workflow

### Milestone 0: Auto-Init & GitHub Setup
1. Ensure directory structure exists (`docs/`, `src/`) and move `GAME_SPEC.md` into `docs/GAME_SPEC.md`.
2. Generate `package.json` (`phaser: ^3.87.0`, `vite: ^5.4.11`, `typescript: ^5.6.3`), `tsconfig.json` (`strict: true`, `moduleResolution: "bundler"`), `vite.config.ts` (`base: "./"`), `index.html` (dark `#0D0E14` viewport, touch-action none), `.gitignore`, and compilable stubs for `src/config.ts`, `src/portal.ts`, `src/audio.ts`, `src/physics.ts`, `src/gameScene.ts`, `src/uiScene.ts`, `src/main.ts`.
3. Verify build:
   ```bash
   npm install && npx tsc --noEmit && npm run build
   ```
4. Initialize Git & private GitHub repo on `dev` branch:
   ```bash
   git init -b main && git add . && git commit -m "chore(init): scaffold project" && git tag v0.0-init && gh repo create --private --source=. --remote=origin --push && git checkout -b dev && git push -u origin dev --tags
   ```

### Milestone 1: Barge Physics, Magma & Crane Drop (`dev`)
1. Implement `src/config.ts` and `src/physics.ts` (8-column grid, 92% hitboxes, torque/buoyancy angular solver, `30°` tip detection).
2. Implement `src/gameScene.ts` core loop: animated sine-wave magma, tilting steel barge with color-shifting keel gauge, gliding overhead crane with laser drop line, keyboard + pointer/touch drop controls, and immediate first-frame action.
3. Verify `npx tsc --noEmit && npm run build`, then commit & push:
   ```bash
   git add . && git commit -m "feat(m1): barge torque physics and crane drop loop" && git tag v0.1-m1 && git push origin dev --tags
   ```

### Milestone 2: Hydraulic Hammer Smash, Adjacency Weld & Tempering Waves (`dev`)
1. Implement 4-connected cluster detection with pulsing magnetic weld seams in `physics.ts` and `gameScene.ts`.
2. Implement Hydraulic Hammer animation, `60ms` hit-stop, camera shake, ingot fusion compression, center-of-mass pull, and stabilizing angular impulse.
3. Implement `src/uiScene.ts` HUD (score, combo, cooldown-ring `SMASH` button, Tempering Wave 2-card buff selector every 5 welds).
4. Verify `npx tsc --noEmit && npm run build`, then commit & push:
   ```bash
   git add . && git commit -m "feat(m2): hydraulic hammer weld system and tempering waves" && git tag v0.2-m2 && git push origin dev --tags
   ```

### Milestone 3: Procedural Web Audio, Juice, Portal SDK & Instant Retry (`dev`)
1. Implement `src/audio.ts` (metallic clanks, sub-bass hammer slam, pitch-ramping weld chimes, magma sizzle, mute toggle).
2. Implement `src/portal.ts` (`gameplayStart`, `gameplayStop`, rewarded `revive` & `doubleScore` hooks) and Game Over overlay with `< 0.4s` instant retry (`Space` / tap) + `localStorage` best score.
3. Polish spark particles, dynamic camera zoom, responsive desktop/mobile touch layout, and zero-console-error edge cases.
4. Verify `npx tsc --noEmit && npm run build`, then commit & push:
   ```bash
   git add . && git commit -m "feat(m3): procedural audio, portal hooks, and instant retry polish" && git tag v0.3-m3 && git push origin dev --tags
   ```

### Release Merge (`main`)
Once all milestones pass `npx tsc --noEmit && npm run build` with zero errors:
```bash
git checkout main && git merge dev --no-ff -m "release: v1.0" && git tag v1.0-release && git push origin main --tags && git checkout dev
```

---

## 6. Hard Guardrails
- **60 FPS** target; object pooling or clean lifecycle cleanup for particles and tweens.
- **< 5 MB** total build output (`dist/`).
- **Zero external assets** (no images, audio files, or remote fonts).
- **Single source of truth:** All tuning numbers live in `src/config.ts`.