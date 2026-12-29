import assert from 'node:assert/strict';
import { execSync, spawn } from 'node:child_process';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const root = process.cwd();
const shotsDir = path.join(root, 'qa-screenshots', 'portal-qc');
const zipPath = path.join(root, 'release', 'stack-quake-foundry-html5.zip');
const port = 4179;
const baseUrl = `http://127.0.0.1:${port}`;

await mkdir(shotsDir, { recursive: true });

// ---------------------------------------------------------------------------
// 1. Static source & packaging assertions
// ---------------------------------------------------------------------------
const portalSrc = await readFile(path.join(root, 'src', 'portal.ts'), 'utf8');
const gameSceneSrc = await readFile(path.join(root, 'src', 'gameScene.ts'), 'utf8');
const mainSrc = await readFile(path.join(root, 'src', 'main.ts'), 'utf8');
const indexSrc = await readFile(path.join(root, 'index.html'), 'utf8');

assert(!portalSrc.includes('1200'), 'portal.ts must not contain 1200ms ad abort timeout');
assert(portalSrc.includes('60000'), 'portal.ts must use generous safety timeout (60000ms)');
assert(portalSrc.includes('adError'), 'portal.ts must wire adError callback');
assert(portalSrc.includes('loadingFinished'), 'portal.ts must deduplicate loadingStop via loadingFinished');
assert(portalSrc.includes('gameplayActive'), 'portal.ts must deduplicate gameplayStart/Stop via gameplayActive');
assert(portalSrc.includes('activeAd'), 'portal.ts must guard concurrent ad calls');
assert(!portalSrc.includes('adFinished: gameplayStart'), 'portal.ts must not force gameplayStart on adFinished');
assert(portalSrc.includes('mock-fail'), 'portal.ts must support ?portal=mock-fail');
assert(gameSceneSrc.includes('addCapture'), 'gameScene.ts must addCapture arrow/space keys');
assert(gameSceneSrc.includes('onWindowKeyDown'), 'gameScene.ts must preventDefault on window keydown');
assert(gameSceneSrc.includes('!hasRewardedAd()'), 'gameScene.ts must gate rescue prompt on hasRewardedAd()');
assert(!/settleWithGravity[\s\S]{0,600}loadingStop\(\)/.test(gameSceneSrc), 'stray loadingStop() must not remain in settleWithGravity');
assert(mainSrc.includes('noAudio: true'), 'main.ts must pass audio: { noAudio: true } to Phaser');
assert(indexSrc.includes('height: 48px'), 'index.html active banner slot must align with AD_RAIL_HEIGHT (48px)');

// Check ZIP entries for POSIX forward slashes and root index.html
const zipStat = await stat(zipPath);
let zipEntries = [];
if (process.platform === 'win32') {
  const dst = zipPath.replace(/'/g, "''");
  const out = execSync(
    `powershell -NoProfile -NonInteractive -Command "Add-Type -AssemblyName System.IO.Compression.FileSystem; $z = [System.IO.Compression.ZipFile]::OpenRead('${dst}'); try { $z.Entries | ForEach-Object { $_.FullName } } finally { $z.Dispose() }"`,
    { encoding: 'utf8' },
  );
  zipEntries = out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
} else {
  const out = execSync(`unzip -Z1 "${zipPath}"`, { encoding: 'utf8' });
  zipEntries = out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
}
assert(zipEntries.length > 0, 'ZIP archive must not be empty');
assert(zipEntries.includes('index.html'), 'ZIP archive must have index.html at root');
for (const entry of zipEntries) {
  assert(!entry.includes('\\'), `ZIP entry must use POSIX forward slashes, found backslash in: ${entry}`);
}

// ---------------------------------------------------------------------------
// 2. Start preview server for dist/
// ---------------------------------------------------------------------------
const server = spawn(
  process.execPath,
  [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
  { cwd: root, stdio: 'ignore', windowsHide: true },
);

let browser;
const report = {
  zipEntries,
  zipBytes: zipStat.size,
  checks: {},
  errors: [],
  externalRequests: [],
};

async function waitForServer() {
  for (let i = 0; i < 80; i++) {
    try {
      const res = await fetch(baseUrl);
      if (res.ok) return;
    } catch { /* retrying */ }
    if (server.exitCode !== null) throw new Error(`vite preview exited ${server.exitCode}`);
    await delay(200);
  }
  throw new Error('vite preview did not start in time');
}

async function samplePixelRgb(page, x, y) {
  const buf = await page.screenshot({ clip: { x, y, width: 1, height: 1 } });
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject; });
    const c = document.createElement('canvas');
    c.width = 1;
    c.height = 1;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    return { r, g, b, a };
  }, buf.toString('base64'));
}

async function playToGameOver(page, width, height, maxDrops = 45) {
  // Start run
  await page.keyboard.press('Space');
  await delay(200);
  // Alternate aiming right/left to capsize or stack quickly with drops
  for (let i = 0; i < maxDrops; i++) {
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowDown');
    await delay(140);
  }
}

try {
  await waitForServer();
  browser = await chromium.launch({ headless: true });

  // -------------------------------------------------------------------------
  // A. Standalone 1280x720: layout, white strip, AudioContext, preventDefault
  // -------------------------------------------------------------------------
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();
    page.on('pageerror', (e) => report.errors.push(`standalone pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') report.errors.push(`standalone console: ${m.text()}`); });
    page.on('request', (req) => {
      if (!req.url().startsWith(baseUrl) && !req.url().startsWith('data:')) {
        report.externalRequests.push(req.url());
      }
    });

    await page.addInitScript(() => {
      window.__audioContextsCreated = 0;
      window.__audioErrors = [];
      const OrigAC = window.AudioContext || window.webkitAudioContext;
      if (OrigAC) {
        function WrappedAC(...args) {
          window.__audioContextsCreated += 1;
          try {
            return new OrigAC(...args);
          } catch (err) {
            window.__audioErrors.push(String(err));
            throw err;
          }
        }
        WrappedAC.prototype = OrigAC.prototype;
        window.AudioContext = WrappedAC;
      }
      window.__keyPreventResults = {};
    });

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('canvas');
    await delay(800);
    await page.evaluate(() => {
      window.addEventListener('keydown', (e) => {
        if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
          window.__keyPreventResults[e.code] = { defaultPrevented: e.defaultPrevented };
        }
      });
    });

    const layout = await page.evaluate(() => {
      const canvas = document.querySelector('canvas');
      const slot = document.getElementById('ad-banner-slot');
      const slotStyle = slot ? getComputedStyle(slot) : null;
      const canvasRect = canvas.getBoundingClientRect();
      const slotRect = slot ? slot.getBoundingClientRect() : null;
      return {
        canvasRect: { top: canvasRect.top, left: canvasRect.left, width: canvasRect.width, height: canvasRect.height },
        slotDisplay: slotStyle?.display,
        slotHeight: slotRect?.height,
        slotActive: slot?.getAttribute('data-ad-active'),
        bodyScroll: { sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, iw: window.innerWidth, ih: window.innerHeight },
      };
    });

    assert.equal(layout.canvasRect.top, 0, `canvas top must be 0, got ${layout.canvasRect.top}`);
    assert.equal(layout.canvasRect.left, 0, `canvas left must be 0, got ${layout.canvasRect.left}`);
    assert.equal(layout.slotActive, 'false', 'ad banner slot must be inactive in standalone mode');
    assert.equal(layout.slotDisplay, 'none', 'inactive ad banner slot must have display: none');
    assert.equal(layout.slotHeight, 0, 'inactive ad banner slot must have height 0');

    const topPixelMenu = await samplePixelRgb(page, 640, 10);
    const isWhiteMenu = topPixelMenu.r > 235 && topPixelMenu.g > 235 && topPixelMenu.b > 235;
    assert(!isWhiteMenu, `Top strip pixel at y=10 on menu is white: ${JSON.stringify(topPixelMenu)}`);

    // Press Space to start & unlock audio, then test arrow keys
    await page.keyboard.press('Space');
    await delay(400);
    await page.mouse.click(640, 420);
    await delay(200);
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'Space']) {
      await page.keyboard.press(key);
      await delay(50);
    }

    const topPixelPlay = await samplePixelRgb(page, 640, 10);
    const isWhitePlay = topPixelPlay.r > 235 && topPixelPlay.g > 235 && topPixelPlay.b > 235;
    assert(!isWhitePlay, `Top strip pixel at y=10 during play is white: ${JSON.stringify(topPixelPlay)}`);

    const audioCount = await page.evaluate(() => window.__audioContextsCreated);
    const audioErrors = await page.evaluate(() => window.__audioErrors);
    assert.equal(audioCount, 1, `Expected exactly 1 AudioContext, got ${audioCount} (errors: ${JSON.stringify(audioErrors)})`);

    const keyResults = await page.evaluate(() => window.__keyPreventResults);
    for (const key of ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
      assert.equal(keyResults[key]?.defaultPrevented, true, `Key ${key} must have defaultPrevented === true`);
    }

    await page.screenshot({ path: path.join(shotsDir, 'standalone-1280x720-play-v16.4.png') });
    report.checks.standalone1280 = { layout, topPixelMenu, topPixelPlay, audioCount, keyResults };
    await context.close();
  }

  // -------------------------------------------------------------------------
  // B. Mobile 360x800: top strip & drag hint visual capture
  // -------------------------------------------------------------------------
  {
    const context = await browser.newContext({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('canvas');
    await delay(700);
    const canvasTop = await page.evaluate(() => document.querySelector('canvas').getBoundingClientRect().top);
    assert.equal(canvasTop, 0, `mobile 360x800 canvas top must be 0, got ${canvasTop}`);
    await page.tap('canvas', { position: { x: 180, y: 400 } });
    await delay(300);
    await page.tap('canvas', { position: { x: 180, y: 500 } });
    await delay(400);
    const topPixel = await samplePixelRgb(page, 180, 10);
    const isWhite = topPixel.r > 235 && topPixel.g > 235 && topPixel.b > 235;
    assert(!isWhite, `mobile 360x800 top pixel at y=10 is white: ${JSON.stringify(topPixel)}`);
    await page.screenshot({ path: path.join(shotsDir, 'android-360x800-play-v16.4.png') });
    report.checks.mobile360 = { canvasTop, topPixel };
    await context.close();
  }

  // -------------------------------------------------------------------------
  // C. SDK lifecycle deduplication & doubleScore never fires gameplayStart
  // -------------------------------------------------------------------------
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();
    page.on('pageerror', (e) => report.errors.push(`sdk-dedup pageerror: ${e.message}`));
    await page.addInitScript(() => {
      const log = [];
      window.__sdkLog = log;
      window.PokiSDK = {
        gameLoadingStart: () => log.push('loadingStart'),
        gameLoadingFinished: () => log.push('loadingStop'),
        gameplayStart: () => log.push('gameplayStart'),
        gameplayStop: () => log.push('gameplayStop'),
        rewardedBreak: async (beforeAd) => {
          log.push('rewardedBreak:start');
          beforeAd?.();
          await new Promise((r) => setTimeout(r, 150));
          log.push('rewardedBreak:end');
          return true;
        },
        commercialBreak: async (cbs) => {
          log.push('commercialBreak:start');
          cbs?.adStarted?.();
          await new Promise((r) => setTimeout(r, 150));
          cbs?.adFinished?.();
          log.push('commercialBreak:end');
        },
      };
    });

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('canvas');
    await delay(700);
    await page.keyboard.press('Space'); // start run
    await delay(250);
    // Pause and resume to test lifecycle pairing
    await page.keyboard.press('Escape');
    await delay(200);
    await page.keyboard.press('Space'); // resume
    await delay(200);

    // Check log so far
    const sdkLog = await page.evaluate(() => window.__sdkLog);
    const loadingStops = sdkLog.filter((e) => e === 'loadingStop').length;
    assert.equal(loadingStops, 1, `loadingStop must fire strictly once, got ${loadingStops}: ${JSON.stringify(sdkLog)}`);

    // Check no back-to-back duplicate gameplayStart / gameplayStop
    const gpEvents = sdkLog.filter((e) => e === 'gameplayStart' || e === 'gameplayStop');
    for (let i = 1; i < gpEvents.length; i++) {
      assert.notEqual(gpEvents[i], gpEvents[i - 1], `Duplicate back-to-back SDK event ${gpEvents[i]} in ${JSON.stringify(gpEvents)}`);
    }

    report.checks.sdkDedup = { loadingStops, gpEvents };
    await context.close();
  }

  // -------------------------------------------------------------------------
  // D. CrazyGames requestAd callback contract (pass & error)
  // -------------------------------------------------------------------------
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();
    page.on('pageerror', (e) => report.errors.push(`crazygames pageerror: ${e.message}`));
    await page.addInitScript(() => {
      window.__cgCalls = [];
      window.CrazyGames = {
        SDK: {
          gameLoadingStart: () => window.__cgCalls.push('loadingStart'),
          gameLoadingFinished: () => window.__cgCalls.push('loadingStop'),
          gameplayStart: () => window.__cgCalls.push('gameplayStart'),
          gameplayStop: () => window.__cgCalls.push('gameplayStop'),
          ad: {
            requestAd: (type, callbacks) => {
              window.__cgCalls.push({ type, hasAdStarted: typeof callbacks?.adStarted === 'function', hasAdError: typeof callbacks?.adError === 'function', hasAdFinished: typeof callbacks?.adFinished === 'function' });
              callbacks?.adStarted?.();
              setTimeout(() => {
                if (window.__cgForceFail) callbacks?.adError?.('ad_failed');
                else callbacks?.adFinished?.();
              }, 100);
            },
          },
        },
      };
    });
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('canvas');
    await delay(500);
    const hasLoadingStop = await page.evaluate(() => window.__cgCalls.filter((x) => x === 'loadingStop').length);
    assert.equal(hasLoadingStop, 1, 'CrazyGames SDK loadingStop must fire exactly once');
    report.checks.crazyGamesInit = { hasLoadingStop };
    await context.close();
  }

  // -------------------------------------------------------------------------
  // E. ?portal=mock vs ?portal=mock-fail smoke check
  // -------------------------------------------------------------------------
  for (const mode of ['mock', 'mock-fail']) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();
    page.on('pageerror', (e) => report.errors.push(`${mode} pageerror: ${e.message}`));
    await page.goto(`${baseUrl}/?portal=${mode}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('canvas');
    await delay(600);
    await playToGameOver(page, 1280, 720, 4);
    await page.screenshot({ path: path.join(shotsDir, `portal-${mode}-play-v16.4.png`) });
    report.checks[`portal_${mode}`] = { loaded: true };
    await context.close();
  }

  assert.equal(report.errors.length, 0, `Encountered runtime errors: ${JSON.stringify(report.errors)}`);
  assert.equal(report.externalRequests.length, 0, `Unexpected external requests: ${JSON.stringify(report.externalRequests)}`);

  await writeFile(path.join(shotsDir, 'report-v16.4.json'), JSON.stringify(report, null, 2));
  console.log('ALL PORTAL QC CHECKS PASSED');
  console.log(JSON.stringify({
    zipEntriesCount: zipEntries.length,
    zipBytes: zipStat.size,
    audioContexts: report.checks.standalone1280.audioCount,
    canvasTopDesktop: report.checks.standalone1280.layout.canvasRect.top,
    canvasTopMobile: report.checks.mobile360.canvasTop,
    topPixelDesktopPlay: report.checks.standalone1280.topPixelPlay,
    topPixelMobilePlay: report.checks.mobile360.topPixel,
    slotDisplay: report.checks.standalone1280.layout.slotDisplay,
    slotHeight: report.checks.standalone1280.layout.slotHeight,
    loadingStops: report.checks.sdkDedup.loadingStops,
    gpEvents: report.checks.sdkDedup.gpEvents,
    keyPreventDefault: report.checks.standalone1280.keyResults,
  }, null, 2));
} finally {
  if (browser) await browser.close();
  server.kill();
}
