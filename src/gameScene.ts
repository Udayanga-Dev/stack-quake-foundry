import Phaser from 'phaser';
import { AUTO_DROP_MIN_SECONDS, AUTO_DROP_RAMP_DISTANCE, AUTO_DROP_START_SECONDS, BARGE_CENTER_X, BARGE_CENTER_Y, BASE_CRUISE_SPEED, BLOCK_HEIGHT, BLOCK_ROW_STEP, BLOCK_WIDTH, BOAT_SURGE_LUNGE_PX, BOAT_SURGE_RECOVERY_SECONDS, BOAT_WAVE_SURGE_PX, BRIDGE_BASE_DECK_OFFSET, BRIDGE_LEG_MAX_METERS, BRIDGE_LEG_MIN_METERS, BRIDGE_PIER_BED_DEPTH, BRIDGE_PORT_EXIT_CLEARANCE_METERS, BRIDGE_POST_PORT_CLEARANCE_METERS, BRIDGE_RECOIL_PX, BRIDGE_SPAWN_MAX_LEG_PROGRESS, CELL_SIZE, COLORS, COLORS_UNLOCK_AT, DROP_ACCELERATION, DROP_DURATION_MS, ENV_PX_PER_METER, ENVIRONMENT_OFFSCREEN_BUFFER, ENVIRONMENT_SCROLL_FACTOR, FORGED_INGOT_VALUE, GAME_HEIGHT, GAME_WIDTH, GRID_COLUMNS, GRID_ROWS, HAMMER_COOLDOWN, HULL_CRITICAL_MASS, HULL_WARNING_RATIO, INPUT_BUFFER_MS, KEY_REPEAT_MS, LANDMARK_OFFSCREEN_EXIT_PX, LAYOUT, MAX_STACK_ROWS, ONBOARDING_DISTANCE, ONBOARDING_DROP_SECONDS, OVERDRIVE_SECONDS, PALETTE, PHYSICS, PORT_AHEAD_ALERT_METERS, PORT_INTERVAL, RAW_CRATE_VALUE, SHAKE_MS, STORAGE_BEST_KEY, SURGE_DISTANCE, SURGE_SECONDS, TIP_ANGLE, VFX } from './config';
import { audio } from './audio';
import { applyLandingImpulse, cellCenterX, dropWouldMatch, findWeldClusters, fixedBridgeUndersideY, fixedPierBottomY, hullLoadRatio, isForgedIngot, settleBlocks, stepBarge, stepBoatSurge, stepCruise, stepDebris, type Block, type BargeState, type BoatSurgeState, type DynamicDebris, weldBlocks } from './physics';
import { gameplayStart, gameplayStop, requestRewardedAd } from './portal';

interface DebrisVisual extends DynamicDebris { sprite: Phaser.GameObjects.Image; }
interface RippleVisual { sprite: Phaser.GameObjects.Image; age: number; }
interface LavaSparkVisual { sprite: Phaser.GameObjects.Image; x: number; y: number; age: number; life: number; speed: number; }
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
  private lavaSparkPool: LavaSparkVisual[] = [];
  private lavaSparkClock = 0;
  private bowDropletClock = 0;
  private lavaFront!: Phaser.GameObjects.TileSprite;
  private lavaGlowTile!: Phaser.GameObjects.TileSprite;
  private waterfallTiles: Phaser.GameObjects.Image[] = [];
  private waterfallBlooms: Phaser.GameObjects.Image[] = [];
  private farCanyonTile!: Phaser.GameObjects.TileSprite;
  private midCanyonTile!: Phaser.GameObjects.TileSprite;
  private nearCanyonTile!: Phaser.GameObjects.TileSprite;
  private railTile!: Phaser.GameObjects.TileSprite;
  private hearthGlow!: Phaser.GameObjects.Image;
  private lavaSplashEmitter!: Phaser.GameObjects.Particles.ParticleEmitter;
  private speedDipUntil = 0;
  private wakeEmitter!: Phaser.GameObjects.Particles.ParticleEmitter;
  private speedLines!: Phaser.GameObjects.Graphics;
  private sinking = false;
  private smashClock = 0;
  private score = 0;
  private distanceMeters = 0;
  private cruiseSpeed = BASE_CRUISE_SPEED;
  private surgeUntil = 0;
  private invulnerableUntil = 0;
  private rescuePrompt = false;
  private rescuePromptShown = false;
  private retries = 0;
  private nextPortAt = PORT_INTERVAL;
  private lastBridgeLeg = -1;
  private gateX = -1000;
  private gateClearance = 6;
  private harborX = -1000;
  private activePortNumber = 0;
  private portHarvested = false;
  private portFlashIntensity = 0;
  private portAheadBadge?: Phaser.GameObjects.Container;
  private portAheadText?: Phaser.GameObjects.Text;
  private activePopups: Array<{ text: Phaser.GameObjects.Text; y: number }> = [];
  private viewportWidth = GAME_WIDTH;
  private viewportHeight = GAME_HEIGHT;
  private riverSurfaceY: number = LAYOUT.lavaY;
  private bargeX = BARGE_CENTER_X;
  private baseAnchorX = BARGE_CENTER_X;
  private boatSurge: BoatSurgeState = { offset: 0, velocity: 0 };
  private lungeElapsed = Number.POSITIVE_INFINITY;
  private worldScale = 1;
  private lavaTile!: Phaser.GameObjects.TileSprite;
  private laserTile!: Phaser.GameObjects.TileSprite;
  private weldSeams: Phaser.GameObjects.Image[] = [];
  private deliveryBeam?: Phaser.GameObjects.Graphics;
  private deliveryPort?: Phaser.GameObjects.Graphics;
  private portLabel!: Phaser.GameObjects.Text;
  private gateVisual!: Phaser.GameObjects.Graphics;
  private gateClearanceLabel!: Phaser.GameObjects.Text;
  private bowSplash!: Phaser.GameObjects.Image;
  private surgeFlame!: Phaser.GameObjects.Image;
  private totalWelds = 0;
  private combo = 1;
  private best = 0;
  private bestAtRunStart = 0;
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
  private aimHint!: Phaser.GameObjects.Text;
  private matchText!: Phaser.GameObjects.Text;
  private keyHints: Phaser.GameObjects.Text[] = [];
  private keyHintsAlpha = .76;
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
  private openingBlockIndex = 0;
  private firstDeckBlock = false;
  private firstWeldPromptShown = false;
  private weldPrompt?: Phaser.GameObjects.Text;

  public constructor() { super('GameScene'); }

  public create(): void {
    this.tweens.killAll();
    this.time.removeAllEvents();
    for (const event of ['smash', 'retry', 'revive', 'skipRescue', 'doubleScore', 'mute', 'requestHud', 'play', 'pause', 'resume']) this.events.off(event);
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
    this.boatSurge = { offset: 0, velocity: 0 }; this.lungeElapsed = Number.POSITIVE_INFINITY;
    this.lavaSparkClock = 0; this.bowDropletClock = 0;
    this.score = 0; this.totalWelds = 0; this.keyHintsAlpha = .76; this.combo = 1; this.overdriveUntil = 0;
    this.distanceMeters = 0; this.cruiseSpeed = BASE_CRUISE_SPEED; this.surgeUntil = 0; this.invulnerableUntil = 0; this.rescuePrompt = false; this.rescuePromptShown = false; this.nextPortAt = PORT_INTERVAL; this.lastBridgeLeg = -1; this.gateX = -1000;
    this.gateClearance = 6; this.harborX = -1000; this.activePortNumber = 0; this.portHarvested = false; this.portFlashIntensity = 0; this.activePopups = [];
    this.buoyancy = PHYSICS.buoyancy; this.centerPull = PHYSICS.centerPull; this.cooldownScale = 1;
    this.revived = false; this.doubledScore = false; this.aimX = BARGE_CENTER_X + CELL_SIZE / 2; this.aimTargetX = this.aimX; this.craneX = this.aimX;
    this.heldAimDirection = 0; this.keyRepeatClock = 0; this.bufferedDropUntil = 0;
    this.autoDropDuration = AUTO_DROP_START_SECONDS; this.autoDropRemaining = AUTO_DROP_START_SECONDS; this.loadVentClock = 0; this.currentFailure = 'stack';
    this.currentColor = COLORS[0]; this.colorBag = []; this.hasValidWeld = false; this.dropInProgress = false;
    this.openingBlockIndex = 1; this.firstDeckBlock = false; this.firstWeldPromptShown = false; this.weldPrompt?.destroy(); this.weldPrompt = undefined;
    this.cameras.main.setBackgroundColor(PALETTE.BG_OBSIDIAN);
    this.cameras.main.setZoom(1); this.cameras.main.resetFX();
    try { this.best = Number(globalThis.localStorage?.getItem(STORAGE_BEST_KEY) ?? 0) || 0; } catch { this.best = 0; }
    this.bestAtRunStart = this.best;
    this.createCraftTextures();
    this.bakeRiverTextures();
    this.bakeCanyonTextures();
    this.bakeCanvasTexture('magma-orb', 64, 64, (ctx) => {
      const aura = ctx.createRadialGradient(32, 32, 9, 32, 32, 31); aura.addColorStop(0, 'rgba(0,210,255,.22)'); aura.addColorStop(.55, 'rgba(255,224,102,.14)'); aura.addColorStop(1, 'rgba(255,224,102,0)');
      ctx.fillStyle = aura; ctx.fillRect(0, 0, 64, 64);
      ctx.beginPath(); for (let i = 0; i < 6; i += 1) { const a = Math.PI / 3 * i - Math.PI / 6, x = 32 + Math.cos(a) * 17, y = 32 + Math.sin(a) * 17; if (!i) ctx.moveTo(x, y); else ctx.lineTo(x, y); } ctx.closePath();
      ctx.fillStyle = '#342b1d'; ctx.fill(); ctx.strokeStyle = '#bd9340'; ctx.lineWidth = 3; ctx.stroke();
      const core = ctx.createRadialGradient(27, 26, 2, 32, 32, 12); core.addColorStop(0, '#f5ffff'); core.addColorStop(.32, '#00d2ff'); core.addColorStop(1, '#ffb840');
      ctx.beginPath(); ctx.arc(32, 32, 10, 0, Math.PI * 2); ctx.fillStyle = core; ctx.fill(); ctx.strokeStyle = '#fff0b2'; ctx.lineWidth = 1.5; ctx.stroke();
    });
    this.thermalOrbs = []; this.nextThermalAt = 180;
    this.drawFoundry();
    this.atmosphere = this.add.image(-128, 0, 'volcanic-atmosphere').setOrigin(0).setDisplaySize(GAME_WIDTH + 256, LAYOUT.lavaY).setDepth(-1);
    this.farCanyonTile = this.add.tileSprite(-128, 0, GAME_WIDTH + 256, GAME_HEIGHT, 'canyon-far').setOrigin(0).setDepth(0);
    this.midCanyonTile = this.add.tileSprite(-128, 0, GAME_WIDTH + 256, GAME_HEIGHT, 'canyon-mid').setOrigin(0).setDepth(1);
    this.nearCanyonTile = this.add.tileSprite(-128, 0, GAME_WIDTH + 256, GAME_HEIGHT, 'canyon-near').setOrigin(0).setDepth(1.8);
    this.waterfallTiles = [0, 1, 2].map((index) => this.add.image(GAME_WIDTH * (.18 + index * .32), 140, 'lava-waterfall').setOrigin(.5, 0).setBlendMode(Phaser.BlendModes.ADD).setDepth(1.6));
    this.waterfallBlooms = [0, 1, 2].map((index) => this.add.image(GAME_WIDTH * (.2 + index * .3), LAYOUT.lavaY - 28, 'waterfall-bloom').setBlendMode(Phaser.BlendModes.ADD).setDepth(2.6).setAlpha(.8));
    this.lavaGlowTile = this.add.tileSprite(-128, LAYOUT.lavaY, GAME_WIDTH + 256, GAME_HEIGHT - LAYOUT.lavaY, 'lava-glow').setOrigin(0).setDepth(1.9).setBlendMode(Phaser.BlendModes.ADD);
    this.lavaTile = this.add.tileSprite(-128, LAYOUT.lavaY, GAME_WIDTH + 256, GAME_HEIGHT - LAYOUT.lavaY, 'lava-river').setOrigin(0).setDepth(2);
    this.lavaFront = this.add.tileSprite(-128, LAYOUT.lavaY - 8, GAME_WIDTH + 256, 42, 'lava-surface').setOrigin(0).setDepth(4);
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
    this.laserTile = this.add.tileSprite(this.craneX, LAYOUT.craneY + 136, 4, 0, 'laser-dots').setOrigin(.5, 0).setDepth(7).setBlendMode(Phaser.BlendModes.ADD).setAlpha(.22);
    this.aimGraphics = this.add.graphics().setDepth(8).setBlendMode(Phaser.BlendModes.ADD);
    this.aimHint = this.add.text(0, 0, 'AIM & DROP', { fontFamily: 'sans-serif', fontSize: '13px', color: '#d9fbff', fontStyle: 'bold', stroke: '#07121d', strokeThickness: 4 }).setOrigin(.5).setDepth(9).setVisible(false);
    this.matchText = this.add.text(0, 0, 'MATCH!', { fontFamily: 'sans-serif', fontSize: '15px', color: '#FFF7D6', fontStyle: 'bold', stroke: '#3B2600', strokeThickness: 5, backgroundColor: '#8A5A08', padding: { x: 8, y: 4 } }).setOrigin(.5).setDepth(10).setVisible(false);
    this.plasmaGraphics = this.add.graphics().setDepth(8).setBlendMode(Phaser.BlendModes.ADD);
    this.hammer = this.add.container(this.bargeX, LAYOUT.hammerY).setDepth(8);
    this.hammer.add(this.add.image(0, 0, 'hammer-press').setDisplaySize(500, 74));
    this.gateVisual = this.add.graphics().setPosition(-1000, 0).setDepth(5).setVisible(false);
    this.gateClearanceLabel = this.add.text(-1000, 0, '', { fontFamily: 'sans-serif', fontSize: '11px', color: '#ffe6a0', fontStyle: 'bold', stroke: '#111722', strokeThickness: 3 }).setOrigin(.5).setDepth(6).setVisible(false);
    const touchHints = this.sys.game.device.input.touch;
    this.keyHints = (touchHints ? ['DRAG · AIM', 'TAP · DROP', 'TAP · SMASH'] : ['A/D · AIM', 'CLICK/S · DROP', 'SPACE · SMASH']).map((label) =>
      this.add.text(0, 0, label, { fontFamily: 'sans-serif', fontSize: '11px', color: '#d8e1ec', fontStyle: 'bold', backgroundColor: '#1B2230', padding: { x: 7, y: 4 }, stroke: '#111722', strokeThickness: 2 }).setOrigin(.5).setDepth(5),
    );
    this.blockSprites = Array.from({ length: GRID_COLUMNS * GRID_ROWS }, () => this.add.image(0, 0, `block-${COLORS[0]}`).setDisplaySize(BLOCK_WIDTH, BLOCK_HEIGHT).setDepth(6).setVisible(false));
    this.ghostSprite = this.add.image(0, 0, `block-${COLORS[0]}`).setDisplaySize(BLOCK_WIDTH, BLOCK_HEIGHT).setDepth(5).setAlpha(0.34).setVisible(false);
    this.weldSeams = Array.from({ length: 48 }, () => this.add.image(-1000, -1000, 'weld-seam').setBlendMode(Phaser.BlendModes.ADD).setDepth(8).setVisible(false));
    this.deliveryPort = this.add.graphics().setPosition(-1000, 0).setDepth(5).setVisible(false);
    this.deliveryBeam = this.add.graphics().setDepth(7).setBlendMode(Phaser.BlendModes.ADD).setVisible(false);
    this.portLabel = this.add.text(-1000, 0, 'SMELTER PORT · HARBOR', {
      fontFamily: 'sans-serif', fontSize: '15px', color: '#FFF4C2', fontStyle: 'bold',
      stroke: '#061422', strokeThickness: 4, backgroundColor: '#081C2E', padding: { x: 12, y: 5 },
    }).setOrigin(.5).setDepth(7).setVisible(false);
    this.portAheadBadge = this.add.container(GAME_WIDTH - 18, LAYOUT.lavaY - 44).setDepth(25).setVisible(false);
    const badgeBg = this.add.graphics();
    badgeBg.fillStyle(0x071829, .92).fillRoundedRect(-146, -16, 146, 32, 8);
    badgeBg.lineStyle(2, 0x00e5ff, .95).strokeRoundedRect(-146, -16, 146, 32, 8);
    badgeBg.lineStyle(1, 0xffe066, .8).strokeRoundedRect(-143, -13, 140, 26, 6);
    this.portAheadText = this.add.text(-73, 0, 'PORT AHEAD ▶', {
      fontFamily: 'sans-serif', fontSize: '13px', color: '#7DF9FF', fontStyle: 'bold', stroke: '#040B14', strokeThickness: 3,
    }).setOrigin(.5);
    this.portAheadBadge.add([badgeBg, this.portAheadText]);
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
    this.wakeEmitter = this.add.particles(0, 0, 'foundry-spark', {
      maxParticles: 64, lifespan: { min: 360, max: 760 }, speedX: { min: -115, max: -38 }, speedY: { min: -26, max: 20 },
      scale: { start: .75, end: 0 }, alpha: { start: .9, end: 0 }, tint: [0x00d2ff, 0xffe066, 0xff6b2b],
      blendMode: 'ADD', frequency: 32, quantity: 2, emitting: false,
    }).setDepth(4);
    this.speedLines = this.add.graphics().setDepth(2.85).setBlendMode(Phaser.BlendModes.ADD);
    this.lavaSparkPool = Array.from({ length: 36 }, () => ({
      sprite: this.add.image(-1000, -1000, 'foundry-spark').setVisible(false).setDepth(2.95).setBlendMode(Phaser.BlendModes.ADD),
      x: -1000, y: -1000, age: 99, life: 1, speed: 0,
    }));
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
    this.events.on('skipRescue', () => this.skipRescue());
    this.events.on('doubleScore', () => void this.doubleScore());
    this.events.on('mute', () => { audio.toggleMuted(); this.emitHud(); });
    this.events.on('requestHud', () => this.emitHud());
    this.input.keyboard?.on('keydown', this.onKeyDown, this);
    this.input.keyboard?.on('keyup', this.onKeyUp, this);
    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      if (!this.gameOver) this.aimTargetX = this.snapAim(pointer.x);
    });
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      audio.unlock();
      if (this.gameOver) return;
      if (pointer.button === 2) { this.smash(); return; }
      this.aimTargetX = this.snapAim(pointer.x); this.aimX = this.aimTargetX;
      this.craneX = this.aimTargetX;
      this.beginRun();
      this.dropBlock();
    });
    this.input.mouse?.disableContextMenu();
    this.renderWorld();
    this.emitHud();
  }

  private shutdown(): void {
    for (const event of ['smash', 'retry', 'revive', 'skipRescue', 'doubleScore', 'mute', 'requestHud', 'play', 'pause', 'resume']) this.events.off(event);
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
    this.railTile = this.add.tileSprite(-128, 78, this.viewportWidth + 256, 20, 'gantry-rail').setOrigin(0).setDepth(4);
  }
  private gateHalfWidth(): number { return Math.min(510, this.viewportWidth * .48) + 20; }
  private bridgeUndersideY(): number {
    // Anchored strictly to the static riverbed baseline; never coupled to boat draft or wave heave.
    return fixedBridgeUndersideY(this.riverSurfaceY, this.gateClearance, BRIDGE_BASE_DECK_OFFSET, BLOCK_ROW_STEP, this.worldScale);
  }
  private drawGroundedGate(): void {
    const g = this.gateVisual; g.clear().setPosition(this.gateX, 0);
    const half = Math.min(510, this.viewportWidth * .48);
    const baseLavaSurfaceY = this.riverSurfaceY;
    const beamY = this.bridgeUndersideY();
    const pierBottomY = fixedPierBottomY(baseLavaSurfaceY, BRIDGE_PIER_BED_DEPTH);
    const pierHeight = Math.max(40, pierBottomY - (beamY - 5));
    const pierX = half * .68;
    for (const x of [-pierX, pierX]) {
      g.fillStyle(0x111923, 1).fillRect(x - 22, beamY - 5, 44, pierHeight);
      g.fillStyle(0x46566b, 1).fillRect(x - 15, beamY, 8, Math.max(20, pierHeight - 8));
      g.lineStyle(2, 0x8998a8, .95).strokeRect(x - 22, beamY - 5, 44, pierHeight);
      g.fillStyle(0xff3428, .94).fillCircle(x, beamY + 25, 8);
      g.fillStyle(0xffb24d, 1).fillCircle(x, beamY + 25, 3);
    }
    // The viaduct is a clean solid silhouette; no hangers or ceiling stick-lines cross the playfield.
    g.fillStyle(0x241820, 1).fillRect(-half, beamY - 54, half * 2, 31);
    g.fillStyle(0x712b29, 1).fillRect(-half, beamY - 54, half * 2, 8);
    g.lineStyle(4, 0xff572f, 1).strokeRect(-half, beamY - 54, half * 2, 31);
    g.fillStyle(0x131722, .98).fillRect(-half, beamY - 23, half * 2, 27);
    g.fillStyle(0xff321f, .18 + .12 * Math.sin(this.visualTime * 14)).fillRect(-half, beamY + 3, half * 2, 12);
    g.lineStyle(4, 0xff3d24, .85 + .15 * Math.sin(this.visualTime * 14)).lineBetween(-half, beamY + 5, half, beamY + 5);
    g.lineStyle(2, 0xffbd62, .9).lineBetween(-half, beamY + 11, half, beamY + 11);
    for (let x = -half + 18; x < half; x += 48) g.fillStyle(0xffb43b, .95).fillTriangle(x, beamY + 5, x + 14, beamY + 5, x + 7, beamY + 17);
    this.gateClearanceLabel?.setPosition(this.gateX, beamY - 39).setText(`LOW BRIDGE  ·  ${this.gateClearance} BLOCK CLEARANCE`).setVisible(true);
  }
  private harborHalfWidth(): number { return Math.min(260, this.viewportWidth * .29) + 40; }
  private drawSmelterHarbor(): void {
    if (!this.deliveryPort) return;
    const g = this.deliveryPort.clear().setPosition(this.harborX, 0);
    const baseLavaSurfaceY = this.riverSurfaceY;
    const top = baseLavaSurfaceY - 550;
    const pierBottomY = fixedPierBottomY(baseLavaSurfaceY, BRIDGE_PIER_BED_DEPTH);
    const pierX = Math.min(260, this.viewportWidth * .29);
    const outerPierHeight = Math.max(80, pierBottomY - (top + 34));
    const innerPierHeight = Math.max(80, pierBottomY - (top + 42));
    const cyanPulse = .55 + .45 * Math.sin(this.visualTime * 6);
    const goldPulse = .55 + .45 * Math.cos(this.visualTime * 6);

    // Steel pilings anchored deep into the lava bed with alternating cyan & gold harbor docking strip lights.
    for (const x of [-pierX, pierX]) {
      g.fillStyle(0x111722, 1).fillRoundedRect(x - 31, top + 34, 62, outerPierHeight, 8);
      g.fillStyle(0x1b2230, 1).fillRect(x - 25, top + 42, 50, innerPierHeight);
      g.lineStyle(3, 0x334155, 1).strokeRect(x - 31, top + 34, 62, outerPierHeight);
      g.lineStyle(2, 0x00b4d8, .55 + .25 * cyanPulse).lineBetween(x - 21, top + 46, x - 21, pierBottomY - 6);
      g.lineStyle(2, 0x00b4d8, .35 + .2 * cyanPulse).lineBetween(x + 21, top + 46, x + 21, pierBottomY - 6);

      let stripIndex = 0;
      for (let y = top + 76; y < baseLavaSurfaceY - 22; y += 34) {
        const isCyan = stripIndex % 2 === 0;
        const wave = .42 + .58 * (.5 + .5 * Math.sin(this.visualTime * 7 - stripIndex * .85));
        const podColor = isCyan ? 0x00e5ff : 0xffe066;
        g.fillStyle(0x09111c, .96).fillRoundedRect(x - 10, y - 8, 20, 16, 4);
        g.fillStyle(podColor, .25 * wave).fillCircle(x, y, 13);
        g.fillStyle(podColor, .85 * wave).fillRoundedRect(x - 7, y - 4, 14, 8, 3);
        g.fillStyle(0xffffff, .9 * wave).fillRect(x - 4, y - 1.5, 8, 3);
        stripIndex += 1;
      }

      for (let y = baseLavaSurfaceY - 42; y < baseLavaSurfaceY - 12; y += 14) {
        g.fillStyle((Math.floor(y / 14) % 2) ? 0x00e5ff : 0xf59e0b, .95).fillRect(x - 25, y, 50, 7);
      }
      g.fillStyle(0x334155, 1).fillRoundedRect(x - 40, top + 16, 80, 32, 6);
      g.lineStyle(3, 0x00b4d8, .9).strokeRoundedRect(x - 40, top + 16, 80, 32, 6);
      g.fillStyle(0x00e5ff, .22 + .1 * cyanPulse).fillEllipse(x, baseLavaSurfaceY - 10, 120, 36);
      g.fillStyle(0xffe066, .2).fillEllipse(x, baseLavaSurfaceY - 14, 92, 26);
      g.fillStyle(0x1b2230, 1).fillRoundedRect(x - 20, baseLavaSurfaceY - 108, 40, 76, 6);
      g.lineStyle(3, 0x00e5ff, .9).strokeRoundedRect(x - 20, baseLavaSurfaceY - 108, 40, 76, 6);
      g.fillStyle(0xffd166, .95).fillRoundedRect(x - 13, baseLavaSurfaceY - 98, 26, 11, 3);
      g.fillStyle(0x00e5ff, .98).fillCircle(x, top + 83, 12).fillStyle(0xfff9df, 1).fillCircle(x, top + 83, 4);
      for (const boltY of [top + 43, top + 69, baseLavaSurfaceY - 16]) g.fillStyle(0xcbd5e1, .95).fillCircle(x - 27, boltY, 2).fillCircle(x + 27, boltY, 2);
    }

    // Animated cyan-and-gold arch beacon crown above the harbor gantry.
    g.fillStyle(0x0b1624, 1).fillRoundedRect(-96, top - 24, 192, 34, { tl: 16, tr: 16, bl: 0, br: 0 });
    g.lineStyle(3, 0x00e5ff, .85 + .15 * cyanPulse).strokeRoundedRect(-96, top - 24, 192, 34, { tl: 16, tr: 16, bl: 0, br: 0 });
    g.lineStyle(2, 0xffe066, .8 + .2 * goldPulse).strokeRoundedRect(-88, top - 19, 176, 26, { tl: 12, tr: 12, bl: 0, br: 0 });
    g.fillStyle(0x00e5ff, .25 + .25 * cyanPulse).fillCircle(0, top - 14, 24);
    g.fillStyle(0xffe066, .75 + .25 * goldPulse).fillCircle(0, top - 14, 11);
    g.fillStyle(0xffffff, .95).fillCircle(0, top - 14, 5);
    for (const bx of [-pierX * .55, -58, 58, pierX * .55]) {
      const alt = bx < 0 ? cyanPulse : goldPulse;
      g.fillStyle(0x111722, 1).fillRect(bx - 6, top - 16, 12, 24);
      g.fillStyle(0x00e5ff, .35 + .4 * alt).fillCircle(bx, top - 16, 11);
      g.fillStyle(0xffe066, .85 * alt).fillCircle(bx, top - 16, 5);
    }

    // Overhead crossbeam + backlit illuminated SMELTER PORT · HARBOR marquee plate.
    g.fillStyle(0x111722, 1).fillRoundedRect(-pierX - 8, top + 8, pierX * 2 + 16, 55, 7);
    g.fillStyle(0x1b2230, 1).fillRect(-pierX + 4, top + 14, pierX * 2 - 8, 40);
    g.lineStyle(5, 0x334155, 1).strokeRoundedRect(-pierX - 8, top + 8, pierX * 2 + 16, 55, 7);
    g.lineStyle(3, 0x00e5ff, .9).lineBetween(-pierX + 15, top + 12, pierX - 15, top + 12);
    g.lineStyle(3, 0xf59e0b, 1).lineBetween(-pierX + 15, top + 58, pierX - 15, top + 58);
    g.fillStyle(0x00e5ff, .12 + .08 * cyanPulse).fillRoundedRect(-132, top + 14, 264, 42, 8);
    g.fillStyle(0x071829, .98).fillRoundedRect(-124, top + 18, 248, 34, 6);
    g.lineStyle(2.5, 0x00e5ff, .95).strokeRoundedRect(-124, top + 18, 248, 34, 6);
    g.lineStyle(1.5, 0xffe066, .9).strokeRoundedRect(-120, top + 21, 240, 28, 4);
    for (let x = -pierX + 12; x <= pierX - 12; x += 32) {
      if (Math.abs(x) > 128) g.fillStyle(0xcbd5e1, .95).fillCircle(x, top + 35, 2.5);
    }

    // Overhead induction coils illuminating the vertical harvest spotlight.
    for (const coilX of [-pierX * .5, 0, pierX * .5]) {
      g.fillStyle(0x0b1624, 1).fillRoundedRect(coilX - 24, top + 58, 48, 12, 4);
      g.fillStyle(0x00e5ff, .7 + .3 * cyanPulse).fillRoundedRect(coilX - 18, top + 62, 36, 5, 2);
      g.fillStyle(0xffe066, .8 + .2 * goldPulse).fillCircle(coilX, top + 66, 5);
    }
  }
  private createCraftTextures(): void {
    for (let index = 0; index < COLORS.length; index += 1) {
      const color = COLORS[index], key = `block-${color}`;
      this.bakeCanvasTexture(key, BLOCK_WIDTH, BLOCK_HEIGHT, (ctx) => {
        ctx.shadowColor = color; ctx.shadowBlur = 9;
        this.roundedPath(ctx, 2, 2, BLOCK_WIDTH - 4, BLOCK_HEIGHT - 4, 7);
        const frame = ctx.createLinearGradient(0, 0, 0, BLOCK_HEIGHT);
        frame.addColorStop(0, '#475569'); frame.addColorStop(.16, '#1B2230'); frame.addColorStop(.7, '#111722'); frame.addColorStop(1, '#05080e');
        ctx.fillStyle = frame; ctx.fill(); ctx.shadowBlur = 0;
        ctx.strokeStyle = '#334155'; ctx.lineWidth = 2; this.roundedPath(ctx, 3, 3, BLOCK_WIDTH - 6, BLOCK_HEIGHT - 6, 6); ctx.stroke();
        this.roundedPath(ctx, 8, 7, BLOCK_WIDTH - 16, BLOCK_HEIGHT - 14, 4); ctx.fillStyle = '#0b1018'; ctx.fill();
        const core = ctx.createLinearGradient(0, 8, 0, BLOCK_HEIGHT - 8);
        core.addColorStop(0, this.tint(color, 44)); core.addColorStop(.26, color); core.addColorStop(.72, color); core.addColorStop(1, '#7c2d12');
        ctx.shadowColor = color; ctx.shadowBlur = 8; this.roundedPath(ctx, 11, 10, BLOCK_WIDTH - 22, BLOCK_HEIGHT - 20, 3); ctx.fillStyle = core; ctx.fill(); ctx.shadowBlur = 0;
        ctx.strokeStyle = '#fbbf24'; ctx.globalAlpha = .72; ctx.lineWidth = 1.5; this.roundedPath(ctx, 11, 10, BLOCK_WIDTH - 22, BLOCK_HEIGHT - 20, 3); ctx.stroke(); ctx.globalAlpha = 1;
        ctx.fillStyle = 'rgba(255,245,210,.78)';
        for (const x of [16, BLOCK_WIDTH - 16]) { ctx.fillRect(x - 2, 16, 4, 2); ctx.fillRect(x - 2, BLOCK_HEIGHT - 18, 4, 2); }
        ctx.fillStyle = '#334155'; ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 1;
        for (const [x, y] of [[6, 6], [BLOCK_WIDTH - 6, 6], [6, BLOCK_HEIGHT - 6], [BLOCK_WIDTH - 6, BLOCK_HEIGHT - 6]]) {
          ctx.beginPath(); ctx.arc(x, y, 2.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
        ctx.fillStyle = '#fff7d6'; ctx.globalAlpha = .86; ctx.fillRect(24, 15, 18, 2); ctx.globalAlpha = 1;
      });
      this.bakeCanvasTexture(`ghost-block-${color}`, BLOCK_WIDTH, BLOCK_HEIGHT, (ctx) => {
        ctx.fillStyle = color; this.roundedPath(ctx, 7, 6, BLOCK_WIDTH - 14, BLOCK_HEIGHT - 12, 4); ctx.fill();
        ctx.globalAlpha = .76; ctx.setLineDash([6, 4]); ctx.strokeStyle = '#f8fafc'; ctx.lineWidth = 2;
        this.roundedPath(ctx, 3, 3, BLOCK_WIDTH - 6, BLOCK_HEIGHT - 6, 6); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
      });
    }
    for (const color of COLORS) this.bakeCanvasTexture(`ingot-${color}`, BLOCK_WIDTH, BLOCK_HEIGHT, (ctx) => {
      this.roundedPath(ctx, 2, 2, BLOCK_WIDTH - 4, BLOCK_HEIGHT - 4, 7);
      const frame = ctx.createLinearGradient(0, 0, 0, BLOCK_HEIGHT); frame.addColorStop(0, '#475569'); frame.addColorStop(.2, '#1B2230'); frame.addColorStop(1, '#090D14'); ctx.fillStyle = frame; ctx.fill();
      ctx.strokeStyle = '#334155'; ctx.lineWidth = 2; this.roundedPath(ctx, 3, 3, BLOCK_WIDTH - 6, BLOCK_HEIGHT - 6, 6); ctx.stroke();
      this.roundedPath(ctx, 8, 7, BLOCK_WIDTH - 16, BLOCK_HEIGHT - 14, 4); const metal = ctx.createLinearGradient(0, 7, 0, BLOCK_HEIGHT - 7); metal.addColorStop(0, '#fff1a8'); metal.addColorStop(.24, '#f59e0b'); metal.addColorStop(.62, color); metal.addColorStop(1, '#7c4812'); ctx.fillStyle = metal; ctx.fill();
      ctx.strokeStyle = 'rgba(255,248,205,.95)'; ctx.lineWidth = 2; this.roundedPath(ctx, 8, 7, BLOCK_WIDTH - 16, BLOCK_HEIGHT - 14, 4); ctx.stroke();
      ctx.fillStyle = '#64748b'; ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 1;
      for (const [x, y] of [[6, 6], [BLOCK_WIDTH - 6, 6], [6, BLOCK_HEIGHT - 6], [BLOCK_WIDTH - 6, BLOCK_HEIGHT - 6]]) { ctx.beginPath(); ctx.arc(x, y, 2.4, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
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
      for (const x of [150, 530]) {
        this.roundedPath(ctx, x - 8, 4, 16, 53, 5); const piston = ctx.createLinearGradient(x - 8, 0, x + 8, 0); piston.addColorStop(0, '#26354A'); piston.addColorStop(0.35, '#F4FAFF'); piston.addColorStop(0.65, '#8496AC'); piston.addColorStop(1, '#111927'); ctx.fillStyle = piston; ctx.fill();
        ctx.fillStyle = '#64748B'; ctx.fillRect(x - 2, 9, 4, 42);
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
    this.bakeCanvasTexture('lava-glow', 512, 180, (ctx) => {
      const glow = ctx.createLinearGradient(0, 0, 0, 180);
      glow.addColorStop(0, 'rgba(255,220,95,.42)'); glow.addColorStop(.2, 'rgba(255,92,22,.44)');
      glow.addColorStop(.64, 'rgba(188,25,0,.3)'); glow.addColorStop(1, 'rgba(20,5,12,0)');
      ctx.fillStyle = glow; ctx.fillRect(0, 0, 512, 180);
      ctx.globalAlpha = .28;
      for (let x = 0; x < 512; x += 32) {
        const y = 18 + Math.sin(x * .034) * 8;
        ctx.fillStyle = '#ffc447'; ctx.beginPath(); ctx.ellipse(x, y, 18 + (x % 5), 3, 0, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    });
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
      const gradient = ctx.createLinearGradient(0, 0, 0, 560);
      gradient.addColorStop(0, '#0A0E17'); gradient.addColorStop(.58, '#24110B'); gradient.addColorStop(1, '#4D1B0A');
      ctx.fillStyle = gradient; ctx.fillRect(0, 0, 512, 560);
      const haze = ctx.createRadialGradient(256, 548, 12, 256, 548, 280);
      haze.addColorStop(0, 'rgba(255,174,51,.42)'); haze.addColorStop(.45, 'rgba(255,91,22,.18)'); haze.addColorStop(1, 'rgba(255,91,22,0)');
      ctx.fillStyle = haze; ctx.fillRect(0, 0, 512, 560);
    });
    this.bakeCanvasTexture('canyon-far', 512, 720, (ctx) => {
      const glow = ctx.createRadialGradient(256, 525, 5, 256, 525, 350); glow.addColorStop(0, 'rgba(255,145,42,.26)'); glow.addColorStop(1, 'rgba(255,145,42,0)'); ctx.fillStyle = glow; ctx.fillRect(0, 0, 512, 720);
      ctx.fillStyle = '#131722'; ctx.beginPath(); ctx.moveTo(0, 525);
      for (let x = 0; x <= 512; x += 8) { const y = 360 + Math.sin(x * .019) * 48 + Math.sin(x * .047) * 23 + Math.sin(x * .11) * 11; ctx.lineTo(x, y); }
      ctx.lineTo(512, 560); ctx.lineTo(0, 560); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,151,73,.26)'; ctx.fillRect(0, 548, 512, 16);
      for (const chimney of [{ x: 82, w: 23, h: 108 }, { x: 334, w: 31, h: 142 }, { x: 454, w: 18, h: 88 }]) {
        ctx.fillStyle = '#131722'; ctx.fillRect(chimney.x, 410 - chimney.h, chimney.w, chimney.h);
        ctx.fillRect(chimney.x - 5, 410 - chimney.h, chimney.w + 10, 9);
        ctx.fillStyle = 'rgba(255,117,49,.18)'; ctx.beginPath(); ctx.ellipse(chimney.x + chimney.w / 2, 410 - chimney.h - 10, 22, 8, 0, 0, Math.PI * 2); ctx.fill();
      }
    });
    this.bakeCanvasTexture('canyon-mid', 512, 720, (ctx) => {
      const furnaceHorizon = ctx.createLinearGradient(0, 430, 0, 690);
      furnaceHorizon.addColorStop(0, 'rgba(255,122,38,0)'); furnaceHorizon.addColorStop(.7, 'rgba(255,111,33,.12)'); furnaceHorizon.addColorStop(1, 'rgba(255,173,63,.2)');
      ctx.fillStyle = furnaceHorizon; ctx.fillRect(0, 420, 512, 300);
      ctx.fillStyle = '#0D111A';
      for (let i = 0; i < 8; i += 1) {
        const x = i * 74 - 20, length = 85 + (i * 37 % 105), width = 30 + (i * 19 % 28);
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + width * .25, length * .45); ctx.lineTo(x + width * .4, length * .35); ctx.lineTo(x + width * .52, length); ctx.lineTo(x + width * .7, length * .78); ctx.lineTo(x + width, 0); ctx.closePath(); ctx.fill();
      }
      ctx.beginPath(); ctx.moveTo(0, 720); for (let x = 0; x <= 512; x += 7) { const y = 550 + Math.sin(x * .025) * 34 + Math.sin(x * .09) * 19 + Math.sin(x * .19) * 8; ctx.lineTo(x, y); }
      ctx.lineTo(512, 720); ctx.closePath(); ctx.fill();
    });
    this.bakeCanvasTexture('canyon-near', 512, 720, (ctx) => {
      const mist = ctx.createLinearGradient(0, 480, 0, 680); mist.addColorStop(0, 'rgba(255,107,43,0)'); mist.addColorStop(1, 'rgba(255,107,43,.17)'); ctx.fillStyle = mist; ctx.fillRect(0, 470, 512, 250);
      ctx.fillStyle = 'rgba(8,11,17,.88)'; ctx.beginPath(); ctx.moveTo(0, 720); for (let x = 0; x <= 512; x += 9) ctx.lineTo(x, 630 + Math.sin(x * .04) * 25 + Math.sin(x * .12) * 12); ctx.lineTo(512, 720); ctx.closePath(); ctx.fill();
    });
    this.bakeCanvasTexture('lava-waterfall', 128, 512, (ctx) => {
      ctx.fillStyle = '#111722'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 43); ctx.lineTo(18, 36); ctx.lineTo(31, 50); ctx.lineTo(46, 31); ctx.lineTo(60, 39); ctx.lineTo(77, 24); ctx.lineTo(97, 38); ctx.lineTo(112, 29); ctx.lineTo(128, 42); ctx.lineTo(128, 0); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#FF6B2B'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(43, 30); ctx.lineTo(55, 41); ctx.lineTo(68, 26); ctx.lineTo(81, 35); ctx.stroke();
      ctx.shadowColor = '#ff5a12'; ctx.shadowBlur = 24; ctx.fillStyle = 'rgba(255,76,16,.44)';
      ctx.beginPath(); ctx.moveTo(49, 0); ctx.bezierCurveTo(28, 100, 83, 142, 59, 235); ctx.bezierCurveTo(38, 315, 98, 410, 68, 512); ctx.lineTo(96, 512); ctx.bezierCurveTo(120, 407, 71, 330, 94, 234); ctx.bezierCurveTo(118, 143, 62, 91, 80, 0); ctx.closePath(); ctx.fill(); ctx.shadowBlur = 0;
      ctx.strokeStyle = '#ff6b2b'; ctx.lineWidth = 13; ctx.globalAlpha = .72; ctx.beginPath(); ctx.moveTo(65, 0); ctx.bezierCurveTo(47, 100, 91, 142, 75, 235); ctx.bezierCurveTo(60, 315, 101, 410, 82, 512); ctx.stroke();
      ctx.strokeStyle = '#FFE066'; ctx.lineWidth = 4; ctx.globalAlpha = .98; ctx.beginPath(); ctx.moveTo(65, 4); ctx.bezierCurveTo(53, 103, 89, 142, 75, 235); ctx.bezierCurveTo(63, 315, 98, 410, 82, 508); ctx.stroke();
      for (let i = 0; i < 7; i += 1) { ctx.strokeStyle = i % 2 ? 'rgba(255,224,102,.72)' : 'rgba(255,255,210,.48)'; ctx.lineWidth = 1 + i % 3; ctx.beginPath(); ctx.moveTo(61 + i * 3, i * 4); ctx.bezierCurveTo(42 + i * 4, 110, 93 - i * 2, 180, 70 + i * 2, 300 + i * 25); ctx.stroke(); }
      ctx.globalAlpha = 1;
    });
    this.bakeCanvasTexture('gantry-rail', 128, 20, (ctx) => {
      const steel = ctx.createLinearGradient(0, 0, 0, 20); steel.addColorStop(0, '#d8e4ef'); steel.addColorStop(.2, '#52657b'); steel.addColorStop(.55, '#172333'); steel.addColorStop(1, '#8998a8'); ctx.fillStyle = steel; ctx.fillRect(0, 2, 128, 16); ctx.fillStyle = '#b88a3e'; ctx.fillRect(0, 18, 128, 2); ctx.fillStyle = '#e8f1fb'; ctx.fillRect(0, 2, 128, 2); for (let x = 8; x < 128; x += 32) { ctx.fillStyle = '#243348'; ctx.fillRect(x, 5, 5, 8); }
    });
    this.bakeCanvasTexture('heat-glow', 96, 20, (ctx) => { const g = ctx.createRadialGradient(48, 10, 2, 48, 10, 48); g.addColorStop(0, 'rgba(255,245,205,.95)'); g.addColorStop(.35, 'rgba(255,110,28,.78)'); g.addColorStop(1, 'rgba(255,55,0,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, 96, 20); });
    this.bakeCanvasTexture('waterfall-bloom', 128, 64, (ctx) => { const g = ctx.createRadialGradient(64, 32, 2, 64, 32, 62); g.addColorStop(0, 'rgba(255,255,220,.98)'); g.addColorStop(.18, 'rgba(255,224,102,.94)'); g.addColorStop(.4, 'rgba(255,85,0,.78)'); g.addColorStop(1, 'rgba(255,55,0,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 64); for (let i = 0; i < 10; i += 1) { const x = 64 + Math.sin(i * 3.7) * (8 + i * 3), y = 32 + Math.cos(i * 2.2) * (5 + i); ctx.fillStyle = `rgba(255,255,220,${.45 - i * .035})`; ctx.beginPath(); ctx.arc(x, y, 3 + (i % 3), 0, Math.PI * 2); ctx.fill(); } });
    this.bakeCanvasTexture('ghost-block', BLOCK_WIDTH, BLOCK_HEIGHT, (ctx) => { ctx.fillStyle = 'rgba(225,250,255,.12)'; this.roundedPath(ctx, 3, 3, BLOCK_WIDTH - 6, BLOCK_HEIGHT - 6, 7); ctx.fill(); ctx.setLineDash([7, 4]); ctx.strokeStyle = '#f5fbff'; ctx.lineWidth = 3; this.roundedPath(ctx, 3, 3, BLOCK_WIDTH - 6, BLOCK_HEIGHT - 6, 7); ctx.stroke(); ctx.setLineDash([]); });
    this.bakeCanvasTexture('laser-dots', 8, 16, (ctx) => { ctx.fillStyle = 'rgba(219,250,255,.9)'; ctx.fillRect(3, 0, 2, 8); });
    this.bakeCanvasTexture('weld-seam', 64, 10, (ctx) => { const g = ctx.createLinearGradient(0, 0, 0, 10); g.addColorStop(0, 'rgba(255,224,102,0)'); g.addColorStop(.5, '#fff7cc'); g.addColorStop(1, 'rgba(255,224,102,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 10); });
  }
  private layout(width: number, height: number): void {
    this.viewportWidth = Math.max(320, width); this.viewportHeight = Math.max(360, height);
    const narrow = width < height * 0.78;
    this.baseAnchorX = narrow ? width * 0.5 : width * 0.38;
    this.bargeX = this.baseAnchorX + this.boatSurge.offset;
    this.worldScale = narrow ? Math.min(1, width / 650) : Math.min(1, height / 720);
    this.aimX = this.bargeX + cellCenterX(4) * this.worldScale; this.aimTargetX = this.aimX; this.craneX = this.aimX;
    const riverY = Math.min(height - 118, Math.max(height * 0.76, 300));
    this.riverSurfaceY = riverY;
    const boatY = riverY - 24;
    this.barge.y = boatY;
    this.bargeVisual?.setPosition(this.bargeX, boatY).setScale(this.worldScale);
    this.hearthGlow?.setPosition(width / 2, height * .61).setDisplaySize(width * .9, height * .86);
    this.atmosphere?.setPosition(-128, 0).setDisplaySize(width + 256, riverY);
    this.lavaTile?.setPosition(-128, riverY).setSize(width + 256, Math.max(60, height - riverY));
    this.lavaGlowTile?.setPosition(-128, riverY).setSize(width + 256, Math.max(60, height - riverY));
    this.lavaFront?.setPosition(-128, riverY - 8).setSize(width + 256, 42);
    this.bowSplash?.setPosition(this.bargeX + this.worldScale * LAYOUT.bargeWidth * .47, boatY + 9).setScale(this.worldScale);
    this.farCanyonTile?.setPosition(-128, 0).setSize(width + 256, height);
    this.midCanyonTile?.setPosition(-128, 0).setSize(width + 256, height);
    this.nearCanyonTile?.setPosition(-128, 0).setSize(width + 256, height);
    this.waterfallTiles.forEach((tile, index) => tile.setPosition(width * (.18 + index * .32), 110).setDisplaySize(90, Math.max(120, riverY - 110)));
    this.waterfallBlooms.forEach((bloom, index) => bloom.setPosition(width * (.2 + index * .3), riverY - 28));
    this.railTile?.setPosition(-128, 78).setSize(width + 256, 20);
    this.hammer?.setPosition(this.craneX, LAYOUT.hammerY).setScale(Math.min(1, width / 900));
    this.keyHints?.forEach((hint, index) => hint.setPosition(width * [.22, .5, .78][index], 112).setAlpha(this.keyHintsAlpha));
    this.crane?.setY(LAYOUT.craneY);
    this.portAheadBadge?.setPosition(width - 18, riverY - 44);
    if (this.gateVisual?.visible && this.gateX >= -this.gateHalfWidth() - ENVIRONMENT_OFFSCREEN_BUFFER) this.drawGroundedGate();
    if (this.deliveryPort?.visible && this.harborX >= -this.harborHalfWidth() - ENVIRONMENT_OFFSCREEN_BUFFER) this.drawSmelterHarbor();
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
    g.lineStyle(3, 0x8295aa, .98).lineBetween(0, 14, 0, 86);
    g.fillStyle(0xffe066, .95).fillCircle(0, 86, 3);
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
    const opening = [COLORS[0], COLORS[0], COLORS[1], COLORS[1]];
    if (this.openingBlockIndex < opening.length) return opening[this.openingBlockIndex++];
    const unlocked = COLORS.filter((_, index) => this.totalWelds >= COLORS_UNLOCK_AT[index]);
    if (!this.colorBag.length) this.colorBag = Phaser.Utils.Array.Shuffle([...unlocked, ...unlocked]);
    return this.colorBag.pop() ?? unlocked[0];
  }
  private autoDropSeconds(): number {
    if (this.distanceMeters < ONBOARDING_DISTANCE) return ONBOARDING_DROP_SECONDS;
    const t = Phaser.Math.Clamp((this.distanceMeters - ONBOARDING_DISTANCE) / (AUTO_DROP_RAMP_DISTANCE - ONBOARDING_DISTANCE), 0, 1);
    const smooth = t * t * (3 - 2 * t);
    return ONBOARDING_DROP_SECONDS + (AUTO_DROP_MIN_SECONDS - ONBOARDING_DROP_SECONDS) * smooth;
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
      this.firstDeckBlock = true;
      applyLandingImpulse(this.barge, impactMomentum, col);
      this.spawnLavaSplash(landed.x, this.riverSurfaceY - 8, 10);
      audio.land();
      if (!this.firstWeldPromptShown && findWeldClusters(this.blocks).length) this.showFirstWeldPrompt();
      this.renderWorld(); this.emitHud();
      if (this.bufferedDropUntil >= Date.now()) { this.bufferedDropUntil = 0; this.dropBlock(); }
    } });
  }
  private smash(): void {
    if (this.gameOver || this.dropInProgress || !this.started || this.smashClock < HAMMER_COOLDOWN * this.cooldownScale) return;
    this.smashClock = 0;
    this.weldPrompt?.destroy(); this.weldPrompt = undefined;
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
      this.showRewardPopup(callout, '#FFE7A3');
      for (const _cluster of result.clusters) {
        this.totalWelds += 1;
        if (this.totalWelds > 0 && this.totalWelds % 5 === 0) this.activateOverdrive();
      }
      const scoreGain = FORGED_INGOT_VALUE * result.clusters.length * this.combo * (this.elapsed < this.overdriveUntil ? 2 : 1);
      this.score += scoreGain;
      this.surgeUntil = this.elapsed + SURGE_SECONDS;
      this.triggerBoatSurge();
      // Prevent a weld surge from teleporting past an unvisited Smelter Port.
      const surgeTarget = this.distanceMeters + SURGE_DISTANCE;
      this.distanceMeters = !this.portHarvested && !this.deliveryPort?.visible && this.distanceMeters < this.nextPortAt - 2
        ? Math.min(surgeTarget, this.nextPortAt - 2)
        : surgeTarget;
      this.blocks.forEach((block) => { block.row = Math.max(0, Math.floor(block.row * 0.78)); });
      this.settleAndRecount();
      this.showRewardPopup(`+${scoreGain} · COMBO x${this.combo}`, '#FFF3B0');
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
    this.showRewardPopup('BOILER OVERDRIVE · 2X POWER', '#7DF9FF');
  }

  private async revive(): Promise<void> {
    if (!this.rescuePrompt || this.revived || this.adBusy) return;
    this.adBusy = true;
    const granted = await requestRewardedAd('revive'); this.adBusy = false; if (!granted || !this.rescuePrompt) return;
    this.revived = true; this.gameOver = false; this.rescuePrompt = false; this.invulnerableUntil = this.elapsed + 2.5; this.barge.angle = 0; this.barge.angularVelocity = 0;
    this.sinking = false; this.barge.y = this.riverSurfaceY - 24; this.barge.vy = 0;
    this.tweens.killTweensOf(this.bargeVisual); this.bargeVisual.setY(this.barge.y).setAlpha(1);
    this.blocks = this.blocks.filter((block) => block.row < Math.max(0, GRID_ROWS - 2));
    this.hasValidWeld = findWeldClusters(this.blocks).some((cluster) => cluster.length >= 2);
    this.scene.get('UiScene').events.emit('revived'); gameplayStart(); this.emitHud();
  }
  private skipRescue(): void {
    if (!this.rescuePrompt) return;
    this.rescuePrompt = false;
    this.finishRun(this.currentFailure);
  }
  private beginRescuePrompt(reason: FailureReason): void {
    if (this.rescuePromptShown || this.revived || this.gameOver) { this.finishRun(reason); return; }
    this.currentFailure = reason;
    this.rescuePromptShown = true;
    this.rescuePrompt = true;
    this.scene.get('UiScene')?.events.emit('rescuePrompt');
    this.time.delayedCall(3000, () => {
      if (this.rescuePrompt) { this.rescuePrompt = false; this.finishRun(this.currentFailure); }
    });
  }
  private async doubleScore(): Promise<void> {
    if (!this.gameOver || this.doubledScore || this.adBusy) return;
    this.adBusy = true;
    const granted = await requestRewardedAd('doubleScore'); this.adBusy = false;
    if (granted) {
      this.doubledScore = true;
      this.score *= 2; this.distanceMeters *= 2; this.best = Math.max(this.best, this.score);
      try { globalThis.localStorage?.setItem(STORAGE_BEST_KEY, String(this.best)); } catch { /* keep score for this run */ }
      this.scene.get('UiScene')?.events.emit('gameover', this.score, this.best, this.revived, this.doubledScore, this.distanceMeters, this.currentFailure, this.score >= this.bestAtRunStart);
    }
  }
  private retry(): void {
    this.gameOver = false; this.rescuePrompt = false; this.sinking = false; this.adBusy = false;
    this.barge.angle = 0; this.barge.angularVelocity = 0; this.barge.y = this.riverSurfaceY - 24; this.barge.vy = 0;
    this.blocks = []; this.debrisBodies.forEach(({ sprite }) => sprite.setVisible(false)); this.debrisBodies = [];
    this.dropInProgress = false; this.bufferedDropUntil = 0; this.distanceMeters = 0; this.score = 0; this.combo = 1;
    this.lastBridgeLeg = -1; this.portFlashIntensity = 0; this.portAheadBadge?.setVisible(false);
    this.activePopups.forEach(({ text }) => text.destroy()); this.activePopups = [];
    this.scene.get('UiScene')?.events.emit('reset');
    this.retries += 1;
    this.tweens.killAll(); this.time.removeAllEvents(); this.sparkEmitter?.stop(); this.sparkEmitter?.killAll(); this.emberEmitter?.stop(); this.emberEmitter?.killAll(); this.steamEmitter?.stop(); this.steamEmitter?.killAll();
    gameplayStop(); this.scene.stop('UiScene');
    this.scene.restart();
  }
  private finishRun(reason: FailureReason = 'stack'): void {
    if (this.gameOver) return;
    this.gameOver = true; this.sinking = true; this.currentFailure = reason;
    this.portAheadBadge?.setVisible(false);
    if (Math.abs(this.barge.angle) >= TIP_ANGLE) this.releaseDeckBlocks();
    gameplayStop(); audio.fail(); this.best = Math.max(this.best, this.score);
    try { globalThis.localStorage?.setItem(STORAGE_BEST_KEY, String(this.best)); } catch { /* best score remains available for this run */ }
    this.time.delayedCall(220, () => this.scene.get('UiScene')?.events.emit('gameover', this.score, this.best, this.revived, this.doubledScore, this.distanceMeters, this.currentFailure, this.score >= this.bestAtRunStart));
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
    this.triggerBoatSurge();
    this.sparkEmitter.explode(24, x, y); audio.overdrive();
    this.showRewardPopup('+250 MAGMA BOOST!  LOAD VENTED', '#7DF9FF');
    this.emitHud(); return true;
  }
  private triggerBoatSurge(): void {
    this.lungeElapsed = 0;
    this.tweens.killTweensOf(this.cameras.main);
    this.cameras.main.setZoom(1);
    this.tweens.add({ targets: this.cameras.main, zoom: .965, duration: 190, ease: 'Cubic.Out', yoyo: true, hold: 190 });
  }
  private updateBoatSurge(dt: number, timeMs: number): void {
    this.lungeElapsed += dt;
    const recovery = Phaser.Math.Clamp(this.lungeElapsed / BOAT_SURGE_RECOVERY_SECONDS, 0, 1);
    const smoothRecovery = recovery * recovery * (3 - 2 * recovery);
    const lungeTarget = this.lungeElapsed < BOAT_SURGE_RECOVERY_SECONDS ? BOAT_SURGE_LUNGE_PX * (1 - smoothRecovery) : 0;
    const waveSurge = Math.sin(timeMs * .0045) * BOAT_WAVE_SURGE_PX;
    stepBoatSurge(this.boatSurge, dt, lungeTarget + waveSurge);
    this.bargeX = this.baseAnchorX + this.boatSurge.offset;
  }
  private updateLavaFlow(dt: number, timeMs: number): void {
    this.lavaGlowTile.tilePositionX += this.cruiseSpeed * .85 * dt;
    this.lavaTile.tilePositionX += this.cruiseSpeed * 1.15 * dt;
    this.lavaFront.tilePositionX += this.cruiseSpeed * 1.45 * dt;
    this.lavaFront.setY(this.riverSurfaceY - 8 + Math.sin(timeMs * .0045) * 3.5);

    this.lavaSparkClock += dt;
    if (this.lavaSparkClock >= .08) {
      this.lavaSparkClock %= .08;
      const spark = this.lavaSparkPool.find((entry) => entry.age >= entry.life);
      if (spark) {
        spark.age = 0; spark.life = Phaser.Math.FloatBetween(.8, 1.8);
        spark.x = Phaser.Math.Between(0, Math.max(1, this.viewportWidth));
        spark.y = this.riverSurfaceY + Phaser.Math.Between(-7, 18);
        spark.speed = this.cruiseSpeed * Phaser.Math.FloatBetween(1.1, 1.8);
        spark.sprite.setTint(Phaser.Utils.Array.GetRandom([0xffe066, 0xffa12a, 0x00d2ff]))
          .setScale(Phaser.Math.FloatBetween(.25, .7)).setAlpha(.9).setVisible(true);
      }
    }
    for (const spark of this.lavaSparkPool) {
      if (spark.age >= spark.life) continue;
      spark.age += dt; spark.x -= spark.speed * dt;
      const fade = 1 - Phaser.Math.Clamp(spark.age / spark.life, 0, 1);
      spark.sprite.setPosition(spark.x, spark.y + Math.sin(timeMs * .008 + spark.y) * 1.5).setAlpha(fade);
      if (fade <= 0 || spark.x < -8) spark.sprite.setVisible(false);
    }
  }
  private renderSpeedLines(): void {
    const intensity = Phaser.Math.Clamp(1 - this.lungeElapsed / .82, 0, 1);
    this.speedLines.clear();
    if (intensity <= 0) return;
    const span = this.viewportWidth + 200;
    for (let index = 0; index < 18; index += 1) {
      const travel = index * 173 - this.visualTime * (360 + this.cruiseSpeed * .65);
      const x = ((travel % span) + span) % span - 100;
      const y = 150 + (index * 61) % Math.max(1, this.riverSurfaceY - 190);
      const length = 28 + (index * 29) % 74;
      this.speedLines.lineStyle(index % 4 === 0 ? 2 : 1, index % 3 === 0 ? 0xffd66b : 0x79eaff, intensity * (.18 + .38 * Math.sin(this.visualTime * 8 + index) ** 2));
      this.speedLines.lineBetween(x, y, x - length, y);
    }
  }
  private advanceThermalOrbs(delta: number): void {
    while (this.distanceMeters >= this.nextThermalAt) {
      const y = (this.barge.y ?? this.riverSurfaceY - 24) - 100;
      const spawnX = this.viewportWidth + 13 + ENVIRONMENT_OFFSCREEN_BUFFER;
      const sprite = this.add.image(spawnX, y, 'magma-orb').setDisplaySize(26, 26).setBlendMode(Phaser.BlendModes.ADD).setDepth(7);
      this.thermalOrbs.push({ sprite, x: spawnX, y }); this.nextThermalAt += 180;
    }
    const drift = this.cruiseSpeed * ENVIRONMENT_SCROLL_FACTOR * delta;
    for (let i = this.thermalOrbs.length - 1; i >= 0; i -= 1) {
      const orb = this.thermalOrbs[i]; orb.x -= drift; orb.y = (this.barge.y ?? this.riverSurfaceY - 24) - 100 + Math.sin(this.visualTime * 3 + i) * 6;
      orb.sprite.setPosition(orb.x, orb.y).setRotation(this.visualTime * 1.4).setScale(1 + .04 * Math.sin(this.visualTime * 8));
      if (Math.abs(orb.x - this.bargeX) < 62 && Math.abs(orb.y - ((this.barge.y ?? this.riverSurfaceY) - 20)) < 105) this.collectThermalOrb(orb.x, orb.y);
      else if (orb.x < -13 - ENVIRONMENT_OFFSCREEN_BUFFER) { orb.sprite.destroy(); this.thermalOrbs.splice(i, 1); }
    }
  }
  private activeBridgeRightEdge(): number {
    return this.gateVisual.visible ? this.gateX + this.gateHalfWidth() : Number.NEGATIVE_INFINITY;
  }
  private activePortRightEdge(): number {
    return this.deliveryPort?.visible ? this.harborX + this.harborHalfWidth() : Number.NEGATIVE_INFINITY;
  }
  private isBridgeActiveOnScreen(): boolean {
    return Boolean(this.gateVisual.visible && this.activeBridgeRightEdge() >= -LANDMARK_OFFSCREEN_EXIT_PX);
  }
  private isPortActiveOnScreen(): boolean {
    return Boolean(this.deliveryPort?.visible && this.activePortRightEdge() >= -LANDMARK_OFFSCREEN_EXIT_PX);
  }
  private advanceGate(delta: number): void {
    const gateMargin = this.gateHalfWidth() + ENVIRONMENT_OFFSCREEN_BUFFER;
    const currentLeg = Math.max(0, Math.round(this.nextPortAt / PORT_INTERVAL) - 1);
    const legStart = currentLeg * PORT_INTERVAL;
    const legProgressMeters = this.distanceMeters - legStart;
    const distToNextPort = this.nextPortAt - this.distanceMeters;
    const bridgeTravelToBargeMeters = (this.viewportWidth + gateMargin - this.bargeX) / ENV_PX_PER_METER;
    const minSpawnProgress = currentLeg === 0
      ? BRIDGE_LEG_MIN_METERS
      : Phaser.Math.Clamp(BRIDGE_POST_PORT_CLEARANCE_METERS - bridgeTravelToBargeMeters, BRIDGE_LEG_MIN_METERS, BRIDGE_LEG_MAX_METERS);

    if (legProgressMeters > BRIDGE_SPAWN_MAX_LEG_PROGRESS || distToNextPort < BRIDGE_PORT_EXIT_CLEARANCE_METERS) {
      // Speed surges near a port suppress any pending bridge spawn for this leg.
      this.lastBridgeLeg = Math.max(this.lastBridgeLeg, currentLeg);
    } else if (
      this.lastBridgeLeg < currentLeg &&
      !this.isPortActiveOnScreen() &&
      !this.gateVisual.visible &&
      this.gateX < -gateMargin &&
      legProgressMeters >= minSpawnProgress &&
      legProgressMeters <= BRIDGE_LEG_MAX_METERS
    ) {
      this.lastBridgeLeg = currentLeg;
      this.gateClearance = currentLeg === 0 ? 6 : 5;
      this.gateX = this.viewportWidth + gateMargin;
      this.gateVisual.setVisible(true); this.gateClearanceLabel.setVisible(true);
    }

    if (this.gateVisual.visible && this.gateX >= -gateMargin) {
      this.gateX -= this.cruiseSpeed * delta * ENVIRONMENT_SCROLL_FACTOR;
      this.drawGroundedGate();
      const remaining = Math.max(0, (this.gateX - this.bargeX) / ENV_PX_PER_METER);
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
          this.boatSurge.offset -= BRIDGE_RECOIL_PX;
          this.boatSurge.velocity -= BRIDGE_RECOIL_PX * 3;
          this.bargeX = this.baseAnchorX + this.boatSurge.offset;
          this.speedDipUntil = this.elapsed + .85;
          this.cameras.main.shake(280, .012); this.sparkEmitter.explode(38, this.bargeX, this.bargeVisual.y - 55);
          this.spawnLavaSplash(this.bargeX, this.riverSurfaceY - 8, 14);
          this.showRewardPopup(`BRIDGE STRUCK · ${cut} CRATES LOST`, '#FDA4AF');
        }
      }
      if (this.gateX < -gateMargin) {
        this.gateX = -1000; this.gateVisual.setVisible(false); this.gateClearanceLabel.setVisible(false);
      }
    }
  }
  private drawVolumetricHarvestSpotlight(): void {
    if (!this.deliveryBeam) return;
    const beam = this.deliveryBeam.clear().setPosition(0, 0);
    const baseLavaSurfaceY = this.riverSurfaceY;
    const coilY = baseLavaSurfaceY - 486;
    const floorY = baseLavaSurfaceY + 8;
    const pierX = Math.min(260, this.viewportWidth * .29);
    const pulse = .5 + .5 * Math.sin(this.visualTime * 3.6);
    const flashBoost = this.portFlashIntensity;
    const curtainHalfTop = pierX * .64;
    const curtainHalfBottom = pierX * .82;
    const steps = 6;
    for (let step = 0; step < steps; step += 1) {
      const t0 = step / steps;
      const t1 = (step + 1) / steps;
      const y0 = Phaser.Math.Linear(coilY, floorY, t0);
      const y1 = Phaser.Math.Linear(coilY, floorY, t1);
      const w0 = Phaser.Math.Linear(curtainHalfTop, curtainHalfBottom, t0);
      const w1 = Phaser.Math.Linear(curtainHalfTop, curtainHalfBottom, t1);
      const fade = (1 - t0 * .62) * (.038 + .018 * pulse + .16 * flashBoost);
      beam.fillStyle(0x00d8ff, fade).fillPoints([
        { x: this.harborX - w0, y: y0 },
        { x: this.harborX + w0, y: y0 },
        { x: this.harborX + w1, y: y1 },
        { x: this.harborX - w1, y: y1 },
      ], true);
    }
    for (const offset of [-pierX * .5, 0, pierX * .5]) {
      const x = this.harborX + offset;
      const cyanAlpha = .065 + .025 * Math.sin(this.visualTime * 4.5 + offset * .02) + .22 * flashBoost;
      const goldAlpha = .055 + .02 * Math.cos(this.visualTime * 4.5 + offset * .02) + .18 * flashBoost;
      beam.fillStyle(0x00e5ff, cyanAlpha).fillPoints([
        { x: x - 22, y: coilY },
        { x: x + 22, y: coilY },
        { x: x + 46, y: floorY },
        { x: x - 46, y: floorY },
      ], true);
      beam.fillStyle(0xffe066, goldAlpha).fillPoints([
        { x: x - 8, y: coilY },
        { x: x + 8, y: coilY },
        { x: x + 22, y: floorY },
        { x: x - 22, y: floorY },
      ], true);
    }
  }
  private advanceSmelterHarbor(delta: number): void {
    const harborMargin = this.harborHalfWidth() + ENVIRONMENT_OFFSCREEN_BUFFER;
    const approachDistance = (this.viewportWidth + harborMargin - this.bargeX) / ENV_PX_PER_METER;
    const distToPort = this.nextPortAt - this.distanceMeters;
    const portOffscreenRight = !this.deliveryPort?.visible || this.harborX - this.harborHalfWidth() > this.viewportWidth;
    const showPortAhead = this.started && !this.gameOver && !this.portHarvested && distToPort <= PORT_AHEAD_ALERT_METERS && distToPort > -20 && portOffscreenRight;
    this.portAheadBadge?.setVisible(showPortAhead);
    if (showPortAhead && this.portAheadBadge) {
      const pulse = .72 + .28 * Math.sin(this.visualTime * 7);
      this.portAheadBadge.setPosition(this.viewportWidth - 18, this.riverSurfaceY - 44).setAlpha(pulse).setScale(1 + .035 * Math.sin(this.visualTime * 7));
    }

    if (!this.deliveryPort?.visible && distToPort <= approachDistance) {
      const currentLeg = Math.max(0, Math.round(this.nextPortAt / PORT_INTERVAL) - 1);
      this.lastBridgeLeg = Math.max(this.lastBridgeLeg, currentLeg);
      if (!this.isBridgeActiveOnScreen()) {
        const exactHarborX = this.bargeX + Math.max(0, distToPort) * ENV_PX_PER_METER;
        this.activePortNumber = Math.round(this.nextPortAt / PORT_INTERVAL);
        this.harborX = Math.max(this.viewportWidth + harborMargin, exactHarborX);
        this.portHarvested = false;
        this.deliveryPort?.setVisible(true); this.deliveryBeam?.setVisible(true); this.portLabel.setVisible(true);
      }
    }
    if (!this.deliveryPort?.visible) return;
    this.harborX -= this.cruiseSpeed * delta * ENVIRONMENT_SCROLL_FACTOR;
    this.drawSmelterHarbor();
    this.portLabel.setPosition(this.harborX, this.riverSurfaceY - 515).setDepth(8);
    this.drawVolumetricHarvestSpotlight();
    if (!this.portHarvested && this.harborX <= this.bargeX) this.deliverAtSmelterPort();
    if (this.harborX < -harborMargin) {
      this.harborX = -1000; this.deliveryPort?.setVisible(false); this.deliveryBeam?.setVisible(false); this.portLabel.setVisible(false);
    }
  }
  private spawnHarvestBeam(x: number, y: number): void {
    const beam = this.add.graphics().setDepth(12).setBlendMode(Phaser.BlendModes.ADD);
    const coilY = this.riverSurfaceY - 486;
    beam.fillStyle(0x00e5ff, .42).fillRect(x - 16, coilY, 32, Math.max(20, y - coilY));
    beam.fillStyle(0xffe066, .65).fillRect(x - 7, coilY, 14, Math.max(20, y - coilY));
    beam.fillStyle(0xffffff, .92).fillRect(x - 2, coilY, 4, Math.max(20, y - coilY));
    this.tweens.add({ targets: beam, alpha: 0, duration: 380, ease: 'Cubic.Out', onComplete: () => beam.destroy() });
  }
  private showRewardPopup(label: string, color = '#FFE7A3'): void {
    const boatY = this.barge.y ?? this.riverSurfaceY - 24;
    let targetY = boatY - 290;
    if (this.gateVisual?.visible) {
      const bridgeTopY = this.bridgeUndersideY() - 54;
      targetY = Math.min(targetY, bridgeTopY - 36);
    }
    targetY = Math.max(96, targetY);
    this.activePopups = this.activePopups.filter((entry) => entry.text.active);
    for (const existing of this.activePopups) {
      if (Math.abs(existing.y - targetY) < 30) {
        const stepUp = targetY - 30;
        targetY = stepUp >= 96 ? stepUp : existing.y + 30;
      }
    }
    const popupX = Phaser.Math.Clamp(this.bargeX, 220, Math.max(220, this.viewportWidth - 220));
    const text = this.add.text(popupX, targetY, label, {
      fontFamily: 'sans-serif', fontSize: this.viewportWidth < 500 ? '15px' : '21px',
      color, fontStyle: 'bold', stroke: '#090C15', strokeThickness: 6,
    }).setShadow(0, 3, '#050811', 6, true, true).setOrigin(.5).setDepth(55);
    const entry = { text, y: targetY };
    this.activePopups.push(entry);
    this.tweens.add({
      targets: text, alpha: 0, y: targetY - 24, delay: 680, duration: 420,
      onComplete: () => {
        const idx = this.activePopups.indexOf(entry);
        if (idx >= 0) this.activePopups.splice(idx, 1);
        text.destroy();
      },
    });
  }
  private deliverAtSmelterPort(): void {
    this.portHarvested = true;
    this.portFlashIntensity = 1;
    this.nextPortAt += PORT_INTERVAL;
    this.events.emit('port', this.activePortNumber);
    this.showRewardPopup(`SMELTER PORT ${this.activePortNumber} · EXTRACTOR ACTIVE`, '#7DF9FF');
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
      this.portFlashIntensity = Math.min(1.25, this.portFlashIntensity + .35);
      audio.delivery(index);
      this.spawnHarvestBeam(position.x, position.y);
      this.sparkEmitter.explode(16, position.x, position.y);
      this.steamEmitter.explode(6, position.x, position.y);
      this.showRewardPopup(`+${payout.toLocaleString()} · INGOT ${index + 1}`, '#FFE7A3');
      this.renderWorld(); this.emitHud();
    }));
  }
  private showFirstWeldPrompt(): void {
    const cluster = findWeldClusters(this.blocks)[0];
    if (!cluster) return;
    const seam = this.worldBlockPosition(cluster[0]);
    this.firstWeldPromptShown = true;
    this.weldPrompt?.destroy();
    this.weldPrompt = this.add.text(seam.x + 76 * this.worldScale, seam.y - 32, 'PRESS SPACE / TAP SMASH TO WELD!', {
      fontFamily: 'sans-serif', fontSize: this.worldScale < .7 ? '11px' : '14px', color: '#fff2b0', fontStyle: 'bold',
      stroke: '#111722', strokeThickness: 5, backgroundColor: '#263044', padding: { x: 8, y: 6 },
    }).setOrigin(0, .5).setDepth(30);
    this.tweens.add({ targets: this.weldPrompt, alpha: .68, duration: 420, yoyo: true, repeat: -1 });
  }
  private emitHud(): void {
    this.hasValidWeld = findWeldClusters(this.blocks).some((cluster) => cluster.length >= 2);
    const portProgress = Phaser.Math.Clamp(1 - (this.nextPortAt - this.distanceMeters) / PORT_INTERVAL, 0, 1);
    this.scene.get('UiScene')?.events.emit('hud', { score: this.score, distance: this.distanceMeters, speed: this.cruiseSpeed, combo: this.combo, angle: this.barge.angle, best: this.best, started: this.started, cooldown: this.smashClock / (HAMMER_COOLDOWN * this.cooldownScale), welds: this.totalWelds, muted: audio.isMuted, nextColor: this.currentColor, hasValidWeld: this.hasValidWeld, nextPort: this.nextPortAt, portProgress, loadRatio: hullLoadRatio(this.blocks, HULL_CRITICAL_MASS) });
    this.scene.get('UiScene')?.events.emit('weldReady', this.hasValidWeld);
  }

  public update(time: number, deltaMs: number): void {
    const dt = deltaMs / 1000;
    const delta = Math.min(deltaMs / 1000, 0.05);
    this.visualTime += delta;
    this.portFlashIntensity = Math.max(0, this.portFlashIntensity - delta * 1.4);
    this.updateBoatSurge(dt, time);
    this.updateLavaFlow(dt, time);
    if (this.totalWelds > 0 && this.keyHintsAlpha > 0) {
      this.keyHintsAlpha = Math.max(0, this.keyHintsAlpha - delta * .32);
      this.keyHints.forEach((hint) => hint.setAlpha(this.keyHintsAlpha));
    }
    this.farCanyonTile.tilePositionX += this.cruiseSpeed * delta * .013 * .12;
    this.midCanyonTile.tilePositionX += this.cruiseSpeed * delta * .013 * .32;
    this.nearCanyonTile.tilePositionX += this.cruiseSpeed * delta * .013 * .54;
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
      this.advanceSmelterHarbor(delta);
      this.advanceThermalOrbs(delta);
    }
    const tipped = stepBarge(this.barge, this.blocks, delta, this.buoyancy, this.visualTime, this.riverSurfaceY - 24);
    const loadRatio = hullLoadRatio(this.blocks, HULL_CRITICAL_MASS);
    if (this.started && loadRatio >= 1) this.beginRescuePrompt('overload');
    if (this.started && loadRatio >= HULL_WARNING_RATIO) {
      this.loadVentClock += delta;
      if (this.loadVentClock >= .48) {
        this.loadVentClock = 0;
        const stern = this.worldPosition(-LAYOUT.bargeWidth * .34, -15);
        this.steamEmitter.explode(7, stern.x, stern.y - 18);
      }
    } else this.loadVentClock = 0;
    const stern = this.worldPosition(-LAYOUT.bargeWidth * .43, 26);
    this.wakeEmitter.setPosition(stern.x, stern.y);
    this.wakeEmitter.setFrequency(Phaser.Math.Clamp(54 - this.cruiseSpeed * .08, 14, 48), Phaser.Math.Clamp(1 + Math.floor(this.cruiseSpeed / 180), 1, 3));
    this.wakeEmitter.emitting = this.started && !this.gameOver;
    if (this.started && !this.gameOver) {
      this.bowDropletClock += delta;
      const dropletPeriod = Math.max(.065, .28 - this.cruiseSpeed * .00045);
      while (this.bowDropletClock >= dropletPeriod) {
        this.bowDropletClock -= dropletPeriod;
        const prow = this.worldPosition(LAYOUT.bargeWidth * .47, 26);
        const count = Phaser.Math.Clamp(Math.floor(this.cruiseSpeed / 130), 1, 4);
        this.lavaSplashEmitter.explode(count, prow.x, prow.y);
      }
    }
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
    if (this.started && tipped) {
      if (!this.revived && !this.rescuePrompt && tipped) {
        this.beginRescuePrompt('capsized');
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
    this.renderSpeedLines();
    this.waterfallTiles.forEach((waterfall, index) => waterfall.setAlpha(.88 + .08 * Math.sin(this.visualTime * 3 + index)));
    this.waterfallBlooms.forEach((bloom) => bloom.setAlpha(.62 + .24 * Math.sin(this.visualTime * 4)));
    const boatY = this.barge.y ?? this.riverSurfaceY - 24;
    this.bargeVisual.setPosition(this.bargeX, boatY).setRotation(this.barge.angle);
    const prow = this.worldPosition(LAYOUT.bargeWidth * .47, 8 + Math.sin(this.visualTime * 8) * 3);
    this.bowSplash.setPosition(prow.x, prow.y).setRotation(this.barge.angle).setScale(this.worldScale).setAlpha(.58 + Math.sin(this.visualTime * 8) * .25);
    const surgeActive = this.elapsed < this.surgeUntil;
    const lungeFlare = Phaser.Math.Clamp(1 - this.lungeElapsed / .82, 0, 1);
    this.surgeFlame.setVisible(surgeActive || lungeFlare > .01)
      .setAlpha(Math.max(surgeActive ? .75 + Math.sin(this.visualTime * 20) * .22 : 0, .48 + lungeFlare * .52))
      .setScale(1 + lungeFlare * .45);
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
    const laneTop = LAYOUT.craneY + 137;
    this.aimGraphics.lineStyle(1.5 * this.worldScale, 0x91a6bb, .22);
    for (let y = laneTop; y < by - 10; y += 13 * this.worldScale) this.aimGraphics.lineBetween(bx, y, bx, Math.min(y + 6 * this.worldScale, by - 10));
    if (!this.firstDeckBlock) {
      const pulse = .55 + .4 * Math.sin(this.visualTime * 4);
      this.aimGraphics.lineStyle(3, 0x00eaff, pulse).strokeCircle(bx, by, (28 + 4 * Math.sin(this.visualTime * 4)) * this.worldScale);
      this.aimHint.setPosition(bx, by + 38 * this.worldScale).setAlpha(.7 + .25 * Math.sin(this.visualTime * 4)).setVisible(true);
    } else this.aimHint.setVisible(false);
    this.aimGraphics.lineStyle(3, 0x00eaff, .96);
    this.aimGraphics.lineBetween(bx - bracket, by - bracket, bx - 4, by - bracket); this.aimGraphics.lineBetween(bx - bracket, by - bracket, bx - bracket, by - 4);
    this.aimGraphics.lineBetween(bx + bracket, by - bracket, bx + 4, by - bracket); this.aimGraphics.lineBetween(bx + bracket, by - bracket, bx + bracket, by - 4);
    this.aimGraphics.lineBetween(bx - bracket, by + bracket, bx - 4, by + bracket); this.aimGraphics.lineBetween(bx - bracket, by + bracket, bx - bracket, by + 4);
    this.aimGraphics.lineBetween(bx + bracket, by + bracket, bx + 4, by + bracket); this.aimGraphics.lineBetween(bx + bracket, by + bracket, bx + bracket, by + 4);
    this.aimGraphics.fillStyle(0xffe066, .9).fillCircle(bx, by, 2.5 * this.worldScale);
    const wouldMatch = dropWouldMatch(this.blocks, targetCol, COLORS.indexOf(this.currentColor as typeof COLORS[number]));
    if (wouldMatch) {
      const pulse = .65 + .3 * Math.sin(this.visualTime * 10);
      this.aimGraphics.lineStyle(5 * this.worldScale, 0xffd45c, pulse).strokeCircle(bx, by, 34 * this.worldScale);
      this.aimGraphics.lineStyle(2 * this.worldScale, 0xfff9df, .9).strokeCircle(bx, by, 39 * this.worldScale);
      this.matchText.setPosition(bx, by - 38 * this.worldScale).setAlpha(.78 + .22 * Math.sin(this.visualTime * 10)).setVisible(true);
    } else this.matchText.setVisible(false);
    this.ghostSprite.setTexture(`ghost-block-${this.currentColor}`).clearTint()
      .setDisplaySize(BLOCK_WIDTH * this.worldScale, BLOCK_HEIGHT * this.worldScale).setPosition(ghostPosition.x, ghostPosition.y)
      .setRotation(this.barge.angle).setAlpha(.38).setVisible(true);
    if (this.weldPrompt?.active) {
      const cluster = findWeldClusters(this.blocks)[0];
      if (cluster) {
        const seam = this.worldBlockPosition(cluster[0]);
        this.weldPrompt.setPosition(seam.x + 76 * this.worldScale, seam.y - 32);
      } else { this.weldPrompt.destroy(); this.weldPrompt = undefined; }
    }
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
