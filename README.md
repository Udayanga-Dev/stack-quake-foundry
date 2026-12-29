# Stack-Quake Foundry

Industrial arcade stacking game built with Phaser 3, TypeScript, and Vite. Drop molten alloy blocks onto a swaying lava barge, keep the hull balanced, and trigger **SMASH** to weld matching metals for combos and overdrive runs. All visuals and WebAudio sound effects are procedural — zero external images, fonts, or audio assets.

## Controls

### Desktop
- **Move crane:** `A`/`D`, `Left`/`Right`, or mouse cursor
- **Drop block:** `Space` / `Down` / click playfield
- **Smash / Weld:** `Shift` / `W` / `Up` / `S` / click **SMASH** bar
- **Pause:** `Esc` or pause button

### Mobile / Touch
- **Aim & Drop:** Drag horizontally across the playfield and release to drop
- **Smash / Weld:** Tap the full-width bottom **SMASH** bar (supports multi-touch while aiming)
- **Pause / Audio:** Top-right HUD buttons

## Local Commands

- `npm run dev` — Start Vite dev server
- `npx tsc --noEmit && npm run build` — Type-check and create production build in `dist/`
- `npm run preview` — Preview `dist/` locally
- `node tests/qa-smoke.mjs` — Run headless Playwright smoke tests against `dist/`
- `npm run pack` — Build and package `release/stack-quake-foundry-html5.zip` (`index.html` at root)

## Deployment

See [docs/DEPLOY.md](docs/DEPLOY.md) for GitHub Pages, itch.io HTML5 ZIP, and Poki/CrazyGames integration steps.
