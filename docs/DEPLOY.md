# Deployment Guide

## GitHub Pages
1. One-time repo setting: **Settings -> Pages -> Source: GitHub Actions**.
2. Push to `main` (or trigger `Deploy to GitHub Pages` via **Actions -> Run workflow**).
3. Workflow runs `npm ci`, `npx tsc --noEmit && npm run build`, uploads `./dist`, and deploys via `actions/deploy-pages@v4`.
4. `vite.config.ts` uses `base: './'`, so the build works on any subpath (e.g., `/<repo>/`).

## itch.io HTML5
1. Run `npm run pack` to build and create `release/stack-quake-foundry-html5.zip` (`index.html` is at the archive root).
2. Upload the ZIP and select **"This file will be played in the browser"**.
3. Enable **Mobile friendly** and **Fullscreen button**.
4. Recommended embed viewport: `1280x720` (game scales responsively to any container size).
5. Verify procedural WebAudio unlocks cleanly on the first click/tap.

## Poki / CrazyGames Prep
- Standalone builds ship with zero external SDK scripts and hide placeholder ad UI automatically.
- For portal-specific builds only, include the portal SDK `<script>` in `index.html`:
  - Poki: `<script src="https://game-cdn.poki.com/scripts/v2/poki-sdk.js"></script>`
  - CrazyGames: `<script src="https://sdk.crazygames.com/crazygames-sdk-v3.js"></script>`
- QA test flag: append `?portal=mock` to the URL to reveal the `2X SCORE · AD` Game Over button and simulate rewarded approval.
- Wired hooks in `src/portal.ts`:
  - `loadingStart()` / `loadingStop()`
  - `gameplayStart()` / `gameplayStop()`
  - `rewardedBreak()` / `requestRewardedAd()`
  - `commercialBreak()`
  - `hasBannerAd()` / `hasRewardedAd()`
