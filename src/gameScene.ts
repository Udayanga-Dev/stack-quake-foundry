import Phaser from 'phaser';
import { AUTO_DROP_MIN_SECONDS, AUTO_DROP_RAMP_DISTANCE, AUTO_DROP_START_SECONDS, BARGE_CENTER_X, BARGE_CENTER_Y, BASE_CRUISE_SPEED, BLOCK_HEIGHT, BLOCK_ROW_STEP, BLOCK_WIDTH, CELL_SIZE, COLORS, COLORS_UNLOCK_AT, DROP_ACCELERATION, DROP_DURATION_MS, FORGED_INGOT_VALUE, GAME_HEIGHT, GAME_WIDTH, GRID_COLUMNS, GRID_ROWS, HAMMER_COOLDOWN, HULL_CRITICAL_MASS, HULL_WARNING_RATIO, INPUT_BUFFER_MS, KEY_REPEAT_MS, LAYOUT, MAX_STACK_ROWS, OVERDRIVE_SECONDS, PALETTE, PHYSICS, PORT_INTERVAL, RAW_CRATE_VALUE, SHAKE_MS, SLAG_GATE_INTERVAL, STORAGE_BEST_KEY, SURGE_DISTANCE, SURGE_SECONDS, TIP_ANGLE, VFX } from './config';
import { audio } from './audio';
import { applyLandingImpulse, cellCenterX, findWeldClusters, hullLoadRatio, isForgedIngot, settleBlocks, stepBarge, stepCruise, stepDebris, type Block, type BargeState, type DynamicDebris, weldBlocks } from './physics';
import { gameplayStart, gameplayStop, requestRewardedAd } from './portal';

interface DebrisVisual extends DynamicDebris { sprite: Phaser.GameObjects.Image; }
interface RippleVisual { sprite: Phaser.GameObjects.Image; age: number; }
export type FailureReason = 'capsized' | 'overload' | 'stack';

export class GameScene extends Phaser.Scene {
  private blocks: Block[] = [];
  private barge: BargeState = { angle: 0, angularVelocity: 0 };
  private started = false;
  private gameOver = false;
  private elapsed = 0;
  private visualTime = 0;
  private magmaBurstClock = 0;
  private trailClock = 0;
  private debrisBodies: DebrisVisual[] = [];
  private debrisPool: Phaser.GameObjects.Image[] = [];
  private ripplePool: RippleVisual[] = [];
  private lavaFront!: Phaser.GameObjects.TileSprite;
  private waterfallTiles: Phaser.GameObjects.TileSprite[] = [];
  private waterfallBlooms: Phaser.GameObjects.Image[] = [];
  private farCanyonTile!: Phaser.GameObjects.TileSprite;
  private midCanyonTile!: Phaser.GameObjects.TileSprite;
  private nearCanyonTile!: Phaser.GameObjects.TileSprite;
  private railTile!: Phaser.GameObjects.TileSprite;
  private hearthGlow!: Phaser.GameObjects.Image;
  private lavaSplashEmitter!: Phaser.GameObjects.Particles.ParticleEmitter;
  private speedDipUntil = 0;
  private sinking = false;
  private smashClock = 0;
  private score = 0;
  private distanceMeters = 0;
  private cruiseSpeed = BASE_CRUISE_SPEED;
  private surgeUntil = 0;
  private invulnerableUntil = 0;
  private rescuePrompt = false;
  private retries = 0;
  private nextGateAt = SLAG_GATE_INTERVAL;
  private nextPortAt = PORT_INTERVAL;
  private gateX = -1000;
  private gateClearance = 5;
  private viewportWidth = GAME_WIDTH;
  private viewportHeight = GAME_HEIGHT;
  private riverSurfaceY: number = LAYOUT.lavaY;
  private bargeX = BARGE_CENTER_X;
  private worldScale = 1;
  private lavaTile!: Phaser.GameObjects.TileSprite;
  private laserTile!: Phaser.GameObjects.TileSprite;
  private weldSeams: Phaser.GameObjects.Image[] = [];
  private deliveryBeam?: Phaser.GameObjects.Rectangle;
  private deliveryPort?: Phaser.GameObjects.Image;
  private gateVisual!: Phaser.GameObjects.Image;
  private bowSplash!: Phaser.GameObjects.Image;
  private surgeFlame!: Phaser.GameObjects.Image;
  private totalWelds = 0;
  private combo = 1;
  private best = 0;
  private overdriveUntil = 0;
  private buoyancy = PHYSICS.buoyancy;
  private centerPull: number = PHYSICS.centerPull;
  private cooldownScale = 1;
  private revived = false;
  private doubledScore = false;
  private craneX = BARGE_CENTER_X + CELL_SIZE / 2;
  private aimX = BARGE_CENTER_X + CELL_SIZE / 2;
  private aimTargetX = BARGE_CENTER_X + CELL_SIZE / 2;
  private heldAimDirection = 0;
  private keyRepeatClock = 0;
  private bufferedDropUntil = 0;
  private currentColor: string = COLORS[0];
  private hasValidWeld = false;
  private dropInProgress = false;
  private colorBag: string[] = [];
  private bargeVisual!: Phaser.GameObjects.Container;
  private crane!: Phaser.GameObjects.Container;
  private hammer!: Phaser.GameObjects.Container;
  private bargeHull!: Phaser.GameObjects.Image;
  private blockSprites: Phaser.GameObjects.Image[] = [];
  private ghostSprite!: Phaser.GameObjects.Image;
  private sparkEmitter!: Phaser.GameObjects.Particles.ParticleEmitter;
  private emberEmitter!: Phaser.GameObjects.Particles.ParticleEmitter;
  private steamEmitter!: Phaser.GameObjects.Particles.ParticleEmitter;
  private heatTrack!: Phaser.GameObjects.Rectangle;
  private heatFill!: Phaser.GameObjects.Rectangle;
  private heldBlockSprite!: Phaser.GameObjects.Image;
  private heatGlow!: Phaser.GameObjects.Image;
  private loadBeacon!: Phaser.GameObjects.Image;
  private aimGraphics!: Phaser.GameObjects.Graphics;
  private plasmaGraphics!: Phaser.GameObjects.Graphics;
  private atmosphere!: Phaser.GameObjects.Image;
  private autoDropDuration = AUTO_DROP_START_SECONDS;
  private autoDropRemaining = AUTO_DROP_START_SECONDS;
  private loadVentClock = 0;
  private currentFailure: FailureReason = 'stack';
  private adBusy = false;
  private hitStopTimer?: ReturnType<typeof setTimeout>;
  private thermalOrbs: Array<{ sprite: Phaser.GameObjects.Image; x: number; y: number }> = [];
  private nextThermalAt = 180;

  public constructor() { super('GameScene'); }

  public create(): void {
    this.tweens.killAll();
    this.time.removeAllEvents();
    for (const event of ['smash', 'retry', 'revive', 'doubleScore', 'mute', 'requestHud', 'play', 'pause', 'resume']) this.events.off(event);
    this.input.off('pointermove'); this.input.off('pointerdown'); this.input.off('pointerup');
    this.input.keyboard?.off('keydown', this.onKeyDown, this);
    this.input.keyboard?.off('keyup', this.onKeyUp, this);
    this.adBusy = false;
    if (this.hitStopTimer !== undefined) clearTimeout(this.hitStopTimer);
    this.hitStopTimer = undefined; this.time.timeScale = 1;
    this.blocks = []; this.barge = { angle: 0, angularVelocity: 0, y: 0, vy: 0 };
    this.debrisBodies = []; this.speedDipUntil = 0; this.sinking = false;
    this.started = false; this.gameOver = false;
    this.elapsed = 0; this.visualTime = 0; this.magmaBurstClock = 0; this.smashClock = 0;
    this.score = 0; this.totalWelds = 0; this.combo = 1; this.overdriveUntil = 0;
    this.distanceMeters = 0; this.cruiseSpeed = BASE_CRUISE_SPEED; this.surgeUntil = 0; this.invulnerableUntil = 0; this.rescuePrompt = false; this.nextGateAt = SLAG_GATE_INTERVAL; this.nextPortAt = PORT_INTERVAL; this.gateX = -1000;
    this.buoyancy = PHYSICS.buoyancy; this.centerPull = PHYSICS.centerPull; this.cooldownScale = 1;
    this.revived = false; this.doubledScore = false; this.aimX = BARGE_CENTER_X + CELL_SIZE / 2; this.aimTargetX = this.aimX; this.craneX = this.aimX;
    this.heldAimDirection = 0; this.keyRepeatClock = 0; this.bufferedDropUntil = 0;
    this.autoDropDuration = AUTO_DROP_START_SECONDS; this.autoDropRemaining = AUTO_DROP_START_SECONDS; this.loadVentClock = 0; this.currentFailure = 'stack';
    this.currentColor = COLORS[0]; this.colorBag = []; this.hasValidWeld = false; this.dropInProgress = false;
    this.cameras.main.setBackgroundColor(PALETTE.BG_OBSIDIAN);
    this.cameras.main.setZoom(1); this.cameras.main.resetFX();
    try { this.best = Number(globalThis.localStorage?.getItem(STORAGE_BEST_KEY) ?? 0) || 0; } catch { this.best = 0; }
    this.createCraftTextures();
    this.bakeRiverTextures();
    this.bakeCanyonTextures();
    this.bakeCanvasTexture('magma-orb', 64, 64, (ctx) => {
      const glow = ctx.createRadialGradient(32, 32, 3, 32, 32, 31); glow.addColorStop(0, '#fffde0'); glow.addColorStop(.24, '#ffe066'); glow.addColorStop(.5, '#ff7a00'); glow.addColorStop(1, 'rgba(255,85,0,0)');
      ctx.fillStyle = glow; ctx.fillRect(0, 0, 64, 64); ctx.strokeStyle = '#fff2a6'; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(32, 32, 25, 12, -.55, 0, Math.PI * 2); ctx.stroke();
    });
    this.thermalOrbs = []; this.nextThermalAt = 180;
    this.drawFoundry();
    this.atmosphere = this.add.image(0, 0, 'volcanic-atmosphere').setOrigin(0).setDisplaySize(GAME_WIDTH, GAME_HEIGHT).setDepth(-1);
    this.farCanyonTile = this.add.tileSprite(0, 0, GAME_WIDTH, GAME_HEIGHT, 'canyon-far').setOrigin(0).setDepth(0);
    this.midCanyonTile = this.add.tileSprite(0, 0, GAME_WIDTH, GAME_HEIGHT, 'canyon-mid').setOrigin(0).setDepth(1);
    this.nearCanyonTile = this.add.tileSprite(0, 0, GAME_WIDTH, GAME_HEIGHT, 'canyon-near').setOrigin(0).setDepth(2);
    this.waterfallTiles = [0, 1, 2].map((index) => this.add.tileSprite(GAME_WIDTH * (.2 + index * .3), 140, 34, 400, 'lava-waterfall').setBlendMode(Phaser.BlendModes.ADD).setDepth(1.5));
    this.waterfallBlooms = [0, 1, 2].map((index) => this.add.image(GAME_WIDTH * (.2 + index * .3), LAYOUT.lavaY - 28, 'waterfall-bloom').setBlendMode(Phaser.BlendModes.ADD).setDepth(2.6).setAlpha(.8));
    this.lavaTile = this.add.tileSprite(0, LAYOUT.lavaY, GAME_WIDTH, GAME_HEIGHT - LAYOUT.lavaY, 'lava-river').setOrigin(0).setDepth(2);
    this.lavaFront = this.add.tileSprite(0, LAYOUT.lavaY - 8, GAME_WIDTH, 42, 'lava-surface').setOrigin(0).setDepth(4);
    this.bargeVisual = this.add.container(BARGE_CENTER_X, LAYOUT.bargeY);
    this.bargeHull = this.add.image(0, 0, 'barge-hull').setDisplaySize(LAYOUT.bargeWidth, LAYOUT.bargeHeight);
    this.loadBeacon = this.add.image(0, 0, 'warning-beacon').setDisplaySize(28, 28).setBlendMode(Phaser.BlendModes.ADD).setDepth(5).setVisible(false);
    this.bakeCanvasTexture('bow-splash', 120, 70, (ctx) => {
      const glow = ctx.createRadialGradient(65, 40, 3, 65, 40, 45); glow.addColorStop(0, 'rgba(255,245,175,.95)'); glow.addColorStop(.3, 'rgba(255,130,20,.8)'); glow.addColorStop(1, 'rgba(255,70,0,0)'); ctx.fillStyle = glow; ctx.fillRect(0, 0, 120, 70);
      ctx.strokeStyle = '#fff0a8'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(6, 48); ctx.quadraticCurveTo(50, 10, 108, 40); ctx.stroke();
    });
    this.bakeCanvasTexture('surge-flame', 100, 60, (ctx) => {
      ctx.fillStyle = '#00d2ff'; ctx.beginPath(); ctx.moveTo(95, 5); ctx.lineTo(4, 30); ctx.lineTo(95, 55); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff3b0'; ctx.beginPath(); ctx.moveTo(88, 20); ctx.lineTo(22, 30); ctx.lineTo(88, 40); ctx.closePath(); ctx.fill();
    });
    this.bowSplash = this.add.image(BARGE_CENTER_X, LAYOUT.bargeY, 'bow-splash').setDisplaySize(120, 70).setBlendMode(Phaser.BlendModes.ADD).setDepth(4);
    this.surgeFlame = this.add.image(-LAYOUT.bargeWidth / 2 + 22, 23, 'surge-flame').setDisplaySize(90, 52).setBlendMode(Phaser.BlendModes.ADD).setVisible(false);
    this.bargeVisual.add([this.bargeHull, this.surgeFlame]);
    this.crane = this.add.container(this.craneX, LAYOUT.craneY);
    this.drawCrane();
    this.laserTile = this.add.tileSprite(this.craneX, LAYOUT.craneY + 136, 4, 0, 'laser-dots').setOrigin(.5, 0).setDepth(7).setBlendMode(Phaser.BlendModes.ADD);
    this.aimGraphics = this.add.graphics().setDepth(8).setBlendMode(Phaser.BlendModes.ADD);
    this.plasmaGraphics = this.add.graphics().setDepth(8).setBlendMode(Phaser.BlendModes.ADD);
    this.hammer = this.add.container(BARGE_CENTER_X, LAYOUT.hammerY).setDepth(8);
    this.hammer.add(this.add.image(0, 0, 'hammer-press').setDisplaySize(500, 74));
    this.bakeGateTexture();
    this.gateVisual = this.add.image(-1000, 290, 'slag-gate').setDepth(5).setVisible(false);
    this.blockSprites = Array.from({ length: GRID_COLUMNS * GRID_ROWS }, () => this.add.image(0, 0, `block-${COLORS[0]}`).setDisplaySize(BLOCK_WIDTH, BLOCK_HEIGHT).setDepth(6).setVisible(false));
    this.ghostSprite = this.add.image(0, 0, `block-${COLORS[0]}`).setDisplaySize(BLOCK_WIDTH, BLOCK_HEIGHT).setDepth(5).setAlpha(0.34).setVisible(false);
    this.weldSeams = Array.from({ length: 48 }, () => this.add.image(-1000, -1000, 'weld-seam').setBlendMode(Phaser.BlendModes.ADD).setDepth(8).setVisible(false));
    this.deliveryPort = this.add.image(-1000, -1000, 'smelter-port').setDepth(5).setVisible(false);
    this.deliveryBeam = this.add.rectangle(-1000, -1000, 12, 250, 0xffe066, .34).setBlendMode(Phaser.BlendModes.ADD).setDepth(7).setVisible(false);
    if (!this.textures.exists('foundry-spark')) {
      const spark = this.make.graphics({ x: 0, y: 0 });
      spark.fillStyle(0xffffff, 1).fillCircle(4, 4, 4); spark.generateTexture('foundry-spark', 8, 8); spark.destroy();
    }
    this.sparkEmitter = this.add.particles(0, 0, 'foundry-spark', {
      maxParticles: 40,
      lifespan: { min: VFX.sparkLifeMin, max: VFX.sparkLifeMax }, speed: { min: VFX.sparkSpeedMin, max: VFX.sparkSpeedMax },
      angle: { min: 205, max: 335 }, gravityY: VFX.sparkGravityY, scale: { start: VFX.sparkScaleStart, end: VFX.sparkScaleEnd },
      alpha: { start: 1, end: 0 }, tint: [...VFX.sparkTint], blendMode: 'ADD', emitting: false,
    }).setDepth(11);
    this.emberEmitter = this.add.particles(0, 0, 'foundry-spark', {
      maxParticles: 50,
      x: { min: 0, max: GAME_WIDTH }, y: { min: 130, max: GAME_HEIGHT - 100 },
      lifespan: { min: 1800, max: 3200 }, speedY: { min: -100, max: -28 }, speedX: { min: -16, max: 16 },
      scale: { start: 0.55, end: 0 }, alpha: { start: 0.8, end: 0 }, tint: [0xffe066, 0xff5500, 0xffffff],
      blendMode: 'ADD', frequency: 55, quantity: 1,
    }).setDepth(2);
    this.steamEmitter = this.add.particles(0, 0, 'foundry-spark', {
      maxParticles: 40,
      lifespan: { min: 500, max: 950 }, speed: { min: 50, max: 180 }, angle: { min: 205, max: 335 },
      gravityY: -90, scale: { start: 1.3, end: 0.1 }, alpha: { start: 0.75, end: 0 },
      tint: [0xffffff, 0xc8f9ff, 0xffe066], blendMode: 'ADD', emitting: false,
    }).setDepth(12);
    this.lavaSplashEmitter = this.add.particles(0, 0, 'foundry-spark', {
      maxParticles: 40, lifespan: { min: 360, max: 920 }, speed: { min: 120, max: 420 },
      angle: { min: 215, max: 325 }, gravityY: 520, scale: { start: 1.2, end: 0 },
      alpha: { start: 1, end: 0 }, tint: [0xfff4a3, 0xffb000, 0xff4d00], blendMode: 'ADD', emitting: false,
    }).setDepth(12);
    this.createDebrisPools();
    this.layout(this.scale.width || GAME_WIDTH, this.scale.height || GAME_HEIGHT);
    this.scale.off('resize', this.handleResize, this);
    this.scale.on('resize', this.handleResize, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off('resize', this.handleResize, this));
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.shutdown, this);
    this.scene.launch('UiScene');
    this.events.on('smash', () => this.smash());
    this.events.on('retry', () => this.retry());
    this.events.on('play', () => this.beginRun());
    this.events.on('pause', () => { if (this.started && !this.gameOver && !this.scene.isPaused()) { this.heldAimDirection = 0; gameplayStop(); this.scene.pause(); this.scene.get('UiScene')?.events.emit('paused'); } });
    this.events.on('resume', () => { this.scene.resume(); gameplayStart(); this.scene.get('UiScene')?.events.emit('resumed'); });
    this.events.on('revive', () => void this.revive());
    this.events.on('doubleScore', () => void this.doubleScore());
    this.events.on('mute', () => { audio.toggleMuted(); this.emitHud(); });
    this.events.on('requestHud', () => this.emitHud());
    this.input.keyboard?.on('keydown', this.onKeyDown, this);
    this.input.keyboard?.on('keyup', this.onKeyUp, this);
    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      if (pointer.y >= 145 && pointer.y < this.viewportHeight - 120 && !this.gameOver) this.aimTargetX = this.snapAim(pointer.x);
    });
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      audio.unlock();
      if (this.gameOver) return;
      if (pointer.button === 2) { this.smash(); return; }
      if (!this.started) return;
      if (pointer.y >= 145 && pointer.y < this.viewportHeight - 120) {
        this.aimTargetX = this.snapAim(pointer.x); this.aimX = this.aimTargetX;
        this.craneX = this.aimTargetX;
        this.beginRun();
        this.dropBlock();
      }
    });
    this.input.mouse?.disableContextMenu();
    this.renderWorld();
    this.emitHud();
  }

  private shutdown(): void {
    for (const event of ['smash', 'retry', 'revive', 'doubleScore', 'mute', 'requestHud', 'play', 'pause', 'resume']) this.events.off(event);
    this.input.removeAllListeners();
    this.input.keyboard?.off('keydown', this.onKeyDown, this);
    this.input.keyboard?.off('keyup', this.onKeyUp, this);
    this.scale.off('resize', this.handleResize, this);
    if (this.hitStopTimer !== undefined) clearTimeout(this.hitStopTimer);
    this.hitStopTimer = undefined;
    this.time.timeScale = 1;
    this.adBusy = false;
  }

  private drawFoundry(): void {
    this.hearthGlow = this.add.image(this.viewportWidth / 2, this.viewportHeight * .61, 'hearth-glow').setDisplaySize(this.viewportWidth * .9, this.viewportHeight * .86).setBlendMode(Phaser.BlendModes.ADD).setDepth(2.5);
    this.railTile = this.add.tileSprite(0, 102, this.viewportWidth, 20, 'gantry-rail').setOrigin(0).setDepth(4);
  }  private createCraftTextures(): void {
    for (let index = 0; index < COLORS.length; index += 1) {
      const color = COLORS[index], key = `block-${color}`;
      this.bakeCanvasTexture(key, BLOCK_WIDTH, BLOCK_HEIGHT, (ctx) => {
        ctx.shadowColor = color; ctx.shadowBlur = 11;
        this.roundedPath(ctx, 2, 2, BLOCK_WIDTH - 4, BLOCK_HEIGHT - 4, 8);
        const outer = ctx.createLinearGradient(0, 0, 0, BLOCK_HEIGHT);
        outer.addColorStop(0, '#46566B'); outer.addColorStop(0.34, '#111A29'); outer.addColorStop(1, '#050811');
        ctx.fillStyle = outer; ctx.fill(); ctx.shadowBlur = 0;
        this.roundedPath(ctx, 5, 5, BLOCK_WIDTH - 10, BLOCK_HEIGHT - 10, 6);
        const metal = ctx.createLinearGradient(0, 5, 0, BLOCK_HEIGHT - 5);
        metal.addColorStop(0, '#F7FDFF'); metal.addColorStop(0.13, '#596B82'); metal.addColorStop(0.24, '#18243A'); metal.addColorStop(1, '#263248');
        ctx.fillStyle = metal; ctx.fill();
        this.roundedPath(ctx, 8, 8, BLOCK_WIDTH - 16, BLOCK_HEIGHT - 16, 4);
        const alloy = ctx.createLinearGradient(0, 8, 0, BLOCK_HEIGHT - 8);
        alloy.addColorStop(0, this.tint(color, 48)); alloy.addColorStop(0.28, color); alloy.addColorStop(0.76, color); alloy.addColorStop(1, this.tint(color, -48));
        ctx.fillStyle = alloy; ctx.fill();
        const core = ctx.createRadialGradient(BLOCK_WIDTH / 2, BLOCK_HEIGHT / 2, 2, BLOCK_WIDTH / 2, BLOCK_HEIGHT / 2, 24);
        core.addColorStop(0, 'rgba(255,255,255,.95)'); core.addColorStop(0.18, `${color}E8`); core.addColorStop(0.7, `${color}70`); core.addColorStop(1, `${color}00`);
        ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = core; ctx.fillRect(11, 9, BLOCK_WIDTH - 22, BLOCK_HEIGHT - 18); ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = 'rgba(255,255,255,.94)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(10, BLOCK_HEIGHT - 11); ctx.lineTo(10, 10); ctx.lineTo(BLOCK_WIDTH - 11, 10); ctx.stroke();
        ctx.fillStyle = 'rgba(2,7,16,.9)';
        for (const points of [ [[5,5],[14,5],[5,14]], [[BLOCK_WIDTH-5,5],[BLOCK_WIDTH-14,5],[BLOCK_WIDTH-5,14]], [[5,BLOCK_HEIGHT-5],[14,BLOCK_HEIGHT-5],[5,BLOCK_HEIGHT-14]], [[BLOCK_WIDTH-5,BLOCK_HEIGHT-5],[BLOCK_WIDTH-14,BLOCK_HEIGHT-5],[BLOCK_WIDTH-5,BLOCK_HEIGHT-14]] ]) {
          ctx.beginPath(); ctx.moveTo(points[0][0], points[0][1]); ctx.lineTo(points[1][0], points[1][1]); ctx.lineTo(points[2][0], points[2][1]); ctx.closePath(); ctx.fill();
        }
        this.drawBlockEmblem(ctx, index, color);
      });
    }
    for (const color of COLORS) this.bakeCanvasTexture(`ingot-${color}`, BLOCK_WIDTH, BLOCK_HEIGHT, (ctx) => {
      ctx.shadowColor = '#ffe066'; ctx.shadowBlur = 12; this.roundedPath(ctx, 2, 2, BLOCK_WIDTH - 4, BLOCK_HEIGHT - 4, 7); ctx.fillStyle = '#d7a938'; ctx.fill(); ctx.shadowBlur = 0;
      this.roundedPath(ctx, 6, 5, BLOCK_WIDTH - 12, BLOCK_HEIGHT - 10, 5); const metal = ctx.createLinearGradient(0, 5, 0, BLOCK_HEIGHT - 5); metal.addColorStop(0, '#fff1a8'); metal.addColorStop(.28, color); metal.addColorStop(.62, '#344054'); metal.addColorStop(1, '#c78e20'); ctx.fillStyle = metal; ctx.fill();
      ctx.strokeStyle = 'rgba(255,248,205,.95)'; ctx.lineWidth = 2; ctx.strokeRect(7, 6, BLOCK_WIDTH - 14, BLOCK_HEIGHT - 12);
      ctx.fillStyle = '#fff2aa'; for (const x of [11, BLOCK_WIDTH - 11]) { ctx.beginPath(); ctx.arc(x, 10, 2, 0, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.arc(x, BLOCK_HEIGHT - 10, 2, 0, Math.PI * 2); ctx.fill(); }
    });
    this.bakeCanvasTexture('warning-beacon', 48, 48, (ctx) => { const g = ctx.createRadialGradient(24, 24, 2, 24, 24, 23); g.addColorStop(0, '#fff6e8'); g.addColorStop(.28, '#ff3448'); g.addColorStop(.66, 'rgba(255,35,54,.68)'); g.addColorStop(1, 'rgba(255,35,54,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, 48, 48); });
    this.bakeCanvasTexture('barge-hull', LAYOUT.bargeWidth, LAYOUT.bargeHeight, (ctx) => {
      const hull = ctx.createLinearGradient(0, 34, 0, 128); hull.addColorStop(0, '#62758b'); hull.addColorStop(.16, '#27364a'); hull.addColorStop(.52, '#101826'); hull.addColorStop(1, '#03070d');
      ctx.shadowColor = '#ff4d00'; ctx.shadowBlur = 20; ctx.fillStyle = hull;
      ctx.beginPath(); ctx.moveTo(20, 42); ctx.lineTo(440, 42); ctx.lineTo(494, 28); ctx.lineTo(558, 63); ctx.lineTo(512, 104); ctx.lineTo(454, 123); ctx.lineTo(82, 123); ctx.lineTo(40, 106); ctx.lineTo(15, 76); ctx.closePath(); ctx.fill(); ctx.shadowBlur = 0;
      ctx.strokeStyle = '#b5c4d4'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(26, 43); ctx.lineTo(438, 43); ctx.lineTo(494, 30); ctx.stroke();
      ctx.strokeStyle = '#ffad32'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(438, 47); ctx.lineTo(496, 35); ctx.lineTo(548, 63); ctx.lineTo(508, 96); ctx.stroke();
      ctx.fillStyle = '#111a28'; ctx.beginPath(); ctx.moveTo(138, 56); ctx.lineTo(422, 56); ctx.lineTo(458, 64); ctx.lineTo(442, 94); ctx.lineTo(123, 94); ctx.lineTo(105, 74); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#71849a'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(116, 54); ctx.lineTo(425, 54); ctx.lineTo(460, 65); ctx.stroke();
      ctx.strokeStyle = '#46596f'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(128, 98); ctx.lineTo(444, 98); ctx.stroke();
      // Raised stern boiler and smokestack.
      const boiler = ctx.createLinearGradient(48, 6, 130, 58); boiler.addColorStop(0, '#c6d0da'); boiler.addColorStop(.2, '#46566b'); boiler.addColorStop(.54, '#1d2b3d'); boiler.addColorStop(1, '#070d17');
      ctx.fillStyle = boiler; ctx.beginPath(); ctx.moveTo(48, 52); ctx.lineTo(58, 23); ctx.quadraticCurveTo(67, 8, 91, 8); ctx.lineTo(126, 19); ctx.lineTo(139, 53); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#111a26'; ctx.fillRect(74, 2, 21, 24); ctx.fillStyle = '#66788c'; ctx.fillRect(70, 0, 29, 7); ctx.fillStyle = '#ff6a12'; ctx.fillRect(78, 12, 12, 8);
      ctx.fillStyle = '#ff5a0b'; ctx.shadowColor = '#ff7a00'; ctx.shadowBlur = 12; ctx.beginPath(); ctx.arc(93, 40, 15, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
      ctx.fillStyle = '#ffe48a'; ctx.beginPath(); ctx.arc(93, 40, 8, 0, Math.PI * 2); ctx.fill();
      // Riveted armored gunwales, deck bolts and heat-shield ram.
      ctx.strokeStyle = '#a8b7c7'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(36, 48); ctx.lineTo(108, 48); ctx.moveTo(144, 49); ctx.lineTo(430, 49); ctx.stroke();
      ctx.fillStyle = '#d8e2ed';
      for (let x = 30; x < 468; x += 28) { ctx.beginPath(); ctx.arc(x, x < 110 ? 53 : 50, 2.5, 0, Math.PI * 2); ctx.fill(); ctx.beginPath(); ctx.arc(x, 112, 2.5, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = '#f04c0a'; ctx.shadowColor = '#ff5900'; ctx.shadowBlur = 16; ctx.beginPath(); ctx.moveTo(480, 38); ctx.lineTo(558, 63); ctx.lineTo(508, 91); ctx.lineTo(520, 63); ctx.closePath(); ctx.fill(); ctx.shadowBlur = 0;
      ctx.strokeStyle = '#ffe28a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(497, 47); ctx.lineTo(541, 63); ctx.lineTo(511, 80); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,.45)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(35, 83); ctx.lineTo(480, 83); ctx.stroke();
      ctx.strokeStyle = '#f8fbff'; ctx.lineWidth = 8; ctx.beginPath(); ctx.moveTo(38, 53); ctx.lineTo(473, 53); ctx.stroke();
      ctx.strokeStyle = '#e52f46'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(38, 53); ctx.lineTo(473, 53); ctx.stroke();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; for (let x = 52; x < 470; x += 30) { ctx.beginPath(); ctx.moveTo(x, 48); ctx.lineTo(x, 59); ctx.stroke(); }
      ctx.fillStyle = '#fff'; ctx.fillRect(86, 47, 10, 12); ctx.fillStyle = '#e52f46'; ctx.fillRect(88, 49, 6, 8);
    });
    this.bakeCanvasTexture('hammer-press', 680, 100, (ctx) => {
      ctx.shadowColor = '#FF5500'; ctx.shadowBlur = 14;
      this.roundedPath(ctx, 110, 33, 460, 38, 9);
      const steel = ctx.createLinearGradient(0, 32, 0, 74);
      steel.addColorStop(0, '#D8E7F7'); steel.addColorStop(0.12, '#5B6E85'); steel.addColorStop(0.35, '#26364D'); steel.addColorStop(0.8, '#0B1320'); steel.addColorStop(1, '#66778A');
      ctx.fillStyle = steel; ctx.fill(); ctx.shadowBlur = 0;
      this.roundedPath(ctx, 118, 39, 444, 22, 5); const face = ctx.createLinearGradient(0, 39, 0, 61); face.addColorStop(0, '#364A62'); face.addColorStop(1, '#111B2B'); ctx.fillStyle = face; ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.82)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(120, 36); ctx.lineTo(560, 36); ctx.stroke();
      ctx.fillStyle = '#FFB800'; ctx.fillRect(110, 66, 460, 7);
      ctx.fillStyle = '#131B29';
      for (let x = 115; x < 565; x += 24) { ctx.beginPath(); ctx.moveTo(x, 73); ctx.lineTo(x + 12, 73); ctx.lineTo(x + 7, 66); ctx.closePath(); ctx.fill(); }
      for (const x of [40, 640]) {
        this.roundedPath(ctx, x - 8, 4, 16, 53, 5); const piston = ctx.createLinearGradient(x - 8, 0, x + 8, 0); piston.addColorStop(0, '#26354A'); piston.addColorStop(0.35, '#F4FAFF'); piston.addColorStop(0.65, '#8496AC'); piston.addColorStop(1, '#111927'); ctx.fillStyle = piston; ctx.fill();
        ctx.fillStyle = '#DBE8F5'; ctx.fillRect(x - 2, 9, 4, 42);
      }
      for (const x of [128, 552]) { ctx.fillStyle = '#FF6B20'; ctx.beginPath(); ctx.arc(x, 52, 4, 0, Math.PI * 2); ctx.fill(); }
    });
    this.bakeCanvasTexture('hearth-glow', 960, 620, (ctx) => {
      const glow = ctx.createRadialGradient(480, 390, 18, 480, 390, 470);
      glow.addColorStop(0, 'rgba(255,85,0,.28)'); glow.addColorStop(0.52, 'rgba(255,158,0,.12)'); glow.addColorStop(1, 'rgba(255,158,0,0)');
      ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = glow; ctx.fillRect(0, 0, 960, 620);
    });
  }
  private bakeCanvasTexture(key: string, width: number, height: number, draw: (context: CanvasRenderingContext2D) => void): void {
    if (this.textures.exists(key)) return;
    const scale = 2, canvas = document.createElement('canvas');
    canvas.width = width * scale; canvas.height = height * scale;
    const context = canvas.getContext('2d');
    if (!context) throw new Error(`Canvas2D is unavailable while baking ${key}`);
    context.scale(scale, scale); context.imageSmoothingEnabled = true;
    draw(context);
    this.textures.addCanvas(key, canvas);
  }
  private bakeRiverTextures(): void {
    this.bakeCanvasTexture('lava-river', 512, 180, (ctx) => {
      const g = ctx.createLinearGradient(0, 0, 0, 180); g.addColorStop(0, '#ffe066'); g.addColorStop(0.12, '#ff5500'); g.addColorStop(0.46, '#b81d00'); g.addColorStop(1, '#12050b');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 180);
      for (let x = 0; x < 512; x += 8) { const y = 7 + Math.sin(x * .05) * 5 + Math.sin(x * .12) * 3; ctx.fillStyle = x % 3 ? '#ff8a19' : '#fff0a8'; ctx.fillRect(x, y, 5, 2); }
      for (let i = 0; i < 26; i++) { ctx.fillStyle = i % 2 ? '#ffb800' : '#ff5500'; ctx.globalAlpha = .32; ctx.beginPath(); ctx.ellipse((i * 79) % 512, 50 + (i * 31) % 120, 2 + i % 4, 1 + i % 3, 0, 0, Math.PI * 2); ctx.fill(); }
    });
    this.bakeCanvasTexture('lava-surface', 512, 42, (ctx) => {
      const gradient = ctx.createLinearGradient(0, 0, 0, 42);
      gradient.addColorStop(0, 'rgba(255,238,139,.8)'); gradient.addColorStop(.18, 'rgba(255,107,0,.76)'); gradient.addColorStop(.68, 'rgba(255,75,0,.34)'); gradient.addColorStop(1, 'rgba(255,55,0,0)');
      ctx.fillStyle = gradient; ctx.beginPath(); ctx.moveTo(0, 10);
      for (let x = 0; x <= 512; x += 8) ctx.lineTo(x, 10 + Math.sin(x * .028) * 5 + Math.sin(x * .071) * 3);
      ctx.lineTo(512, 42); ctx.lineTo(0, 42); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(255,245,174,.92)'; ctx.lineWidth = 2; ctx.beginPath();
      for (let x = 0; x <= 512; x += 8) ctx.lineTo(x, 9 + Math.sin(x * .028) * 5 + Math.sin(x * .071) * 3);
      ctx.stroke();
    });
  }
  private bakeCanyonTextures(): void {
    this.bakeCanvasTexture('volcanic-atmosphere', 512, 720, (ctx) => {
      const gradient = ctx.createLinearGradient(0, 0, 0, 720);
      gradient.addColorStop(0, '#1A0E0A'); gradient.addColorStop(.42, '#17111a'); gradient.addColorStop(1, '#0D111C');
      ctx.fillStyle = gradient; ctx.fillRect(0, 0, 512, 720);
      const glow = ctx.createRadialGradient(256, 390, 20, 256, 390, 350);
      glow.addColorStop(0, 'rgba(255,85,0,.22)'); glow.addColorStop(1, 'rgba(255,85,0,0)');
      ctx.fillStyle = glow; ctx.fillRect(0, 0, 512, 720);
    });
    this.bakeCanvasTexture('canyon-far', 512, 720, (ctx) => {
      const mist = ctx.createLinearGradient(0, 150, 0, 720); mist.addColorStop(0, 'rgba(21,27,40,.35)'); mist.addColorStop(1, 'rgba(21,27,40,.92)'); ctx.fillStyle = mist; ctx.fillRect(0, 0, 512, 720);
      for (let i = -1; i < 5; i++) {
        const x = i * 128 + 5, w = 118, top = 145 + ((i + 1) % 2) * 34;
        ctx.fillStyle = '#151B28'; ctx.beginPath(); ctx.moveTo(x, 720); ctx.lineTo(x, top + 44); ctx.quadraticCurveTo(x + 12, top, x + w / 2, top); ctx.quadraticCurveTo(x + w - 12, top, x + w, top + 44); ctx.lineTo(x + w, 720); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(255,85,0,.32)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x + 5, top + 46); ctx.quadraticCurveTo(x + 14, top + 5, x + w / 2, top + 4); ctx.quadraticCurveTo(x + w - 14, top + 5, x + w - 5, top + 46); ctx.stroke();
        const fall = ctx.createLinearGradient(0, top + 70, 0, 680); fall.addColorStop(0, 'rgba(255,85,0,.48)'); fall.addColorStop(1, 'rgba(255,85,0,0)'); ctx.fillStyle = fall; ctx.fillRect(x + w / 2 - 3, top + 70, 6, 390);
      }
    });
    this.bakeCanvasTexture('canyon-mid', 512, 720, (ctx) => {
      ctx.fillStyle = '#0E131D'; ctx.beginPath(); ctx.moveTo(0, 720);
      for (let x = 0; x <= 512; x += 8) { const y = 480 + Math.sin(x * Math.PI * 2 / 512 * 2) * 42 + Math.sin(x * Math.PI * 2 / 512 * 7) * 28 + Math.sin(x * Math.PI * 2 / 512 * 17) * 12; ctx.lineTo(x, y); }
      ctx.lineTo(512, 720); ctx.closePath(); ctx.fill();
      for (let i = -1; i < 10; i++) { const x = i * 64 + 32, h = 90 + ((i + 4) % 4) * 34, w = 24; ctx.fillStyle = '#0E131D'; ctx.beginPath(); ctx.moveTo(x - w, 720); ctx.lineTo(x, 720 - h); ctx.lineTo(x + w, 720); ctx.closePath(); ctx.fill(); }
    });
    this.bakeCanvasTexture('canyon-near', 512, 720, (ctx) => {
      ctx.fillStyle = '#080B11';
      for (let i = -1; i < 10; i++) { const x = i * 64 + 8, w = 38, top = 330 + ((i + 4) % 4) * 55; ctx.beginPath(); ctx.moveTo(x, 720); ctx.lineTo(x - 6, top + 48); ctx.lineTo(x + w * .28, top); ctx.lineTo(x + w * .62, top + 34); ctx.lineTo(x + w + 8, 720); ctx.closePath(); ctx.fill(); }
    });
    this.bakeCanvasTexture('gantry-rail', 128, 20, (ctx) => {
      const steel = ctx.createLinearGradient(0, 0, 0, 20); steel.addColorStop(0, '#d8e4ef'); steel.addColorStop(.2, '#52657b'); steel.addColorStop(.55, '#172333'); steel.addColorStop(1, '#8998a8'); ctx.fillStyle = steel; ctx.fillRect(0, 2, 128, 16); ctx.fillStyle = '#ffb800'; ctx.fillRect(0, 18, 128, 2); ctx.fillStyle = '#e8f1fb'; ctx.fillRect(0, 2, 128, 2); for (let x = 8; x < 128; x += 32) { ctx.fillStyle = '#243348'; ctx.fillRect(x, 5, 5, 8); }
    });
    this.bakeCanvasTexture('heat-glow', 96, 20, (ctx) => { const g = ctx.createRadialGradient(48, 10, 2, 48, 10, 48); g.addColorStop(0, 'rgba(255,245,205,.95)'); g.addColorStop(.35, 'rgba(255,110,28,.78)'); g.addColorStop(1, 'rgba(255,55,0,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, 96, 20); });
    this.bakeCanvasTexture('lava-waterfall', 48, 128, (ctx) => { const g = ctx.createLinearGradient(0, 0, 48, 0); g.addColorStop(0, 'rgba(255,76,0,0)'); g.addColorStop(.18, 'rgba(255,85,0,.5)'); g.addColorStop(.38, '#FF5500'); g.addColorStop(.5, '#FFE066'); g.addColorStop(.62, '#FF5500'); g.addColorStop(.82, 'rgba(255,85,0,.5)'); g.addColorStop(1, 'rgba(255,76,0,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, 48, 128); for (let y = 0; y < 128; y += 9) { const x = 16 + Math.sin(y * .23) * 5; ctx.fillStyle = 'rgba(255,250,187,.9)'; ctx.fillRect(x, y, 4 + y % 7, 5); } });
    this.bakeCanvasTexture('waterfall-bloom', 128, 64, (ctx) => { const g = ctx.createRadialGradient(64, 32, 2, 64, 32, 62); g.addColorStop(0, 'rgba(255,255,220,.98)'); g.addColorStop(.18, 'rgba(255,224,102,.94)'); g.addColorStop(.4, 'rgba(255,85,0,.78)'); g.addColorStop(1, 'rgba(255,55,0,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 64); for (let i = 0; i < 10; i += 1) { const x = 64 + Math.sin(i * 3.7) * (8 + i * 3), y = 32 + Math.cos(i * 2.2) * (5 + i); ctx.fillStyle = `rgba(255,255,220,${.45 - i * .035})`; ctx.beginPath(); ctx.arc(x, y, 3 + (i % 3), 0, Math.PI * 2); ctx.fill(); } });
    this.bakeCanvasTexture('ghost-block', BLOCK_WIDTH, BLOCK_HEIGHT, (ctx) => { ctx.fillStyle = 'rgba(225,250,255,.12)'; this.roundedPath(ctx, 3, 3, BLOCK_WIDTH - 6, BLOCK_HEIGHT - 6, 7); ctx.fill(); ctx.setLineDash([7, 4]); ctx.strokeStyle = '#f5fbff'; ctx.lineWidth = 3; this.roundedPath(ctx, 3, 3, BLOCK_WIDTH - 6, BLOCK_HEIGHT - 6, 7); ctx.stroke(); ctx.setLineDash([]); });
    this.bakeCanvasTexture('laser-dots', 8, 16, (ctx) => { ctx.fillStyle = 'rgba(219,250,255,.9)'; ctx.fillRect(3, 0, 2, 8); });
    this.bakeCanvasTexture('weld-seam', 64, 10, (ctx) => { const g = ctx.createLinearGradient(0, 0, 0, 10); g.addColorStop(0, 'rgba(255,224,102,0)'); g.addColorStop(.5, '#fff7cc'); g.addColorStop(1, 'rgba(255,224,102,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 10); });
    this.bakeCanvasTexture('smelter-port', 320, 170, (ctx) => {
      ctx.fillStyle = '#141d2b'; ctx.fillRect(20, 8, 280, 32); ctx.fillStyle = '#aebdce'; ctx.fillRect(28, 8, 264, 5); ctx.fillStyle = '#27384c'; ctx.fillRect(38, 40, 18, 120); ctx.fillRect(264, 40, 18, 120); ctx.fillStyle = '#ffb800'; ctx.fillRect(28, 156, 264, 5); ctx.fillStyle = '#ffe066'; ctx.fillRect(146, 40, 28, 10);
    });
  }
  private bakeGateTexture(): void {
    this.bakeCanvasTexture('slag-gate', 500, 150, (ctx) => {
      ctx.shadowColor = '#ffb800'; ctx.shadowBlur = 20; ctx.fillStyle = '#30323b'; ctx.fillRect(0, 4, 500, 36); ctx.shadowBlur = 0;
      ctx.fillStyle = '#ffb800'; ctx.fillRect(0, 38, 500, 5); ctx.fillStyle = '#ffd166';
      for (let x = 5; x < 500; x += 28) { ctx.beginPath(); ctx.moveTo(x, 43); ctx.lineTo(x + 15, 43); ctx.lineTo(x + 7, 58); ctx.closePath(); ctx.fill(); }
      ctx.setLineDash([8, 8]); ctx.strokeStyle = 'rgba(255,70,35,.95)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(20, 80); ctx.lineTo(480, 80); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#fff0a8'; ctx.fillRect(16, 76, 5, 8); ctx.fillRect(479, 76, 5, 8);
      ctx.fillStyle = '#171d27'; ctx.fillRect(0, 0, 20, 150); ctx.fillRect(480, 0, 20, 150);
    });
  }
  private layout(width: number, height: number): void {
    this.viewportWidth = Math.max(320, width); this.viewportHeight = Math.max(360, height);
    const narrow = width < height * 0.78;
    this.bargeX = narrow ? width * 0.5 : width * 0.38;
    this.worldScale = narrow ? Math.min(1, width / 650) : Math.min(1, height / 720);
    this.aimX = this.bargeX + cellCenterX(4) * this.worldScale; this.aimTargetX = this.aimX; this.craneX = this.aimX;
    const riverY = Math.min(height - 118, Math.max(height * 0.76, 300));
    this.riverSurfaceY = riverY;
    const boatY = riverY - 24;
    this.barge.y = boatY;
    this.bargeVisual?.setPosition(this.bargeX, boatY).setScale(this.worldScale);
    this.hearthGlow?.setPosition(width / 2, height * .61).setDisplaySize(width * .9, height * .86);
    this.lavaTile?.setPosition(0, riverY).setSize(width, Math.max(60, height - riverY));
    this.lavaFront?.setPosition(0, riverY - 8).setSize(width, 42);
    this.bowSplash?.setPosition(this.bargeX + this.worldScale * LAYOUT.bargeWidth * .47, boatY + 9).setScale(this.worldScale);
    this.farCanyonTile?.setSize(width, height);
    this.midCanyonTile?.setSize(width, height);
    this.nearCanyonTile?.setSize(width, height);
    this.waterfallTiles.forEach((tile, index) => tile.setPosition(width * (.2 + index * .3), 140).setSize(34, Math.max(80, riverY - 140)));
    this.waterfallBlooms.forEach((bloom, index) => bloom.setPosition(width * (.2 + index * .3), riverY - 28));
    this.railTile?.setPosition(0, 102).setSize(width, 20);
    this.hammer?.setPosition(this.craneX, LAYOUT.hammerY).setScale(Math.min(1, width / 900));
    this.crane?.setY(LAYOUT.craneY);
    if (this.gateVisual?.active) this.gateVisual.setY(riverY - 240);
    this.cameras.main.setViewport(0, 0, width, height);
  }
  private handleResize(size: Phaser.Structs.Size): void { this.layout(size.width, size.height); }
  private createDebrisPools(): void {
    this.debrisPool = Array.from({ length: 64 }, () => this.add.image(-1000, -1000, `block-${COLORS[0]}`).setVisible(false).setDepth(10));
    const rippleTexture = 'lava-ripple';
    this.bakeCanvasTexture(rippleTexture, 96, 28, (ctx) => {
      const g = ctx.createRadialGradient(48, 14, 3, 48, 14, 46); g.addColorStop(0, 'rgba(255,239,142,.85)'); g.addColorStop(.3, 'rgba(255,122,0,.62)'); g.addColorStop(1, 'rgba(255,70,0,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 96, 28); ctx.strokeStyle = 'rgba(255,217,89,.9)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(48, 14, 42, 8, 0, 0, Math.PI * 2); ctx.stroke();
    });
    this.ripplePool = Array.from({ length: 8 }, () => ({ sprite: this.add.image(-1000, -1000, rippleTexture).setVisible(false).setDepth(5), age: 2 }));
  }
  private roundedPath(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number): void {
    ctx.beginPath(); ctx.moveTo(x + radius, y); ctx.lineTo(x + width - radius, y); ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
    ctx.lineTo(x + width, y + height - radius); ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
    ctx.lineTo(x + radius, y + height); ctx.quadraticCurveTo(x, y + height, x, y + height - radius); ctx.lineTo(x, y + radius); ctx.quadraticCurveTo(x, y, x + radius, y); ctx.closePath();
  }
  private tint(hex: string, delta: number): string {
    const value = Number.parseInt(hex.slice(1), 16), channels = [(value >> 16) & 255, (value >> 8) & 255, value & 255].map((channel) => Phaser.Math.Clamp(channel + delta, 0, 255));
    return `#${channels.map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('')}`;
  }
  private drawBlockEmblem(ctx: CanvasRenderingContext2D, index: number, color: string): void {
    const cx = BLOCK_WIDTH / 2, cy = BLOCK_HEIGHT / 2;
    ctx.save(); ctx.translate(cx, cy); ctx.strokeStyle = 'rgba(255,255,255,.96)'; ctx.fillStyle = 'rgba(255,255,255,.24)'; ctx.lineWidth = 1.7; ctx.shadowColor = '#FFFFFF'; ctx.shadowBlur = 4;
    ctx.beginPath();
    if (index === 0) { ctx.moveTo(0, -9); ctx.lineTo(8, 0); ctx.lineTo(0, 9); ctx.lineTo(-8, 0); }
    else if (index === 1) { for (let i = 0; i < 6; i += 1) { const a = Math.PI / 3 * i - Math.PI / 6, x = Math.cos(a) * 8, y = Math.sin(a) * 8; if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); } }
    else if (index === 2) { ctx.moveTo(0, -9); ctx.lineTo(9, 7); ctx.lineTo(-9, 7); }
    else ctx.arc(0, 0, 8, 0, Math.PI * 2);
    ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
  }
  private drawCrane(): void {
    this.crane.removeAll(true);
    const g = this.add.graphics();
    g.fillStyle(0x111923, 1).fillRoundedRect(-34, -13, 68, 25, 6);
    g.lineStyle(2, 0xc2d0df, .9).strokeRoundedRect(-34, -13, 68, 25, 6);
    g.fillStyle(0x34465b, 1).fillCircle(-22, 14, 8).fillCircle(22, 14, 8);
    g.fillStyle(0x9aabba, 1).fillCircle(-22, 14, 3).fillCircle(22, 14, 3);
    g.lineStyle(3, 0xffe066, .95).lineBetween(0, 14, 0, 86);
    this.crane.add(g);
    this.heatGlow = this.add.image(0, 78, 'heat-glow').setDisplaySize(90, 19).setBlendMode(Phaser.BlendModes.ADD);
    this.heatTrack = this.add.rectangle(0, 78, 76, 5, 0x111923, .96).setStrokeStyle(1, 0xd4e2ef, .9);
    this.heatFill = this.add.rectangle(-37, 78, 74, 3, 0xff8a24, 1).setOrigin(0, .5);
    this.heldBlockSprite = this.add.image(0, 108, `block-${this.currentColor}`).setDisplaySize(BLOCK_WIDTH, BLOCK_HEIGHT);
    this.crane.add([this.heatGlow, this.heatTrack, this.heatFill, this.heldBlockSprite]);
    this.crane.setDepth(9);
  }
  private beginRun(): void {
    if (this.started) return;
    this.started = true; this.autoDropDuration = this.autoDropSeconds(); this.autoDropRemaining = this.autoDropDuration;
    gameplayStart(); this.scene.get('UiScene')?.events.emit('runStarted'); this.emitHud();
  }
  private onKeyDown(event: KeyboardEvent): void {
    audio.unlock();
    if (this.gameOver) return;
    if (!this.started) { if (event.code === 'Space' || event.code === 'Enter') this.beginRun(); return; }
    if (event.code === 'KeyM') { this.events.emit('mute'); return; }
    if (event.repeat) return;
    if (event.code === 'ArrowLeft' || event.code === 'KeyA') { this.heldAimDirection = -1; this.keyRepeatClock = 0; this.stepAimColumn(-1); }
    if (event.code === 'ArrowRight' || event.code === 'KeyD') { this.heldAimDirection = 1; this.keyRepeatClock = 0; this.stepAimColumn(1); }
    if (event.code === 'ArrowDown' || event.code === 'KeyS') this.dropBlock();
    if (event.code === 'Space') this.smash();
  }
  private onKeyUp(event: KeyboardEvent): void {
    if ((event.code === 'ArrowLeft' || event.code === 'KeyA') && this.heldAimDirection < 0) this.heldAimDirection = 0;
    if ((event.code === 'ArrowRight' || event.code === 'KeyD') && this.heldAimDirection > 0) this.heldAimDirection = 0;
  }
  private stepAimColumn(direction: number): void {
    const column = this.targetColumn();
    const next = Phaser.Math.Clamp(column + direction, 0, GRID_COLUMNS - 1);
    this.aimTargetX = this.bargeX + cellCenterX(next) * this.worldScale;
  }
  private snapAim(x: number): number {
    const spacing = CELL_SIZE * this.worldScale;
    const col = Phaser.Math.Clamp(Math.round((x - this.bargeX) / spacing + (GRID_COLUMNS - 1) / 2), 0, GRID_COLUMNS - 1);
    return this.bargeX + cellCenterX(col) * this.worldScale;
  }
  private chooseColor(): string {
    const unlocked = COLORS.filter((_, index) => this.totalWelds >= COLORS_UNLOCK_AT[index]);
    if (!this.colorBag.length) this.colorBag = Phaser.Utils.Array.Shuffle([...unlocked, ...unlocked]);
    return this.colorBag.pop() ?? unlocked[0];
  }
  private autoDropSeconds(): number {
    const t = Phaser.Math.Clamp(this.distanceMeters / AUTO_DROP_RAMP_DISTANCE, 0, 1);
    const smooth = t * t * (3 - 2 * t);
    return AUTO_DROP_START_SECONDS + (AUTO_DROP_MIN_SECONDS - AUTO_DROP_START_SECONDS) * smooth;
  }
  private dropBlock(): void {
    if (this.gameOver) return;
    if (this.dropInProgress) { this.bufferedDropUntil = Date.now() + INPUT_BUFFER_MS; return; }
    if (!this.started) { this.started = true; gameplayStart(); }
    const col = this.targetColumn();
    const row = this.blocks.filter((block) => block.col === col).length;
    if (row >= MAX_STACK_ROWS) { this.finishRun('stack'); return; }
    const color = this.currentColor;
    const landed = this.worldBlockPosition({ col, row });
    this.blocks.push({ col, row, color, colorIndex: COLORS.indexOf(color as typeof COLORS[number]), mass: PHYSICS.standardMass });
    this.collectThermalOrb(landed.x, landed.y);
    this.hasValidWeld = findWeldClusters(this.blocks).some((cluster) => cluster.length >= 2);
    const impactMomentum = PHYSICS.standardMass * Math.max(240, (this.viewportHeight - landed.y) / .25);
    const falling = this.add.image(landed.x, LAYOUT.craneY + 108, `block-${color}`).setDisplaySize(BLOCK_WIDTH * this.worldScale, BLOCK_HEIGHT * this.worldScale).setDepth(10);
    this.dropInProgress = true;
    this.score += RAW_CRATE_VALUE;
    this.currentColor = this.chooseColor(); this.autoDropDuration = this.autoDropSeconds(); this.autoDropRemaining = this.autoDropDuration;
    this.time.delayedCall(100, () => this.drawCrane()); this.renderWorld(); this.emitHud();
    const dropDistance = Phaser.Math.Distance.Between(landed.x, LAYOUT.craneY + 108, landed.x, landed.y);
    const dropDuration = Math.min(DROP_DURATION_MS, Math.max(90, Math.sqrt(2 * dropDistance / DROP_ACCELERATION) * 1000));
    this.tweens.add({ targets: falling, x: landed.x, y: landed.y, duration: dropDuration, ease: 'Quad.In', onComplete: () => {
      falling.destroy(); this.dropInProgress = false;
      applyLandingImpulse(this.barge, impactMomentum, col);
      this.spawnLavaSplash(landed.x, this.riverSurfaceY - 8, 10);
      audio.land(); this.renderWorld(); this.emitHud();
      if (this.bufferedDropUntil >= Date.now()) { this.bufferedDropUntil = 0; this.dropBlock(); }
    } });
  }
  private smash(): void {
    if (this.gameOver || this.dropInProgress || !this.started || this.smashClock < HAMMER_COOLDOWN * this.cooldownScale) return;
    this.smashClock = 0;
    this.cameras.main.shake(SHAKE_MS, 7 / this.viewportWidth);
    const targetRow = Math.max(0, ...this.blocks.filter((b) => b.col === this.targetColumn()).map((b) => b.row + 1));
    const impactY = (this.barge.y ?? this.riverSurfaceY - 24) + LAYOUT.deckOffset - (targetRow + 1) * BLOCK_ROW_STEP - 12;
    const shockwave = this.add.graphics().setDepth(12).setBlendMode(Phaser.BlendModes.ADD);
    shockwave.lineStyle(5, 0xffe066, .95).strokeCircle(this.bargeX + cellCenterX(this.targetColumn()) * this.worldScale, impactY, 12);
    this.tweens.add({ targets: shockwave, alpha: 0, scaleX: 9, scaleY: 3, duration: 320, onComplete: () => shockwave.destroy() });
    this.cameras.main.shake(65, 8 / this.viewportWidth);
    this.time.timeScale = .08;
    if (this.hitStopTimer !== undefined) clearTimeout(this.hitStopTimer);
    this.hitStopTimer = setTimeout(() => { this.time.timeScale = 1; this.hitStopTimer = undefined; }, 65);
    this.tweens.killTweensOf(this.hammer);
    this.tweens.add({ targets: this.hammer, y: impactY, duration: 110, ease: 'Quad.In', onComplete: () => {
      this.tweens.add({ targets: this.hammer, y: LAYOUT.hammerY, duration: 260, ease: 'Cubic.Out' });
    } });
    this.sparkEmitter.explode(35, this.bargeX + cellCenterX(this.targetColumn()) * this.worldScale, this.bargeVisual.y - LAYOUT.bargeHeight / 2 * this.worldScale);
    audio.smash();
    const result = weldBlocks(this.blocks, this.centerPull);
    if (result.blocksWelded) {
      const callout = result.clusters.length >= 3 ? 'TRIPLE FORGE!' : result.clusters.length === 2 ? 'DOUBLE WELD!' : 'LOAD LIGHTENED!';
      this.scene.get('UiScene')?.events.emit('spectacle', callout);
      for (const _cluster of result.clusters) {
        this.totalWelds += 1;
        if (this.totalWelds > 0 && this.totalWelds % 5 === 0) this.activateOverdrive();
      }
      const scoreGain = FORGED_INGOT_VALUE * result.clusters.length * this.combo * (this.elapsed < this.overdriveUntil ? 2 : 1);
      this.score += scoreGain;
      this.surgeUntil = this.elapsed + SURGE_SECONDS;
      this.distanceMeters += SURGE_DISTANCE;
      this.blocks.forEach((block) => { block.row = Math.max(0, Math.floor(block.row * 0.78)); });
      this.settleAndRecount();
      this.scene.get('UiScene')?.events.emit('scorePopup', scoreGain, this.combo);
      this.combo = Math.min(10, this.combo + 1); this.barge.angularVelocity -= PHYSICS.smashImpulse * this.barge.angle;
      audio.weld(this.combo); this.events.emit('weld', result.blocksWelded);
      this.sparkEmitter.explode(VFX.sparkCount * Math.min(3, result.clusters.length), this.bargeX, this.bargeVisual.y - LAYOUT.bargeHeight / 2 * this.worldScale - BLOCK_ROW_STEP * this.worldScale);
    } else {
      this.combo = 1; this.barge.angularVelocity -= PHYSICS.missImpulse * this.barge.angle;
    }
    this.hasValidWeld = findWeldClusters(this.blocks).some((cluster) => cluster.length >= 2);
    this.emitHud();
  }
  private activateOverdrive(): void {
    this.overdriveUntil = this.elapsed + OVERDRIVE_SECONDS;
    this.blocks.forEach((block) => { block.row = Math.max(0, block.row - 1); }); this.settleAndRecount();
    this.steamEmitter.explode(34, this.bargeX, this.bargeVisual.y - 8);
    audio.overdrive();
    this.scene.get('UiScene')?.events.emit('overdrive');
  }

  private async revive(): Promise<void> {
    if ((!this.gameOver && !this.rescuePrompt) || this.revived || this.adBusy) return;
    this.adBusy = true;
    const granted = await requestRewardedAd('revive'); this.adBusy = false; if (!granted) return;
    this.revived = true; this.gameOver = false; this.rescuePrompt = false; this.invulnerableUntil = this.elapsed + 2.5; this.barge.angle = 0; this.barge.angularVelocity = 0;
    this.sinking = false; this.barge.y = this.riverSurfaceY - 24; this.barge.vy = 0;
    this.tweens.killTweensOf(this.bargeVisual); this.bargeVisual.setY(this.barge.y).setAlpha(1);
    this.blocks = this.blocks.filter((block) => block.row < Math.max(0, GRID_ROWS - 2));
    this.hasValidWeld = findWeldClusters(this.blocks).some((cluster) => cluster.length >= 2);
    this.scene.get('UiScene').events.emit('revived'); gameplayStart(); this.emitHud();
  }
  private async doubleScore(): Promise<void> {
    if (!this.gameOver || this.doubledScore || this.adBusy) return;
    this.adBusy = true;
    const granted = await requestRewardedAd('doubleScore'); this.adBusy = false;
    if (granted) {
      this.doubledScore = true;
      this.score *= 2; this.distanceMeters *= 2; this.best = Math.max(this.best, this.score);
      try { globalThis.localStorage?.setItem(STORAGE_BEST_KEY, String(this.best)); } catch { /* keep score for this run */ }
      this.scene.get('UiScene')?.events.emit('gameover', this.score, this.best, this.revived, this.doubledScore, this.distanceMeters, this.currentFailure);
    }
  }
  private retry(): void {
    this.gameOver = false; this.rescuePrompt = false; this.sinking = false; this.adBusy = false;
    this.barge.angle = 0; this.barge.angularVelocity = 0; this.barge.y = this.riverSurfaceY - 24; this.barge.vy = 0;
    this.blocks = []; this.debrisBodies.forEach(({ sprite }) => sprite.setVisible(false)); this.debrisBodies = [];
    this.dropInProgress = false; this.bufferedDropUntil = 0; this.distanceMeters = 0; this.score = 0; this.combo = 1;
    this.scene.get('UiScene')?.events.emit('reset');
    this.retries += 1;
    this.tweens.killAll(); this.time.removeAllEvents(); this.sparkEmitter?.stop(); this.sparkEmitter?.killAll(); this.emberEmitter?.stop(); this.emberEmitter?.killAll(); this.steamEmitter?.stop(); this.steamEmitter?.killAll();
    gameplayStop(); this.scene.stop('UiScene');
    this.scene.restart();
  }
  private finishRun(reason: FailureReason = 'stack'): void {
    if (this.gameOver) return;
    this.gameOver = true; this.sinking = true; this.currentFailure = reason;
    if (Math.abs(this.barge.angle) >= TIP_ANGLE) this.releaseDeckBlocks();
    gameplayStop(); audio.fail(); this.best = Math.max(this.best, this.score);
    try { globalThis.localStorage?.setItem(STORAGE_BEST_KEY, String(this.best)); } catch { /* best score remains available for this run */ }
    this.time.delayedCall(220, () => this.scene.get('UiScene')?.events.emit('gameover', this.score, this.best, this.revived, this.doubledScore, this.distanceMeters, this.currentFailure));
  }
  private settleAndRecount(): void {
    settleBlocks(this.blocks);
    this.hasValidWeld = findWeldClusters(this.blocks).some((cluster) => cluster.length >= 2);
  }
  private launchDebris(block: Block, position: { x: number; y: number }, vx: number, vy: number, angularVel: number): void {
    const sprite = this.debrisPool.find((candidate) => !this.debrisBodies.some((body) => body.sprite === candidate));
    if (!sprite) return;
    sprite.setTexture(`block-${block.color}`).setDisplaySize(BLOCK_WIDTH * this.worldScale, BLOCK_HEIGHT * this.worldScale).setPosition(position.x, position.y).setRotation(this.barge.angle).setVisible(true);
    this.debrisBodies.push({ x: position.x, y: position.y, vx, vy, rotation: this.barge.angle, angularVel, color: block.color, colorIndex: block.colorIndex, mass: block.mass, sprite });
  }
  private releaseDeckBlocks(): void {
    const released = this.blocks;
    this.blocks = [];
    for (const block of released) {
      const position = this.worldBlockPosition(block);
      const side = Math.sign(this.barge.angle) || 1;
      this.launchDebris(block, position, side * Phaser.Math.Between(100, 240), Phaser.Math.Between(-120, 20), side * Phaser.Math.FloatBetween(1.5, 5.5));
    }
    this.hasValidWeld = false;
    this.ghostSprite?.setVisible(false);
  }
  private spawnLavaSplash(x: number, y: number, count: number): void {
    this.lavaSplashEmitter.explode(count, x, y);
    const ripple = this.ripplePool.find((entry) => entry.age >= .9);
    if (ripple) { ripple.age = 0; ripple.sprite.setPosition(x, y).setScale(.35).setAlpha(.95).setVisible(true); }
    audio.sizzle();
  }
  private stepDebrisWorld(delta: number): void {
    for (let index = this.debrisBodies.length - 1; index >= 0; index -= 1) {
      const body = this.debrisBodies[index];
      stepDebris(body, delta);
      body.sprite.setPosition(body.x, body.y).setRotation(body.rotation);
      if (body.y >= this.riverSurfaceY - 8) {
        this.spawnLavaSplash(body.x, this.riverSurfaceY - 8, 28);
        body.sprite.setVisible(false); this.debrisBodies.splice(index, 1);
      } else if (body.x < -100 || body.x > this.viewportWidth + 100 || body.y > this.viewportHeight + 120) {
        body.sprite.setVisible(false); this.debrisBodies.splice(index, 1);
      }
    }
    for (const ripple of this.ripplePool) {
      if (ripple.age >= .9) continue;
      ripple.age += delta;
      const progress = Phaser.Math.Clamp(ripple.age / .9, 0, 1);
      ripple.sprite.setScale(.35 + progress * 1.5).setAlpha(1 - progress).setY(ripple.sprite.y + delta * 2);
      if (progress >= 1) ripple.sprite.setVisible(false);
    }
  }
  private collectThermalOrb(x: number, y: number): boolean {
    const index = this.thermalOrbs.findIndex((orb) => Math.abs(orb.x - x) < 48 && Math.abs(orb.y - y) < 160);
    if (index < 0) return false;
    const [orb] = this.thermalOrbs.splice(index, 1); orb.sprite.destroy();
    this.score += 250; this.blocks.forEach((block) => { block.mass *= .9; });
    this.sparkEmitter.explode(24, x, y); audio.overdrive();
    this.scene.get('UiScene')?.events.emit('spectacle', '+250 MAGMA BOOST!  LOAD VENTED');
    this.emitHud(); return true;
  }
  private advanceThermalOrbs(delta: number): void {
    while (this.distanceMeters >= this.nextThermalAt) {
      const y = this.riverSurfaceY - 38;
      const spawnX = Math.min(this.viewportWidth + 60, this.bargeX + 180);
      const sprite = this.add.image(spawnX, y, 'magma-orb').setDisplaySize(48, 48).setBlendMode(Phaser.BlendModes.ADD).setDepth(7);
      this.thermalOrbs.push({ sprite, x: spawnX, y }); this.nextThermalAt += 180;
    }
    const drift = this.cruiseSpeed * .12 * delta;
    for (let i = this.thermalOrbs.length - 1; i >= 0; i -= 1) {
      const orb = this.thermalOrbs[i]; orb.x -= drift; orb.y = this.riverSurfaceY - 38 + Math.sin(this.visualTime * 3 + i) * 10;
      orb.sprite.setPosition(orb.x, orb.y).setRotation(this.visualTime * 1.4).setScale(1 + .12 * Math.sin(this.visualTime * 8));
      if (Math.abs(orb.x - this.bargeX) < 62 && Math.abs(orb.y - ((this.barge.y ?? this.riverSurfaceY) - 20)) < 76) this.collectThermalOrb(orb.x, orb.y);
      else if (orb.x < -70) { orb.sprite.destroy(); this.thermalOrbs.splice(i, 1); }
    }
  }
  private advanceGate(delta: number): void {
    if (this.distanceMeters >= this.nextGateAt && this.gateX < -500) {
      this.gateClearance = Phaser.Math.Between(3, 5); this.gateX = this.viewportWidth + 150; this.nextGateAt += PORT_INTERVAL;
      this.gateVisual.setVisible(true);
    }
    if (this.gateX > -500) {
      this.gateX -= this.cruiseSpeed * delta * 2.1; this.gateVisual.setX(this.gateX);
      this.gateVisual.setY((this.barge.y ?? this.riverSurfaceY - 24) + LAYOUT.deckOffset - this.gateClearance * BLOCK_ROW_STEP - 75);
      const remaining = Math.max(0, (this.gateX - this.bargeX) / (this.cruiseSpeed * 2.1) * this.cruiseSpeed * .12);
      this.scene.get('UiScene')?.events.emit('gate', this.gateClearance, remaining);
      if (this.gateX <= this.bargeX && this.gateX > this.bargeX - 40) {
        const height = Math.max(0, ...this.blocks.filter((block) => !isForgedIngot(block)).map((block) => block.row + 1));
        if (height > this.gateClearance && this.elapsed > this.invulnerableUntil) {
          const sheared = this.blocks.filter((block) => !isForgedIngot(block) && block.row >= this.gateClearance);
          const struckColumns = new Set(sheared.map((block) => block.col));
          const cut = sheared.length;
          for (const block of sheared) {
            const position = this.worldBlockPosition(block);
            this.launchDebris(block, position, Phaser.Math.Between(PHYSICS.gateDebrisMinX, PHYSICS.gateDebrisMaxX), Phaser.Math.Between(-180, -90), Phaser.Math.FloatBetween(-6, 6));
          }
          this.blocks = this.blocks.filter((block) => isForgedIngot(block) || !struckColumns.has(block.col) || block.row < this.gateClearance);
          this.settleAndRecount();
          this.barge.angularVelocity -= Phaser.Math.DegToRad(14) * (this.barge.angle >= 0 ? 1 : -1);
          this.speedDipUntil = this.elapsed + .85;
          this.cameras.main.shake(280, .012); this.sparkEmitter.explode(38, this.bargeX, this.bargeVisual.y - 55);
          this.spawnLavaSplash(this.bargeX, this.riverSurfaceY - 8, 14);
          this.scene.get('UiScene')?.events.emit('gateHit', cut);
        }
        this.gateX = -1000; this.gateVisual.setVisible(false);
      }
    }
  }
  private deliverAtSmelterPort(): void {
    const portNumber = Math.round(this.nextPortAt / PORT_INTERVAL);
    this.nextPortAt += PORT_INTERVAL;
    this.deliveryPort?.setPosition(this.bargeX, (this.barge.y ?? this.riverSurfaceY - 24) - 190).setVisible(true);
    this.deliveryBeam?.setPosition(this.bargeX - LAYOUT.bargeWidth * this.worldScale * .42, (this.barge.y ?? this.riverSurfaceY - 24) - 30).setVisible(true);
    if (this.deliveryBeam) this.tweens.add({ targets: this.deliveryBeam, x: this.bargeX + LAYOUT.bargeWidth * this.worldScale * .42, duration: 600, ease: 'Sine.InOut' });
    this.events.emit('port', portNumber);
    this.barge.angularVelocity = 0;
    this.tweens.killTweensOf(this.barge);
    this.tweens.add({ targets: this.barge, angle: 0, duration: 750, ease: 'Cubic.Out' });
    const cargo = this.blocks.filter(isForgedIngot).sort((a, b) => b.row - a.row);
    cargo.forEach((block, index) => this.time.delayedCall(index * 110, () => {
      const currentIndex = this.blocks.indexOf(block);
      if (currentIndex < 0) return;
      const position = this.worldBlockPosition(block);
      this.blocks.splice(currentIndex, 1); settleBlocks(this.blocks);
      const payout = 500 * (index + 1);
      this.score += payout;
      audio.delivery(index);
      this.sparkEmitter.explode(12, position.x, position.y);
      this.scene.get('UiScene')?.events.emit('portCash', payout, index + 1);
      this.renderWorld(); this.emitHud();
    }));
    const hideDelay = Math.max(650, cargo.length * 110 + 200);
    this.time.delayedCall(hideDelay, () => { this.deliveryPort?.setVisible(false); this.deliveryBeam?.setVisible(false); });
  }
  private emitHud(): void {
    this.hasValidWeld = findWeldClusters(this.blocks).some((cluster) => cluster.length >= 2);
    this.scene.get('UiScene')?.events.emit('hud', { score: this.score, distance: this.distanceMeters, speed: this.cruiseSpeed, combo: this.combo, angle: this.barge.angle, best: this.best, started: this.started, cooldown: this.smashClock / (HAMMER_COOLDOWN * this.cooldownScale), welds: this.totalWelds, muted: audio.isMuted, nextColor: this.currentColor, hasValidWeld: this.hasValidWeld, nextPort: this.nextPortAt, portProgress: 1 - (this.nextPortAt - this.distanceMeters) / PORT_INTERVAL, loadRatio: hullLoadRatio(this.blocks, HULL_CRITICAL_MASS) });
    this.scene.get('UiScene')?.events.emit('weldReady', this.hasValidWeld);
  }

  public update(_time: number, deltaMs: number): void {
    const delta = Math.min(deltaMs / 1000, 0.05);
    this.visualTime += delta;
    this.aimX += (this.aimTargetX - this.aimX) * .42;
    if (this.heldAimDirection) {
      this.keyRepeatClock += delta * 1000;
      while (this.keyRepeatClock >= KEY_REPEAT_MS) { this.keyRepeatClock -= KEY_REPEAT_MS; this.stepAimColumn(this.heldAimDirection); }
    }
    this.stepDebrisWorld(delta);
    if (this.gameOver) {
      if (this.sinking) { this.barge.y = (this.barge.y ?? this.riverSurfaceY - 24) + 36 * delta; this.bargeVisual.setAlpha(Math.max(.2, this.bargeVisual.alpha - delta * .18)); }
      this.renderWorld(); return;
    }
    if (this.rescuePrompt) { this.renderWorld(); return; }
    if (this.started) { this.elapsed += delta; this.smashClock += delta; }
    if (this.started && !this.dropInProgress) {
      this.autoDropRemaining -= delta;
      if (this.autoDropRemaining <= 0) this.dropBlock();
    }
    const overdrive = this.elapsed < this.overdriveUntil, surge = this.elapsed < this.surgeUntil;
    if (this.started) {
      const cruise = { distanceMeters: this.distanceMeters, speed: this.cruiseSpeed };
      stepCruise(cruise, delta, overdrive, surge, this.elapsed < this.speedDipUntil ? .48 : 1);
      this.distanceMeters = cruise.distanceMeters; this.cruiseSpeed = cruise.speed;
      while (this.distanceMeters >= this.nextPortAt) this.deliverAtSmelterPort();
      this.advanceThermalOrbs(delta);
    }
    stepBarge(this.barge, this.blocks, delta, this.buoyancy, this.visualTime, this.riverSurfaceY - 24);
    const loadRatio = hullLoadRatio(this.blocks, HULL_CRITICAL_MASS);
    if (this.started && loadRatio >= 1) this.finishRun('overload');
    if (this.started && loadRatio >= HULL_WARNING_RATIO) {
      this.loadVentClock += delta;
      if (this.loadVentClock >= .48) {
        this.loadVentClock = 0;
        const stern = this.worldPosition(-LAYOUT.bargeWidth * .34, -15);
        this.steamEmitter.explode(7, stern.x, stern.y - 18);
      }
    } else this.loadVentClock = 0;
    if (overdrive || surge) {
      this.barge.angularVelocity *= Math.exp(-delta * (overdrive ? 5.5 : 2.8));
      this.barge.angle *= Math.exp(-delta * (overdrive ? 2.8 : 1.35));
    }
    this.trailClock += delta;
    if (this.trailClock >= .18) {
      this.trailClock = 0;
      this.steamEmitter.explode(2, this.bargeX - this.worldScale * (LAYOUT.bargeWidth / 2 - 90), this.bargeVisual.y - 48 * this.worldScale);
      this.sparkEmitter.explode(2, this.bargeX - this.worldScale * (LAYOUT.bargeWidth / 2 - 12), this.bargeVisual.y + 14 * this.worldScale);
    }
    if (this.started) this.advanceGate(delta);
    if (this.started && Math.abs(this.barge.angle) >= TIP_ANGLE) {
      if (!this.revived && !this.rescuePrompt && Math.abs(this.barge.angle) >= TIP_ANGLE) {
        this.rescuePrompt = true; this.scene.get('UiScene')?.events.emit('rescuePrompt');
        this.time.delayedCall(3500, () => { if (this.rescuePrompt) { this.rescuePrompt = false; this.finishRun('capsized'); } });
      } else if (!this.rescuePrompt && this.elapsed >= this.invulnerableUntil) this.finishRun('capsized');
    }
    this.magmaBurstClock += delta;
    if (Math.abs(this.barge.angle) > Phaser.Math.DegToRad(22) && this.magmaBurstClock > 0.28) {
      this.magmaBurstClock = 0;
      const side = Math.sign(this.barge.angle) || 1;
      const edge = this.worldPosition(side * LAYOUT.bargeWidth / 2, 0);
      this.sparkEmitter.explode(8, edge.x, edge.y);
    }
    this.renderWorld();
    if (this.started) {
      this.scene.get('UiScene')?.events.emit('cooldown', Phaser.Math.Clamp(this.smashClock / (HAMMER_COOLDOWN * this.cooldownScale), 0, 1));
      this.emitHud();
    }
    if (Math.abs(this.barge.angle) >= TIP_ANGLE * 0.77) this.scene.get('UiScene')?.events.emit('danger', true);
  }

  private renderWorld(): void {
    this.lavaTile.tilePositionX += this.cruiseSpeed * .013;
    this.lavaFront.tilePositionX += this.cruiseSpeed * .018;
    this.farCanyonTile.tilePositionX += this.cruiseSpeed * .00045;
    this.midCanyonTile.tilePositionX += this.cruiseSpeed * .00105;
    this.nearCanyonTile.tilePositionX += this.cruiseSpeed * .00195;
    for (const waterfall of this.waterfallTiles) waterfall.tilePositionY -= 1.8;
    this.waterfallBlooms.forEach((bloom) => bloom.setAlpha(.62 + .24 * Math.sin(this.visualTime * 4)));
    const boatY = this.barge.y ?? this.riverSurfaceY - 24;
    this.bargeVisual.setPosition(this.bargeX, boatY).setRotation(this.barge.angle);
    this.bowSplash.setPosition(this.bargeX + this.worldScale * LAYOUT.bargeWidth * .47, boatY + 8 + Math.sin(this.visualTime * 8) * 3).setRotation(this.barge.angle).setScale(this.worldScale).setAlpha(.58 + Math.sin(this.visualTime * 8) * .25);
    const surgeActive = this.elapsed < this.surgeUntil;
    this.surgeFlame.setVisible(surgeActive).setAlpha(.75 + Math.sin(this.visualTime * 20) * .22);
    this.bargeVisual.setDepth(3);
    const loadRatio = hullLoadRatio(this.blocks, HULL_CRITICAL_MASS), warning = loadRatio >= HULL_WARNING_RATIO;
    const beaconPosition = this.worldPosition(-LAYOUT.bargeWidth * .34, -17);
    this.loadBeacon.setPosition(beaconPosition.x, beaconPosition.y).setVisible(warning)
      .setAlpha(warning ? .5 + .5 * Math.sin(this.visualTime * 16) : 0);
    const targetCol = this.targetColumn();
    const ghostRow = Math.max(0, ...this.blocks.filter((block) => block.col === targetCol).map((block) => block.row + 1));
    const deckSurfaceY = -LAYOUT.bargeHeight / 2 + 43;
    const ghostPosition = this.worldPosition(cellCenterX(targetCol), deckSurfaceY - BLOCK_HEIGHT / 2 - ghostRow * BLOCK_ROW_STEP);
    this.craneX += (ghostPosition.x - this.craneX) * .42;
    this.crane.setPosition(this.craneX, LAYOUT.craneY);
    this.hammer.setX(this.craneX);
    this.blockSprites.forEach((sprite, index) => sprite.setVisible(index < this.blocks.length - (this.dropInProgress ? 1 : 0)));
    this.blocks.forEach((block, index) => {
      if (this.dropInProgress && index === this.blocks.length - 1) return;
      const position = this.worldBlockPosition(block);
      const sprite = this.blockSprites[index];
      sprite.setTexture(isForgedIngot(block) ? `ingot-${block.color}` : `block-${block.color}`)
        .setDisplaySize(BLOCK_WIDTH * this.worldScale, BLOCK_HEIGHT * this.worldScale * (isForgedIngot(block) ? .72 : 1))
        .setPosition(position.x, position.y).setRotation(this.barge.angle).setVisible(true);
    });
    const beamStart = LAYOUT.craneY + 136, beamLength = Math.max(0, ghostPosition.y - beamStart);
    this.laserTile.setPosition(ghostPosition.x, beamStart).setSize(3, beamLength).setTilePosition(0, -this.visualTime * 40).setVisible(beamLength > 0);
    this.aimGraphics.clear();
    const bracket = 15 * this.worldScale, bx = ghostPosition.x, by = ghostPosition.y;
    this.aimGraphics.lineStyle(3, 0x00eaff, .96);
    this.aimGraphics.lineBetween(bx - bracket, by - bracket, bx - 4, by - bracket); this.aimGraphics.lineBetween(bx - bracket, by - bracket, bx - bracket, by - 4);
    this.aimGraphics.lineBetween(bx + bracket, by - bracket, bx + 4, by - bracket); this.aimGraphics.lineBetween(bx + bracket, by - bracket, bx + bracket, by - 4);
    this.aimGraphics.lineBetween(bx - bracket, by + bracket, bx - 4, by + bracket); this.aimGraphics.lineBetween(bx - bracket, by + bracket, bx - bracket, by + 4);
    this.aimGraphics.lineBetween(bx + bracket, by + bracket, bx + 4, by + bracket); this.aimGraphics.lineBetween(bx + bracket, by + bracket, bx + bracket, by + 4);
    this.aimGraphics.fillStyle(0xffe066, .9).fillCircle(bx, by, 2.5 * this.worldScale);
    this.ghostSprite.setTexture('ghost-block').setTint(Phaser.Display.Color.HexStringToColor(this.currentColor).color)
      .setDisplaySize(BLOCK_WIDTH * this.worldScale, BLOCK_HEIGHT * this.worldScale).setPosition(ghostPosition.x, ghostPosition.y)
      .setRotation(this.barge.angle).setAlpha(.48 + .12 * Math.sin(this.visualTime * 6)).setVisible(true);
    const heatRatio = Phaser.Math.Clamp(this.autoDropRemaining / Math.max(.01, this.autoDropDuration), 0, 1);
    const hot = this.autoDropRemaining <= .7;
    this.heatFill.setSize(74 * heatRatio, 3).setFillStyle(heatRatio < .25 ? 0xff3b3b : heatRatio < .5 ? 0xffb800 : 0xff8a24)
      .setAlpha(hot ? .65 + .35 * Math.sin(this.visualTime * 18) : 1);
    this.heatGlow.setVisible(true).setAlpha(hot ? .72 + .28 * Math.sin(this.visualTime * 18) : .22 + .08 * Math.sin(this.visualTime * 5));
    if (hot) this.heldBlockSprite.setTint(Math.sin(this.visualTime * 20) > 0 ? 0xff6a21 : 0xffffff).setAlpha(.72 + .28 * Math.sin(this.visualTime * 20));
    else this.heldBlockSprite.clearTint().setAlpha(1);
    let seamCount = 0;
    this.plasmaGraphics.clear();
    if (this.hasValidWeld) {
      const pulse = .72 + .28 * Math.sin(this.visualTime * 8);
      for (const cluster of findWeldClusters(this.blocks)) for (const block of cluster) for (const next of cluster) {
        if (!((block.col + 1 === next.col && block.row === next.row) || (block.row + 1 === next.row && block.col === next.col))) continue;
        const horizontal = block.row === next.row, midCol = (block.col + next.col) / 2, midRow = (block.row + next.row) / 2;
        const center = horizontal
          ? this.worldPosition(cellCenterX(midCol), LAYOUT.deckOffset - BLOCK_HEIGHT / 2 - BLOCK_ROW_STEP * block.row)
          : this.worldPosition(cellCenterX(block.col), LAYOUT.deckOffset - BLOCK_HEIGHT / 2 - BLOCK_ROW_STEP * midRow);
        const seam = this.weldSeams[seamCount++];
        seam.setPosition(center.x, center.y).setRotation(this.barge.angle + (horizontal ? Math.PI / 2 : 0))
          .setDisplaySize((horizontal ? BLOCK_HEIGHT : BLOCK_WIDTH) * this.worldScale * .78, 8 * this.worldScale)
          .setAlpha(pulse).setVisible(true);
        const p1 = this.worldBlockPosition(block), p2 = this.worldBlockPosition(next);
        const dx = p2.x - p1.x, dy = p2.y - p1.y;
        const mx = (p1.x + p2.x) / 2, my = (p1.y + p2.y) / 2;
        const jitter = Math.sin(this.visualTime * 47 + seamCount * 3) * 8;
        this.plasmaGraphics.lineStyle(4, 0xffffff, .95).lineBetween(p1.x, p1.y, mx + jitter, my - jitter);
        this.plasmaGraphics.lineStyle(2, 0xffe066, .95).lineBetween(mx + jitter, my - jitter, p2.x, p2.y);
      }
    }
    for (let index = seamCount; index < this.weldSeams.length; index += 1) this.weldSeams[index].setVisible(false);
    this.lavaTile.setDepth(2);
  }  private worldPosition(localX: number, localY: number): { x: number; y: number } {
    const cos = Math.cos(this.barge.angle), sin = Math.sin(this.barge.angle);
    const pivotY = this.bargeVisual?.y ?? BARGE_CENTER_Y;
    return { x: this.bargeX + (localX * cos - localY * sin) * this.worldScale, y: pivotY + (localX * sin + localY * cos) * this.worldScale };
  }
  private worldBlockPosition(cell: Pick<Block, 'col' | 'row'>): { x: number; y: number } {
    const deckSurfaceY = -LAYOUT.bargeHeight / 2 + 43;
    return this.worldPosition(cellCenterX(cell.col), deckSurfaceY - BLOCK_HEIGHT / 2 - cell.row * BLOCK_ROW_STEP);
  }
  private targetColumn(): number { return Phaser.Math.Clamp(Math.round((this.aimTargetX - this.bargeX) / (CELL_SIZE * this.worldScale) + (GRID_COLUMNS - 1) / 2), 0, GRID_COLUMNS - 1); }
}
