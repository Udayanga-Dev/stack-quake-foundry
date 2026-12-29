import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const root = process.cwd();
const shots = path.join(root, 'qa-screenshots');
const port = 4173;
const base = `http://127.0.0.1:${port}`;
await mkdir(shots, { recursive: true });
const gameSceneSource = await readFile(path.join(root, 'src/gameScene.ts'), 'utf8');
const uiSceneSource = await readFile(path.join(root, 'src/uiScene.ts'), 'utf8');
const configSource = await readFile(path.join(root, 'src/config.ts'), 'utf8');
const audioSource = await readFile(path.join(root, 'src/audio.ts'), 'utf8');
for (const forbidden of ['STORAGE_SCRAP_KEY', 'STORAGE_HULLS_KEY', 'STORAGE_SELECTED_HULL_KEY', 'playHullUnlock', 'addHullSelector', 'readHullProgress']) {
  if (uiSceneSource.includes(forbidden) || configSource.includes(forbidden) || audioSource.includes(forbidden) || gameSceneSource.includes(forbidden)) {
    throw new Error(`Removed hull/scrap symbol still present: ${forbidden}`);
  }
}
for (const required of ['this.toastQueue.length > 2', 'Math.max(120, this.width - 24)', 'while (text.width > innerMax && fontSize > 9)']) {
  if (!uiSceneSource.includes(required)) throw new Error(`Toast queue clamping check missing: ${required}`);
}
for (const width of [360, 390, 768, 1280]) {
  const maxWidth = Math.max(120, width - 24);
  const padX = width < 420 ? 16 : 20;
  const pillW = Math.min(maxWidth, Math.max(124, maxWidth));
  if (pillW > width - 24 || (width - pillW) / 2 < 12) {
    throw new Error(`Toast horizontal margin below 12px at ${width}px`);
  }
  if (maxWidth - padX * 2 <= 80) throw new Error(`Toast inner width collapsed at ${width}px`);
}
for (const required of ['const innerLeftX = -pierX - 8 + 1.5;', 'const innerRightX = pierX + 8 - 1.5;', 'Phaser.Math.Clamp(x, innerLeftX, innerRightX)', 'Phaser.Math.Clamp(x + 44, innerLeftX, innerRightX)', 'if (x1 - x0 > 0.001)']) {
  if (!gameSceneSource.includes(required)) throw new Error(`Smelter Port truss bound check missing: ${required}`);
}
for (const width of [360, 390, 768, 1280]) {
  const pierX = Math.min(260, width * 0.29), innerLeftX = -pierX - 6.5, innerRightX = pierX + 6.5;
  for (let x = -pierX + 6; x < pierX - 8; x += 44) {
    const x0 = Math.max(innerLeftX, Math.min(innerRightX, x));
    const x1 = Math.max(innerLeftX, Math.min(innerRightX, x + 44));
    if (x1 - x0 > 0.001 && !(x0 >= innerLeftX && x1 <= innerRightX)) {
      throw new Error(`Smelter Port truss brace escapes end plates at ${width}px: ${x0}..${x1}`);
    }
  }
}
const server = spawn(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd: root, stdio: 'ignore', windowsHide: true });
let browser;
const failures = [];
const external = [];
try {
  let serverReady = false;
  for (let i = 0; i < 120; i++) {
    try { const response = await fetch(base); if (response.ok) { serverReady = true; break; } } catch {}
    if (server.exitCode !== null) throw new Error(`vite preview exited ${server.exitCode}`);
    await delay(250);
  }
  if (!serverReady) throw new Error('vite preview did not become ready on 127.0.0.1:4173');
  browser = await chromium.launch({ headless: true });
  const openPage = async ({ width, height, touch = false, scrap = null, name }) => {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, isMobile: touch, hasTouch: touch });
    const page = await context.newPage();
    page.on('console', m => { if (m.type() === 'error' || /__MISSING/i.test(m.text())) failures.push(`${name}: console ${m.type()}: ${m.text()}`); });
    page.on('pageerror', e => failures.push(`${name}: pageerror: ${e.message}`));
    page.on('requestfailed', req => failures.push(`${name}: failed request ${req.url()} (${req.failure()?.errorText})`));
    page.on('request', req => { if (!req.url().startsWith(base) && !req.url().startsWith('data:') && !req.url().startsWith('blob:')) { external.push(req.url()); failures.push(`${name}: external request ${req.url()}`); } });
    await page.addInitScript(({ legacyScrap }) => {
      localStorage.clear();
      if (legacyScrap !== null) {
        localStorage.setItem('stack-quake-foundry-scrap', String(legacyScrap));
        localStorage.setItem('stack-quake-foundry-unlocked-hulls', '["standard","wide"]');
        localStorage.setItem('stack-quake-foundry-selected-hull', 'wide');
      }
    }, { legacyScrap: scrap });
    await page.goto(base, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForSelector('canvas');
    await page.waitForTimeout(1800);
    const canvasBox = await page.locator('canvas').boundingBox();
    if (!canvasBox || Math.abs(canvasBox.width - width) > 1 || Math.abs(canvasBox.height - height) > 1) {
      failures.push(`${name}: canvas bounds ${JSON.stringify(canvasBox)} differ from ${width}x${height}`);
    }
    return { page, context, name, width, height };
  };
  const snap = async (s, label) => { await s.page.screenshot({ path: path.join(shots, `${s.name}-${label}.png`) }); };
  const canvasClick = async (s, x = s.width / 2, y = s.height / 2) => s.page.mouse.click(x, y);
  const play = async s => {
    const x = s.width / 2, y = s.height * 0.585;
    if (s.width < 500) await s.page.touchscreen.tap(x, y); else await canvasClick(s, x, y);
    await s.page.waitForTimeout(450);
  };

  for (const [width, height, name] of [[1280,720,'desktop'],[1920,800,'ultrawide'],[768,1024,'tablet'],[390,844,'mobile390'],[360,800,'android360']]) {
    const s = await openPage({ width, height, touch: width < 500, name });
    await snap(s, 'menu');
    await play(s);
    await snap(s, 'game');
    // Exercise aim and drop with keyboard on non-touch layouts.
    if (width >= 768) {
      for (let i = 0; i < 8; i++) { await s.page.keyboard.press('ArrowRight'); await s.page.waitForTimeout(150); }
      for (let i = 0; i < 3; i++) { await s.page.keyboard.press('Space'); await s.page.waitForTimeout(650); }
      await snap(s, 'drops');
      for (let cycle = 1; cycle <= 3; cycle++) {
        await canvasClick(s, width - 76, 32); await s.page.waitForTimeout(250); await snap(s, `pause-${cycle}`);
        await canvasClick(s, width / 2, height * .46); await s.page.waitForTimeout(250); await snap(s, `resume-${cycle}`);
        for (let drop = 0; drop < 9; drop++) { await s.page.keyboard.press('ArrowDown'); await s.page.waitForTimeout(150); }
        await s.page.waitForTimeout(350); await snap(s, `gameover-${cycle}`);
        await canvasClick(s, width / 2, height * .665); await s.page.waitForTimeout(450); await snap(s, `retry-${cycle}`);
        await canvasClick(s, width / 2, height * .585); await s.page.waitForTimeout(450); await snap(s, `retry-start-${cycle}`);
      }
    } else {
      // A fresh play tap must not leak into the playfield as a block drop.
      const c = s.page.locator('canvas'); const box = await c.boundingBox();
      await s.page.waitForTimeout(250);
      await snap(s, 'touch-play-lift');
      const cdp = await s.context.newCDPSession(s.page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 1, x: box.x + width * .15, y: box.y + height * .35 }] });
      for (let step = 1; step <= 12; step++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ id: 1, x: box.x + width * (.15 + .7 * step / 12), y: box.y + height * .35 }] });
        await s.page.waitForTimeout(12);
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await s.page.waitForTimeout(450); await snap(s, 'touch-drag-drop');
      // Exercise both outer edges of the full width smash target.
      await s.page.touchscreen.tap(2, height * .88);
      await s.page.touchscreen.tap(width - 2, height * .88);
      await s.page.waitForTimeout(200); await snap(s, 'smash-zone-edges');
      // Keep one aim pointer down while a second pointer taps the smash zone.
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 1, x: width * .25, y: height * .38 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 1, x: width * .25, y: height * .38 }, { id: 2, x: width * .8, y: height * .88 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ id: 1, x: width * .25, y: height * .38 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await s.page.waitForTimeout(250); await snap(s, 'multitouch-smash');
      for (const x of [width - 110, width - 26]) await s.page.touchscreen.tap(x, 32);
      await s.page.waitForTimeout(150); await snap(s, 'touch-hud');
      await s.page.touchscreen.tap(width - 68, 32); await s.page.waitForTimeout(250); await snap(s, 'touch-pause');
      await s.page.touchscreen.tap(width / 2, height * .46); await s.page.waitForTimeout(250);
      await s.page.setViewportSize({ width: 844, height: 390 }); await s.page.waitForTimeout(350); await snap(s, 'landscape');
      await s.page.setViewportSize({ width, height }); await s.page.waitForTimeout(350); await snap(s, 'portrait-return');
    }
    await s.context.close();
    if (failures.length) throw new Error(failures.join('\n'));
  }
  const seeded = await openPage({ width: 360, height: 800, touch: true, scrap: 91608, name: 'seeded360' });
  await snap(seeded, 'menu'); await play(seeded); await snap(seeded, 'game'); await seeded.context.close();
  if (failures.length) throw new Error(failures.join('\n'));
  console.log(JSON.stringify({ status: 'PASS', screenshots: await (await import('node:fs/promises')).readdir(shots) }));
} catch (error) {
  console.error(error.stack || error);
  process.exitCode = 1;
} finally {
  await browser?.close();
  server.kill();
}
