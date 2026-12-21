import Phaser from 'phaser';
import { AD_RAIL_HEIGHT, COMPACT_HUD_HEIGHT, COMPACT_HUD_UI_HEIGHT, HUD_HEIGHT, PORTRAIT_BARGE_WIDTH_RATIO, PORTRAIT_BOAT_SURGE_SCALE, PORTRAIT_CRANE_RAIL_DROP, PORTRAIT_MAX_TILT_DEG, PORTRAIT_RAIL_PERK_CLEARANCE, SMASH_ZONE_HEIGHT } from './config';
import { AMBIENT, AUTO_DROP_MIN_SECONDS, AUTO_DROP_RAMP_DISTANCE, AUTO_DROP_START_SECONDS, BARGE_CENTER_X, BARGE_CENTER_Y, BASE_CRUISE_SPEED, BLOCK_HEIGHT, BLOCK_ROW_STEP, BLOCK_WIDTH, CRANE_EDGE_DEADZONE_PX, CRANE_SPRING_OMEGA, INGOT_VISUAL_HEIGHT_SCALE, BOAT_PLANING_PITCH_DEG, BOAT_SURGE_LUNGE_PX, BOAT_WAVE_SURGE_PX, BOOST_CAMERA_ZOOM, BOOST_SPEED_MULTIPLIER, BRIDGE_BASE_DECK_OFFSET, BRIDGE_LONG_LEG_FRACTIONS, BRIDGE_LONG_LEG_MIN, BRIDGE_LONG_LEG_PORT_CLEARANCE, BRIDGE_PIER_BED_DEPTH, BRIDGE_PORT_EXIT_CLEARANCE_METERS, BRIDGE_RECOIL_PX, CELL_SIZE, COLORS, DROP_ACCELERATION, DROP_DURATION_MS, ENV_PX_PER_METER, ENVIRONMENT_OFFSCREEN_BUFFER, ENVIRONMENT_SCROLL_FACTOR, FORGED_INGOT_VALUE, GAME_HEIGHT, GAME_WIDTH, GRAND_SMELTER_SCORE_MULT, GRID_COLUMNS, GRID_ROWS, HAMMER_COOLDOWN, HULL_CRITICAL_MASS, HULL_WARNING_RATIO, INPUT_BUFFER_MS, KEY_REPEAT_MS, LANDMARK_OFFSCREEN_EXIT_PX, LAYOUT, MAX_BOOST_MULTIPLIER, MAX_STACK_ROWS, MUTATOR_FX, MUTATORS, ONBOARDING_DISTANCE, ONBOARDING_DROP_SECONDS, OVERDRIVE_SECONDS, PALETTE, PERKS, PERK_MAX_STACK, PHYSICS, PORT_AHEAD_ALERT_METERS, RAW_CRATE_VALUE, SHAKE_MS, STORAGE_BEST_KEY, SURGE_DISTANCE, SURGE_SECONDS, TIP_ANGLE, VFX, responsiveState } from './config';
import { GOLD_FLUX_COLOR, HULLS, PERK_AUTO_COOLANT_LOAD, PERK_AUTO_COOLANT_TILT_DEG, PERK_STRIP_SECONDS, SECTORS, STORAGE_HULLS_KEY, STORAGE_SCRAP_KEY, STORAGE_SELECTED_HULL_KEY, WELD_TIERS, ZONE_LOOP_LENGTH, ZONE_SCRAP_LOOP_BONUS, GRAND_SMELTER_SCRAP_MULT, isGrandSmelter, legDistance, portQuota, type HullId, type MutatorId, type PerkId } from './config';
import { audio, type SmashTier } from './audio';
import { applyLandingImpulse, boostRatio, cellCenterX, computePlaningPitch, dropWouldMatch, findWeldClusters, fixedBridgeUndersideY, fixedPierBottomY, hullLoadRatio, isForgedIngot, PERK_MULTIPLIERS, settleBlocks, stepBarge, stepBoatSurge, stepCruise, stepDebris, stepSpeedBoost, triggerSpeedBoost, type Block, type BargeState, type BoatSurgeState, type CruiseState, type DynamicDebris, type SpeedBoostState, weldBlocks } from './physics';
import { gameplayStart, gameplayStop, requestRewardedAd } from './portal';

interface DebrisVisual extends DynamicDebris { sprite: Phaser.GameObjects.Image; }
interface RippleVisual { sprite: Phaser.GameObjects.Image; age: number; }
interface LavaSparkVisual { sprite: Phaser.GameObjects.Image; x: number; y: number; age: number; life: number; speed: number; }
interface HullSizzleVisual { sprite: Phaser.GameObjects.Image; age: number; life: number; vx: number; vy: number; phase: number; }
interface HeatWindStreak { sprite: Phaser.GameObjects.Image; x: number; y: number; length: number; speed: number; alpha: number; warm: boolean; }
export type FailureReason = 'capsized' | 'overload' | 'stack';
const UI_FONT = 'Inter, system-ui, -apple-system, sans-serif';
const NUM_FONT = 'ui-monospace, "Cascadia Mono", SFMono-Regular, Menlo, Consolas, monospace';
const RIDGE_WISP_GAPS = [0.1, 0.27, 0.45, 0.64, 0.83] as const;
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'] as const;
const mkSuffix = (loop: number): string => loop <= 1 ? '' : ` MK-${ROMAN[Math.min(ROMAN.length - 1, loop)] ?? loop}`;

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
  private hullSizzlePool: HullSizzleVisual[] = [];
  private hullSizzleClock = 0;
  private bowDropletClock = 0;
  private lavaFront!: Phaser.GameObjects.TileSprite;
  private lavaVeil!: Phaser.GameObjects.TileSprite;
  private lavaGlowTile!: Phaser.GameObjects.TileSprite;
  private farCanyonTile!: Phaser.GameObjects.TileSprite;
  private farHazeTile!: Phaser.GameObjects.TileSprite;
  private slagCableTile!: Phaser.GameObjects.TileSprite;
  private oreBuckets: Array<{ sprite: Phaser.GameObjects.Image; x: number; phase: number; drift: number }> = [];
  private ridgeWisps: Array<{ sprite: Phaser.GameObjects.Image; age: number; life: number; x: number; y: number; drift: number; baseAlpha: number }> = [];
  private ambientEmbers: Array<{ sprite: Phaser.GameObjects.Image; x: number; y: number; speed: number; phase: number; alpha: number }> = [];
  private slagRailY = 120;
  private bridgeReflections: Phaser.GameObjects.Image[] = [];
  private waterlineReflection!: Phaser.GameObjects.Image;
  private ridgeFlash!: Phaser.GameObjects.Image;
  private portHaze!: Phaser.GameObjects.Image;
  private portMood = 0;
  private boostHazeTile!: Phaser.GameObjects.TileSprite;
  private boostHazeBaseY = 0;
  private boostHazeSwell = 0;
  private dangerVignette!: Phaser.GameObjects.Image;
  private dangerVignetteLevel = 0;
  private midCanyonTile!: Phaser.GameObjects.TileSprite;
  private nearCanyonTile!: Phaser.GameObjects.TileSprite;
  private railTile!: Phaser.GameObjects.TileSprite;
  private hearthGlow!: Phaser.GameObjects.Image;
  private lavaSplashEmitter!: Phaser.GameObjects.Particles.ParticleEmitter;
  private bowSprayEmitter!: Phaser.GameObjects.Particles.ParticleEmitter;
  private smokeEmitter!: Phaser.GameObjects.Particles.ParticleEmitter;
  private speedDipUntil = 0;
  private wakeEmitter!: Phaser.GameObjects.Particles.ParticleEmitter;
  private speedStreakPool: HeatWindStreak[] = [];
  private sinking = false;
  private smashClock = 0;
  private score = 0;
  private distanceMeters = 0;
  private cruiseSpeed = BASE_CRUISE_SPEED;
  private surgeUntil = 0;
  private speedBoost: SpeedBoostState = { timer: 0, duration: SURGE_SECONDS, envelope: 0 };
  private planingPitch = 0;
  private currentBoostMultiplier = 1;
  private invulnerableUntil = 0;
  private rescuePrompt = false;
  private rescuePromptShown = false;
  private retries = 0;
  private nextPortAt = legDistance(1);
  private legPortNumber = 1;
  private bridgesSpawnedThisLeg = 0;
  private activePortGrand = false;
  private lastBridgeLeg = -1;
  private gateX = -1000;
  private gateClearance = 6;
  private harborX = -1000;
  private activePortNumber = 0;
  private portHarvested = false;
  private portFlashIntensity = 0;
  private portAheadBadge?: Phaser.GameObjects.Container;
  private portAheadText?: Phaser.GameObjects.Text;
  private portAheadGrandBorder!: Phaser.GameObjects.Graphics;
  private portAheadLastLabel = '';
  private portAheadLastGrand?: boolean;
  private activePopups: Array<{ container: Phaser.GameObjects.Container; y: number }> = [];
  private viewportWidth = GAME_WIDTH;
  private viewportHeight = GAME_HEIGHT;
  private riverSurfaceY: number = LAYOUT.lavaY;
  private bargeX = BARGE_CENTER_X;
  private baseAnchorX = BARGE_CENTER_X;
  private boatSurge: BoatSurgeState = { offset: 0, velocity: 0 };
  private worldScale = 1;
  private lavaTile!: Phaser.GameObjects.TileSprite;
  private weldSeams: Phaser.GameObjects.Image[] = [];
  private weldSeamFlash = 0;
  private blockFallOffsets = new Map<Block, { offset: number; velocity: number }>();
  private deliveryBeam?: Phaser.GameObjects.Graphics;
  private deliveryPort?: Phaser.GameObjects.Graphics;
  private portLabel!: Phaser.GameObjects.Text;
  private gateVisual!: Phaser.GameObjects.Graphics;
  private gateClearanceLabel!: Phaser.GameObjects.Text;
  private gateSignPlate!: Phaser.GameObjects.Graphics;
  private gateSignShakeUntil = 0;
  private gateBuilt = false;
  private portBuilt = false;
  private bridgeShoulderLamps: Phaser.GameObjects.Image[] = [];
  private clearanceDash!: Phaser.GameObjects.TileSprite;
  private bridgePassShadow!: Phaser.GameObjects.Image;
  private portBayLamps: Phaser.GameObjects.Image[] = [];
  private portCodeText!: Phaser.GameObjects.Text;
  private grandBadgeText!: Phaser.GameObjects.Text;
  private grandRoofBeacons: Phaser.GameObjects.Image[] = [];
  private spotlightBuilt = false;
  private gantryPassShadow!: Phaser.GameObjects.Image;
  private hoistHook!: Phaser.GameObjects.Image;
  private bowWakeRibbon!: Phaser.GameObjects.Image;
  private thrusterFlameOuter!: Phaser.GameObjects.Image;
  private thrusterFlameInner!: Phaser.GameObjects.Image;
  private thrusterEmbers: Array<{ sprite: Phaser.GameObjects.Image; age: number; life: number; vx: number; vy: number }> = [];
  private perkSparkPool: Phaser.GameObjects.Image[] = [];
  private thrusterEmberClock = 0;
  private hullDynamicGraphics!: Phaser.GameObjects.Graphics;
  private hullDynamicClock = 0;
  private hullDynamicDirty = true;
  private weldArcClock = 0;
  private weldArcsVisible = false;
  private aimLastX = Number.NaN;
  private aimLastY = Number.NaN;
  private aimLastCraneX = Number.NaN;
  private aimLastMatch = false;
  private aimLastTutorial = false;
  private sectorBlendRenderClock = 0;
  private tintCache = new WeakMap<object, number>();
  private waterlineWarnTint = false;
  private heldBlockWasTinted = false;
  private blockPositionScratch = Array.from({ length: GRID_COLUMNS * GRID_ROWS }, () => ({ x: 0, y: 0 }));
  private renderRowHeights = new Float32Array(GRID_COLUMNS * GRID_ROWS);
  private renderColumnBelow = new Float32Array(GRID_COLUMNS * GRID_ROWS);
  private totalWelds = 0;
  private combo = 1;
  private best = 0;
  private bestAtRunStart = 0;
  private overdriveUntil = 0;
  private buoyancy: number = PHYSICS.buoyancy;
  private centerPull: number = PHYSICS.centerPull;
  private cooldownScale = 1;
  private revived = false;
  private doubledScore = false;
  private rigX = BARGE_CENTER_X + CELL_SIZE / 2;
  private rigVelocity = 0;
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
  private hammerPistons!: Phaser.GameObjects.Graphics;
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
  private fluxDropCounter = 0;
  private nextFluxAt = 10;
  private streak = 1;
  private sectorIndex = 0;
  private mkLoop = 1;
  private mutator: MutatorId = 'standard';
  private mutatorRolledLeg = 0;
  private lastPerkOfferPort = 0;
  private perkStacks: Record<PerkId, number> = { wideKeel: 0, coolantVent: 0, magPull: 0, overdriveAnvil: 0 };
  private perkPickerActive = false;
  private perkChoices: PerkId[] = [];
  private perkPickerTimer = 0;
  private hudTimer = 0;
  private lastDangerState = false;
  private cachedClusters: Block[][] = [];
  private cachedWeldCount = 0;
  private cruiseState: CruiseState = { distanceMeters: 0, speed: BASE_CRUISE_SPEED };
  private speedLinesActive = false;
  private gateClearedThisLeg = false;
  private bridgeHitsThisLeg = 0;
  private bridgeWhooshPlayed = false;
  private sectorBlendFromIndex = 0;
  private sectorBlendElapsed: number = AMBIENT.sectorBlendSeconds;
  private sectorBlendDirty = true;
  private nextSwellAt: number = AMBIENT.swellInterval;
  private swellStart = -1;
  private swellUntil = 0;
  private swellIntensity = 0;
  private swellRock = 0;
  private swellLift = 0;
  private ambientAudioClock = 0;
  private scrap = 0;
  private runScrap = 0;
  private runGeneration = 0;
  private hullId: HullId = 'standard';
  private unlockedHulls: string[] = ['standard'];
  private singleHint?: Phaser.GameObjects.Text;
  private aimPointerId: number | null = null;
  private uiClaimedPointerIds = new Set<number>();
  private requireFreshDown = false;
  private isPortraitLayout = false;
  private isCompactLayout = false;
  private safeTopInset = 0;
  private safeBottomInset = 0;
  public craneRailY: number = LAYOUT.craneY + 8;
  private controlHintDismissed = false;

  public constructor() { super('GameScene'); }

  public create(): void {
    this.runGeneration += 1;
    this.tweens.killAll();
    this.time.removeAllEvents();
    for (const event of ['smash', 'retry', 'revive', 'skipRescue', 'doubleScore', 'mute', 'music', 'requestHud', 'play', 'pause', 'resume', 'selectHull', 'pickPerk', 'requireFreshDown', 'uiPointerClaim', 'menuVisibility']) this.events.off(event);
    this.input.off('pointermove'); this.input.off('pointerdown'); this.input.off('pointerup');
    this.input.off('pointerupoutside'); this.input.off('pointercancel');
    this.aimPointerId = null;
    this.uiClaimedPointerIds.clear(); this.requireFreshDown = false;
    this.input.keyboard?.off('keydown', this.onKeyDown, this);
    this.input.keyboard?.off('keyup', this.onKeyUp, this);
    this.adBusy = false;
    if (this.hitStopTimer !== undefined) clearTimeout(this.hitStopTimer);
    this.hitStopTimer = undefined; this.time.timeScale = 1;
    this.blocks = []; this.barge = { angle: 0, angularVelocity: 0, y: 0, vy: 0 };
    this.debrisBodies = []; this.speedDipUntil = 0; this.sinking = false;
    this.started = false; this.gameOver = false;
    this.elapsed = 0; this.visualTime = 0; this.magmaBurstClock = 0; this.smashClock = 0;
    this.boatSurge = { offset: 0, velocity: 0 };
    this.speedBoost = { timer: 0, duration: SURGE_SECONDS, envelope: 0 };
    this.thrusterEmberClock = 0;
    this.planingPitch = 0;
    this.currentBoostMultiplier = 1;
    this.lavaSparkClock = 0; this.hullSizzleClock = 0; this.bowDropletClock = 0;
    this.score = 0; this.totalWelds = 0; this.runScrap = 0; this.keyHintsAlpha = .82; this.combo = 1; this.overdriveUntil = 0;
    this.distanceMeters = 0; this.cruiseSpeed = BASE_CRUISE_SPEED; this.cruiseState.distanceMeters = 0; this.cruiseState.speed = BASE_CRUISE_SPEED; this.surgeUntil = 0; this.invulnerableUntil = 0; this.rescuePrompt = false; this.rescuePromptShown = false; this.nextPortAt = legDistance(1); this.legPortNumber = 1; this.bridgesSpawnedThisLeg = 0; this.activePortGrand = false; this.lastBridgeLeg = -1; this.gateX = -1000;
    this.gateClearance = 6; this.harborX = -1000; this.activePortNumber = 0; this.portHarvested = false; this.portFlashIntensity = 0; this.activePopups = [];
    this.buoyancy = PHYSICS.buoyancy; this.centerPull = PHYSICS.centerPull; this.cooldownScale = 1;
    this.revived = false; this.doubledScore = false; this.aimX = BARGE_CENTER_X + CELL_SIZE / 2; this.aimTargetX = this.aimX; this.rigX = this.aimX; this.rigVelocity = 0;
    this.heldAimDirection = 0; this.keyRepeatClock = 0; this.bufferedDropUntil = 0;
    this.autoDropDuration = AUTO_DROP_START_SECONDS; this.autoDropRemaining = AUTO_DROP_START_SECONDS; this.loadVentClock = 0; this.currentFailure = 'stack';
    this.currentColor = COLORS[0]; this.colorBag = []; this.hasValidWeld = false; this.dropInProgress = false;
    this.openingBlockIndex = 1; this.firstDeckBlock = false; this.firstWeldPromptShown = false; this.weldPrompt?.destroy(); this.weldPrompt = undefined;
    this.weldSeamFlash = 0; this.blockFallOffsets.clear();
    this.oreBuckets = []; this.ridgeWisps = []; this.ambientEmbers = []; this.bridgeReflections = [];
    this.bridgeWhooshPlayed = false;
    this.sectorBlendFromIndex = 0; this.sectorBlendElapsed = AMBIENT.sectorBlendSeconds; this.sectorBlendDirty = true;
    this.nextSwellAt = AMBIENT.swellInterval; this.swellStart = -1; this.swellUntil = 0; this.swellIntensity = 0; this.swellRock = 0; this.swellLift = 0;
    this.portMood = 0; this.boostHazeSwell = 0; this.dangerVignetteLevel = 0;
    this.ambientAudioClock = 0;
    this.fluxDropCounter = 0; this.nextFluxAt = 10; this.streak = 1; this.sectorIndex = 0; this.mkLoop = 1; this.mutator = 'standard'; this.mutatorRolledLeg = 0; this.lastPerkOfferPort = 0; this.gateClearedThisLeg = false; this.bridgeHitsThisLeg = 0;
    this.perkStacks = { wideKeel: 0, coolantVent: 0, magPull: 0, overdriveAnvil: 0 };
    this.perkPickerActive = false; this.perkChoices = []; this.perkPickerTimer = 0; this.hudTimer = 0; this.lastDangerState = false;
    this.cachedClusters = []; this.cachedWeldCount = 0; this.speedLinesActive = false;
    this.loadHullProgress();
    this.applyPerkStats();
    this.controlHintDismissed = false;
    if (this.singleHint) this.tweens.killTweensOf(this.singleHint);
    this.singleHint?.setVisible(true).setAlpha(.8);
    this.cameras.main.setBackgroundColor(PALETTE.BG_OBSIDIAN);
    this.cameras.main.setZoom(1); this.cameras.main.resetFX();
    try { this.best = Number(globalThis.localStorage?.getItem(STORAGE_BEST_KEY) ?? 0) || 0; } catch { this.best = 0; }
    this.bestAtRunStart = this.best;
    this.createCraftTextures();
    this.bakeRiverTextures();
    this.bakeCanyonTextures();
    this.bakeAmbientTextures();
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
    this.atmosphere = this.add.image(-128, 0, 'volcanic-atmosphere').setOrigin(0).setDisplaySize(GAME_WIDTH + 256, LAYOUT.lavaY + 18).setDepth(-1);
    this.farHazeTile = this.add.tileSprite(-128, 0, GAME_WIDTH + 256, GAME_HEIGHT, 'cavern-recess-far').setOrigin(0).setDepth(-0.65).setAlpha((AMBIENT.hazeAlphaMin + AMBIENT.hazeAlphaMax) / 2);
    this.portHaze = this.add.image(-128, 0, 'port-haze').setOrigin(0).setDepth(-0.5).setAlpha(0).setDisplaySize(GAME_WIDTH + 256, GAME_HEIGHT);
    this.farCanyonTile = this.add.tileSprite(-128, 0, GAME_WIDTH + 256, GAME_HEIGHT, 'canyon-far').setOrigin(0).setDepth(0);
    this.midCanyonTile = this.add.tileSprite(-128, 0, GAME_WIDTH + 256, GAME_HEIGHT, 'canyon-mid').setOrigin(0).setDepth(1);
    this.nearCanyonTile = this.add.tileSprite(-128, 0, GAME_WIDTH + 256, GAME_HEIGHT, 'canyon-near').setOrigin(0).setDepth(1.8);
    this.slagCableTile = this.add.tileSprite(-128, this.slagRailY, GAME_WIDTH + 256, 24, 'slag-cable-rail').setOrigin(0).setDepth(1.45).setAlpha(AMBIENT.cableAlpha);
    this.oreBuckets = Array.from({ length: 5 }, (_, index) => ({
      sprite: this.add.image((index + 0.5) * (GAME_WIDTH / 5), this.slagRailY + 6, 'slag-bucket').setOrigin(0.5, 0).setDepth(1.5).setAlpha(AMBIENT.bucketAlpha),
      x: (index + 0.5) * (GAME_WIDTH / 5),
      phase: index * 1.7,
      drift: 0.78 + (index % 4) * 0.12,
    }));
    this.boostHazeTile = this.add.tileSprite(-128, LAYOUT.lavaY - 300, GAME_WIDTH + 256, 140, 'horizon-heat-haze').setOrigin(0).setDepth(0.75).setAlpha(0);
    this.ridgeFlash = this.add.image(GAME_WIDTH / 2, LAYOUT.lavaY - 220, 'ridge-rim-flash').setDepth(0.9).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0);
    this.dangerVignette = this.add.image(-128, 0, 'danger-vignette').setOrigin(0).setDepth(19).setAlpha(0).setDisplaySize(GAME_WIDTH + 256, GAME_HEIGHT);
    for (let i = 0; i < 8; i += 1) {
      this.ridgeWisps.push({
        sprite: this.add.image(-100, -100, 'ridge-wisp').setDepth(0.12).setVisible(false).setAlpha(0),
        age: (i / 8) * 5.5, life: 4.5 + (i % 4) * 0.7, x: ((i + 0.5) / 8) * GAME_WIDTH, y: LAYOUT.lavaY - 230, drift: 0, baseAlpha: 0.4,
      });
    }
    for (let i = 0; i < AMBIENT.ashCount; i += 1) {
      const x = ((i + 0.5) / AMBIENT.ashCount) * GAME_WIDTH;
      const y = 140 + ((i * 53) % Math.max(80, LAYOUT.lavaY - 220));
      this.ambientEmbers.push({
        sprite: this.add.image(x, y, 'foundry-spark').setDepth(0.55).setScale(0.15 + (i % 4) * 0.045).setTint(i % 3 === 0 ? 0xD8B48E : 0x9AA4B2),
        x, y, speed: 0.5 + (i % 5) * 0.12, phase: i * 1.3, alpha: 0.11 + (i % 4) * 0.03,
      });
    }
    this.bridgeReflections = Array.from({ length: 4 }, () => this.add.image(-1000, 0, 'lava-streak').setDepth(2.15).setBlendMode(Phaser.BlendModes.ADD).setVisible(false));
    this.lavaGlowTile = this.add.tileSprite(-128, LAYOUT.lavaY, GAME_WIDTH + 256, GAME_HEIGHT - LAYOUT.lavaY, 'lava-glow').setOrigin(0).setDepth(1.9).setBlendMode(Phaser.BlendModes.ADD);
    this.lavaTile = this.add.tileSprite(-128, LAYOUT.lavaY, GAME_WIDTH + 256, GAME_HEIGHT - LAYOUT.lavaY, 'lava-river').setOrigin(0).setDepth(2);
    this.waterlineReflection = this.add.image(BARGE_CENTER_X, LAYOUT.lavaY + 10, 'waterline-reflection').setDepth(2.2).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.2);
    this.lavaFront = this.add.tileSprite(-128, LAYOUT.lavaY - 12, GAME_WIDTH + 256, 48, 'lava-surface').setOrigin(0).setDepth(2.8);
    this.lavaVeil = this.add.tileSprite(-128, LAYOUT.lavaY - 4, GAME_WIDTH + 256, GAME_HEIGHT, 'lava-veil').setOrigin(0).setDepth(6.5);
    this.bargeVisual = this.add.container(BARGE_CENTER_X, LAYOUT.bargeY);
    this.bargeHull = this.add.image(0, 0, 'barge-hull').setDisplaySize(LAYOUT.bargeWidth, LAYOUT.bargeHeight);
    this.loadBeacon = this.add.image(0, 0, 'warning-beacon').setDisplaySize(28, 28).setBlendMode(Phaser.BlendModes.ADD).setDepth(5).setVisible(false);
    this.bakeCanvasTexture('bow-wake-ribbon', 176, 56, (ctx) => {
      // Textured molten wake ribbon hugging the angled iron plough waterline
      const baseGlow = ctx.createLinearGradient(0, 28, 172, 28);
      baseGlow.addColorStop(0, 'rgba(255,90,0,0)');
      baseGlow.addColorStop(0.45, 'rgba(255,107,20,0.45)');
      baseGlow.addColorStop(0.85, 'rgba(255,196,64,0.85)');
      baseGlow.addColorStop(1, 'rgba(255,244,180,0.9)');
      ctx.fillStyle = baseGlow;
      ctx.beginPath();
      ctx.moveTo(12, 46);
      ctx.bezierCurveTo(64, 42, 118, 28, 166, 12);
      ctx.lineTo(172, 22);
      ctx.bezierCurveTo(128, 40, 68, 52, 12, 52);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 228, 130, 0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(46, 44);
      ctx.bezierCurveTo(96, 36, 134, 24, 168, 14);
      ctx.stroke();
      // Crust speckles and molten droplets along wake ribbon
      for (let i = 0; i < 12; i += 1) {
        const px = 28 + i * 11;
        const py = 44 - (i * i) * 0.19;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255,220,102,0.72)' : 'rgba(63,16,5,0.65)';
        ctx.fillRect(px, py, 5 - (i % 3), 2);
      }
    });
    this.bakeCanvasTexture('smoke-puff', 32, 32, (ctx) => {
      const g = ctx.createRadialGradient(16, 16, 2, 16, 16, 15);
      g.addColorStop(0, 'rgba(30,41,59,0.72)');
      g.addColorStop(0.55, 'rgba(15,23,42,0.42)');
      g.addColorStop(1, 'rgba(15,23,42,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 32, 32);
    });
    this.bakeCanvasTexture('thruster-flame', 160, 64, (ctx) => {
      const canvasW = ctx.canvas.width, canvasH = ctx.canvas.height;
      const image = ctx.createImageData(canvasW, canvasH);
      const mouthU = 0.9;
      const maxHalf = 0.86;
      for (let py = 0; py < canvasH; py += 1) {
        const v = ((py + 0.5) / canvasH) * 2 - 1;
        for (let px = 0; px < canvasW; px += 1) {
          if (px === 0 || py === 0 || px === canvasW - 1 || py === canvasH - 1) continue;
          const u = (px + 0.5) / canvasW;
          let halfHeight = 0;
          if (u < mouthU) {
            halfHeight = maxHalf * Math.pow(Math.sin((u / mouthU) * Math.PI / 2), 0.7);
          } else {
            const capT = (u - mouthU) / (1 - mouthU);
            halfHeight = maxHalf * Math.sqrt(Math.max(0, 1 - capT * capT));
          }
          if (halfHeight <= 0.001) continue;
          const d = Math.abs(v) / halfHeight;
          if (d >= 1) continue;
          const edge = 1 - d;
          const verticalAlpha = edge * edge * (3 - 2 * edge);
          const tipAlpha = Math.pow(Math.min(1, u * 5), 1.2);
          const mouthAlpha = u > mouthU ? Math.pow(Math.max(0, 1 - (u - mouthU) / (1 - mouthU)), 1.4) : 1;
          const alpha = verticalAlpha * tipAlpha * mouthAlpha;
          if (alpha <= 0.01) continue;
          const hot = Phaser.Math.Clamp((u - 0.08) / 0.72, 0, 1);
          const index = (py * canvasW + px) * 4;
          image.data[index] = 255;
          image.data[index + 1] = Math.round(183 + 64 * hot);
          image.data[index + 2] = Math.round(3 + 201 * hot);
          image.data[index + 3] = Math.round(255 * alpha);
        }
      }
      ctx.putImageData(image, 0, 0);
    });
    this.bakeCanvasTexture('thruster-ember', 24, 6, (ctx) => {
      const g = ctx.createLinearGradient(0, 0, 24, 0);
      g.addColorStop(0, 'rgba(255,183,3,0)');
      g.addColorStop(0.3, 'rgba(255,183,3,0.7)');
      g.addColorStop(0.65, 'rgba(255,247,204,1)');
      g.addColorStop(1, 'rgba(255,247,204,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 24, 6);
      ctx.globalCompositeOperation = 'destination-in';
      const v = ctx.createLinearGradient(0, 0, 0, 6);
      v.addColorStop(0, 'rgba(0,0,0,0)');
      v.addColorStop(0.5, 'rgba(0,0,0,1)');
      v.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = v;
      ctx.fillRect(0, 0, 24, 6);
      ctx.globalCompositeOperation = 'source-over';
    });
    const flameDepth = 2.6;
    this.thrusterFlameOuter = this.add.image(-1000, -1000, 'thruster-flame').setOrigin(0.9, 0.5).setDepth(flameDepth).setBlendMode(Phaser.BlendModes.ADD).setTint(0xFF6B00).setVisible(false);
    this.thrusterFlameInner = this.add.image(-1000, -1000, 'thruster-flame').setOrigin(0.9, 0.5).setDepth(flameDepth + 0.02).setBlendMode(Phaser.BlendModes.ADD).setVisible(false);
    this.thrusterEmbers = Array.from({ length: 10 }, () => ({
      sprite: this.add.image(-1000, -1000, 'thruster-ember').setOrigin(0.5, 0.5).setDepth(flameDepth - 0.05).setBlendMode(Phaser.BlendModes.ADD).setVisible(false),
      age: 1, life: 0.24, vx: 0, vy: 0,
    }));
    this.bowWakeRibbon = this.add.image(LAYOUT.bargeWidth * 0.36, 24, 'bow-wake-ribbon').setOrigin(0.5, 0.5).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.8);
    this.hullDynamicGraphics = this.add.graphics();
    this.bowWakeRibbon.setVisible(false).setAlpha(0);
    this.bargeVisual.add([this.bargeHull, this.hullDynamicGraphics]);
    this.crane = this.add.container(this.rigX, this.craneRailY);
    this.drawCrane();
    this.aimGraphics = this.add.graphics().setDepth(8);
    this.matchText = this.add.text(0, 0, 'MATCH!', { fontFamily: UI_FONT, fontSize: '14px', color: '#FFFBEB', fontStyle: 'bold', backgroundColor: '#92400E', padding: { x: 8, y: 4 } }).setOrigin(.5).setDepth(10).setVisible(false);
    this.plasmaGraphics = this.add.graphics().setDepth(8).setBlendMode(Phaser.BlendModes.ADD);
    this.hammer = this.add.container(this.rigX, this.craneRailY + 50).setDepth(8);
    this.hammer.add(this.add.image(0, 0, 'hammer-press').setDisplaySize(500, 74));
    this.hammerPistons = this.add.graphics().setDepth(7.9);
    this.gateVisual = this.add.graphics().setPosition(-1000, 0).setDepth(5).setVisible(false);
    this.gateSignPlate = this.add.graphics().setDepth(5.2).setVisible(false);
    this.gateClearanceLabel = this.add.text(-1000, 0, '', { fontFamily: NUM_FONT, fontSize: '13px', color: '#D7DEE8', fontStyle: 'bold' }).setOrigin(.5).setDepth(5.3).setVisible(false);
    this.bridgeShoulderLamps = [-1, 1].map(() => this.add.image(-1000, -1000, 'landmark-lamp').setDisplaySize(12, 12).setDepth(5.4).setVisible(false));
    this.clearanceDash = this.add.tileSprite(-1000, -1000, 900, 8, 'clearance-dash').setOrigin(.5).setDepth(5.25).setVisible(false);
    this.bridgePassShadow = this.add.image(-1000, -1000, 'landmark-pass-shadow').setDepth(6.3).setAlpha(.34).setVisible(false);
    const initialResponsive = responsiveState(this.scale.width || GAME_WIDTH, this.scale.height || GAME_HEIGHT);
    const touchHints = initialResponsive.isTouchDevice || initialResponsive.isCompactHud;
    this.keyHints = [];
    this.singleHint = this.add.text(GAME_WIDTH / 2, 208, touchHints ? 'DRAG TO AIM  ·  RELEASE TO DROP' : 'A / D AIM  ·  CLICK / S DROP  ·  SPACE SMASH', {
      fontFamily: UI_FONT, fontSize: '12px', color: '#CBD5E1', fontStyle: 'bold', backgroundColor: '#0B1220', padding: { x: 10, y: 4 },
    }).setOrigin(.5).setDepth(5).setAlpha(.8);
    this.blockSprites = Array.from({ length: GRID_COLUMNS * GRID_ROWS }, () => this.add.image(0, 0, `block-${COLORS[0]}`).setDisplaySize(BLOCK_WIDTH, BLOCK_HEIGHT).setDepth(6).setVisible(false));
    this.ghostSprite = this.add.image(0, 0, `block-${COLORS[0]}`).setDisplaySize(BLOCK_WIDTH, BLOCK_HEIGHT).setDepth(5).setAlpha(0.34).setVisible(false);
    this.weldSeams = Array.from({ length: 48 }, () => this.add.image(-1000, -1000, 'weld-seam').setBlendMode(Phaser.BlendModes.ADD).setDepth(8).setVisible(false));
    this.deliveryPort = this.add.graphics().setPosition(-1000, 0).setDepth(5).setVisible(false);
    this.deliveryBeam = this.add.graphics().setDepth(7).setBlendMode(Phaser.BlendModes.ADD).setVisible(false);
    this.portBayLamps = Array.from({ length: 5 }, () => this.add.image(-1000, -1000, 'landmark-lamp').setDisplaySize(12, 12).setDepth(5.5).setVisible(false));
    this.grandRoofBeacons = Array.from({ length: 2 }, () => this.add.image(-1000, -1000, 'landmark-lamp').setDisplaySize(9, 9).setDepth(5.8).setTint(0xD6B66A).setVisible(false));
    this.gantryPassShadow = this.add.image(-1000, -1000, 'landmark-pass-shadow').setDepth(6.3).setAlpha(.22).setVisible(false);
    this.hoistHook = this.add.image(-1000, -1000, 'landmark-hook').setDepth(7.2).setVisible(false);
    this.portCodeText = this.add.text(-1000, -1000, '', { fontFamily: NUM_FONT, fontSize: '11px', color: '#D7DEE8', fontStyle: 'bold' }).setOrigin(.5).setDepth(5.6).setVisible(false);
    this.grandBadgeText = this.add.text(-1000, -1000, 'GRAND', { fontFamily: NUM_FONT, fontSize: '10px', color: '#E7C574', fontStyle: 'bold' }).setOrigin(.5).setDepth(5.7).setVisible(false);
    this.portLabel = this.add.text(-1000, 0, 'SMELTER PORT · HARBOR', {
      fontFamily: UI_FONT, fontSize: '15px', color: '#FFF4C2', fontStyle: 'bold',
      backgroundColor: '#081C2E', padding: { x: 12, y: 5 },
    }).setOrigin(.5).setDepth(7).setVisible(false);
    this.portAheadBadge = this.add.container(GAME_WIDTH - 18, LAYOUT.lavaY - 44).setDepth(25).setVisible(false);
    const badgeBg = this.add.graphics();
    badgeBg.fillStyle(0x071829, .92).fillRoundedRect(-146, -16, 146, 32, 8);
    badgeBg.lineStyle(2, 0x00e5ff, .95).strokeRoundedRect(-146, -16, 146, 32, 8);
    badgeBg.lineStyle(1, 0xffe066, .8).strokeRoundedRect(-143, -13, 140, 26, 6);
    this.portAheadText = this.add.text(-73, 0, 'PORT AHEAD ▶', {
      fontFamily: UI_FONT, fontSize: '13px', color: '#7DF9FF', fontStyle: 'bold',
    }).setOrigin(.5);
    this.portAheadGrandBorder = this.add.graphics().setVisible(false);
    this.portAheadGrandBorder.lineStyle(2, 0xB88938, .95).strokeRoundedRect(-146, -16, 146, 32, 8);
    this.portAheadBadge.add([badgeBg, this.portAheadGrandBorder, this.portAheadText]);
    if (!this.textures.exists('foundry-spark')) {
      const spark = this.make.graphics({ x: 0, y: 0 });
      spark.fillStyle(0xffffff, 1).fillCircle(4, 4, 4); spark.generateTexture('foundry-spark', 8, 8); spark.destroy();
    }
    this.sparkEmitter = this.add.particles(0, 0, 'foundry-spark', {
      maxParticles: 18,
      lifespan: { min: VFX.sparkLifeMin, max: VFX.sparkLifeMax }, speed: { min: VFX.sparkSpeedMin, max: VFX.sparkSpeedMax },
      angle: { min: 205, max: 335 }, gravityY: VFX.sparkGravityY, scale: { start: VFX.sparkScaleStart, end: VFX.sparkScaleEnd },
      alpha: { start: 1, end: 0 }, tint: [...VFX.sparkTint], blendMode: 'ADD', emitting: false,
    }).setDepth(11);
    this.perkSparkPool = Array.from({ length: 10 }, () => this.add.image(-1000, -1000, 'foundry-spark').setDepth(12.5).setBlendMode(Phaser.BlendModes.ADD).setVisible(false));
    this.emberEmitter = this.add.particles(0, 0, 'foundry-spark', {
      maxParticles: Math.min(20, VFX.maxAmbientSpecks),
      x: { min: 0, max: GAME_WIDTH }, y: { min: 130, max: GAME_HEIGHT - 100 },
      lifespan: { min: 1800, max: 3200 }, speedY: { min: -100, max: -28 }, speedX: { min: -16, max: 16 },
      scale: { start: 0.55, end: 0 }, alpha: { start: 0.8, end: 0 }, tint: [0xffe066, 0xff5500, 0xffffff],
      blendMode: 'ADD', frequency: 55, quantity: 1,
    }).setDepth(2);
    this.steamEmitter = this.add.particles(0, 0, 'foundry-spark', {
      maxParticles: 18,
      lifespan: { min: 500, max: 950 }, speed: { min: 50, max: 180 }, angle: { min: 205, max: 335 },
      gravityY: -90, scale: { start: 1.3, end: 0.1 }, alpha: { start: 0.75, end: 0 },
      tint: [0xffffff, 0xc8f9ff, 0xffe066], blendMode: 'ADD', emitting: false,
    }).setDepth(12);
    this.smokeEmitter = this.add.particles(0, 0, 'smoke-puff', {
      maxParticles: 18,
      lifespan: { min: 700, max: 1300 },
      speedX: { min: -140, max: -55 },
      speedY: { min: -75, max: -35 },
      scale: { start: 0.45, end: 1.45 },
      alpha: { start: 0.44, end: 0 },
      emitting: false,
    }).setDepth(2.9);
    this.lavaSplashEmitter = this.add.particles(0, 0, 'foundry-spark', {
      maxParticles: 18, lifespan: { min: 360, max: 920 }, speed: { min: 120, max: 420 },
      angle: { min: 215, max: 325 }, gravityY: 520, scale: { start: 1.2, end: 0 },
      alpha: { start: 1, end: 0 }, tint: [0xfff4a3, 0xffb000, 0xff4d00], blendMode: 'ADD', emitting: false,
    }).setDepth(12);
    this.bowSprayEmitter = this.add.particles(0, 0, 'foundry-spark', {
      maxParticles: 18,
      lifespan: { min: 260, max: 560 },
      speedX: { min: -210, max: -75 },
      speedY: { min: -185, max: -65 },
      gravityY: 520,
      scale: { start: 0.95, end: 0.1 },
      alpha: { start: 0.95, end: 0 },
      tint: [0xFFF7D6, 0xFFD166, 0xFF8A1E],
      blendMode: 'ADD',
      emitting: false,
    }).setDepth(4.5);
    this.wakeEmitter = this.add.particles(0, 0, 'foundry-spark', {
      maxParticles: 18, lifespan: { min: 360, max: 760 }, speedX: { min: -135, max: -45 }, speedY: { min: -22, max: 18 },
      scale: { start: .78, end: 0 }, alpha: { start: .88, end: 0 }, tint: [0x38BDF8, 0xFFE066, 0xFF6B2B],
      blendMode: 'ADD', frequency: 32, quantity: 2, emitting: false,
    }).setDepth(4);
    this.speedStreakPool = Array.from({ length: 12 }, (_, idx) => ({
      sprite: this.add.image(-1000, -1000, 'speed-line').setDepth(2.85).setVisible(false),
      x: (idx * 137) % GAME_WIDTH,
      y: 130 + ((idx * 47) % 340),
      length: 36 + ((idx * 23) % 68),
      speed: 520 + ((idx * 41) % 320),
      alpha: 0.16 + (idx % 4) * 0.06,
      warm: idx % 3 === 0,
    }));
    this.lavaSparkPool = Array.from({ length: VFX.maxSparkPool }, () => ({
      sprite: this.add.image(-1000, -1000, 'foundry-spark').setVisible(false).setDepth(2.95).setBlendMode(Phaser.BlendModes.ADD),
      x: -1000, y: -1000, age: 99, life: 1, speed: 0,
    }));
    this.hullSizzlePool = Array.from({ length: 12 }, (_, index) => ({
      sprite: this.add.image(-1000, -1000, 'hull-sizzle').setVisible(false).setDepth(6.6).setBlendMode(Phaser.BlendModes.ADD),
      age: 1, life: 0.7, vx: 0, vy: 0, phase: index * 1.4,
    }));
    this.createDebrisPools();
    this.layout(this.scale.width || GAME_WIDTH, this.scale.height || GAME_HEIGHT);
    this.scale.off('resize', this.handleResize, this);
    this.scale.on('resize', this.handleResize, this);
    window.addEventListener('stackquake-touchchange', this.handleTouchChange);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => { this.scale.off('resize', this.handleResize, this); window.removeEventListener('stackquake-touchchange', this.handleTouchChange); });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.shutdown, this);
    this.scene.launch('UiScene');
    audio.setMusicPaused(false);
    audio.setMotionState({ speedNorm: 0, boostActive: false, dangerLevel: 0, sectorIndex: 0, combo: 1 });
    this.events.on('smash', () => this.smash());
    this.events.on('retry', () => this.retry());
    this.events.on('play', () => this.beginRun());
    this.events.on('requireFreshDown', () => { this.requireFreshDown = true; this.aimPointerId = null; });
    this.events.on('pause', () => { if (this.started && !this.gameOver && !this.scene.isPaused()) { this.aimPointerId = null; this.uiClaimedPointerIds.clear(); this.heldAimDirection = 0; gameplayStop(); audio.setMusicPaused(true); this.scene.pause(); this.scene.get('UiScene')?.events.emit('paused'); } });
    this.events.on('resume', () => { this.scene.resume(); gameplayStart(); audio.setMusicPaused(false); this.scene.get('UiScene')?.events.emit('resumed'); });
    this.events.on('pickPerk', (index: number) => this.pickPerk(index));
    this.events.on('revive', () => void this.revive());
    this.events.on('skipRescue', () => this.skipRescue());
    this.events.on('doubleScore', () => void this.doubleScore());
    this.events.on('mute', () => { audio.toggleMuted(); this.emitHud(); });
    this.events.on('music', () => { audio.toggleMusicMuted(); this.emitHud(); });
    this.events.on('requestHud', () => this.emitHud());
    this.events.on('selectHull', () => {
      this.loadHullProgress();
      this.applyPerkStats();
      this.emitHud();
    });
    this.input.keyboard?.on('keydown', this.onKeyDown, this);
    this.input.keyboard?.on('keyup', this.onKeyUp, this);
    this.input.addPointer(2);
    this.events.on('uiPointerClaim', (id: number) => this.uiClaimedPointerIds.add(id));
    this.events.on('menuVisibility', (open: boolean) => {
      this.weldPrompt?.setVisible(!open && this.weldPrompt.active);
      this.plasmaGraphics?.setVisible(!open);
      if (open) {
        this.plasmaGraphics?.clear();
        this.weldArcsVisible = false;
        this.weldSeams?.forEach((seam) => seam.setVisible(false));
      }
    });
    const clearAim = () => { this.aimPointerId = null; this.uiClaimedPointerIds.clear(); this.requireFreshDown = false; };
    document.addEventListener('visibilitychange', clearAim);
    window.addEventListener('blur', clearAim);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => { document.removeEventListener('visibilitychange', clearAim); window.removeEventListener('blur', clearAim); });
    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      const dragging = this.aimPointerId === pointer.id;
      if (this.gameOver || !dragging || !pointer.isDown || this.requireFreshDown) return;
      const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
      const nextAim = this.aimFromPointerX(world.x, true);
      if (nextAim !== this.aimTargetX) {
        audio.playMove(this.columnNorm(this.aimColumnFor(nextAim)));
        this.aimTargetX = nextAim;
      }
    });
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      audio.unlock();
      if (this.gameOver || this.scene.isPaused() || this.aimPointerId !== null || this.requireFreshDown || this.uiClaimedPointerIds.has(pointer.id)) return;
      const ui = this.scene.get('UiScene') as import('./uiScene').UiScene;
      if (ui.isMenuOpen || pointer.y <= ui.topHudBottomY || pointer.y >= ui.smashZoneTopY || ui.activePerkRects.some((r) => r.contains(pointer.x, pointer.y))) return;
      const world = this.cameras.main.getWorldPoint(pointer.x, pointer.y);
      const nextAim = this.aimFromPointerX(world.x, false);
      if (nextAim !== this.aimTargetX) audio.playMove(this.columnNorm(this.aimColumnFor(nextAim)));
      this.aimTargetX = nextAim;
      if (!this.started) this.beginRun();
      this.aimPointerId = pointer.id;
    });
    const releaseAim = (pointer: Phaser.Input.Pointer) => {
      if (this.requireFreshDown) { this.requireFreshDown = false; this.uiClaimedPointerIds.delete(pointer.id); return; }
      if (this.aimPointerId !== pointer.id) return;
      this.aimPointerId = null;
      if (!this.gameOver && !this.scene.isPaused() && this.started && !this.dropInProgress) this.dropBlock();
      this.uiClaimedPointerIds.delete(pointer.id);
    };
    this.input.on('pointerup', releaseAim);
    this.input.on('pointerupoutside', releaseAim);
    this.input.on('pointercancel', () => { this.aimPointerId = null; this.uiClaimedPointerIds.clear(); this.requireFreshDown = false; });
    this.input.on('pointerup', (pointer: Phaser.Input.Pointer) => this.uiClaimedPointerIds.delete(pointer.id));
    this.input.on('pointerupoutside', (pointer: Phaser.Input.Pointer) => this.uiClaimedPointerIds.delete(pointer.id));
    this.input.mouse?.disableContextMenu();
    this.renderWorld();
    this.emitHud();
  }

  private shutdown(): void {
    for (const event of ['smash', 'retry', 'revive', 'skipRescue', 'doubleScore', 'mute', 'music', 'requestHud', 'play', 'pause', 'resume', 'selectHull', 'pickPerk', 'requireFreshDown', 'uiPointerClaim', 'menuVisibility']) this.events.off(event);
    this.input.removeAllListeners();
    this.input.keyboard?.off('keydown', this.onKeyDown, this);
    this.input.keyboard?.off('keyup', this.onKeyUp, this);
    this.scale.off('resize', this.handleResize, this);
    window.removeEventListener('stackquake-touchchange', this.handleTouchChange);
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
  private bridgeClearanceVisualHeight(): number {
    const deckTopY = (this.bargeVisual?.y ?? this.riverSurfaceY - 24) + (-LAYOUT.bargeHeight / 2 + 43) * this.worldScale;
    return Math.max(0, deckTopY - this.bridgeUndersideY());
  }
  private maxColumnVisualHeight(): number {
    let tallest = 0;
    for (let col = 0; col < GRID_COLUMNS; col += 1) tallest = Math.max(tallest, this.columnVisualHeight(col));
    return tallest * this.worldScale;
  }
  private drawGroundedGate(): void {
    const g = this.gateVisual.setPosition(this.gateX, 0);
    const half = Math.min(510, this.viewportWidth * .48);
    const baseLavaSurfaceY = this.riverSurfaceY;
    const beamY = this.bridgeUndersideY();
    const pierBottomY = fixedPierBottomY(baseLavaSurfaceY, BRIDGE_PIER_BED_DEPTH);
    const pierHeight = Math.max(40, pierBottomY - (beamY - 5));
    const pierX = half * .68;
    if (!this.gateBuilt) {
    g.clear();
    for (const x of [-pierX, pierX]) {
      g.fillStyle(0x1A212D, 1).fillRect(x - 22, beamY - 5, 44, pierHeight);
      g.fillStyle(0x2C3748, 1).fillRect(x - 15, beamY, 8, Math.max(20, pierHeight - 8));
      g.lineStyle(2, 0x3B4A5E, 1).strokeRect(x - 22, beamY - 5, 44, pierHeight);
      g.lineStyle(1.5, 0x2C3748, .95);
      for (let y = beamY + 8; y < baseLavaSurfaceY - 12; y += 34) {
        g.lineBetween(x - 20, y, x + 20, y + 30); g.lineBetween(x + 20, y, x - 20, y + 30);
      }
      g.lineStyle(1, 0x475569, .9);
      for (let y = beamY + 6; y < pierBottomY - 6; y += 22) { g.strokeCircle(x - 18, y, 1.6); g.strokeCircle(x + 18, y, 1.6); }
      g.fillStyle(0x1A212D, 1).fillPoints([{ x: x - 30, y: baseLavaSurfaceY + 44 }, { x: x + 30, y: baseLavaSurfaceY + 44 }, { x: x + 22, y: pierBottomY }, { x: x - 22, y: pierBottomY }], true);
      g.lineStyle(2, 0x475569, 1).lineBetween(x - 30, baseLavaSurfaceY + 44, x + 30, baseLavaSurfaceY + 44);
      g.fillStyle(0xD97706, .72).fillRect(x - 29, baseLavaSurfaceY + 1, 58, 3);
      g.fillStyle(0x2C3748, 1).fillPoints([{ x: x - 30, y: beamY - 5 }, { x: x + 30, y: beamY - 5 }, { x: x + 20, y: beamY + 12 }, { x: x - 20, y: beamY + 12 }], true);
      g.lineStyle(1, 0x64748B, .9).strokePoints([{ x: x - 30, y: beamY - 5 }, { x: x + 30, y: beamY - 5 }, { x: x + 20, y: beamY + 12 }, { x: x - 20, y: beamY + 12 }], true);
    }
    g.fillStyle(0x1A212D, 1).fillRect(-half, beamY - 54, half * 2, 31);
    g.fillStyle(0x2C3748, 1).fillRect(-half, beamY - 54, half * 2, 8);
    g.lineStyle(2, 0x3B4A5E, 1).strokeRect(-half, beamY - 54, half * 2, 31);
    g.lineStyle(1.5, 0x2C3748, .95);
    for (let x = -half; x < half; x += 46) {
      const nextX = Math.min(half, x + 46);
      const leftPlate = -half + 6, rightPlate = half - 6;
      const x0 = Phaser.Math.Clamp(x, leftPlate, rightPlate), x1 = Phaser.Math.Clamp(nextX, leftPlate, rightPlate);
      if (x1 > x0) { g.lineBetween(x0, beamY - 52, x1, beamY - 25); g.lineBetween(x1, beamY - 52, x0, beamY - 25); }
    }
    g.fillStyle(0x243043, 1).fillRect(-half, beamY - 56, 6, 35).fillRect(half - 6, beamY - 56, 6, 35);
    g.lineStyle(1.5, 0x475569, 1).strokeRect(-half, beamY - 56, 6, 35).strokeRect(half - 6, beamY - 56, 6, 35);
    g.fillStyle(0x94A3B8, .8);
    for (let x = -half + 16; x <= half - 16; x += 36) g.fillCircle(x, beamY - 48, 1.5);
    g.fillStyle(0xD97706, .9).fillRect(-half, beamY - 25, half * 2, 7);
    g.fillStyle(0x111722, .85);
    for (let x = -half + 6; x < half; x += 32) g.fillRect(x, beamY - 25, 16, 7);
    this.gateSignPlate.clear().fillStyle(0x1A212D, .98).fillRoundedRect(-55, -12, 110, 24, 2).lineStyle(1.5, 0x64748B, 1).strokeRoundedRect(-55, -12, 110, 24, 2);
    this.gateSignPlate.fillStyle(0x2C3748, 1).fillRect(-51, -8, 4, 16).fillStyle(0x94A3B8, 1);
    for (const x of [-48, 48]) this.gateSignPlate.fillCircle(x, 0, 1.8);
    this.gateBuilt = true;
    }
    const signShake = this.elapsed < this.gateSignShakeUntil ? Math.sin((this.gateSignShakeUntil - this.elapsed) * Math.PI * 2 * 40) * 2.5 : 0;
    const clearanceLabel = `MAX ${this.gateClearance}`;
    if (this.gateClearanceLabel.text !== clearanceLabel) this.gateClearanceLabel.setText(clearanceLabel);
    this.gateClearanceLabel?.setPosition(this.gateX + signShake, beamY - 39).setVisible(true);
    this.gateSignPlate.setPosition(this.gateX + signShake, beamY - 39).setVisible(true);
    const biomeTint = SECTORS[this.sectorIndex % SECTORS.length].horizonTint;
    const lampX = half * .68;
    let height = 0;
    for (const block of this.blocks) if (!isForgedIngot(block)) height = Math.max(height, block.row + 1);
    const spare = this.gateClearance - height;
    const danger = spare < 0 || this.maxColumnVisualHeight() > this.bridgeClearanceVisualHeight();
    const razor = !danger && spare <= 1;
    const pulse = .48 + .52 * Math.abs(Math.sin(this.visualTime * (danger ? 15 : 2.2)));
    this.bridgeShoulderLamps.forEach((lamp, index) => lamp.setPosition(this.gateX + (index === 0 ? -lampX : lampX), beamY + 14).setVisible(true).setTint(danger ? 0xDC2626 : razor ? 0xFBBF24 : 0xD97706).setAlpha(danger ? pulse : razor ? 1 : .55 + .3 * pulse));
    this.clearanceDash.setPosition(this.gateX, beamY + 5).setSize(half * 2, 8).setVisible(true).setTint(danger ? 0xEF4444 : razor ? 0xFBBF24 : 0xD97706).setAlpha(danger ? .92 : razor ? .9 : .62);
    const overlap = Math.abs(this.gateX - this.bargeX) <= this.gateHalfWidth() + LAYOUT.bargeWidth * this.worldScale * .5;
    this.bridgePassShadow.setVisible(overlap).setPosition(this.bargeX, (this.barge.y ?? baseLavaSurfaceY - 24) - 15).setDisplaySize(Math.min(half * 2, LAYOUT.bargeWidth * this.worldScale + 150), 70 * this.worldScale).setTint(biomeTint);
  }
  private harborHalfWidth(): number { return Math.min(260, this.viewportWidth * .29) + 40; }
  private drawSmelterHarbor(): void {
    if (!this.deliveryPort) return;
    const g = this.deliveryPort.setPosition(this.harborX, 0);
    const baseLavaSurfaceY = this.riverSurfaceY;
    const top = baseLavaSurfaceY - 550;
    const pierBottomY = fixedPierBottomY(baseLavaSurfaceY, BRIDGE_PIER_BED_DEPTH);
    const pierX = Math.min(260, this.viewportWidth * .29);
    if (this.portBuilt) {
      const quota = portQuota(this.activePortNumber || this.legPortNumber);
      let pips = 0;
      for (const block of this.blocks) if (isForgedIngot(block)) pips += (block.tier ?? 1) >= 3 ? 2 : 1;
      this.portBayLamps.forEach((lamp, index) => {
        if (lamp.visible !== (index < quota)) lamp.setVisible(index < quota);
        lamp.setPosition(this.harborX - ((quota - 1) * 17) / 2 + index * 17, top + 41);
        this.setTintCached(lamp, index < pips ? (this.activePortGrand ? 0xFBBF24 : 0x38BDF8) : 0x475569);
        this.setAlphaIfChanged(lamp, index < pips ? .95 : .58);
      });
      if (!this.portCodeText.visible) this.portCodeText.setVisible(true);
      this.portCodeText.setPosition(this.harborX, top + 34);
      if (this.grandBadgeText.visible !== this.activePortGrand) this.grandBadgeText.setVisible(this.activePortGrand);
      if (this.activePortGrand) this.grandBadgeText.setPosition(this.harborX + 148, top + 34);
      this.grandRoofBeacons.forEach((lamp, index) => {
        if (lamp.visible !== this.activePortGrand) lamp.setVisible(this.activePortGrand);
        if (!this.activePortGrand) return;
        lamp.setPosition(this.harborX + pierX * (index === 0 ? -.72 : .72) + Math.sin(this.visualTime * 1.3 + index * Math.PI) * 16, top + 5);
        this.setAlphaIfChanged(lamp, .38 + .3 * (.5 + .5 * Math.sin(this.visualTime * 3.2 + index * Math.PI)));
      });
      const inArch = Math.abs(this.harborX - this.bargeX) <= pierX + LAYOUT.bargeWidth * this.worldScale * .5;
      this.gantryPassShadow.setVisible(inArch).setPosition(this.bargeX, (this.barge.y ?? baseLavaSurfaceY - 24) - 12).setDisplaySize(Math.min(pierX * 1.5, LAYOUT.bargeWidth * this.worldScale + 120), 72 * this.worldScale).setTint(SECTORS[this.sectorIndex % SECTORS.length].horizonTint);
      if (!this.portHarvested) this.hoistHook.setVisible(false);
      return;
    }
    g.clear();
    const outerPierHeight = Math.max(80, pierBottomY - (top + 34));
    const innerPierHeight = Math.max(80, pierBottomY - (top + 42));
    const amberPulse = .6 + .4 * Math.sin(this.visualTime * (this.activePortGrand ? 4.6 : 3.4));
    const amberMain = this.activePortGrand ? 0xFFD166 : 0xD97706;
    const amberSoft = this.activePortGrand ? 0xFFF0B8 : 0xFDBA74;
    const amberBright = this.activePortGrand ? 0xFFF7D6 : 0xFBBF24;
    const strobeColor = this.activePortGrand ? 0xFFD166 : 0xF59E0B;

    // Twin lattice steel pilings grounded in the lava bed.
    for (const x of [-pierX, pierX]) {
      g.fillStyle(0x1A212D, 1).fillRect(x - 31, top + 34, 62, outerPierHeight);
      g.fillStyle(0x2C3748, 1).fillRect(x - 25, top + 42, 50, innerPierHeight);
      g.lineStyle(2, 0x3B4A5E, 1).strokeRect(x - 31, top + 34, 62, outerPierHeight);
      g.lineStyle(1.5, 0x1A212D, 1);
      for (let y = top + 56; y < baseLavaSurfaceY - 10; y += 42) {
        g.lineBetween(x - 26, y, x + 26, y + 36); g.lineBetween(x + 26, y, x - 26, y + 36);
      }
      g.fillStyle(0x94A3B8, .9);
      for (let y = top + 52; y < pierBottomY - 10; y += 24) { g.fillCircle(x - 27, y, 1.8); g.fillCircle(x + 27, y, 1.8); }
      g.fillStyle(0x2C3748, 1).fillRoundedRect(x - 40, top + 16, 80, 32, 4);
      g.lineStyle(2, 0x475569, 1).strokeRoundedRect(x - 40, top + 16, 80, 32, 4);
      g.fillStyle(0x1A212D, 1).fillRoundedRect(x - 20, baseLavaSurfaceY - 108, 40, 76, 4);
      g.lineStyle(2, 0x475569, 1).strokeRoundedRect(x - 20, baseLavaSurfaceY - 108, 40, 76, 4);
      // Warm amber cabin window
      g.fillStyle(amberMain, .78 + .14 * amberPulse).fillRoundedRect(x - 13, baseLavaSurfaceY - 98, 26, 12, 2);
      g.lineStyle(1, amberSoft, .7).strokeRoundedRect(x - 13, baseLavaSurfaceY - 98, 26, 12, 2);
      // Strobe lamp at piling head
      const strobe = .45 + .55 * Math.sin(this.visualTime * 4 + x * .03);
      g.fillStyle(0x0B0F16, 1).fillCircle(x, top + 83, 7);
      g.fillStyle(strobeColor, .35 + .55 * strobe).fillCircle(x, top + 83, 3.5);
      g.fillStyle(0x1A212D, 1).fillPoints([{ x: x - 42, y: baseLavaSurfaceY + 35 }, { x: x + 42, y: baseLavaSurfaceY + 35 }, { x: x + 28, y: pierBottomY }, { x: x - 28, y: pierBottomY }], true);
      g.lineStyle(2, 0x475569, 1).strokePoints([{ x: x - 42, y: baseLavaSurfaceY + 35 }, { x: x + 42, y: baseLavaSurfaceY + 35 }, { x: x + 28, y: pierBottomY }, { x: x - 28, y: pierBottomY }], true);
      g.fillStyle(0xD97706, .66).fillRect(x - 40, baseLavaSurfaceY + 1, 80, 3);
    }

    // Overhead riveted steel truss with amber cabin window.
    g.fillStyle(0x1A212D, 1).fillRect(-pierX - 8, top + 8, pierX * 2 + 16, 55);
    g.fillStyle(0x2C3748, 1).fillRect(-pierX + 4, top + 14, pierX * 2 - 8, 40);
    g.lineStyle(2, 0x3B4A5E, 1).strokeRect(-pierX - 8, top + 8, pierX * 2 + 16, 55);
    g.lineStyle(1.5, 0x1A212D, 1);
    const innerLeftX = -pierX - 8 + 1.5;
    const innerRightX = pierX + 8 - 1.5;
    for (let x = -pierX + 6; x < pierX - 8; x += 44) {
      const x0 = Phaser.Math.Clamp(x, innerLeftX, innerRightX);
      const x1 = Phaser.Math.Clamp(x + 44, innerLeftX, innerRightX);
      if (x1 - x0 > 0.001) {
        g.lineBetween(x0, top + 14, x1, top + 54);
        g.lineBetween(x1, top + 14, x0, top + 54);
      }
    }
    g.fillStyle(0x94A3B8, .85);
    for (let x = -pierX + 14; x <= pierX - 14; x += 30) { g.fillCircle(x, top + 11, 1.8); }
    g.fillStyle(amberMain, .85).fillRect(-pierX + 8, top + 56, pierX * 2 - 16, 5);
    // Recessed PORT plate
    g.fillStyle(0x0B0F16, .96).fillRoundedRect(-102, top + 20, 204, 28, 4);
    g.lineStyle(1.5, 0x475569, 1).strokeRoundedRect(-102, top + 20, 204, 28, 4);
    g.lineStyle(1, amberMain, .8).strokeRoundedRect(-98, top + 23, 196, 22, 3);
    g.fillStyle(0x94A3B8, .8);
    for (let x = -pierX + 18; x <= pierX - 18; x += 34) {
      if (Math.abs(x) > 108) g.fillCircle(x, top + 36, 1.8);
    }
    // Overhead magnetic harvest coils (no glow blobs)
    for (const coilX of [-pierX * .5, 0, pierX * .5]) {
      g.fillStyle(0x1A212D, 1).fillRoundedRect(coilX - 24, top + 60, 48, 12, 3);
      g.lineStyle(1, 0x475569, 1).strokeRoundedRect(coilX - 24, top + 60, 48, 12, 3);
      g.fillStyle(amberMain, .55 + .25 * amberPulse).fillRect(coilX - 17, top + 64, 34, 4);
      g.fillStyle(amberBright, .75).fillCircle(coilX, top + 66, 2.5);
    }
    // Cabin slit windows, roof louvres, and an exhaust stack ground the transfer house.
    for (const x of [-pierX * .58, pierX * .58]) {
      g.fillStyle(0x0B0F16, 1).fillRoundedRect(x - 22, top + 76, 44, 13, 2);
      g.fillStyle(amberMain, .82).fillRect(x - 17, top + 80, 34, 5);
    }
    for (const x of [-pierX + 36, pierX - 42]) {
      g.fillStyle(0x1A212D, 1).fillRect(x, top - 12, 12, 24);
      g.fillStyle(0x475569, 1).fillRect(x - 4, top - 13, 20, 4);
      for (let l = 0; l < 3; l += 1) g.lineStyle(1, 0x64748B, 1).lineBetween(x + 2, top - 7 + l * 5, x + 10, top - 7 + l * 5);
    }
    if (this.activePortGrand) {
      g.fillStyle(0xB88938, 1).fillRect(-pierX - 8, top + 8, pierX * 2 + 16, 5);
      g.fillStyle(0xD6B66A, 1).fillRoundedRect(112, top + 22, 74, 23, 2);
      g.fillStyle(0x1A212D, 1).fillRoundedRect(115, top + 24, 68, 19, 1);
    }
    this.portBuilt = true;
    const quota = portQuota(this.activePortNumber || this.legPortNumber);
    let pips = 0;
    for (const block of this.blocks) if (isForgedIngot(block)) pips += (block.tier ?? 1) >= 3 ? 2 : 1;
    this.portBayLamps.forEach((lamp, index) => { if (lamp.visible !== (index < quota)) lamp.setVisible(index < quota); lamp.setPosition(this.harborX - ((quota - 1) * 17) / 2 + index * 17, top + 41); this.setTintCached(lamp, index < pips ? (this.activePortGrand ? 0xFBBF24 : 0x38BDF8) : 0x475569); this.setAlphaIfChanged(lamp, index < pips ? .95 : .58); });
    this.portCodeText.setVisible(true).setPosition(this.harborX, top + 34);
    if (this.portCodeText.text !== `PORT ${String(this.activePortNumber).padStart(2, '0')}`) this.portCodeText.setText(`PORT ${String(this.activePortNumber).padStart(2, '0')}`);
    this.grandBadgeText.setVisible(this.activePortGrand).setPosition(this.harborX + 148, top + 34);
    this.grandRoofBeacons.forEach((lamp, index) => lamp.setVisible(this.activePortGrand).setPosition(this.harborX + pierX * (index === 0 ? -.72 : .72), top + 5).setAlpha(.56));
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
    this.bakeCanvasTexture('block-gold', BLOCK_WIDTH, BLOCK_HEIGHT, (ctx) => {
      const cx = BLOCK_WIDTH / 2, cy = BLOCK_HEIGHT / 2;
      ctx.shadowColor = GOLD_FLUX_COLOR; ctx.shadowBlur = 9;
      ctx.beginPath();
      for (let i = 0; i < 8; i += 1) { const a = Math.PI / 4 * i + Math.PI / 8, x = cx + Math.cos(a) * 25, y = cy + Math.sin(a) * 20; if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
      ctx.closePath();
      const g = ctx.createLinearGradient(0, 4, 0, BLOCK_HEIGHT - 4); g.addColorStop(0, '#FFF6C2'); g.addColorStop(.35, GOLD_FLUX_COLOR); g.addColorStop(.75, '#D97706'); g.addColorStop(1, '#78350F');
      ctx.fillStyle = g; ctx.fill(); ctx.shadowBlur = 0;
      ctx.strokeStyle = '#FEF3C7'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,.72)'; ctx.beginPath(); ctx.arc(cx - 6, cy - 5, 4, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#92400E'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(cx, cy, 7, 0, Math.PI * 2); ctx.stroke();
    });
    this.bakeCanvasTexture('ghost-block-gold', BLOCK_WIDTH, BLOCK_HEIGHT, (ctx) => {
      ctx.fillStyle = GOLD_FLUX_COLOR; ctx.globalAlpha = .7; ctx.fillRect(7, 6, BLOCK_WIDTH - 14, BLOCK_HEIGHT - 12); ctx.globalAlpha = 1;
      ctx.setLineDash([6, 4]); ctx.strokeStyle = '#FFFBEB'; ctx.lineWidth = 2; ctx.strokeRect(3, 3, BLOCK_WIDTH - 6, BLOCK_HEIGHT - 6); ctx.setLineDash([]);
    });
    this.bakeCanvasTexture('ingot-mega', BLOCK_WIDTH, BLOCK_HEIGHT, (ctx) => {
      this.roundedPath(ctx, 2, 2, BLOCK_WIDTH - 4, BLOCK_HEIGHT - 4, 7);
      const frame = ctx.createLinearGradient(0, 0, 0, BLOCK_HEIGHT); frame.addColorStop(0, '#78350F'); frame.addColorStop(.25, '#291708'); frame.addColorStop(1, '#0A0603'); ctx.fillStyle = frame; ctx.fill();
      ctx.strokeStyle = '#F59E0B'; ctx.lineWidth = 2; ctx.stroke();
      this.roundedPath(ctx, 8, 8, BLOCK_WIDTH - 16, BLOCK_HEIGHT - 16, 4);
      const core = ctx.createLinearGradient(0, 8, 0, BLOCK_HEIGHT - 8); core.addColorStop(0, '#FFF7CC'); core.addColorStop(.35, '#FBBF24'); core.addColorStop(.7, '#F59E0B'); core.addColorStop(1, '#92400E'); ctx.fillStyle = core; ctx.fill();
      ctx.fillStyle = '#FFFBEB'; ctx.beginPath(); ctx.arc(BLOCK_WIDTH / 2, BLOCK_HEIGHT / 2, 6, 0, Math.PI * 2); ctx.fill();
    });
    this.bakeCanvasTexture('ingot-gold', BLOCK_WIDTH, BLOCK_HEIGHT, (ctx) => {
      this.roundedPath(ctx, 2, 2, BLOCK_WIDTH - 4, BLOCK_HEIGHT - 4, 7); ctx.fillStyle = '#3B2408'; ctx.fill();
      ctx.strokeStyle = '#FCD34D'; ctx.lineWidth = 2; ctx.stroke();
      this.roundedPath(ctx, 8, 8, BLOCK_WIDTH - 16, BLOCK_HEIGHT - 16, 4); ctx.fillStyle = GOLD_FLUX_COLOR; ctx.fill();
      ctx.strokeStyle = '#FFFBEB'; ctx.lineWidth = 1.5; ctx.stroke();
    });
    this.bakeCanvasTexture('warning-beacon', 48, 48, (ctx) => { const g = ctx.createRadialGradient(24, 24, 2, 24, 24, 23); g.addColorStop(0, '#fff6e8'); g.addColorStop(.28, '#ff3448'); g.addColorStop(.66, 'rgba(255,35,54,.68)'); g.addColorStop(1, 'rgba(255,35,54,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, 48, 48); });
    this.bakeCanvasTexture('barge-hull', LAYOUT.bargeWidth, LAYOUT.bargeHeight, (ctx) => {
      // Main armored smelter hull silhouette
      const hull = ctx.createLinearGradient(0, 32, 0, 126);
      hull.addColorStop(0, '#5B6E84');
      hull.addColorStop(0.16, '#273548');
      hull.addColorStop(0.55, '#111927');
      hull.addColorStop(1, '#060910');
      ctx.fillStyle = hull;
      ctx.beginPath();
      ctx.moveTo(32, 42);
      ctx.lineTo(442, 42);
      ctx.lineTo(498, 28);
      ctx.lineTo(568, 66);
      ctx.lineTo(516, 108);
      ctx.lineTo(454, 124);
      ctx.lineTo(74, 124);
      ctx.lineTo(34, 105);
      ctx.lineTo(24, 72);
      ctx.closePath();
      ctx.fill();

      // Angled iron plough prow armor plates (heat-treated nose ram)
      const prowGrad = ctx.createLinearGradient(470, 30, 566, 104);
      prowGrad.addColorStop(0, '#94A3B8');
      prowGrad.addColorStop(0.35, '#475569');
      prowGrad.addColorStop(0.7, '#1E293B');
      prowGrad.addColorStop(1, '#7C2D12');
      ctx.fillStyle = prowGrad;
      ctx.beginPath();
      ctx.moveTo(476, 33);
      ctx.lineTo(498, 28);
      ctx.lineTo(568, 66);
      ctx.lineTo(516, 108);
      ctx.lineTo(486, 108);
      ctx.lineTo(518, 67);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(498, 30);
      ctx.lineTo(566, 66);
      ctx.lineTo(516, 106);
      ctx.stroke();

      // Armored mid-hull recessed side belt & gunwale bevels
      ctx.fillStyle = '#0B121E';
      ctx.beginPath();
      ctx.moveTo(138, 56);
      ctx.lineTo(436, 56);
      ctx.lineTo(466, 67);
      ctx.lineTo(448, 100);
      ctx.lineTo(124, 100);
      ctx.lineTo(110, 76);
      ctx.closePath();
      ctx.fill();

      // Riveted upper gunwale plating
      ctx.fillStyle = '#334155';
      ctx.fillRect(34, 42, 408, 11);
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(32, 43);
      ctx.lineTo(442, 43);
      ctx.lineTo(498, 29);
      ctx.stroke();
      ctx.strokeStyle = '#64748B';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(116, 55);
      ctx.lineTo(436, 55);
      ctx.lineTo(466, 67);
      ctx.stroke();

      // Armor plate panel seams
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.lineWidth = 2;
      for (const sx of [162, 236, 310, 384, 456]) {
        ctx.beginPath();
        ctx.moveTo(sx, 55);
        ctx.lineTo(sx - 8, 118);
        ctx.stroke();
      }

      // Crisp metallic rivets along gunwale and lower armor belt
      ctx.fillStyle = '#CBD5E1';
      for (let x = 44; x <= 460; x += 22) {
        ctx.beginPath(); ctx.arc(x, 48, 1.8, 0, Math.PI * 2); ctx.fill();
        if (x >= 80 && x <= 446) {
          ctx.beginPath(); ctx.arc(x, 112, 1.8, 0, Math.PI * 2); ctx.fill();
        }
      }

      // Recessed Boost Charge Strip channel along the side armor band (x: 158..418, y: 59..66)
      ctx.fillStyle = '#070B13';
      ctx.fillRect(158, 59, 260, 7);
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1;
      ctx.strokeRect(158, 59, 260, 7);

      // Three recessed side furnace porthole housings (x: 196, 268, 340, y: 83)
      for (const px of [196, 268, 340]) {
        ctx.fillStyle = '#1E293B';
        ctx.beginPath(); ctx.arc(px, 83, 11, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#64748B';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = '#090D16';
        ctx.beginPath(); ctx.arc(px, 83, 7, 0, Math.PI * 2); ctx.fill();
      }

      // Riveted stern thruster nozzle housing (left stern edge, x: 4..38, y: 54..96)
      const nozzleGrad = ctx.createLinearGradient(6, 54, 6, 96);
      nozzleGrad.addColorStop(0, '#64748B');
      nozzleGrad.addColorStop(0.5, '#1E293B');
      nozzleGrad.addColorStop(1, '#0F172A');
      ctx.fillStyle = nozzleGrad;
      ctx.beginPath();
      ctx.moveTo(36, 56);
      ctx.lineTo(14, 53);
      ctx.lineTo(6, 61);
      ctx.lineTo(6, 89);
      ctx.lineTo(14, 97);
      ctx.lineTo(36, 94);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.fillStyle = '#05080F';
      ctx.fillRect(4, 61, 6, 28);
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(15, 56); ctx.lineTo(15, 94); ctx.stroke();
      ctx.fillStyle = '#E2E8F0';
      for (const ry of [60, 75, 90]) {
        ctx.beginPath(); ctx.arc(26, ry, 1.7, 0, Math.PI * 2); ctx.fill();
      }

      // Raised stern boiler & flanged smokestack
      const boiler = ctx.createLinearGradient(48, 6, 130, 58);
      boiler.addColorStop(0, '#94A3B8');
      boiler.addColorStop(0.25, '#334155');
      boiler.addColorStop(0.65, '#1E293B');
      boiler.addColorStop(1, '#090E17');
      ctx.fillStyle = boiler;
      ctx.beginPath();
      ctx.moveTo(46, 52);
      ctx.lineTo(56, 22);
      ctx.quadraticCurveTo(66, 8, 92, 8);
      ctx.lineTo(126, 20);
      ctx.lineTo(138, 52);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#64748B';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#111827';
      ctx.fillRect(72, 2, 22, 22);
      ctx.fillStyle = '#475569';
      ctx.fillRect(68, 0, 30, 6);
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 1;
      ctx.strokeRect(68, 0, 30, 6);
      ctx.fillStyle = '#1E293B';
      ctx.beginPath(); ctx.arc(92, 36, 12, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 2;
      ctx.stroke();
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
  private periodicHeight(x: number, period: number, seed: number): number {
    const t = (x / period) * Math.PI * 2;
    return Math.sin(t + seed) * 0.5
      + Math.sin(t * 2 + seed * 1.7) * 0.28
      + Math.sin(t * 5 + seed * 2.9) * 0.14
      + Math.sin(t * 11 + seed * 4.3) * 0.08;
  }
  private bakeRiverTextures(): void {
    this.bakeCanvasTexture('lava-glow', 512, 180, (ctx) => {
      const glow = ctx.createLinearGradient(0, 0, 0, 180);
      glow.addColorStop(0, 'rgba(255,209,102,0.34)');
      glow.addColorStop(0.24, 'rgba(255,90,0,0.28)');
      glow.addColorStop(0.7, 'rgba(138,24,4,0.16)');
      glow.addColorStop(1, 'rgba(20,5,12,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, 512, 180);
    });
    this.bakeCanvasTexture('lava-river', 1024, 180, (ctx) => {
      const base = ctx.createLinearGradient(0, 0, 0, 180);
      base.addColorStop(0, '#FFD166');
      base.addColorStop(0.09, '#FF7A00');
      base.addColorStop(0.32, '#D93800');
      base.addColorStop(0.72, '#6E1D07');
      base.addColorStop(1, '#2B0903');
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, 1024, 180);

      for (let v = 0; v < 5; v += 1) {
        const baseY = 20 + v * 30;
        ctx.strokeStyle = v === 0 ? '#FFE89E' : '#FF7A00';
        ctx.lineWidth = v === 0 ? 4 : 2.5;
        ctx.globalAlpha = 0.72 - v * 0.1;
        ctx.beginPath();
        for (let x = 0; x <= 1024; x += 16) {
          const y = baseY + this.periodicHeight(x, 1024, 1.3 + v * 2.1) * 14;
          if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      // Smooth horizontal liquid streaks (no hard polygons)
      const streaks = ['#5C1004', '#B82908', '#EE560C', '#FFAA2A'];
      for (let layer = 0; layer < 4; layer += 1) {
        const baseY = 26 + layer * 40;
        ctx.strokeStyle = streaks[layer];
        ctx.globalAlpha = 0.55 - layer * 0.06;
        ctx.lineWidth = 8 - layer;
        ctx.beginPath();
        for (let x = 0; x <= 1024; x += 16) {
          const y = baseY + Math.sin((x / 1024) * Math.PI * 4 + layer * 1.7) * 9 + Math.sin((x / 1024) * Math.PI * 10 + layer) * 3;
          if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      for (let i = 0; i < 16; i += 1) {
        const y = 22 + ((i * 37) % 140);
        const x = (i * 149) % 1024;
        const grad = ctx.createLinearGradient(x, y, x + 220, y);
        grad.addColorStop(0, 'rgba(255,170,42,0)');
        grad.addColorStop(.5, 'rgba(255,170,42,0.34)');
        grad.addColorStop(1, 'rgba(255,170,42,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(x, y, 220, 3);
      }
      ctx.globalAlpha = 1;
    });
    this.bakeCanvasTexture('lava-surface', 1024, 48, (ctx) => {
      const gradient = ctx.createLinearGradient(0, 6, 0, 48);
      gradient.addColorStop(0, 'rgba(255, 209, 102, 0.88)');
      gradient.addColorStop(0.22, 'rgba(255, 90, 0, 0.78)');
      gradient.addColorStop(0.65, 'rgba(110, 29, 7, 0.42)');
      gradient.addColorStop(1, 'rgba(43, 9, 3, 0)');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.moveTo(0, 14);
      for (let x = 0; x <= 1024; x += 8) {
        const y = 13 + this.periodicHeight(x, 1024, 0.8) * 6;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(1024, 48);
      ctx.lineTo(0, 48);
      ctx.closePath();
      ctx.fill();

      for (let i = 0; i < 12; i += 1) {
        const x = (i / 12) * 1024;
        const y = 17 + this.periodicHeight(x, 1024, 0.8) * 5;
        const grad = ctx.createLinearGradient(x, y, x + 90, y);
        grad.addColorStop(0, 'rgba(255, 170, 42, 0)');
        grad.addColorStop(.5, i % 2 === 0 ? 'rgba(255, 209, 102, 0.55)' : 'rgba(92, 16, 4, 0.5)');
        grad.addColorStop(1, 'rgba(255, 170, 42, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(x, y, 90, 4);
      }
    });
    this.bakeCanvasTexture('lava-veil', 512, 768, (ctx) => {
      const canvasW = ctx.canvas.width, canvasH = ctx.canvas.height;
      const image = ctx.createImageData(canvasW, canvasH);
      const stops = [
        { d: 0, r: 255, g: 168, b: 58, a: 0 },
        { d: 10, r: 255, g: 114, b: 20, a: 0.48 },
        { d: 18, r: 255, g: 95, b: 10, a: 0.56 },
        { d: 34, r: 255, g: 95, b: 10, a: 0.69 },
        { d: 36, r: 230, g: 62, b: 5, a: 0.72 },
        { d: 120, r: 173, g: 34, b: 2, a: 0.96 },
        { d: 768, r: 173, g: 34, b: 2, a: 0.96 },
      ];
      const shifts = new Float32Array(canvasW);
      for (let px = 0; px < canvasW; px += 1) {
        const xLogical = ((px + 0.5) / canvasW) * 512;
        shifts[px] = 5.5 + this.periodicHeight(xLogical, 512, 0.8) * 2.3;
      }
      for (let py = 0; py < canvasH; py += 1) {
        const yLogical = ((py + 0.5) / canvasH) * 768;
        if (yLogical < 3 || yLogical > 765) continue;
        for (let px = 0; px < canvasW; px += 1) {
          const d = yLogical - shifts[px];
          if (d <= 0) continue;
          let seg = 0;
          while (seg < stops.length - 2 && d > stops[seg + 1].d) seg += 1;
          const s0 = stops[seg], s1 = stops[seg + 1];
          const t = Phaser.Math.Clamp((d - s0.d) / (s1.d - s0.d), 0, 1);
          let r = s0.r + (s1.r - s0.r) * t;
          let g = s0.g + (s1.g - s0.g) * t;
          let b = s0.b + (s1.b - s0.b) * t;
          let a = s0.a + (s1.a - s0.a) * t;
          const xNorm = (px + 0.5) / canvasW;
          const band = Math.exp(-Math.pow((d - 24) / 40, 2));
          const streak = 0.5 + 0.28 * Math.sin(xNorm * Math.PI * 8 + d * 0.09) + 0.22 * Math.sin(xNorm * Math.PI * 18 - d * 0.06 + 1.4);
          const highlight = band * Math.pow(Math.max(0, streak), 2) * 0.14;
          a = Phaser.Math.Clamp(a + (streak - 0.5) * 0.07 * band, 0, 0.96);
          r = Phaser.Math.Clamp(r + 28 * highlight, 0, 255);
          g = Phaser.Math.Clamp(g + 34 * highlight, 0, 255);
          b = Phaser.Math.Clamp(b + 12 * highlight, 0, 255);
          if (a <= 0.002) continue;
          const index = (py * canvasW + px) * 4;
          image.data[index] = Math.round(r);
          image.data[index + 1] = Math.round(g);
          image.data[index + 2] = Math.round(b);
          image.data[index + 3] = Math.round(a * 255);
        }
      }
      ctx.putImageData(image, 0, 0);
    });
    this.bakeCanvasTexture('hull-sizzle', 16, 16, (ctx) => {
      const g = ctx.createRadialGradient(8, 8, 0, 8, 8, 8);
      g.addColorStop(0, 'rgba(255,247,204,0.95)');
      g.addColorStop(0.35, 'rgba(255,177,52,0.75)');
      g.addColorStop(1, 'rgba(255,95,10,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 16, 16);
    });
  }
  private bakeAmbientTextures(): void {
    this.bakeCanvasTexture('cavern-recess-far', 1024, 720, (ctx) => {
      const wall = ctx.createLinearGradient(0, 190, 0, 620);
      wall.addColorStop(0, 'rgba(70,84,108,0)');
      wall.addColorStop(0.28, 'rgba(66,80,102,0.62)');
      wall.addColorStop(0.72, 'rgba(36,46,64,0.82)');
      wall.addColorStop(1, 'rgba(16,22,32,0)');
      ctx.fillStyle = wall;
      ctx.beginPath();
      ctx.moveTo(0, 620);
      for (let x = 0; x <= 1024; x += 16) {
        const n = this.periodicHeight(x, 1024, 2.35);
        const arch = (Math.floor(x / 64) % 2 === 0 ? 26 : -10);
        ctx.lineTo(x, 250 + Math.round((n * 70) / 14) * 14 + arch);
      }
      ctx.lineTo(1024, 620);
      ctx.closePath();
      ctx.fill();
      for (let index = 0; index < 7; index += 1) {
        const x = 64 + index * 142;
        const top = 318 + ((index * 37) % 68);
        ctx.fillStyle = 'rgba(10,14,22,0.38)';
        ctx.beginPath();
        ctx.moveTo(x, 520);
        ctx.lineTo(x, top + 28);
        ctx.quadraticCurveTo(x + 22, top, x + 44, top + 28);
        ctx.lineTo(x + 44, 520);
        ctx.closePath();
        ctx.fill();
      }
      const mist = ctx.createLinearGradient(0, 360, 0, 600);
      mist.addColorStop(0, 'rgba(84,86,96,0)');
      mist.addColorStop(1, 'rgba(84,86,96,0.22)');
      ctx.fillStyle = mist;
      ctx.fillRect(0, 360, 1024, 240);
      const apertures = [
        { x: 122, y: 388, w: 5, h: 20 }, { x: 198, y: 429, w: 3, h: 10 },
        { x: 318, y: 402, w: 4, h: 14 }, { x: 472, y: 366, w: 6, h: 24 },
        { x: 556, y: 434, w: 3, h: 9 }, { x: 674, y: 394, w: 5, h: 18 },
        { x: 762, y: 423, w: 3, h: 12 }, { x: 872, y: 378, w: 4, h: 16 },
        { x: 948, y: 438, w: 3, h: 8 },
      ];
      for (const slit of apertures) {
        const glow = ctx.createRadialGradient(slit.x + slit.w / 2, slit.y + slit.h / 2, 1, slit.x + slit.w / 2, slit.y + slit.h / 2, slit.w * 4.5);
        glow.addColorStop(0, 'rgba(255,176,104,0.32)');
        glow.addColorStop(1, 'rgba(255,176,104,0)');
        ctx.fillStyle = glow;
        ctx.fillRect(slit.x - slit.w * 5, slit.y - slit.h, slit.w * 10, slit.h * 3);
        ctx.fillStyle = 'rgba(255,190,120,0.92)';
        ctx.fillRect(slit.x, slit.y, slit.w, slit.h);
        ctx.fillStyle = 'rgba(255,224,176,0.7)';
        ctx.fillRect(slit.x, slit.y + 2, slit.w, Math.max(2, slit.h * 0.35));
      }
    });
    this.bakeCanvasTexture('port-haze', 512, 720, (ctx) => {
      const horizontal = ctx.createLinearGradient(0, 0, 512, 0);
      horizontal.addColorStop(0, 'rgba(125,211,252,0)');
      horizontal.addColorStop(0.5, 'rgba(125,211,252,0.05)');
      horizontal.addColorStop(0.82, 'rgba(148,222,250,0.17)');
      horizontal.addColorStop(1, 'rgba(186,236,255,0.26)');
      ctx.fillStyle = horizontal;
      ctx.fillRect(0, 0, 512, 720);
      const vertical = ctx.createLinearGradient(0, 180, 0, 720);
      vertical.addColorStop(0, 'rgba(0,0,0,0)');
      vertical.addColorStop(0.36, 'rgba(0,0,0,0.85)');
      vertical.addColorStop(0.72, 'rgba(0,0,0,1)');
      vertical.addColorStop(1, 'rgba(0,0,0,0.35)');
      ctx.globalCompositeOperation = 'destination-in';
      ctx.fillStyle = vertical;
      ctx.fillRect(0, 0, 512, 720);
      ctx.globalCompositeOperation = 'source-over';
    });
    this.bakeCanvasTexture('horizon-heat-haze', 512, 140, (ctx) => {
      const band = ctx.createLinearGradient(0, 140, 0, 0);
      band.addColorStop(0, 'rgba(255,150,70,0)');
      band.addColorStop(0.34, 'rgba(255,158,80,0.10)');
      band.addColorStop(0.62, 'rgba(255,190,116,0.22)');
      band.addColorStop(1, 'rgba(255,190,116,0)');
      ctx.fillStyle = band;
      ctx.fillRect(0, 0, 512, 140);
      for (let index = 0; index < 5; index += 1) {
        const y = 64 + index * 13;
        const streak = ctx.createLinearGradient(0, y, 512, y);
        streak.addColorStop(0, 'rgba(255,196,128,0)');
        streak.addColorStop(0.5, 'rgba(255,196,128,0.07)');
        streak.addColorStop(1, 'rgba(255,196,128,0)');
        ctx.fillStyle = streak;
        ctx.fillRect(0, y, 512, 4);
      }
    });
    this.bakeCanvasTexture('danger-vignette', 512, 512, (ctx) => {
      ctx.save();
      ctx.translate(256, 256);
      ctx.scale(1, 0.74);
      const g = ctx.createRadialGradient(0, 0, 168, 0, 0, 360);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(0.6, 'rgba(64,8,12,0.14)');
      g.addColorStop(0.86, 'rgba(74,10,14,0.44)');
      g.addColorStop(1, 'rgba(20,0,2,0.88)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, 360, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
    this.bakeCanvasTexture('slag-cable-rail', 512, 24, (ctx) => {
      ctx.strokeStyle = 'rgba(12,18,26,0.92)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, 7);
      ctx.lineTo(512, 7);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(71,85,105,0.4)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, 12);
      ctx.lineTo(512, 12);
      ctx.stroke();
      for (let x = 32; x < 512; x += 64) {
        ctx.strokeStyle = 'rgba(51,65,85,0.65)';
        ctx.beginPath(); ctx.moveTo(x, 5); ctx.lineTo(x, 18); ctx.stroke();
        ctx.fillStyle = 'rgba(12,18,26,0.85)';
        ctx.fillRect(x - 2, 16, 4, 3);
      }
    });
    this.bakeCanvasTexture('slag-bucket', 22, 18, (ctx) => {
      ctx.fillStyle = '#0D131C';
      ctx.beginPath();
      ctx.moveTo(3, 3); ctx.lineTo(19, 3); ctx.lineTo(16, 16); ctx.lineTo(6, 16);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#1B2432';
      ctx.fillRect(2, 2, 18, 3);
      ctx.strokeStyle = 'rgba(71,85,105,0.55)';
      ctx.lineWidth = 1;
      ctx.strokeRect(3.5, 3.5, 15, 12);
      ctx.strokeStyle = 'rgba(15,21,30,0.9)';
      ctx.beginPath(); ctx.moveTo(11, 2); ctx.lineTo(11, 0); ctx.stroke();
    });
    this.bakeCanvasTexture('ridge-wisp', 96, 96, (ctx) => {
      const g = ctx.createRadialGradient(48, 48, 2, 48, 48, 46);
      g.addColorStop(0, 'rgba(186,196,208,0.22)');
      g.addColorStop(0.45, 'rgba(148,160,176,0.12)');
      g.addColorStop(1, 'rgba(120,130,148,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 96, 96);
    });
    this.bakeCanvasTexture('waterline-reflection', 384, 44, (ctx) => {
      ctx.save();
      ctx.translate(192, 22);
      ctx.scale(1, 0.115);
      const g = ctx.createRadialGradient(0, 0, 10, 0, 0, 190);
      g.addColorStop(0, 'rgba(255,196,120,0.6)');
      g.addColorStop(0.35, 'rgba(255,140,60,0.32)');
      g.addColorStop(0.7, 'rgba(255,90,20,0.12)');
      g.addColorStop(1, 'rgba(255,90,20,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, 190, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
    this.bakeCanvasTexture('ridge-rim-flash', 512, 180, (ctx) => {
      const g = ctx.createLinearGradient(0, 180, 0, 0);
      g.addColorStop(0, 'rgba(255,150,60,0.85)');
      g.addColorStop(0.35, 'rgba(255,170,80,0.38)');
      g.addColorStop(1, 'rgba(255,170,80,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 512, 180);
    });
    this.bakeCanvasTexture('lava-streak', 20, 84, (ctx) => {
      const g = ctx.createLinearGradient(0, 0, 0, 84);
      g.addColorStop(0, 'rgba(255,190,90,0)');
      g.addColorStop(0.25, 'rgba(255,170,70,0.5)');
      g.addColorStop(0.7, 'rgba(255,120,40,0.22)');
      g.addColorStop(1, 'rgba(255,120,40,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(10, 42, 8, 42, 0, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  private bakeCanyonTextures(): void {
    this.bakeCanvasTexture('volcanic-atmosphere', 512, 720, (ctx) => {
      const gradient = ctx.createLinearGradient(0, 0, 0, 720);
      gradient.addColorStop(0, '#0A0E17');
      gradient.addColorStop(0.42, '#141118');
      gradient.addColorStop(0.78, '#2B1209');
      gradient.addColorStop(1, '#3D1709');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 512, 720);
    });
    this.bakeCanvasTexture('canyon-far', 1024, 720, (ctx) => {
      ctx.fillStyle = '#121622';
      ctx.beginPath();
      ctx.moveTo(0, 720);
      for (let x = 0; x <= 1024; x += 16) {
        const n = this.periodicHeight(x, 1024, 1.1);
        const stepped = Math.round((330 + n * 105) / 14) * 14;
        ctx.lineTo(x, stepped);
      }
      ctx.lineTo(1024, 720);
      ctx.closePath();
      ctx.fill();

      const horizonFog = ctx.createLinearGradient(0, 440, 0, 650);
      horizonFog.addColorStop(0, 'rgba(43, 18, 9, 0)');
      horizonFog.addColorStop(0.65, 'rgba(43, 18, 9, 0.45)');
      horizonFog.addColorStop(1, 'rgba(61, 22, 8, 0.65)');
      ctx.fillStyle = horizonFog;
      ctx.fillRect(0, 440, 1024, 280);

      const windowXs = [74, 166, 258, 352, 446, 538, 632, 726, 818, 910, 986];
      for (let index = 0; index < windowXs.length; index += 1) {
        const x = windowXs[index];
        const n = this.periodicHeight(x, 1024, 1.1);
        const ridgeY = Math.round((330 + n * 105) / 14) * 14;
        const y = ridgeY + 20 + ((index * 37) % 58);
        const width = 2 + (index % 2);
        const height = 5 + (index % 3) * 2;
        ctx.fillStyle = 'rgba(8,11,18,0.72)';
        ctx.fillRect(x - 1, y - 1, width + 2, height + 2);
        ctx.fillStyle = index % 3 === 0 ? 'rgba(214,152,92,0.78)' : index % 3 === 1 ? 'rgba(184,130,80,0.6)' : 'rgba(160,112,70,0.5)';
        ctx.fillRect(x, y, width, height);
      }
    });
    this.bakeCanvasTexture('canyon-mid', 1024, 720, (ctx) => {
      ctx.fillStyle = '#0D111A';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      for (let x = 0; x <= 1024; x += 24) {
        const drop = 76 + Math.max(0, this.periodicHeight(x, 1024, 2.7)) * 96;
        const jagged = (x % 48 === 0 ? 18 : -8);
        ctx.lineTo(x, Math.max(24, drop + jagged));
      }
      ctx.lineTo(1024, 0);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(0, 720);
      for (let x = 0; x <= 1024; x += 16) {
        const n = this.periodicHeight(x, 1024, 4.2);
        const y = 472 + Math.round((n * 76) / 10) * 10;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(1024, 720);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 107, 43, 0.22)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let x = 0; x <= 1024; x += 16) {
        const n = this.periodicHeight(x, 1024, 4.2);
        const y = 472 + Math.round((n * 76) / 10) * 10;
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    });
    this.bakeCanvasTexture('canyon-near', 1024, 720, (ctx) => {
      const mist = ctx.createLinearGradient(0, 500, 0, 680);
      mist.addColorStop(0, 'rgba(255, 90, 0, 0)');
      mist.addColorStop(1, 'rgba(255, 90, 0, 0.12)');
      ctx.fillStyle = mist;
      ctx.fillRect(0, 500, 1024, 220);

      ctx.fillStyle = 'rgba(8, 11, 17, 0.92)';
      ctx.beginPath();
      ctx.moveTo(0, 720);
      for (let x = 0; x <= 1024; x += 16) {
        const n = this.periodicHeight(x, 1024, 6.4);
        const y = 602 + Math.round((n * 42) / 8) * 8;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(1024, 720);
      ctx.closePath();
      ctx.fill();
    });
    this.bakeCanvasTexture('gantry-rail', 128, 20, (ctx) => {
      const steel = ctx.createLinearGradient(0, 0, 0, 20); steel.addColorStop(0, '#d8e4ef'); steel.addColorStop(.2, '#52657b'); steel.addColorStop(.55, '#172333'); steel.addColorStop(1, '#8998a8'); ctx.fillStyle = steel; ctx.fillRect(0, 2, 128, 16); ctx.fillStyle = '#b88a3e'; ctx.fillRect(0, 18, 128, 2); ctx.fillStyle = '#e8f1fb'; ctx.fillRect(0, 2, 128, 2); for (let x = 8; x < 128; x += 32) { ctx.fillStyle = '#243348'; ctx.fillRect(x, 5, 5, 8); }
    });
    this.bakeCanvasTexture('heat-glow', 96, 20, (ctx) => { const g = ctx.createRadialGradient(48, 10, 2, 48, 10, 48); g.addColorStop(0, 'rgba(255,245,205,.95)'); g.addColorStop(.35, 'rgba(255,110,28,.78)'); g.addColorStop(1, 'rgba(255,55,0,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, 96, 20); });
    this.bakeCanvasTexture('ghost-block', BLOCK_WIDTH, BLOCK_HEIGHT, (ctx) => { ctx.fillStyle = 'rgba(225,250,255,.12)'; this.roundedPath(ctx, 3, 3, BLOCK_WIDTH - 6, BLOCK_HEIGHT - 6, 7); ctx.fill(); ctx.setLineDash([7, 4]); ctx.strokeStyle = '#f5fbff'; ctx.lineWidth = 3; this.roundedPath(ctx, 3, 3, BLOCK_WIDTH - 6, BLOCK_HEIGHT - 6, 7); ctx.stroke(); ctx.setLineDash([]); });
    this.bakeCanvasTexture('weld-seam', 64, 10, (ctx) => { const g = ctx.createLinearGradient(0, 0, 0, 10); g.addColorStop(0, 'rgba(255,224,102,0)'); g.addColorStop(.5, '#fff7cc'); g.addColorStop(1, 'rgba(255,224,102,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 10); });
    this.bakeCanvasTexture('landmark-lamp', 16, 16, (ctx) => { ctx.fillStyle = '#0B0F16'; ctx.fillRect(0, 0, 16, 16); ctx.fillStyle = '#475569'; ctx.fillRect(1, 1, 14, 14); ctx.fillStyle = '#1A212D'; ctx.fillRect(3, 3, 10, 10); ctx.fillStyle = '#D97706'; ctx.fillRect(5, 5, 6, 6); });
    this.bakeCanvasTexture('clearance-dash', 52, 8, (ctx) => { ctx.fillStyle = '#D97706'; ctx.fillRect(0, 2, 18, 4); ctx.fillStyle = '#1A212D'; ctx.fillRect(18, 2, 8, 4); ctx.fillStyle = '#D97706'; ctx.fillRect(26, 2, 18, 4); });
    this.bakeCanvasTexture('landmark-pass-shadow', 512, 72, (ctx) => { const shade = ctx.createLinearGradient(0, 0, 0, 72); shade.addColorStop(0, 'rgba(8,11,17,0)'); shade.addColorStop(.45, 'rgba(8,11,17,.72)'); shade.addColorStop(1, 'rgba(8,11,17,0)'); ctx.fillStyle = shade; ctx.fillRect(0, 0, 512, 72); });
    this.bakeCanvasTexture('landmark-hook', 32, 48, (ctx) => { ctx.fillStyle = '#1A212D'; ctx.fillRect(13, 0, 6, 30); ctx.fillStyle = '#64748B'; ctx.fillRect(10, 27, 12, 5); ctx.strokeStyle = '#94A3B8'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(18, 30); ctx.lineTo(18, 39); ctx.quadraticCurveTo(18, 47, 9, 44); ctx.stroke(); ctx.fillStyle = '#D97706'; ctx.fillRect(12, 2, 8, 3); });
    this.bakeCanvasTexture('speed-line', 128, 2, (ctx) => { ctx.fillStyle = 'rgba(255,255,255,.88)'; ctx.fillRect(0, 0, 128, 2); });
  }
  private layout(width: number, height: number): void {
    this.viewportWidth = Math.max(320, width); this.viewportHeight = Math.max(360, height);
    const responsive = responsiveState(width, height);
    this.isPortraitLayout = responsive.isPortrait;
    this.isCompactLayout = responsive.isCompactHud;
    this.safeTopInset = responsive.safeAreaTop; this.safeBottomInset = responsive.safeAreaBottom;
    if (responsive.isTouchDevice || responsive.isCompactHud) this.singleHint?.setText('DRAG TO AIM  ·  RELEASE TO DROP');
    this.aimPointerId = null;
    const narrow = width < height * 0.78;
    this.baseAnchorX = this.isPortraitLayout ? width * .5 : narrow ? width * 0.5 : width * 0.38;
    this.bargeX = this.baseAnchorX + this.boatSurge.offset * (this.isPortraitLayout ? PORTRAIT_BOAT_SURGE_SCALE : 1);
    const portraitTilt = Phaser.Math.DegToRad(PORTRAIT_MAX_TILT_DEG);
    const portraitHullWidth = LAYOUT.bargeWidth * Math.cos(portraitTilt) + LAYOUT.bargeHeight * Math.sin(portraitTilt);
    this.worldScale = this.isPortraitLayout
      ? Math.min(1, width * PORTRAIT_BARGE_WIDTH_RATIO / portraitHullWidth)
      : narrow ? Math.min(1, width / 650) : Math.min(1, height / 720);
    this.aimX = this.baseAnchorX + cellCenterX(4) * this.worldScale; this.aimTargetX = this.aimX; this.rigX = this.aimX; this.rigVelocity = 0;
    const riverY = this.isPortraitLayout ? height * .715 : Math.min(height - 118, Math.max(height * 0.76, 300));
    this.riverSurfaceY = riverY;
    const boatY = riverY - 24;
    this.barge.y = boatY;
    this.bargeVisual?.setPosition(this.bargeX, boatY).setScale(this.worldScale);
    this.hearthGlow?.setPosition(width / 2, height * .61).setDisplaySize(width * .9, height * .86);
    this.atmosphere?.setPosition(-128, 0).setDisplaySize(width + 256, riverY + 18);
    this.lavaTile?.setPosition(-128, riverY).setSize(width + 256, Math.max(60, height - riverY));
    this.lavaGlowTile?.setPosition(-128, riverY).setSize(width + 256, Math.max(60, height - riverY));
    this.lavaFront?.setPosition(-128, riverY - 12).setSize(width + 256, 48);
    const veilTopY = riverY - 4;
    this.lavaVeil?.setPosition(-128, veilTopY).setSize(width + 256, Math.max(80, height - veilTopY + 8));
    this.farCanyonTile?.setPosition(-128, 0).setSize(width + 256, height);
    this.farHazeTile?.setPosition(-128, 0).setSize(width + 256, height);
    this.portHaze?.setPosition(-128, 0).setDisplaySize(width + 256, height);
    this.midCanyonTile?.setPosition(-128, 0).setSize(width + 256, height);
    this.nearCanyonTile?.setPosition(-128, 0).setSize(width + 256, height);
    this.boostHazeBaseY = riverY - 300;
    this.boostHazeTile?.setPosition(-128, this.boostHazeBaseY).setSize(width + 256, 140);
    this.dangerVignette?.setPosition(-128, 0).setDisplaySize(width + 256, height);
    const railY = this.isPortraitLayout ? Math.max(80 + responsive.safeAreaTop, Math.min(height * .24, riverY - height * .58)) : Math.max(104, Math.min(196, height * 0.17));
    this.slagRailY = railY;
    this.slagCableTile?.setPosition(-128, railY).setSize(width + 256, 24);
    const bucketScale = Phaser.Math.Clamp(this.worldScale * 0.9, 0.62, 1.05);
    this.oreBuckets.forEach((bucket) => bucket.sprite.setScale(bucketScale));
    this.ridgeFlash?.setPosition(width / 2, riverY - 220).setDisplaySize(width + 256, 220);
    this.waterlineReflection?.setDisplaySize(430 * this.worldScale, 48 * this.worldScale);
    const portraitHudBottom = (width < 720 ? COMPACT_HUD_UI_HEIGHT : HUD_HEIGHT) + responsive.safeAreaTop;
    this.craneRailY = this.isPortraitLayout
      ? Math.max(
        Math.max(COMPACT_HUD_HEIGHT + responsive.safeAreaTop + 16, Math.min(height * .24, riverY - height * .52)) + PORTRAIT_CRANE_RAIL_DROP,
        portraitHudBottom + PORTRAIT_RAIL_PERK_CLEARANCE,
      )
      : LAYOUT.craneY + 8;
    this.railTile?.setPosition(-128, this.craneRailY - 10).setSize(width + 256, 20);
    this.hammer?.setPosition(this.rigX, this.craneRailY + 50).setRotation(0).setScale(Math.min(1, width / 900));
    this.keyHints?.forEach((hint, index) => hint.setPosition(width * [.22, .5, .78][index], this.craneRailY + 116).setAlpha(this.keyHintsAlpha));
    this.singleHint?.setPosition(width / 2, Math.min(this.riverSurfaceY - 160, this.craneRailY + 146)).setVisible(!this.controlHintDismissed && this.totalWelds === 0).setAlpha(.7);
    this.crane?.setPosition(this.rigX, this.craneRailY).setRotation(0);
    this.drawHammerPistons();
    this.portAheadBadge?.setPosition(width - 18, riverY - 44);
    if (this.gateVisual?.visible && this.gateX + this.gateHalfWidth() >= 0) { this.gateBuilt = false; this.drawGroundedGate(); }
    if (this.deliveryPort?.visible && this.harborX >= -this.harborHalfWidth() - ENVIRONMENT_OFFSCREEN_BUFFER) { this.portBuilt = false; this.spotlightBuilt = false; this.drawSmelterHarbor(); this.drawVolumetricHarvestSpotlight(); }
    this.cameras.main.setViewport(0, 0, width, height);
  }
  private handleResize(size: Phaser.Structs.Size): void { this.layout(size.width, size.height); }
  private handleTouchChange = (): void => this.layout(this.scale.width || GAME_WIDTH, this.scale.height || GAME_HEIGHT);
  private fadeControlHint(): void {
    if (this.controlHintDismissed || !this.singleHint) return;
    this.controlHintDismissed = true;
    this.tweens.killTweensOf(this.singleHint);
    this.tweens.add({ targets: this.singleHint, alpha: 0, duration: 240, ease: 'Cubic.Out', onComplete: () => this.singleHint?.setVisible(false) });
  }
  private createDebrisPools(): void {
    this.debrisPool = Array.from({ length: 64 }, () => this.add.image(-1000, -1000, `block-${COLORS[0]}`).setVisible(false).setDepth(6.2));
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
    g.fillStyle(0x111923, 1).fillRoundedRect(-34, -13, 68, 12, 5);
    g.lineStyle(2, 0xc2d0df, .9).strokeRoundedRect(-34, -13, 68, 12, 5);
    g.fillStyle(0x34465b, 1).fillCircle(-22, 0, 8).fillCircle(22, 0, 8);
    g.fillStyle(0x9aabba, 1).fillCircle(-22, 0, 3).fillCircle(22, 0, 3);
    g.lineStyle(3, 0x8295aa, .98).lineBetween(0, 0, 0, 86);
    g.fillStyle(0xffe066, .95).fillCircle(0, 86, 3);
    this.crane.add(g);
    this.heatGlow = this.add.image(0, 78, 'heat-glow').setDisplaySize(90, 19).setBlendMode(Phaser.BlendModes.ADD);
    this.heatTrack = this.add.rectangle(0, 78, 76, 5, 0x111923, .96).setStrokeStyle(1, 0xd4e2ef, .9);
    this.heatFill = this.add.rectangle(-37, 78, 74, 3, 0xff8a24, 1).setOrigin(0, .5);
    this.heldBlockSprite = this.add.image(0, 108, this.blockTexture(this.currentColor)).setDisplaySize(BLOCK_WIDTH, BLOCK_HEIGHT);
    this.crane.add([this.heatGlow, this.heatTrack, this.heatFill, this.heldBlockSprite]);
    this.crane.setDepth(9);
  }
  private drawHammerPistons(): void {
    if (!this.hammerPistons || !this.hammer) return;
    this.hammerPistons.clear();
    const scale = this.hammer.scaleX;
    const top = this.craneRailY;
    const bottom = this.hammer.y - 13 * scale;
    const height = Math.max(0, bottom - top);
    const offsetX = 140 * scale;
    for (const x of [this.rigX - offsetX, this.rigX + offsetX]) {
      this.hammerPistons.fillStyle(0x26354a, 1).fillRoundedRect(x - 6 * scale, top, 12 * scale, height, 4 * scale);
      this.hammerPistons.fillStyle(0x8496ac, 1).fillRect(x - 1.5 * scale, top + 3 * scale, 3 * scale, Math.max(0, height - 6 * scale));
      this.hammerPistons.fillStyle(0xffb800, .9).fillRect(x - 7 * scale, top, 14 * scale, 2 * scale);
    }
  }
  private loadHullProgress(): void {
    try {
      this.scrap = Math.max(0, Number(globalThis.localStorage?.getItem(STORAGE_SCRAP_KEY) ?? 0) || 0);
      const rawHulls = JSON.parse(globalThis.localStorage?.getItem(STORAGE_HULLS_KEY) ?? '["standard"]') as unknown;
      this.unlockedHulls = Array.isArray(rawHulls) ? rawHulls.filter((id): id is string => typeof id === 'string') : ['standard'];
      if (!this.unlockedHulls.includes('standard')) this.unlockedHulls.unshift('standard');
      const rawSelected = globalThis.localStorage?.getItem(STORAGE_SELECTED_HULL_KEY);
      const selected = HULLS.find((entry) => entry.id === rawSelected && this.unlockedHulls.includes(entry.id));
      this.hullId = (selected?.id ?? 'standard') as HullId;
    } catch { this.scrap = 0; this.unlockedHulls = ['standard']; this.hullId = 'standard'; }
  }
  private hullConfig(): typeof HULLS[number] { return HULLS.find((entry) => entry.id === this.hullId) ?? HULLS[0]; }
  private criticalMass(): number { return HULL_CRITICAL_MASS * this.hullConfig().maxLoad; }
  private zoneScrapMultiplier(): number {
    const zone = SECTORS[this.sectorIndex] ?? SECTORS[0];
    return zone.scrap + (this.mkLoop - 1) * ZONE_SCRAP_LOOP_BONUS;
  }
  private addScrap(amount: number, extraMultiplier = 1): void {
    this.grantScrap(Math.floor(amount * this.zoneScrapMultiplier() * extraMultiplier), true);
  }
  private grantScrap(amount: number, countForRun: boolean): void {
    const award = Math.max(0, Math.floor(amount));
    this.scrap += award;
    if (countForRun) this.runScrap += award;
    try { globalThis.localStorage?.setItem(STORAGE_SCRAP_KEY, String(this.scrap)); } catch { /* keep in memory */ }
  }
  private applyPerkStats(): void {
    const hull = this.hullConfig();
    this.buoyancy = PHYSICS.buoyancy * hull.stability * Math.pow(PERK_MULTIPLIERS.wideKeelStability, this.perkStacks.wideKeel);
    this.centerPull = PHYSICS.centerPull * hull.weldPush * Math.pow(PERK_MULTIPLIERS.magPullCenter, this.perkStacks.magPull);
  }
  private readonlyPerkScoreMult(): number { return Math.pow(PERK_MULTIPLIERS.overdriveAnvilScore, this.perkStacks.overdriveAnvil); }
  private readonlyPerkSurgeMult(): number { return Math.pow(PERK_MULTIPLIERS.overdriveAnvilSurge, this.perkStacks.overdriveAnvil); }
  private recountWelds(): number {
    const clusters = findWeldClusters(this.blocks);
    this.cachedClusters = clusters;
    let count = 0;
    for (const cluster of clusters) count += cluster.length;
    this.cachedWeldCount = count;
    this.hasValidWeld = count >= 2;
    return count;
  }
  private cancelPerkPicker(): void {
    if (!this.perkPickerActive) return;
    this.perkPickerActive = false;
    this.perkChoices = [];
    this.perkPickerTimer = 0;
    this.scene.get('UiScene')?.events.emit('perkDismissed');
  }
  private offerGrandSmelterPerks(portNum: number): void {
    if (this.lastPerkOfferPort === portNum) return;
    this.lastPerkOfferPort = portNum;
    if (this.perkPickerActive) this.autoPickPerk();
    const available = PERKS.filter((perk) => this.perkStacks[perk.id] < PERK_MAX_STACK);
    if (!available.length) return;
    const pool = available.slice();
    const picks: PerkId[] = [];
    while (picks.length < 2 && pool.length) {
      picks.push(pool.splice(Phaser.Math.Between(0, pool.length - 1), 1)[0].id);
    }
    this.perkChoices = picks;
    this.perkPickerActive = true;
    this.perkPickerTimer = PERK_STRIP_SECONDS;
    this.scene.get('UiScene')?.events.emit('perkOffer', picks.map((id) => {
      const perk = PERKS.find((entry) => entry.id === id)!;
      return { id, name: perk.name, short: perk.short, desc: perk.desc, stacks: this.perkStacks[id] };
    }));
  }
  private autoPickPerk(): void {
    if (!this.perkPickerActive) return;
    let index = 0;
    const coolantIndex = this.perkChoices.indexOf('coolantVent');
    if (coolantIndex >= 0) {
      const load = hullLoadRatio(this.blocks, this.criticalMass());
      const tiltDeg = Math.abs(Phaser.Math.RadToDeg(this.barge.angle));
      if (load >= PERK_AUTO_COOLANT_LOAD || tiltDeg >= PERK_AUTO_COOLANT_TILT_DEG) index = coolantIndex;
    }
    this.pickPerk(index, true);
  }
  private pickPerk(index: number, auto = false): void {
    if (!this.perkPickerActive) return;
    const id = this.perkChoices[index] ?? this.perkChoices[0];
    this.perkPickerActive = false;
    this.perkChoices = [];
    this.perkPickerTimer = 0;
    if (!id) { this.scene.get('UiScene')?.events.emit('perkDismissed'); return; }
    const perk = PERKS.find((entry) => entry.id === id);
    this.perkStacks[id] = Math.min(PERK_MAX_STACK, this.perkStacks[id] + 1);
    if (id === 'coolantVent') {
      const cut = 1 - PERK_MULTIPLIERS.coolantVentLoadCut;
      for (const block of this.blocks) block.mass *= cut;
      this.barge.angle = 0;
      this.barge.angularVelocity = 0;
      this.tweens.killTweensOf(this.barge);
      this.steamEmitter.explode(18, this.bargeX, this.bargeVisual.y - 10);
    } else {
      this.applyPerkStats();
    }
    this.scene.get('UiScene')?.events.emit('perkPicked', perk?.short ?? id, auto);
    this.playPerkActivationFx();
    audio.playFluxSpawn();
    this.emitHud();
  }
  private playPerkActivationFx(): void {
    const visualAngle = this.barge.angle + this.planingPitch + this.swellRock;
    const armorY = (this.bargeVisual?.y ?? BARGE_CENTER_Y) + 8 * this.worldScale;
    const pulse = this.add.graphics().setPosition(this.bargeX, armorY).setRotation(visualAngle)
      .setDepth(11.5).setBlendMode(Phaser.BlendModes.ADD);
    const bandW = LAYOUT.bargeWidth * 0.8 * this.worldScale;
    const bandH = 46 * this.worldScale;
    pulse.fillStyle(0xFFD166, 0.22).fillRoundedRect(-bandW / 2, -bandH / 2, bandW, bandH, bandH / 2);
    pulse.lineStyle(2, 0xFFE9A8, 0.9).strokeRoundedRect(-bandW / 2, -bandH / 2, bandW, bandH, bandH / 2);
    this.tweens.add({
      targets: pulse, alpha: 0, scaleX: 1.06, scaleY: 1.25, duration: 380, ease: 'Cubic.Out',
      onComplete: () => pulse.destroy(),
    });
    for (let i = 0; i < 5; i += 1) {
      const offset = (i - 2) * 0.16 * LAYOUT.bargeWidth;
      const base = this.worldPosition(offset, 20);
      const spark = this.perkSparkPool.find((entry) => !entry.visible);
      if (!spark) continue;
      this.tweens.killTweensOf(spark);
      spark.setPosition(base.x, base.y).setTint(i % 2 === 0 ? 0xFFD166 : 0xFFE9A8).setScale(0.75).setAlpha(0.95).setVisible(true);
      this.tweens.add({
        targets: spark,
        y: base.y - Phaser.Math.FloatBetween(24, 42) * this.worldScale,
        x: base.x + Phaser.Math.FloatBetween(-8, 8),
        alpha: 0, scale: 0.2, duration: 340 + i * 22, delay: i * 28, ease: 'Cubic.Out',
        onComplete: () => { spark.setVisible(false).setPosition(-1000, -1000).setAlpha(1).setScale(1); },
      });
    }
  }
  private startLeg(portNum: number): void {
    const zoneIndex = Math.floor((Math.max(1, portNum) - 1) / 2) % SECTORS.length;
    const loop = Math.floor((Math.max(1, portNum) - 1) / ZONE_LOOP_LENGTH) + 1;
    const zoneChanged = zoneIndex !== this.sectorIndex || loop !== this.mkLoop;
    if (zoneChanged) {
      this.sectorBlendFromIndex = this.sectorIndex;
      this.sectorBlendElapsed = 0;
      this.sectorBlendDirty = true;
      this.sectorIndex = zoneIndex;
      this.mkLoop = loop;
      this.colorBag = [];
      const zone = SECTORS[zoneIndex];
      this.showRewardPopup(`${zone.id}${mkSuffix(loop)}  ·  ${zone.name}`, 0x38BDF8);
    }
    if (portNum > 1) this.rollMutator(portNum);
  }
  private rollMutator(legPort: number): void {
    const candidates = MUTATORS.filter((entry) => entry.id !== this.mutator);
    const next = candidates[Phaser.Math.Between(0, candidates.length - 1)] ?? MUTATORS[0];
    this.mutator = next.id;
    this.mutatorRolledLeg = legPort;
    if (next.id === 'thermalSwell') this.nextSwellAt = this.elapsed + MUTATOR_FX.thermalSwellInterval;
    this.scene.get('UiScene')?.events.emit('mutator', next.name, next.detail);
  }
  private beginRun(): void {
    if (this.started) return;
    audio.unlock();
    audio.setMusicPaused(false);
    this.started = true; this.autoDropDuration = this.autoDropSeconds(); this.autoDropRemaining = this.autoDropDuration;
    gameplayStart(); this.scene.get('UiScene')?.events.emit('runStarted'); this.emitHud();
  }
  private onKeyDown(event: KeyboardEvent): void {
    audio.unlock();
    if (this.gameOver) return;
    if (this.perkPickerActive && !event.repeat) {
      if (event.code === 'Digit1' || event.code === 'Numpad1') { this.pickPerk(0); return; }
      if (event.code === 'Digit2' || event.code === 'Numpad2') { this.pickPerk(1); return; }
    }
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
    if (next !== column) audio.playMove(this.columnNorm(next));
    this.aimTargetX = this.baseAnchorX + cellCenterX(next) * this.worldScale;
  }
  private snapAim(x: number): number {
    const spacing = CELL_SIZE * this.worldScale;
    const col = Phaser.Math.Clamp(Math.round((x - this.baseAnchorX) / spacing + (GRID_COLUMNS - 1) / 2), 0, GRID_COLUMNS - 1);
    return this.baseAnchorX + cellCenterX(col) * this.worldScale;
  }
  private aimFromPointerX(x: number, hysteresis: boolean): number {
    const angle = Math.abs(this.barge.angle);
    const halfDeck = (LAYOUT.bargeWidth * Math.cos(angle) + LAYOUT.bargeHeight * Math.sin(angle)) * this.worldScale / 2;
    const liveRearX = this.deckSlotWorldX(0, 0);
    const liveFrontX = this.deckSlotWorldX(GRID_COLUMNS - 1, 0);
    const left = liveRearX - 24, right = liveFrontX + 24;
    const slotWidth = (right - left) / (GRID_COLUMNS - 1);
    const next = Phaser.Math.Clamp(Math.round((x - left) / slotWidth), 0, GRID_COLUMNS - 1);
    const current = this.targetColumn();
    let col = next;
    if (hysteresis && next !== current) {
      const boundary = left + (current + Math.sign(next - current) * .5) * slotWidth;
      const deadBand = slotWidth * .15;
      if (next > current && x < boundary + deadBand) col = current;
      if (next < current && x > boundary - deadBand) col = current;
    }
    return this.baseAnchorX + cellCenterX(col) * this.worldScale;
  }
  private aimColumnFor(aimX: number): number {
    return Phaser.Math.Clamp(Math.round((aimX - this.baseAnchorX) / (CELL_SIZE * this.worldScale) + (GRID_COLUMNS - 1) / 2), 0, GRID_COLUMNS - 1);
  }
  private columnNorm(col: number): number {
    return GRID_COLUMNS <= 1 ? 0 : (col / (GRID_COLUMNS - 1)) * 2 - 1;
  }
  private chooseColor(): string {
    const opening = [COLORS[0], COLORS[0], COLORS[1], COLORS[1]];
    if (this.openingBlockIndex < opening.length) return opening[this.openingBlockIndex++];
    const sector = SECTORS[this.sectorIndex];
    const unlocked = COLORS.filter((_, index) => index < sector.colors);
    this.colorBag = this.colorBag.filter((color) => (unlocked as readonly string[]).includes(color));
    if (!this.colorBag.length) this.colorBag = Phaser.Utils.Array.Shuffle([...unlocked, ...unlocked]);
    return this.colorBag.pop() ?? unlocked[0];
  }
  private safeTextureKey(key: string, fallback: string): string {
    if (this.textures.exists(key)) return key;
    if (this.textures.exists(fallback)) return fallback;
    return `block-${COLORS[0]}`;
  }
  private blockTexture(color: string): string {
    return this.safeTextureKey(color === GOLD_FLUX_COLOR ? 'block-gold' : `block-${color}`, `block-${COLORS[0]}`);
  }
  private ghostTexture(color: string): string {
    return this.safeTextureKey(color === GOLD_FLUX_COLOR ? 'ghost-block-gold' : `ghost-block-${color}`, `ghost-block-${COLORS[0]}`);
  }
  private ingotTexture(block: Block): string {
    const fallback = `ingot-${COLORS[0]}`;
    if (Number(block.tier ?? 1) >= 3) return this.safeTextureKey('ingot-mega', fallback);
    if (block.wildcard || block.color === GOLD_FLUX_COLOR) return this.safeTextureKey('ingot-gold', fallback);
    return this.safeTextureKey(`ingot-${block.color}`, fallback);
  }
  private autoDropSeconds(): number {
    if (this.distanceMeters < ONBOARDING_DISTANCE) return ONBOARDING_DROP_SECONDS;
    const t = Phaser.Math.Clamp((this.distanceMeters - ONBOARDING_DISTANCE) / (AUTO_DROP_RAMP_DISTANCE - ONBOARDING_DISTANCE), 0, 1);
    const smooth = t * t * (3 - 2 * t);
    const base = ONBOARDING_DROP_SECONDS + (AUTO_DROP_MIN_SECONDS - ONBOARDING_DROP_SECONDS) * smooth;
    return base * (this.mutator === 'expressCurrent' ? MUTATOR_FX.expressDropTimer : 1);
  }
  private dropBlock(): void {
    if (this.gameOver) return;
    if (this.dropInProgress) { this.bufferedDropUntil = Date.now() + INPUT_BUFFER_MS; return; }
    if (!this.started) { audio.unlock(); audio.setMusicPaused(false); this.started = true; gameplayStart(); }
    const col = this.targetColumn();
    const row = this.blocks.filter((block) => block.col === col).length;
    if (row >= MAX_STACK_ROWS) { this.finishRun('stack'); return; }
    this.fadeControlHint();
    const color = this.currentColor;
    const wildcard = color === GOLD_FLUX_COLOR;
    const droppedBlock: Block = { col, row, color, colorIndex: wildcard ? -1 : COLORS.indexOf(color as typeof COLORS[number]), mass: PHYSICS.standardMass, wildcard };
    const landed = this.worldBlockPosition(droppedBlock);
    audio.playDrop();
    this.blocks.push(droppedBlock);
    this.recountWelds();
    this.collectThermalOrb(landed.x, landed.y);
    const impactMomentum = PHYSICS.standardMass * Math.max(240, (this.viewportHeight - landed.y) / .25);
    const sourceX = this.rigX, sourceY = this.craneRailY + 108;
    const falling = this.add.image(sourceX, sourceY, this.blockTexture(color)).setDisplaySize(BLOCK_WIDTH * this.worldScale, BLOCK_HEIGHT * this.worldScale).setDepth(10).setRotation(0);
    this.dropInProgress = true;
    this.score += RAW_CRATE_VALUE;
    this.fluxDropCounter += 1;
    const zoneFlux = (SECTORS[this.sectorIndex] ?? SECTORS[0]).flux;
    const fluxRate = zoneFlux * (this.mutator === 'fluxVein' ? MUTATOR_FX.fluxVeinRate : 1);
    const fluxInterval = Math.max(3, Math.round(Phaser.Math.Between(10, 12) / fluxRate));
    if (this.openingBlockIndex >= 4 && this.fluxDropCounter >= this.nextFluxAt) {
      this.fluxDropCounter = 0; this.nextFluxAt = fluxInterval; this.currentColor = GOLD_FLUX_COLOR;
      audio.playFluxSpawn();
    } else this.currentColor = this.chooseColor();
    this.autoDropDuration = this.autoDropSeconds(); this.autoDropRemaining = this.autoDropDuration;
    this.time.delayedCall(100, () => this.drawCrane()); this.renderWorld(); this.emitHud();
    const dropDistance = Phaser.Math.Distance.Between(sourceX, sourceY, landed.x, landed.y);
    const dropDuration = Math.min(DROP_DURATION_MS, Math.max(90, Math.sqrt(2 * dropDistance / DROP_ACCELERATION) * 1000));
    const flight = { progress: 0 };
    this.tweens.add({ targets: flight, progress: 1, duration: dropDuration, ease: 'Linear', onUpdate: () => {
      const t = Phaser.Math.Clamp(flight.progress, 0, 1);
      const target = this.worldBlockPosition(droppedBlock);
      const horizontalMagnet = t * t * (3 - 2 * t);
      falling.setPosition(Phaser.Math.Linear(sourceX, target.x, horizontalMagnet), Phaser.Math.Linear(sourceY, target.y, t * t)).setRotation(0);
    }, onComplete: () => {
      falling.destroy(); this.dropInProgress = false;
      this.firstDeckBlock = true;
      applyLandingImpulse(this.barge, impactMomentum, col);
      this.spawnLavaSplash(landed.x, this.riverSurfaceY - 8, 10);
      const stackRows = this.blocks.reduce((maxRow, block) => Math.max(maxRow, block.row + 1), 0);
      audio.playLand(hullLoadRatio(this.blocks, this.criticalMass()), Math.min(1, stackRows / Math.max(1, MAX_STACK_ROWS)));
      if (!this.firstWeldPromptShown && this.cachedClusters.length) this.showFirstWeldPrompt();
      this.renderWorld(); this.emitHud();
      if (this.bufferedDropUntil >= Date.now()) { this.bufferedDropUntil = 0; this.dropBlock(); }
    } });
  }
  private smash(): void {
    if (this.gameOver || this.dropInProgress || !this.started || this.smashClock < HAMMER_COOLDOWN * this.cooldownScale) return;
    this.smashClock = 0;
    this.weldPrompt?.destroy(); this.weldPrompt = undefined;
    this.cameras.main.shake(SHAKE_MS, 7 / this.viewportWidth);
    const targetStackHeight = this.columnVisualHeight(this.targetColumn());
    const impactY = (this.barge.y ?? this.riverSurfaceY - 24) + LAYOUT.deckOffset - targetStackHeight - 12;
    const shockwave = this.add.graphics().setDepth(12).setBlendMode(Phaser.BlendModes.ADD);
    shockwave.lineStyle(5, 0xffe066, .95).strokeCircle(this.bargeX + cellCenterX(this.targetColumn()) * this.worldScale, impactY, 12);
    this.tweens.add({ targets: shockwave, alpha: 0, scaleX: 9, scaleY: 3, duration: 320, onComplete: () => shockwave.destroy() });
    this.cameras.main.shake(65, 8 / this.viewportWidth);
    this.time.timeScale = .08;
    if (this.hitStopTimer !== undefined) clearTimeout(this.hitStopTimer);
    this.hitStopTimer = setTimeout(() => { this.time.timeScale = 1; this.hitStopTimer = undefined; }, 65);
    this.tweens.killTweensOf(this.hammer);
    this.tweens.add({ targets: this.hammer, y: impactY, duration: 110, ease: 'Quad.In', onComplete: () => {
      this.tweens.add({ targets: this.hammer, y: this.craneRailY + 50, duration: 260, ease: 'Cubic.Out' });
    } });
    this.sparkEmitter.explode(35, this.bargeX + cellCenterX(this.targetColumn()) * this.worldScale, this.bargeVisual.y - LAYOUT.bargeHeight / 2 * this.worldScale);
    const preLoad = hullLoadRatio(this.blocks, this.criticalMass());
    const preTilt = Math.abs(Phaser.Math.RadToDeg(this.barge.angle));
    const clutch = preLoad >= 0.75 || preTilt >= 21;
    const fluxInWeld = this.cachedClusters.some((cluster) => cluster.some((block) => block.wildcard || block.color === GOLD_FLUX_COLOR));
    const result = weldBlocks(this.blocks, this.centerPull);
    if (result.blocksWelded) {
      let scoreGain = 0;
      let megaCount = 0;
      let topTier = 1;
      const tierMult = this.combo * (this.elapsed < this.overdriveUntil ? 2 : 1) * this.readonlyPerkScoreMult();
      for (const cluster of result.clusters) {
        const tier = cluster.length >= 4 ? 3 : cluster.length === 3 ? 2 : 1;
        topTier = Math.max(topTier, tier);
        if (tier === 3) megaCount += 1;
        const mult = tier === 3 ? WELD_TIERS.mega.multiplier : tier === 2 ? WELD_TIERS.heavy.multiplier : WELD_TIERS.forged.multiplier;
        scoreGain += FORGED_INGOT_VALUE * mult * tierMult;
        this.totalWelds += 1;
        if (this.totalWelds > 0 && this.totalWelds % 5 === 0) this.activateOverdrive();
      }
      const smashTier: SmashTier = topTier === 3 ? 'mega' : topTier === 2 ? 'heavy' : 'forged';
      this.score += scoreGain;
      this.triggerBoatSurge();
      // Prevent a weld surge from teleporting past an unvisited Smelter Port.
      const surgeExtra = SURGE_DISTANCE * this.readonlyPerkSurgeMult() * (this.mutator === 'thermalSwell' ? MUTATOR_FX.thermalSwellSurge : 1);
      const surgeTarget = this.distanceMeters + surgeExtra + (megaCount ? 40 : 0);
      this.distanceMeters = !this.portHarvested && !this.deliveryPort?.visible && this.distanceMeters < this.nextPortAt - 2
        ? Math.min(surgeTarget, this.nextPortAt - 2)
        : surgeTarget;
      this.blocks.forEach((block) => { block.row = Math.max(0, Math.floor(block.row * 0.78)); });
      this.settleAndRecount();
      const tierLabel = topTier === 3 ? 'MEGA INGOT' : topTier === 2 ? 'HEAVY' : 'FORGED';
      this.showRewardPopup(`+${Math.round(scoreGain).toLocaleString('en-US')}  ·  ${tierLabel} x${result.blocksWelded}  ·  BOOST`, topTier === 3 ? 0xFFD166 : 0xF59E0B);
      this.triggerWeldReaction(topTier);
      if (clutch) { this.score += 400; this.addScrap(10); this.showRewardPopup('CLUTCH SAVE +400', 0x38BDF8); audio.playClutchSave(); }
      if (megaCount) {
        if (this.hitStopTimer !== undefined) clearTimeout(this.hitStopTimer);
        this.time.timeScale = .05;
        this.hitStopTimer = setTimeout(() => { this.time.timeScale = 1; this.hitStopTimer = undefined; }, 120);
      }
      this.combo = Math.min(10, this.combo + 1); this.barge.angularVelocity -= PHYSICS.smashImpulse * this.barge.angle;
      audio.playSmash(this.combo, smashTier);
      if (fluxInWeld) audio.playFluxMatch();
      this.events.emit('weld', result.blocksWelded);
      this.sparkEmitter.explode(VFX.sparkCount * Math.min(3, result.clusters.length), this.bargeX, this.bargeVisual.y - LAYOUT.bargeHeight / 2 * this.worldScale - BLOCK_ROW_STEP * this.worldScale);
    } else {
      audio.playSmash(this.combo, 'noWeld');
      this.combo = 1; this.barge.angularVelocity -= PHYSICS.missImpulse * this.barge.angle;
    }
    this.recountWelds();
    this.emitHud();
  }
  private activateOverdrive(): void {
    this.overdriveUntil = this.elapsed + OVERDRIVE_SECONDS;
    this.blocks.forEach((block) => { block.row = Math.max(0, block.row - 1); }); this.settleAndRecount();
    this.steamEmitter.explode(34, this.bargeX, this.bargeVisual.y - 8);
    audio.overdrive();
    this.showRewardPopup('BOILER OVERDRIVE  ·  2X POWER', 0x38BDF8);
  }

  private async revive(): Promise<void> {
    if (!this.rescuePrompt || this.revived || this.adBusy) return;
    this.adBusy = true;
    const granted = await requestRewardedAd('revive'); this.adBusy = false; if (!granted || !this.rescuePrompt) return;
    this.revived = true; this.gameOver = false; this.rescuePrompt = false; this.invulnerableUntil = this.elapsed + 2.5; this.barge.angle = 0; this.barge.angularVelocity = 0;
    this.sinking = false; this.barge.y = this.riverSurfaceY - 24; this.barge.vy = 0;
    this.tweens.killTweensOf(this.bargeVisual); this.bargeVisual.setY(this.barge.y).setAlpha(1);
    this.blocks = this.blocks.filter((block) => block.row < Math.max(0, GRID_ROWS - 2));
    this.recountWelds();
    audio.setMusicPaused(false);
    this.scene.get('UiScene').events.emit('revived'); gameplayStart(); this.emitHud();
  }
  private skipRescue(): void {
    if (!this.rescuePrompt) return;
    this.rescuePrompt = false;
    this.finishRun(this.currentFailure);
  }
  private beginRescuePrompt(reason: FailureReason): void {
    if (this.rescuePromptShown || this.revived || this.gameOver) { this.finishRun(reason); return; }
    this.cancelPerkPicker();
    this.currentFailure = reason;
    this.rescuePromptShown = true;
    this.rescuePrompt = true;
    this.scene.get('UiScene')?.events.emit('rescuePrompt');
    this.time.delayedCall(3000, () => {
      if (this.rescuePrompt) { this.rescuePrompt = false; this.finishRun(this.currentFailure); }
    });
  }
  private async doubleScore(): Promise<void> {
    if (!this.gameOver || this.doubledScore || this.adBusy || this.runScrap <= 0) return;
    const claimRun = this.runGeneration;
    this.adBusy = true;
    const granted = await requestRewardedAd('doubleScore');
    if (claimRun !== this.runGeneration || !this.gameOver) return;
    this.adBusy = false;
    if (granted) {
      this.doubledScore = true;
      this.score *= 2; this.distanceMeters *= 2; this.best = Math.max(this.best, this.score);
      this.grantScrap(this.runScrap, false);
      try { globalThis.localStorage?.setItem(STORAGE_BEST_KEY, String(this.best)); } catch { /* keep score for this run */ }
      this.scene.get('UiScene')?.events.emit('gameover', this.score, this.best, this.revived, this.doubledScore, this.distanceMeters, this.currentFailure, this.score >= this.bestAtRunStart, this.runScrap, this.scrap);
    }
  }
  private retry(): void {
    this.runGeneration += 1;
    this.aimPointerId = null; this.uiClaimedPointerIds.clear(); this.requireFreshDown = false;
    this.gameOver = false; this.rescuePrompt = false; this.sinking = false; this.adBusy = false; this.runScrap = 0;
    this.barge.angle = 0; this.barge.angularVelocity = 0; this.barge.y = this.riverSurfaceY - 24; this.barge.vy = 0;
    this.blocks = []; this.debrisBodies.forEach(({ sprite }) => sprite.setVisible(false)); this.debrisBodies = [];
    this.dropInProgress = false; this.bufferedDropUntil = 0; this.distanceMeters = 0; this.score = 0; this.combo = 1;
    this.lastBridgeLeg = -1; this.portFlashIntensity = 0; this.portAheadBadge?.setVisible(false);
    this.activePopups.forEach(({ container }) => container.destroy()); this.activePopups = [];
    this.speedBoost = { timer: 0, duration: SURGE_SECONDS, envelope: 0 };
    this.thrusterEmberClock = 0;
    this.planingPitch = 0;
    audio.setMusicPaused(false);
    this.scene.get('UiScene')?.events.emit('reset');
    this.retries += 1;
    this.tweens.killAll(); this.time.removeAllEvents();
    this.sparkEmitter?.stop(); this.sparkEmitter?.killAll();
    this.emberEmitter?.stop(); this.emberEmitter?.killAll();
    this.steamEmitter?.stop(); this.steamEmitter?.killAll();
    this.smokeEmitter?.stop(); this.smokeEmitter?.killAll();
    this.bowSprayEmitter?.stop(); this.bowSprayEmitter?.killAll();
    gameplayStop(); this.scene.stop('UiScene');
    this.scene.restart();
  }
  private finishRun(reason: FailureReason = 'stack'): void {
    if (this.gameOver) return;
    this.cancelPerkPicker();
    this.aimPointerId = null;
    this.uiClaimedPointerIds.clear();
    this.gameOver = true; this.sinking = true; this.currentFailure = reason;
    this.portAheadBadge?.setVisible(false);
    if (Math.abs(this.barge.angle) >= TIP_ANGLE) this.releaseDeckBlocks();
    gameplayStop(); audio.setMusicPaused(true);
    if (reason === 'capsized') audio.playCapsize(); else audio.fail();
    this.best = Math.max(this.best, this.score);
    this.addScrap(Math.floor(this.score / 100) + this.streak * 10);
    if (this.distanceMeters >= legDistance(1)) this.addScrap(75);
    if (this.score >= 5000) this.addScrap(75);
    if (this.streak >= 2) this.addScrap(75);
    try { globalThis.localStorage?.setItem(STORAGE_BEST_KEY, String(this.best)); } catch { /* best score remains available for this run */ }
    this.time.delayedCall(220, () => this.scene.get('UiScene')?.events.emit('gameover', this.score, this.best, this.revived, this.doubledScore, this.distanceMeters, this.currentFailure, this.score >= this.bestAtRunStart, this.runScrap, this.scrap));
  }
  private settleAndRecount(): void {
    settleBlocks(this.blocks);
    this.recountWelds();
  }
  private launchDebris(block: Block, position: { x: number; y: number }, vx: number, vy: number, angularVel: number): void {
    const sprite = this.debrisPool.find((candidate) => !this.debrisBodies.some((body) => body.sprite === candidate));
    if (!sprite) return;
    sprite.setTexture(this.blockTexture(block.color)).setDisplaySize(BLOCK_WIDTH * this.worldScale, BLOCK_HEIGHT * this.worldScale).setPosition(position.x, position.y).setRotation(this.barge.angle).setVisible(true);
    this.debrisBodies.push({ x: position.x, y: position.y, vx, vy, rotation: this.barge.angle, angularVel, color: block.color, colorIndex: block.colorIndex, mass: block.mass, sprite });
  }
  private releaseDeckBlocks(): void {
    const released = this.blocks;
    const positions = new Map(released.map((block) => [block, this.worldBlockPosition(block)]));
    this.blocks = [];
    for (const block of released) {
      const position = positions.get(block) ?? this.worldPosition(cellCenterX(block.col), 0);
      const side = Math.sign(this.barge.angle) || 1;
      this.launchDebris(block, position, side * Phaser.Math.Between(100, 240), Phaser.Math.Between(-120, 20), side * Phaser.Math.FloatBetween(1.5, 5.5));
    }
    this.cachedClusters = []; this.cachedWeldCount = 0; this.hasValidWeld = false;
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
    this.sparkEmitter.explode(24, x, y); audio.playOrbPickup();
    this.showRewardPopup('+250  ·  SURGE  ·  -10% LOAD', 0x38BDF8);
    this.emitHud(); return true;
  }
  private triggerBoatSurge(): void {
    const thermal = this.mutator === 'thermalSwell' ? MUTATOR_FX.thermalSwellSurge : 1;
    const duration = SURGE_SECONDS * this.hullConfig().boost * thermal;
    triggerSpeedBoost(this.speedBoost, duration);
    this.surgeUntil = Math.max(this.surgeUntil, this.elapsed + duration);
  }
  private updateAmbientLayers(delta: number): void {
    const hazeMid = (AMBIENT.hazeAlphaMin + AMBIENT.hazeAlphaMax) / 2;
    const hazeAmp = (AMBIENT.hazeAlphaMax - AMBIENT.hazeAlphaMin) / 2;
    const breathe = 0.5 + 0.5 * Math.sin(this.visualTime * 0.42);
    this.setAlphaIfChanged(this.farHazeTile, hazeMid + hazeAmp * (breathe * 2 - 1));
    this.farHazeTile.tilePositionX += this.cruiseSpeed * delta * .013 * AMBIENT.hazeParallax;
    this.slagCableTile.tilePositionX += this.cruiseSpeed * delta * .013 * AMBIENT.cableParallax;
    const distToPort = this.nextPortAt - this.distanceMeters;
    const approachingPort = this.started && !this.gameOver && !this.rescuePrompt && distToPort <= AMBIENT.portMoodRange && distToPort > -20;
    const portTarget = approachingPort ? 1 : 0;
    this.portMood += (portTarget - this.portMood) * (1 - Math.exp(-delta * AMBIENT.portMoodBlend));
    if (portTarget === 0 && this.portMood < 0.002) this.portMood = 0;
    this.setAlphaIfChanged(this.portHaze, this.portMood * AMBIENT.portMoodAlpha);
    const swellTarget = this.speedBoost.envelope;
    this.boostHazeSwell += (swellTarget - this.boostHazeSwell) * (1 - Math.exp(-delta * 6));
    this.boostHazeTile
      .setY(this.boostHazeBaseY - this.boostHazeSwell * AMBIENT.boostHazeLift);
    this.setAlphaIfChanged(this.boostHazeTile, this.boostHazeSwell * AMBIENT.boostHazeAlpha);
    this.boostHazeTile.tilePositionX -= this.cruiseSpeed * delta * .02;
    const bucketSpeed = 8 + this.cruiseSpeed * .085;
    for (const bucket of this.oreBuckets) {
      bucket.x -= bucketSpeed * bucket.drift * delta;
      if (bucket.x < -40) bucket.x = this.viewportWidth + 40 + bucket.drift * 30;
      bucket.sprite.setPosition(bucket.x, this.slagRailY + 6 + Math.sin(this.visualTime * 0.7 + bucket.phase) * 1.4)
        .setRotation(Math.sin(this.visualTime * 0.9 + bucket.phase) * 0.05);
    }
    const wispScaleBase = Math.max(0.65, this.worldScale);
    for (let index = 0; index < this.ridgeWisps.length; index += 1) {
      const wisp = this.ridgeWisps[index];
      wisp.age += delta;
      if (wisp.age >= wisp.life) {
        wisp.age = 0;
        wisp.life = Phaser.Math.FloatBetween(4.5, 7.5);
        wisp.x = RIDGE_WISP_GAPS[(index + Math.floor(this.visualTime)) % RIDGE_WISP_GAPS.length] * this.viewportWidth + Phaser.Math.Between(-26, 26);
        wisp.y = this.riverSurfaceY - 230 + Phaser.Math.Between(-12, 16);
        wisp.drift = Phaser.Math.FloatBetween(8, 18);
        wisp.baseAlpha = Phaser.Math.FloatBetween(0.24, 0.42) * (1 + this.swellIntensity * 0.25);
      }
      const progress = Phaser.Math.Clamp(wisp.age / wisp.life, 0, 1);
      const envelope = Math.sin(Math.PI * progress);
      wisp.sprite.setPosition(wisp.x - wisp.drift * wisp.age - progress * 18, wisp.y - progress * 120)
        .setScale((0.7 + progress * 1.05) * wispScaleBase)
        .setVisible(true);
      this.setAlphaIfChanged(wisp.sprite, envelope * wisp.baseAlpha);
    }
    const windSpeed = (4 + this.cruiseSpeed * 0.07) * (1 + this.speedBoost.envelope * 0.35);
    for (let index = 0; index < this.ambientEmbers.length; index += 1) {
      const ember = this.ambientEmbers[index];
      ember.x -= windSpeed * ember.speed * delta;
      if (ember.x < -12) {
        ember.x = this.viewportWidth + 12;
        ember.y = Phaser.Math.Between(130, Math.max(150, this.riverSurfaceY - 60));
      }
      const flicker = 0.55 + 0.45 * Math.sin(this.visualTime * 2.2 + ember.phase);
      ember.sprite.setPosition(ember.x, ember.y + Math.sin(this.visualTime * 1.2 + ember.phase) * 8).setVisible(true);
      this.setAlphaIfChanged(ember.sprite, Math.min(0.22, ember.alpha * flicker * (1 + this.swellIntensity * 0.35)));
    }
    const bridgeOnStage = this.gateVisual?.visible && this.gateX >= -this.gateHalfWidth() - ENVIRONMENT_OFFSCREEN_BUFFER;
    if (!bridgeOnStage) {
      for (const reflection of this.bridgeReflections) reflection.setVisible(false);
    } else {
      const half = Math.min(510, this.viewportWidth * 0.48);
      const pierX = half * 0.68;
      const approach = Phaser.Math.Clamp(1 - Math.max(0, this.gateX - this.bargeX) / (this.viewportWidth * 0.55), 0, 1);
      for (let index = 0; index < this.bridgeReflections.length; index += 1) {
        const reflection = this.bridgeReflections[index];
        if (approach <= 0.02) { reflection.setVisible(false); continue; }
        const pier = index % 2 === 0 ? -pierX : pierX;
        const offset = index < 2 ? -9 : 9;
        const flicker = 0.6 + 0.4 * Math.sin(this.visualTime * (3.2 + approach * 3) + index * 1.7);
        reflection.setVisible(true)
          .setPosition(this.gateX + pier + offset, this.riverSurfaceY + 28)
          .setDisplaySize(16 * this.worldScale, (62 + approach * 22) * this.worldScale);
        this.setAlphaIfChanged(reflection, approach * 0.22 * flicker);
      }
    }
  }
  private lerpTint(from: number, to: number, t: number): number {
    const fr = (from >> 16) & 255, fg = (from >> 8) & 255, fb = from & 255;
    const tr = (to >> 16) & 255, tg = (to >> 8) & 255, tb = to & 255;
    return (Math.round(fr + (tr - fr) * t) << 16) | (Math.round(fg + (tg - fg) * t) << 8) | Math.round(fb + (tb - fb) * t);
  }
  private setTintCached(target: Phaser.GameObjects.Image | Phaser.GameObjects.TileSprite, tint: number): void {
    if (this.tintCache.get(target) === tint) return;
    target.setTint(tint); this.tintCache.set(target, tint);
  }
  private setAlphaIfChanged(target: { alpha: number; setAlpha: (value: number) => unknown }, alpha: number, epsilon = .012): void {
    if (Math.abs(target.alpha - alpha) > epsilon) target.setAlpha(alpha);
  }
  private scaleTint(color: number, factor: number): number {
    if (factor === 1) return color;
    const r = Phaser.Math.Clamp(Math.round(((color >> 16) & 255) * factor), 0, 255);
    const g = Phaser.Math.Clamp(Math.round(((color >> 8) & 255) * factor), 0, 255);
    const b = Phaser.Math.Clamp(Math.round((color & 255) * factor), 0, 255);
    return (r << 16) | (g << 8) | b;
  }
  private updateSectorBlend(delta: number): void {
    const duration = AMBIENT.sectorBlendSeconds;
    if (this.sectorBlendElapsed >= duration && !this.sectorBlendDirty) return;
    this.sectorBlendElapsed = Math.min(duration, this.sectorBlendElapsed + delta);
    const t = Phaser.Math.Clamp(this.sectorBlendElapsed / duration, 0, 1);
    this.sectorBlendRenderClock += delta;
    if (this.sectorBlendRenderClock < .05 && t < 1) return;
    this.sectorBlendRenderClock = 0;
    const smooth = t * t * (3 - 2 * t);
    const from = SECTORS[this.sectorBlendFromIndex] ?? SECTORS[0];
    const to = SECTORS[this.sectorIndex] ?? SECTORS[0];
    const contrast = 1 + (this.mkLoop - 1) * 0.12;
    const horizon = this.scaleTint(this.lerpTint(from.horizonTint, to.horizonTint, smooth), contrast);
    const sky = this.scaleTint(this.lerpTint(from.skyTint, to.skyTint, smooth), contrast);
    const haze = this.scaleTint(this.lerpTint(from.hazeTint, to.hazeTint, smooth), contrast);
    const lava = this.scaleTint(this.lerpTint(from.lavaTint, to.lavaTint, smooth), contrast);
    const atmoAlpha = Phaser.Math.Linear(from.atmoAlpha, to.atmoAlpha, smooth);
    if (this.atmosphere) { this.setTintCached(this.atmosphere, sky); this.setAlphaIfChanged(this.atmosphere, atmoAlpha); }
    if (this.farHazeTile) this.setTintCached(this.farHazeTile, haze);
    if (this.farCanyonTile) this.setTintCached(this.farCanyonTile, horizon);
    if (this.midCanyonTile) this.setTintCached(this.midCanyonTile, horizon);
    if (this.nearCanyonTile) this.setTintCached(this.nearCanyonTile, horizon);
    if (this.lavaGlowTile) this.setTintCached(this.lavaGlowTile, lava);
    if (this.lavaTile) this.setTintCached(this.lavaTile, lava);
    if (this.lavaFront) this.setTintCached(this.lavaFront, lava);
    if (this.lavaVeil) this.setTintCached(this.lavaVeil, lava);
    this.sectorBlendDirty = t < 1;
  }
  private updateDangerVignette(delta: number, loadRatio: number): void {
    const tiltDegrees = Math.abs(Phaser.Math.RadToDeg(this.barge.angle));
    const danger = loadRatio >= AMBIENT.waterlineLoadWarn || tiltDegrees >= AMBIENT.waterlineTiltWarnDeg;
    const target = danger ? 1 : 0;
    this.dangerVignetteLevel += (target - this.dangerVignetteLevel) * (1 - Math.exp(-delta * AMBIENT.dangerVignetteBlend));
    if (!danger && this.dangerVignetteLevel < 0.002) this.dangerVignetteLevel = 0;
    const breathe = 0.86 + 0.14 * Math.sin(this.visualTime * 2.4);
    this.setAlphaIfChanged(this.dangerVignette, this.dangerVignetteLevel * AMBIENT.dangerVignetteAlpha * breathe);
  }
  private isPortDocking(): boolean {
    if (!this.deliveryPort?.visible) return false;
    const half = this.harborHalfWidth();
    return this.harborX > -half - 140 && this.harborX < this.viewportWidth + half + 140;
  }
  private updateSwellEvents(delta: number): void {
    const thermal = this.mutator === 'thermalSwell';
    if (this.started && !this.gameOver && !this.rescuePrompt && this.elapsed >= this.nextSwellAt) {
      if (this.isPortDocking()) {
        this.nextSwellAt = this.elapsed + 2;
      } else {
        this.swellStart = this.elapsed;
        this.swellUntil = this.elapsed + (thermal ? MUTATOR_FX.thermalSwellDuration : AMBIENT.swellDuration);
        this.nextSwellAt = this.elapsed + (thermal ? MUTATOR_FX.thermalSwellInterval : AMBIENT.swellInterval);
        this.showRewardPopup(thermal ? 'THERMAL SWELL' : 'MAGMA SWELL', 0xF97316);
      }
    }
    let target = 0;
    if (this.elapsed >= this.swellStart && this.elapsed < this.swellUntil) {
      const duration = Math.max(0.01, this.swellUntil - this.swellStart);
      const progress = (this.elapsed - this.swellStart) / duration;
      const fade = Math.min(1, progress / 0.15, (1 - progress) / 0.2);
      target = Phaser.Math.Clamp(fade, 0, 1);
      target = target * target * (3 - 2 * target);
      if (thermal) target = Math.min(1, target * MUTATOR_FX.thermalSwellIntensity);
    }
    this.swellIntensity += (target - this.swellIntensity) * (1 - Math.exp(-delta * 4.5));
    if (target === 0 && this.swellIntensity < 0.002) this.swellIntensity = 0;
    this.swellRock = Math.sin(this.visualTime * 1.25) * 0.035 * this.swellIntensity;
    this.swellLift = Math.sin(this.visualTime * 1.7 + 0.6) * 4.5 * this.swellIntensity;
    this.emberEmitter?.setFrequency(Phaser.Math.Linear(AMBIENT.emberFrequency, AMBIENT.swellEmberFrequency, this.swellIntensity));
  }
  private updateAmbientAudio(delta: number): void {
    this.ambientAudioClock += delta;
    if (this.ambientAudioClock < 0.12) return;
    this.ambientAudioClock = 0;
    const speedRatio = Phaser.Math.Clamp(this.cruiseSpeed / 225, 0, 1.3);
    const loadDanger = Phaser.Math.Clamp((hullLoadRatio(this.blocks, this.criticalMass()) - 0.5) / 0.34, 0, 1);
    const tiltDanger = Phaser.Math.Clamp((Math.abs(Phaser.Math.RadToDeg(this.barge.angle)) - 10) / 15, 0, 1);
    const dangerLevel = Math.max(loadDanger, tiltDanger);
    audio.setMotionState({
      speedNorm: speedRatio,
      boostActive: this.speedBoost.envelope > 0.02 || this.elapsed < this.overdriveUntil,
      dangerLevel,
      sectorIndex: this.sectorIndex,
      combo: this.combo,
    });
    if (this.started && !this.gameOver && !this.rescuePrompt && dangerLevel > 0.7) audio.playWarning(dangerLevel);
  }
  private triggerWeldReaction(tier: number): void {
    const heavy = tier >= 2;
    const strength = tier >= 3 ? 0.52 : heavy ? 0.38 : 0.24;
    this.tweens.killTweensOf(this.ridgeFlash);
    this.ridgeFlash.setAlpha(strength);
    this.tweens.add({ targets: this.ridgeFlash, alpha: 0, duration: AMBIENT.weldPulseMs, ease: 'Cubic.Out' });
    const rippleX = this.bargeX + Phaser.Math.Between(-64, 64) * this.worldScale;
    const ripple = this.ripplePool.find((entry) => entry.age >= .9);
    if (ripple) { ripple.age = 0; ripple.sprite.setPosition(rippleX, this.riverSurfaceY - 8).setScale(.35).setAlpha(.9).setVisible(true); }
    this.lavaSplashEmitter.explode(heavy ? 9 : 5, rippleX, this.riverSurfaceY - 8);
    const flecks = tier >= 3 ? 4 : heavy ? 3 : 2;
    this.sparkEmitter.explode(flecks, this.rigX, this.craneRailY + 96);
  }
  private updateBoatSurge(dt: number, timeMs: number): void {
    const boostForward = this.speedBoost.envelope * BOAT_SURGE_LUNGE_PX;
    const zoneSwell = (SECTORS[this.sectorIndex] ?? SECTORS[0]).swell;
    const swell = zoneSwell * (1 + this.swellIntensity * (this.mutator === 'thermalSwell' ? 1.35 : 0.85));
    const waveSurge = Math.sin(timeMs * .0045) * BOAT_WAVE_SURGE_PX * swell;
    stepBoatSurge(this.boatSurge, dt, boostForward + waveSurge);
    this.bargeX = this.baseAnchorX + this.boatSurge.offset * (this.isPortraitLayout ? PORTRAIT_BOAT_SURGE_SCALE : 1);
  }
  private updateLavaFlow(dt: number, timeMs: number): void {
    this.lavaGlowTile.tilePositionX += this.cruiseSpeed * .85 * dt;
    this.lavaTile.tilePositionX += this.cruiseSpeed * 1.15 * dt;
    this.lavaFront.tilePositionX += this.cruiseSpeed * 1.45 * dt;
    this.lavaFront.setY(this.riverSurfaceY - 8 + Math.sin(timeMs * .0045) * (3.5 + this.swellIntensity * 3));
    this.lavaVeil.tilePositionX += this.cruiseSpeed * 1.45 * dt;
    this.lavaVeil.setY(this.riverSurfaceY - 4 + Math.sin(timeMs * .0045) * (3.5 + this.swellIntensity * 3));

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
  private updateHullSizzle(dt: number, loadRatio: number): void {
    if (this.gameOver) {
      for (const fleck of this.hullSizzlePool) { fleck.age = fleck.life; fleck.sprite.setVisible(false); }
      return;
    }
    const tiltDegrees = Math.abs(Phaser.Math.RadToDeg(this.barge.angle));
    const active = loadRatio >= 0.5 || tiltDegrees >= 10;
    this.hullSizzleClock -= dt;
    if (active && this.hullSizzleClock <= 0) {
      this.hullSizzleClock = 0.08 + Math.random() * 0.06;
      const fleck = this.hullSizzlePool.find((entry) => entry.age >= entry.life);
      if (fleck) {
        const side = Math.random() < 0.5 ? -1 : 1;
        const contact = this.worldPosition(side * LAYOUT.bargeWidth * Phaser.Math.FloatBetween(0.28, 0.42), 24);
        fleck.sprite.setVisible(true)
          .setPosition(contact.x + Phaser.Math.Between(-5, 5), this.riverSurfaceY + Phaser.Math.FloatBetween(-3, 3))
          .setTint(Phaser.Utils.Array.GetRandom([0xFFD166, 0xFFA12A, 0xFFE9A8]));
        fleck.age = 0;
        fleck.life = Phaser.Math.FloatBetween(0.45, 0.9);
        fleck.vx = Phaser.Math.FloatBetween(-12, 6);
        fleck.vy = Phaser.Math.FloatBetween(-34, -16);
      }
    }
    for (const fleck of this.hullSizzlePool) {
      if (fleck.age >= fleck.life) { fleck.sprite.setVisible(false); continue; }
      fleck.age += dt;
      if (fleck.age >= fleck.life) { fleck.sprite.setVisible(false); continue; }
      const progress = fleck.age / fleck.life;
      const flicker = 0.55 + 0.35 * Math.sin(this.visualTime * 18 + fleck.phase);
      fleck.sprite
        .setPosition(fleck.sprite.x + (fleck.vx - this.cruiseSpeed * 0.1) * dt, fleck.sprite.y + fleck.vy * dt)
        .setAlpha(Math.pow(1 - progress, 1.3) * flicker)
        .setScale(0.22 + progress * 0.28);
    }
  }
  private renderSpeedLines(dt = 0): void {
    const intensity = this.speedBoost.envelope;
    if (intensity <= 0.01) {
      if (this.speedLinesActive) { for (const streak of this.speedStreakPool) streak.sprite.setVisible(false); this.speedLinesActive = false; }
      return;
    }
    this.speedLinesActive = true;
    const span = this.viewportWidth + 160;
    const topY = 124;
    const yRange = Math.max(80, this.riverSurfaceY - 190);
    for (let i = 0; i < this.speedStreakPool.length; i += 1) {
      const streak = this.speedStreakPool[i];
      streak.x -= (streak.speed + this.cruiseSpeed * 1.4) * dt;
      if (streak.x + streak.length < -40) {
        streak.x = span + (i * 37) % 120;
        streak.y = topY + ((i * 61 + Math.floor(this.visualTime * 19)) % yRange);
      }
      const color = streak.warm ? 0xFDE68A : 0x7DD3FC;
      streak.sprite.setPosition(streak.x - streak.length * .5, streak.y).setDisplaySize(streak.length, 2).setVisible(true);
      this.setTintCached(streak.sprite, color);
      this.setAlphaIfChanged(streak.sprite, streak.alpha * intensity);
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
    const legTarget = legDistance(this.legPortNumber);
    const legStart = this.nextPortAt - legTarget;
    const legProgressMeters = this.distanceMeters - legStart;
    const distToNextPort = this.nextPortAt - this.distanceMeters;
    const longLeg = legTarget >= BRIDGE_LONG_LEG_MIN;
    const maxBridges = longLeg ? BRIDGE_LONG_LEG_FRACTIONS.length : 1;
    const previousExited = !this.gateVisual.visible && !this.isBridgeActiveOnScreen() && this.gateX < -gateMargin;
    let spawnBridge = false;
    if (!this.isPortActiveOnScreen() && previousExited && this.bridgesSpawnedThisLeg < maxBridges) {
      if (longLeg) {
        const fraction = BRIDGE_LONG_LEG_FRACTIONS[this.bridgesSpawnedThisLeg] ?? BRIDGE_LONG_LEG_FRACTIONS[BRIDGE_LONG_LEG_FRACTIONS.length - 1];
        const target = legTarget * fraction;
        spawnBridge = legProgressMeters >= target && legProgressMeters <= target + 90 && distToNextPort >= BRIDGE_LONG_LEG_PORT_CLEARANCE;
      } else {
        const portClearance = Math.min(BRIDGE_PORT_EXIT_CLEARANCE_METERS, legTarget * 0.42);
        const target = legTarget * 0.45;
        spawnBridge = legProgressMeters >= target && legProgressMeters <= target + 80 && distToNextPort >= portClearance;
      }
    }
    if (spawnBridge) {
      this.bridgesSpawnedThisLeg += 1;
      this.bridgeWhooshPlayed = false;
      this.gateClearance = this.legPortNumber === 1 ? 6 : 5;
      this.gateX = this.viewportWidth + gateMargin;
      this.gateBuilt = false;
      this.gateVisual.setVisible(true); this.gateClearanceLabel.setVisible(true);
      this.gateSignPlate.setVisible(true); this.clearanceDash.setVisible(true); this.bridgeShoulderLamps.forEach((lamp) => lamp.setVisible(true));
    }

    if (this.gateVisual.visible) {
      this.gateX -= this.cruiseSpeed * delta * ENVIRONMENT_SCROLL_FACTOR;
      if (!this.bridgeWhooshPlayed && this.gateX <= this.bargeX) { this.bridgeWhooshPlayed = true; audio.playBridgeWhoosh(); }
      this.drawGroundedGate();
      const remaining = Math.max(0, (this.gateX - this.bargeX) / ENV_PX_PER_METER);
      this.scene.get('UiScene')?.events.emit('gate', this.gateClearance, remaining);
      if (this.gateX <= this.bargeX && this.gateX > this.bargeX - 40) {
        const height = Math.max(0, ...this.blocks.filter((block) => !isForgedIngot(block)).map((block) => block.row + 1));
        const visualHeight = this.maxColumnVisualHeight();
        const clearanceHeight = this.bridgeClearanceVisualHeight();
        if (visualHeight > clearanceHeight && this.elapsed > this.invulnerableUntil) {
          const flangeY = this.bridgeUndersideY() + 5;
          this.sparkEmitter.explode(4, this.bargeX, flangeY);
          this.gateSignShakeUntil = this.elapsed + .12;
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
          this.bargeX = this.baseAnchorX + this.boatSurge.offset * (this.isPortraitLayout ? PORTRAIT_BOAT_SURGE_SCALE : 1);
          this.speedDipUntil = this.elapsed + .85;
          this.bridgeHitsThisLeg += 1; this.gateClearedThisLeg = true;
          this.cameras.main.shake(280, .012); this.sparkEmitter.explode(38, this.bargeX, this.bargeVisual.y - 55);
          this.spawnLavaSplash(this.bargeX, this.riverSurfaceY - 8, 14);
          audio.playBridgeHit();
          this.showRewardPopup(`BRIDGE STRUCK  ·  -${cut} CRATES`, 0xFB7185);
        } else if (!this.gateClearedThisLeg && this.gateClearance - height <= 1) {
          this.gateClearedThisLeg = true;
          this.score += 300; this.addScrap(8);
          audio.playRazorClear();
          this.showRewardPopup('RAZOR CLEAR +300', 0x38BDF8);
        } else { this.gateClearedThisLeg = true; }
      }
      if (this.gateX + this.gateHalfWidth() < 0) {
        this.gateX = -1000; this.gateBuilt = false; this.gateVisual.setVisible(false); this.gateClearanceLabel.setVisible(false); this.gateSignPlate.setVisible(false); this.clearanceDash.setVisible(false); this.bridgePassShadow.setVisible(false); this.bridgeShoulderLamps.forEach((lamp) => lamp.setVisible(false));
      }
    }
  }
  private drawVolumetricHarvestSpotlight(): void {
    if (!this.deliveryBeam) return;
    const beam = this.deliveryBeam.setPosition(this.harborX, 0);
    if (this.spotlightBuilt) return;
    beam.clear();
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
      const fade = (1 - t0 * .62) * (.022 + .010 * pulse + .10 * flashBoost);
      beam.fillStyle(0xD97706, fade).fillPoints([
        { x: -w0, y: y0 },
        { x: w0, y: y0 },
        { x: w1, y: y1 },
        { x: -w1, y: y1 },
      ], true);
    }
    for (const offset of [-pierX * .5, 0, pierX * .5]) {
      const x = offset;
      const cyanAlpha = .038 + .014 * Math.sin(this.visualTime * 4.5 + offset * .02) + .14 * flashBoost;
      const goldAlpha = .032 + .012 * Math.cos(this.visualTime * 4.5 + offset * .02) + .12 * flashBoost;
      beam.fillStyle(0xD97706, cyanAlpha).fillPoints([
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
    this.spotlightBuilt = true;
  }
  private advanceSmelterHarbor(delta: number): void {
    const harborMargin = this.harborHalfWidth() + ENVIRONMENT_OFFSCREEN_BUFFER;
    const approachDistance = (this.viewportWidth + harborMargin - this.bargeX) / ENV_PX_PER_METER;
    const distToPort = this.nextPortAt - this.distanceMeters;
    const portOffscreenRight = !this.deliveryPort?.visible || this.harborX - this.harborHalfWidth() > this.viewportWidth;
    const showPortAhead = this.started && !this.gameOver && !this.portHarvested && distToPort <= PORT_AHEAD_ALERT_METERS && distToPort > -20 && portOffscreenRight;
    this.portAheadBadge?.setVisible(showPortAhead);
    if (showPortAhead && this.portAheadBadge) {
      const pulse = .86 + .14 * Math.sin(this.visualTime * 4);
      const upcomingGrand = isGrandSmelter(this.legPortNumber);
      const label = `PORT ${String(this.legPortNumber).padStart(2, '0')} · ${Math.max(1, Math.ceil(distToPort))}m ▶`;
      if (this.portAheadLastLabel !== label) { this.portAheadLastLabel = label; this.portAheadText?.setText(label); }
      if (this.portAheadLastGrand !== upcomingGrand) {
        this.portAheadLastGrand = upcomingGrand;
        this.portAheadText?.setColor(upcomingGrand ? '#D6B66A' : '#7DF9FF');
        this.portAheadGrandBorder.setVisible(upcomingGrand);
      }
      this.portAheadBadge.setPosition(this.viewportWidth - 18, this.riverSurfaceY - 44);
      this.setAlphaIfChanged(this.portAheadBadge, pulse);
    }

    if (!this.deliveryPort?.visible && distToPort <= approachDistance) {
      this.bridgesSpawnedThisLeg = 2;
      if (!this.isBridgeActiveOnScreen()) {
        const exactHarborX = this.bargeX + Math.max(0, distToPort) * ENV_PX_PER_METER;
        this.activePortNumber = this.legPortNumber;
        this.activePortGrand = isGrandSmelter(this.activePortNumber);
        this.portBuilt = false; this.spotlightBuilt = false;
        this.harborX = Math.max(this.viewportWidth + harborMargin, exactHarborX);
        this.portHarvested = false;
        this.portLabel
          .setText(this.activePortGrand ? `GRAND SMELTER  ·  PORT ${this.activePortNumber}` : `SMELTER PORT  ·  PORT ${this.activePortNumber}`)
          .setColor(this.activePortGrand ? '#FFE08A' : '#FFF4C2');
        this.deliveryPort?.setVisible(true); this.deliveryBeam?.setVisible(true); this.portLabel.setVisible(true);
        this.hoistHook.setVisible(true).setPosition(this.harborX, this.riverSurfaceY - 478);
        audio.playPortApproach();
      }
    }
    if (!this.deliveryPort?.visible) return;
    this.harborX -= this.cruiseSpeed * delta * ENVIRONMENT_SCROLL_FACTOR;
    this.drawSmelterHarbor();
    this.portLabel.setPosition(this.harborX, this.riverSurfaceY - 515).setDepth(8);
    this.drawVolumetricHarvestSpotlight();
    if (!this.portHarvested && this.harborX <= this.bargeX) this.deliverAtSmelterPort();
    if (this.harborX < -harborMargin) {
      this.harborX = -1000; this.portBuilt = false; this.spotlightBuilt = false; this.deliveryPort?.setVisible(false); this.deliveryBeam?.setVisible(false); this.portLabel.setVisible(false); this.portBayLamps.forEach((lamp) => lamp.setVisible(false)); this.gantryPassShadow.setVisible(false); this.hoistHook.setVisible(false); this.portCodeText.setVisible(false); this.grandBadgeText.setVisible(false);
    }
  }
  private spawnHarvestBeam(x: number, y: number): void {
    this.hoistHook.setVisible(true).setPosition(x, this.riverSurfaceY - 478).setAlpha(1);
    this.tweens.killTweensOf(this.hoistHook);
    this.tweens.add({ targets: this.hoistHook, x: this.harborX, y: this.riverSurfaceY - 468, duration: 160, ease: 'Cubic.Out', yoyo: true });
    const beam = this.add.graphics().setDepth(12).setBlendMode(Phaser.BlendModes.ADD);
    const coilY = this.riverSurfaceY - 486;
    beam.fillStyle(0xD97706, .30).fillRect(x - 16, coilY, 32, Math.max(20, y - coilY));
    beam.fillStyle(0xF59E0B, .45).fillRect(x - 7, coilY, 14, Math.max(20, y - coilY));
    beam.fillStyle(0xFFEDD5, .7).fillRect(x - 2, coilY, 4, Math.max(20, y - coilY));
    this.tweens.add({ targets: beam, alpha: 0, duration: 380, ease: 'Cubic.Out', onComplete: () => beam.destroy() });
  }
  private showRewardPopup(label: string, accentColor = 0xF59E0B): void {
    const boatY = this.barge.y ?? this.riverSurfaceY - 24;
    let targetY = boatY - 290;
    if (this.gateVisual?.visible) {
      const bridgeTopY = this.bridgeUndersideY() - 54;
      targetY = Math.min(targetY, bridgeTopY - 36);
    }
    targetY = Math.max(114, targetY);
    this.activePopups = this.activePopups.filter((entry) => entry.container.active);
    for (const existing of this.activePopups) {
      if (Math.abs(existing.y - targetY) < 40) {
        const stepUp = targetY - 40;
        targetY = stepUp >= 114 ? stepUp : existing.y + 40;
      }
    }
    const popupX = Phaser.Math.Clamp(this.bargeX, 220, Math.max(220, this.viewportWidth - 220));
    const container = this.add.container(popupX, targetY).setDepth(60);
    const text = this.add.text(4, 0, label, {
      fontFamily: NUM_FONT, fontSize: '15px', color: '#F8FAFC', fontStyle: 'bold',
    }).setOrigin(.5);
    const pillW = Math.max(176, text.width + 32);
    const pillH = 34;
    const bg = this.add.graphics();
    bg.fillStyle(0x0B1220, 0.94).fillRoundedRect(-pillW / 2, -pillH / 2, pillW, pillH, 6);
    bg.lineStyle(1, 0x334155, 0.7).strokeRoundedRect(-pillW / 2, -pillH / 2, pillW, pillH, 6);
    bg.fillStyle(accentColor, 1).fillRoundedRect(-pillW / 2, -pillH / 2, 3, pillH, { tl: 6, bl: 6, tr: 0, br: 0 });
    container.add([bg, text]);
    const entry = { container, y: targetY };
    this.activePopups.push(entry);
    this.tweens.add({
      targets: container, alpha: 0, y: targetY - 22, delay: 750, duration: 420, ease: 'Cubic.Out',
      onComplete: () => {
        const idx = this.activePopups.indexOf(entry);
        if (idx >= 0) this.activePopups.splice(idx, 1);
        container.destroy();
      },
    });
  }
  private settleWithGravity(): void {
    const previousRows = new Map<Block, number>();
    for (const block of this.blocks) previousRows.set(block, block.row);
    settleBlocks(this.blocks);
    for (const block of this.blocks) {
      const previousRow = previousRows.get(block);
      if (previousRow === undefined || previousRow <= block.row) continue;
      const existing = this.blockFallOffsets.get(block);
      this.blockFallOffsets.set(block, {
        offset: (existing?.offset ?? 0) - (previousRow - block.row),
        velocity: existing?.velocity ?? 0,
      });
    }
    this.recountWelds();
    if (this.hasValidWeld) this.weldSeamFlash = 1;
    this.renderWorld();
    this.emitHud();
  }
  private deliverAtSmelterPort(): void {
    const portNum = this.activePortNumber || this.legPortNumber;
    const grand = isGrandSmelter(portNum);
    const quota = portQuota(portNum);
    const scoreMult = grand ? GRAND_SMELTER_SCORE_MULT : 1;
    const scrapMult = grand ? GRAND_SMELTER_SCRAP_MULT : 1;
    this.portHarvested = true;
    this.portFlashIntensity = 1;
    this.events.emit('port', portNum, grand);
    this.showRewardPopup(`${grand ? 'GRAND SMELTER' : 'PORT'} ${portNum}  ·  EXTRACTOR ACTIVE`, grand ? 0xFFD166 : 0x38BDF8);
    this.steamEmitter.explode(14, this.bargeX, this.riverSurfaceY - 486);
    this.barge.angularVelocity = 0;
    this.tweens.killTweensOf(this.barge);
    this.tweens.add({ targets: this.barge, angle: 0, duration: 750, ease: 'Cubic.Out' });
    const cargo = this.blocks.filter(isForgedIngot).sort((a, b) => b.row - a.row);
    const pipCount = cargo.reduce((sum, block) => sum + ((block.tier ?? 1) >= 3 ? 2 : 1), 0);
    const quotaMet = pipCount >= quota;
    if (cargo.length === 0) {
      this.streak = 1;
      this.showRewardPopup('NO INGOTS · RAW KEPT', 0x94A3B8);
    } else if (quotaMet) {
      this.streak = Math.min(5, this.streak + 1);
      const bonus = Math.round(400 * this.streak * scoreMult);
      this.score += bonus;
      this.addScrap(20 * this.streak, scrapMult);
      const expressBonus = this.mutator === 'expressCurrent' ? MUTATOR_FX.expressQuotaBonus : 0;
      if (expressBonus) this.score += expressBonus;
      this.showRewardPopup(`STREAK x${this.streak}  ·  +${bonus}  ·  QUOTA MET${expressBonus ? ` +${expressBonus}` : ''}`, 0xFFD166);
      this.steamEmitter.explode(18, this.bargeX, this.bargeVisual.y - 20);
      this.smokeEmitter.explode(3, this.harborX + Math.min(260, this.viewportWidth * .29) * .7, this.riverSurfaceY - 545);
      this.sparkEmitter.explode(26, this.bargeX, this.bargeVisual.y - 30);
    } else {
      this.streak = 1;
      this.showRewardPopup(`QUOTA MISSED (${pipCount}/${quota})  ·  STREAK RESET`, 0xFB7185);
    }
    audio.playPortQuota(quotaMet, this.streak);
    if (this.bridgeHitsThisLeg === 0) {
      const cleanBonus = Math.round(500 * scoreMult);
      this.score += cleanBonus; this.addScrap(15, scrapMult);
      this.showRewardPopup(`CLEAN RUN +${cleanBonus}`, 0x38BDF8);
    }
    this.bridgeHitsThisLeg = 0; this.gateClearedThisLeg = false;
    cargo.forEach((block, index) => this.time.delayedCall(index * 110, () => {
      const currentIndex = this.blocks.indexOf(block);
      if (currentIndex < 0) return;
      const position = this.worldBlockPosition(block);
      this.blocks.splice(currentIndex, 1);
      this.settleWithGravity();
      const payout = Math.round(500 * (index + 1) * scoreMult);
      this.score += payout;
      this.portFlashIntensity = Math.min(1.25, this.portFlashIntensity + .35);
      audio.playPortHarvest(index);
      this.spawnHarvestBeam(position.x, position.y);
      this.sparkEmitter.explode(16, position.x, position.y);
      this.steamEmitter.explode(6, position.x, position.y);
      this.smokeEmitter.explode(2, this.harborX + Math.min(260, this.viewportWidth * .29) * (index % 2 ? -.7 : .7), this.riverSurfaceY - 545);
      this.showRewardPopup(`+${payout.toLocaleString('en-US')}  ·  INGOT ${index + 1}`, 0xF59E0B);
    }));
    this.legPortNumber = portNum + 1;
    this.nextPortAt += legDistance(this.legPortNumber);
    this.bridgesSpawnedThisLeg = 0;
    this.startLeg(this.legPortNumber);
    if (grand && this.started && !this.gameOver && !this.rescuePrompt) this.offerGrandSmelterPerks(portNum);
    this.emitHud();
  }
  private showFirstWeldPrompt(): void {
    const cluster = findWeldClusters(this.blocks)[0];
    if (!cluster) return;
    const seam = this.worldBlockPosition(cluster[0]);
    this.firstWeldPromptShown = true;
    this.weldPrompt?.destroy();
    this.weldPrompt = this.add.text(seam.x + 76 * this.worldScale, seam.y - 32, 'WELD READY', {
      fontFamily: UI_FONT, fontSize: '13px', color: '#FFF7D6', fontStyle: 'bold',
      backgroundColor: '#1E293B', padding: { x: 10, y: 6 },
    }).setOrigin(0, .5).setDepth(30);
    this.tweens.add({ targets: this.weldPrompt, alpha: .68, duration: 420, yoyo: true, repeat: -1 });
  }
  private emitHud(): void {
    const weldCount = this.cachedWeldCount;
    const portNum = this.legPortNumber;
    const legTarget = legDistance(portNum);
    const legStart = this.nextPortAt - legTarget;
    const portProgress = Phaser.Math.Clamp((this.distanceMeters - legStart) / legTarget, 0, 1);
    const activeBoostRatio = boostRatio(this.speedBoost);
    const quotaTarget = portQuota(portNum);
    let pips = 0;
    for (const block of this.blocks) if (isForgedIngot(block)) pips += (block.tier ?? 1) >= 3 ? 2 : 1;
    const zone = SECTORS[this.sectorIndex] ?? SECTORS[0];
    this.scene.get('UiScene')?.events.emit('hud', {
      score: this.score,
      distance: this.distanceMeters,
      speed: this.cruiseSpeed,
      combo: this.combo,
      angle: this.barge.angle,
      best: this.best,
      started: this.started,
      cooldown: this.smashClock / (HAMMER_COOLDOWN * this.cooldownScale),
      welds: this.totalWelds,
      muted: audio.isMuted,
      musicMuted: audio.isMusicMuted,
      nextColor: this.currentColor,
      hasValidWeld: this.hasValidWeld,
      weldCount,
      nextPort: this.nextPortAt,
      portNum,
      legTarget,
      portProgress,
      quotaTarget,
      grandSmelter: isGrandSmelter(portNum),
      loadRatio: hullLoadRatio(this.blocks, this.criticalMass()),
      boostRatio: activeBoostRatio,
      boostMultiplier: this.currentBoostMultiplier,
      streak: this.streak,
      quotaPips: Math.min(quotaTarget, pips),
      scrap: this.scrap,
      hull: this.hullId,
      sector: zone.name,
      sectorId: `${zone.id}${mkSuffix(this.mkLoop)}`,
    });
    this.scene.get('UiScene')?.events.emit('weldReady', this.hasValidWeld, weldCount);
  }

  public update(time: number, deltaMs: number): void {
    const rawDelta = Phaser.Math.Clamp(deltaMs / 1000, 0, 0.033);
    if (this.perkPickerActive) {
      this.perkPickerTimer -= rawDelta;
      if (this.perkPickerTimer <= 0) this.autoPickPerk();
    }
    const dt = rawDelta;
    const delta = rawDelta;
    this.visualTime += delta;
    this.portFlashIntensity = Math.max(0, this.portFlashIntensity - delta * 1.4);
    this.updateBoatSurge(dt, time);
    this.updateLavaFlow(dt, time);
    this.updateAmbientLayers(delta);
    this.updateAmbientAudio(delta);
    if (this.totalWelds > 0 && this.keyHintsAlpha > 0) {
      this.keyHintsAlpha = Math.max(0, this.keyHintsAlpha - delta * .32);
      this.keyHints.forEach((hint) => hint.setAlpha(this.keyHintsAlpha));
    }
    if (this.totalWelds > 0) this.fadeControlHint();
    this.farCanyonTile.tilePositionX += this.cruiseSpeed * delta * .013 * AMBIENT.farRidgeParallax;
    this.midCanyonTile.tilePositionX += this.cruiseSpeed * delta * .013 * .32;
    this.nearCanyonTile.tilePositionX += this.cruiseSpeed * delta * .013 * .54;
    const targetX = this.craneAimTargetX();
    const omega = CRANE_SPRING_OMEGA;
    const error = this.rigX - targetX;
    const springStep = (this.rigVelocity + omega * error) * delta;
    const decay = Math.exp(-omega * delta);
    this.rigX = targetX + (error + springStep) * decay;
    this.rigVelocity = (this.rigVelocity - omega * springStep) * decay;
    this.aimX = this.rigX;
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
    this.updateSwellEvents(delta);
    if (this.started && !this.dropInProgress) {
      this.autoDropRemaining -= delta;
      if (this.autoDropRemaining <= 0) this.dropBlock();
    }
    const overdrive = this.elapsed < this.overdriveUntil;
    const activeBoostRatio = stepSpeedBoost(this.speedBoost, delta);
    const surge = this.elapsed < this.surgeUntil || this.speedBoost.timer > 0;
    this.planingPitch = computePlaningPitch(this.speedBoost.envelope, BOAT_PLANING_PITCH_DEG);
    const targetZoom = 1 - (1 - BOOST_CAMERA_ZOOM) * this.speedBoost.envelope;
    this.cameras.main.setZoom(targetZoom);
    this.currentBoostMultiplier = Math.min(MAX_BOOST_MULTIPLIER, (overdrive ? 2 : 1) * (surge ? BOOST_SPEED_MULTIPLIER : 1));

    if (this.started) {
      const sector = SECTORS[this.sectorIndex] ?? SECTORS[0];
      const express = this.mutator === 'expressCurrent' ? MUTATOR_FX.expressSpeed : 1;
      this.cruiseState.distanceMeters = this.distanceMeters;
      this.cruiseState.speed = this.cruiseSpeed;
      stepCruise(this.cruiseState, delta, overdrive, surge, (this.elapsed < this.speedDipUntil ? .48 : 1) * sector.current * express);
      this.distanceMeters = this.cruiseState.distanceMeters; this.cruiseSpeed = this.cruiseState.speed;
      this.advanceSmelterHarbor(delta);
      this.advanceThermalOrbs(delta);
    }
    const tipped = stepBarge(this.barge, this.blocks, delta, this.buoyancy, this.visualTime, this.riverSurfaceY - 24);
    const loadRatio = hullLoadRatio(this.blocks, this.criticalMass());
    this.updateDangerVignette(delta, loadRatio);
    if (this.started && loadRatio >= 1) this.beginRescuePrompt('overload');
    if (this.started && loadRatio >= HULL_WARNING_RATIO) {
      this.loadVentClock += delta;
      if (this.loadVentClock >= .48) {
        this.loadVentClock = 0;
        const sternVent = this.worldPosition(-LAYOUT.bargeWidth * .34, -15);
        this.steamEmitter.explode(7, sternVent.x, sternVent.y - 18);
      }
    } else this.loadVentClock = 0;
    const stern = this.worldPosition(-LAYOUT.bargeWidth * .49, 10 + this.speedBoost.envelope * 2);
    this.wakeEmitter.setPosition(stern.x, stern.y);
    this.wakeEmitter.setFrequency(
      Phaser.Math.Clamp(48 - this.cruiseSpeed * .08 - this.speedBoost.envelope * 18, 10, 48),
      Phaser.Math.Clamp(1 + Math.floor(this.cruiseSpeed / 160) + (this.speedBoost.timer > 0 ? 2 : 0), 1, 5),
    );
    this.wakeEmitter.emitting = this.started && !this.gameOver;
    if (this.started && !this.gameOver) {
      this.bowDropletClock += delta;
      const dropletPeriod = Math.max(.045, .18 - this.cruiseSpeed * .00035 - this.speedBoost.envelope * .045);
      while (this.bowDropletClock >= dropletPeriod) {
        this.bowDropletClock -= dropletPeriod;
        const prowSpray = this.worldPosition(237, 20);
        const count = Phaser.Math.Clamp(1 + Math.floor(this.cruiseSpeed / 140) + (this.speedBoost.timer > 0 ? 2 : 0), 1, 5);
        this.bowSprayEmitter.explode(count, prowSpray.x, prowSpray.y);
      }
    }
    if (overdrive || surge) {
      this.barge.angularVelocity *= Math.exp(-delta * (overdrive ? 5.5 : 2.8));
      this.barge.angle *= Math.exp(-delta * (overdrive ? 2.8 : 1.35));
    }
    this.trailClock += delta;
    if (this.trailClock >= .16) {
      this.trailClock = 0;
      const stackPos = this.worldPosition(-212, -66);
      this.smokeEmitter.explode(1, stackPos.x, stackPos.y);
      if (Math.random() < 0.42 || activeBoostRatio > 0) {
        this.sparkEmitter.explode(1, stackPos.x, stackPos.y - 4);
      }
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
    this.updateSectorBlend(delta);
    this.renderWorld(delta);
    if (this.started) {
      this.hudTimer += rawDelta;
      if (this.hudTimer >= 0.1) {
        this.hudTimer = 0;
        this.emitHud();
        const danger = Math.abs(this.barge.angle) >= TIP_ANGLE * 0.77;
        if (danger !== this.lastDangerState) {
          this.lastDangerState = danger;
          this.scene.get('UiScene')?.events.emit('danger', danger);
        }
      }
    }
  }

  private renderWorld(dt = 0): void {
    this.renderSpeedLines(dt);
    if (this.blockFallOffsets.size) {
      for (const [block, fall] of this.blockFallOffsets) {
        if (!this.blocks.includes(block)) { this.blockFallOffsets.delete(block); continue; }
        fall.velocity += 46 * dt;
        fall.offset = Math.min(0, fall.offset + fall.velocity * dt);
        if (fall.offset >= 0) this.blockFallOffsets.delete(block);
      }
    }
    this.weldSeamFlash = Math.max(0, this.weldSeamFlash - dt * 1.8);
    const boatY = this.barge.y ?? this.riverSurfaceY - 24;
    const visualAngle = this.barge.angle + this.planingPitch + this.swellRock;
    this.bargeVisual.setPosition(this.bargeX, boatY + this.swellLift).setRotation(visualAngle);
    const boostEnv = this.speedBoost.envelope;
    const activeBoostRatio = boostRatio(this.speedBoost);
    const speedFactor = Phaser.Math.Clamp((this.cruiseSpeed - 90) / 220, 0.15, 1.35);

    this.bowWakeRibbon.setVisible(false).setAlpha(0);

    // Feathered stern thruster plume anchored at the riveted nozzle exit, behind hull & foreground lava
    const visualBoost = Phaser.Math.Clamp(boostEnv, 0, 1);
    if (this.gameOver) {
      this.thrusterFlameOuter.setVisible(false);
      this.thrusterFlameInner.setVisible(false);
      for (const ember of this.thrusterEmbers) { ember.age = ember.life; ember.sprite.setVisible(false); }
    } else {
      const nozzle = this.worldPosition(-289, 7);
      const dampedTilt = Phaser.Math.Clamp(visualAngle * 0.25, -Math.PI / 30, Math.PI / 30);
      const speedNorm = Phaser.Math.Clamp((speedFactor - 0.15) / 1.2, 0, 1);
      const cruiseLen = this.started ? Phaser.Math.Linear(54, 60, speedNorm) : 34;
      const baseLen = Phaser.Math.Clamp((cruiseLen + 52 * visualBoost) * this.worldScale, 34, 104);
      const outerHeight = 30 * this.worldScale;
      const t = this.visualTime;
      const outerFlickerX = 0.98 + 0.10 * Math.sin(t * 30 + 0.7);
      const outerFlickerY = 0.94 + 0.12 * Math.sin(t * 37);
      const innerFlicker = 0.9 + 0.1 * Math.sin(t * 55) + 0.06 * Math.cos(t * 91);
      const texW = this.thrusterFlameOuter.width;
      const texH = this.thrusterFlameOuter.height;

      this.thrusterFlameOuter
        .setVisible(true)
        .setPosition(nozzle.x, nozzle.y)
        .setRotation(dampedTilt)
        .setAlpha(Math.min(0.65, 0.48 + visualBoost * 0.15 + speedNorm * 0.04))
        .setScale(
          Math.min(1.45, (baseLen / texW) * outerFlickerX),
          Math.min(1.45, (outerHeight / texH) * outerFlickerY),
        );
      this.setTintCached(this.thrusterFlameOuter, 0xFF6B00);
      this.thrusterFlameInner
        .setVisible(true)
        .setPosition(nozzle.x, nozzle.y)
        .setRotation(dampedTilt + Math.sin(t * 39) * 0.015)
        .clearTint()
        .setAlpha(0.82 + 0.18 * (0.5 + 0.5 * Math.sin(t * 47)))
        .setScale(
          Math.min(1.45, (baseLen * 0.45 * innerFlicker) / texW),
          Math.min(1.45, (outerHeight * 0.6 * (0.9 + 0.1 * Math.sin(t * 63))) / texH),
        );

      this.thrusterEmberClock -= dt;
      if (this.thrusterEmberClock <= 0) {
        this.thrusterEmberClock = 0.034 - visualBoost * 0.008;
        const ember = this.thrusterEmbers.find((entry) => entry.age >= entry.life);
        if (ember) {
          const backAngle = Math.PI + dampedTilt;
          const spread = outerHeight * 0.5;
          const lateral = (Math.random() - 0.5) * spread;
          const dirX = Math.cos(backAngle), dirY = Math.sin(backAngle);
          const speed = (120 + Math.random() * 90) * (1 + visualBoost * 0.45);
          const jitter = (Math.random() - 0.5) * 0.3;
          ember.sprite
            .setVisible(true)
            .setPosition(nozzle.x + dirX * 2 - dirY * lateral, nozzle.y + dirY * 2 + dirX * lateral)
            .setRotation(backAngle + jitter)
            .setTint(Math.random() < 0.5 ? 0xFFE066 : 0xFF8A1E);
          ember.age = 0;
          ember.life = 0.16 + Math.random() * 0.12;
          ember.vx = Math.cos(backAngle + jitter) * speed;
          ember.vy = Math.sin(backAngle + jitter) * speed;
        }
      }
      const nozzleDirX = Math.cos(Math.PI + dampedTilt), nozzleDirY = Math.sin(Math.PI + dampedTilt);
      for (const ember of this.thrusterEmbers) {
        if (ember.age >= ember.life) { ember.sprite.setVisible(false); continue; }
        ember.age += dt;
        if (ember.age >= ember.life) { ember.sprite.setVisible(false); continue; }
        const x = ember.sprite.x + ember.vx * dt;
        const y = ember.sprite.y + ember.vy * dt;
        const behind = (x - nozzle.x) * nozzleDirX + (y - nozzle.y) * nozzleDirY;
        if (behind > 120) { ember.age = ember.life; ember.sprite.setVisible(false); continue; }
        const remaining = 1 - ember.age / ember.life;
        ember.sprite
          .setPosition(x, y)
          .setAlpha(Math.pow(remaining, 1.4) * (0.6 + visualBoost * 0.35))
          .setScale(0.16 + remaining * 0.24, 0.18 + remaining * 0.26);
      }
    }

    // Dynamic hull details: pulsing furnace vents/portholes, boiler hearth, and diegetic Boost Charge Strip
    this.hullDynamicClock += dt;
    if (this.hullDynamicDirty || this.hullDynamicClock >= .1) {
    this.hullDynamicDirty = false;
    this.hullDynamicClock = 0;
    this.hullDynamicGraphics.clear();
    const boilerHeat = Phaser.Math.Clamp(0.35 + speedFactor * 0.3 + boostEnv * 0.35 + (this.elapsed < this.overdriveUntil ? 0.25 : 0), 0.25, 1);
    const ventPulse = 0.7 + 0.3 * Math.sin(this.visualTime * (6 + boilerHeat * 8));
    // Boiler window glow (local x: -203, y: -32)
    this.hullDynamicGraphics.fillStyle(0xFF6B2B, 0.72 * boilerHeat * ventPulse).fillCircle(-203, -32, 9);
    this.hullDynamicGraphics.fillStyle(0xFFE066, 0.9 * boilerHeat * ventPulse).fillCircle(-203, -32, 5);
    // Three side furnace portholes (local x: -99, -27, +45, y: +15)
    for (let i = 0; i < 3; i += 1) {
      const px = -99 + i * 72;
      const pPulse = 0.65 + 0.35 * Math.sin(this.visualTime * 7 + i * 1.1);
      this.hullDynamicGraphics.fillStyle(0xFF5A00, 0.78 * boilerHeat * pPulse).fillCircle(px, 15, 6.5);
      this.hullDynamicGraphics.fillStyle(0xFFD166, 0.92 * boilerHeat * pPulse).fillCircle(px, 15, 3.5);
    }
    // Diegetic horizontal Boost Charge Strip embedded along side armor band (local x: -136, y: -8, w: 258, h: 5)
    const stripX = -136, stripY = -8, stripW = 258, stripH = 5;
    if (activeBoostRatio > 0.005) {
      const fillW = Math.max(4, stripW * activeBoostRatio);
      this.hullDynamicGraphics.fillStyle(0x38BDF8, 0.95).fillRect(stripX, stripY, fillW, stripH);
      this.hullDynamicGraphics.fillStyle(0xFFE066, 0.95).fillRect(stripX + fillW * 0.45, stripY, fillW * 0.55, stripH);
      this.hullDynamicGraphics.fillStyle(0xFFFFFF, 0.95).fillRect(stripX + Math.max(0, fillW - 4), stripY, 4, stripH);
    } else {
      this.hullDynamicGraphics.fillStyle(0x38BDF8, 0.22).fillRect(stripX, stripY + 1, stripW, 3);
    }
    }

    this.bargeVisual.setDepth(3);
    const loadRatio = hullLoadRatio(this.blocks, this.criticalMass()), warning = loadRatio >= HULL_WARNING_RATIO;
    this.updateHullSizzle(dt, loadRatio);
    const unbalanced = loadRatio >= AMBIENT.waterlineLoadWarn || Math.abs(this.barge.angle) >= Phaser.Math.DegToRad(AMBIENT.waterlineTiltWarnDeg);
    const reflectionAlpha = Phaser.Math.Clamp(0.14 + speedFactor * 0.12 + boostEnv * 0.4 + this.swellIntensity * 0.06, 0, 0.72);
    this.waterlineReflection.setPosition(this.bargeX, this.riverSurfaceY + 10 + Math.sin(this.visualTime * 1.7) * 2);
    this.setAlphaIfChanged(this.waterlineReflection, reflectionAlpha);
    if (unbalanced !== this.waterlineWarnTint) {
      this.waterlineWarnTint = unbalanced;
      if (unbalanced) this.waterlineReflection.setTint(0xC2645A); else this.waterlineReflection.clearTint();
    }
    const beaconPosition = this.worldPosition(-LAYOUT.bargeWidth * .34, -17);
    this.loadBeacon.setPosition(beaconPosition.x, beaconPosition.y).setVisible(warning);
    this.setAlphaIfChanged(this.loadBeacon, warning ? .5 + .5 * Math.sin(this.visualTime * 16) : 0);
    const targetCol = this.targetColumn();
    const deckSurfaceY = -LAYOUT.bargeHeight / 2 + 43;
    const ghostStackHeight = this.columnVisualHeight(targetCol);
    const ghostPosition = this.worldPosition(cellCenterX(targetCol), deckSurfaceY - ghostStackHeight - BLOCK_HEIGHT / 2);
    this.crane.setPosition(this.rigX, this.craneRailY).setRotation(0);
    this.heldBlockSprite.setRotation(0);
    this.hammer.setPosition(this.rigX, this.hammer.y).setRotation(0);
    this.drawHammerPistons();
    this.blockSprites.forEach((sprite, index) => sprite.setVisible(index < this.blocks.length - (this.dropInProgress ? 1 : 0)));
    this.renderRowHeights.fill(0);
    for (const block of this.blocks) {
      const slot = block.col * GRID_ROWS + block.row;
      if (slot >= 0 && slot < this.renderRowHeights.length) this.renderRowHeights[slot] += this.blockVisualHeight(block);
    }
    for (let col = 0; col < GRID_COLUMNS; col += 1) {
      let below = 0;
      const start = col * GRID_ROWS;
      for (let row = 0; row < GRID_ROWS; row += 1) {
        const slot = start + row;
        this.renderColumnBelow[slot] = below;
        below += this.renderRowHeights[slot];
      }
    }
    for (let index = 0; index < this.blocks.length; index += 1) {
      const block = this.blocks[index];
      if (this.dropInProgress && index === this.blocks.length - 1) continue;
      const position = this.worldBlockPosition(block, this.blockPositionScratch[index], this.renderColumnBelow[block.col * GRID_ROWS + block.row]);
      const fall = this.blockFallOffsets.get(block);
      const sprite = this.blockSprites[index];
      sprite.setTexture(isForgedIngot(block) ? this.ingotTexture(block) : this.blockTexture(block.color))
        .setDisplaySize(BLOCK_WIDTH * this.worldScale, this.blockVisualHeight(block) * this.worldScale)
        .setPosition(position.x, position.y + (fall?.offset ?? 0) * BLOCK_ROW_STEP * this.worldScale).setRotation(visualAngle).setVisible(true);
    }

    // Keep aiming geometry cached until its snapped position or match state changes.
    const bracket = 15 * this.worldScale, bx = ghostPosition.x, by = ghostPosition.y;
    const laneTop = this.craneRailY + 134;
    const wouldMatch = this.currentColor === GOLD_FLUX_COLOR ? this.blocks.length > 0 : dropWouldMatch(this.blocks, targetCol, COLORS.indexOf(this.currentColor as typeof COLORS[number]));
    const tutorialAim = !this.firstDeckBlock;
    const snappedX = Math.round(bx / 2) * 2, snappedY = Math.round(by / 2) * 2, snappedCraneX = Math.round(this.rigX / 2) * 2;
    const aimDirty = snappedX !== this.aimLastX || snappedY !== this.aimLastY || snappedCraneX !== this.aimLastCraneX || wouldMatch !== this.aimLastMatch || tutorialAim !== this.aimLastTutorial;
    if (aimDirty) {
    this.aimGraphics.clear();
    this.aimLastX = snappedX; this.aimLastY = snappedY; this.aimLastCraneX = snappedCraneX; this.aimLastMatch = wouldMatch; this.aimLastTutorial = tutorialAim;
    const laserColor = wouldMatch ? 0xFBBF24 : 0x38BDF8;
    this.aimGraphics.lineStyle(2, laserColor, 0.68);
    const dashLen = 8 * this.worldScale;
    const gapLen = 6 * this.worldScale;
    const laserBottom = by - 14 * this.worldScale;
    for (let y = laneTop; y < laserBottom; y += dashLen + gapLen) {
      this.aimGraphics.lineBetween(this.rigX, y, this.rigX, Math.min(y + dashLen, laserBottom));
    }

    if (tutorialAim) this.aimGraphics.lineStyle(2.5, 0x38BDF8, .75).strokeCircle(bx, by, 30 * this.worldScale);
    this.aimGraphics.lineStyle(2.5, wouldMatch ? 0xFBBF24 : 0x38BDF8, .95);
    this.aimGraphics.lineBetween(bx - bracket, by - bracket, bx - 4, by - bracket); this.aimGraphics.lineBetween(bx - bracket, by - bracket, bx - bracket, by - 4);
    this.aimGraphics.lineBetween(bx + bracket, by - bracket, bx + 4, by - bracket); this.aimGraphics.lineBetween(bx + bracket, by - bracket, bx + bracket, by - 4);
    this.aimGraphics.lineBetween(bx - bracket, by + bracket, bx - 4, by + bracket); this.aimGraphics.lineBetween(bx - bracket, by + bracket, bx - bracket, by + 4);
    this.aimGraphics.lineBetween(bx + bracket, by + bracket, bx + 4, by + bracket); this.aimGraphics.lineBetween(bx + bracket, by + bracket, bx + bracket, by + 4);
    this.aimGraphics.fillStyle(wouldMatch ? 0xFBBF24 : 0x38BDF8, .95).fillCircle(bx, by, 2.5 * this.worldScale);
    if (wouldMatch) {
      this.aimGraphics.lineStyle(3.5 * this.worldScale, 0xFBBF24, .85).strokeCircle(bx, by, 34 * this.worldScale);
    }
    }
    this.setAlphaIfChanged(this.aimGraphics, wouldMatch ? .84 + .14 * Math.sin(this.visualTime * 10) : .92);
    if (wouldMatch) { this.matchText.setPosition(bx, by - 38 * this.worldScale).setVisible(true); this.setAlphaIfChanged(this.matchText, .8 + .2 * Math.sin(this.visualTime * 10)); }
    else this.matchText.setVisible(false);
    this.ghostSprite.setTexture(this.ghostTexture(this.currentColor))
      .setDisplaySize(BLOCK_WIDTH * this.worldScale, BLOCK_HEIGHT * this.worldScale).setPosition(ghostPosition.x, ghostPosition.y)
      .setRotation(visualAngle).setAlpha(.38).setVisible(true);
    if (this.weldPrompt?.active) {
      const cluster = this.cachedClusters[0];
      if (cluster) {
        const seam = this.worldBlockPosition(cluster[0]);
        this.weldPrompt.setPosition(seam.x + 76 * this.worldScale, seam.y - 32);
      } else { this.weldPrompt.destroy(); this.weldPrompt = undefined; }
    }
    const heatRatio = Phaser.Math.Clamp(this.autoDropRemaining / Math.max(.01, this.autoDropDuration), 0, 1);
    const hot = this.autoDropRemaining <= .7;
    this.heatFill.setSize(74 * heatRatio, 3).setFillStyle(heatRatio < .25 ? 0xff3b3b : heatRatio < .5 ? 0xffb800 : 0xff8a24);
    this.setAlphaIfChanged(this.heatFill, hot ? .65 + .35 * Math.sin(this.visualTime * 18) : 1);
    this.heatGlow.setVisible(true);
    this.setAlphaIfChanged(this.heatGlow, hot ? .72 + .28 * Math.sin(this.visualTime * 18) : .22 + .08 * Math.sin(this.visualTime * 5));
    if (hot) {
      this.setTintCached(this.heldBlockSprite, Math.sin(this.visualTime * 20) > 0 ? 0xff6a21 : 0xffffff);
      this.heldBlockWasTinted = true;
      this.setAlphaIfChanged(this.heldBlockSprite, .72 + .28 * Math.sin(this.visualTime * 20));
    } else {
      if (this.heldBlockWasTinted) { this.heldBlockSprite.clearTint(); this.tintCache.delete(this.heldBlockSprite); this.heldBlockWasTinted = false; }
      this.setAlphaIfChanged(this.heldBlockSprite, 1);
    }
    const menuOpen = Boolean((this.scene.get('UiScene') as import('./uiScene').UiScene | undefined)?.isMenuOpen);
    let seamCount = 0;
    this.weldArcClock += dt;
    if (menuOpen) { this.plasmaGraphics.clear(); this.weldArcsVisible = false; }
    const redrawWeldArcs = !menuOpen && this.hasValidWeld && (!this.weldArcsVisible || this.weldArcClock >= .1);
    if (redrawWeldArcs) { this.plasmaGraphics.clear(); this.weldArcClock = 0; this.weldArcsVisible = true; }
    else if (!this.hasValidWeld && this.weldArcsVisible) { this.plasmaGraphics.clear(); this.weldArcsVisible = false; }
    if (this.hasValidWeld && !menuOpen) {
      const pulse = Math.min(1.3, .72 + .28 * Math.sin(this.visualTime * 8) + this.weldSeamFlash * .55);
      for (const cluster of this.cachedClusters) for (const block of cluster) for (const next of cluster) {
        if (!((block.col + 1 === next.col && block.row === next.row) || (block.row + 1 === next.row && block.col === next.col))) continue;
        const horizontal = block.row === next.row;
        const p1 = this.worldBlockPosition(block), p2 = this.worldBlockPosition(next);
        const mx = (p1.x + p2.x) / 2, my = (p1.y + p2.y) / 2;
        const seam = this.weldSeams[seamCount++];
        seam.setPosition(mx, my).setRotation(visualAngle + (horizontal ? Math.PI / 2 : 0))
          .setDisplaySize((horizontal ? BLOCK_HEIGHT : BLOCK_WIDTH) * this.worldScale * .78, 8 * this.worldScale)
          .setAlpha(pulse).setVisible(!menuOpen);
        if (redrawWeldArcs) {
          const jitter = Math.sin(this.visualTime * 47 + seamCount * 3) * 8;
          this.plasmaGraphics.lineStyle(4, 0xffffff, .95).lineBetween(p1.x, p1.y, mx + jitter, my - jitter);
          this.plasmaGraphics.lineStyle(2, 0xffe066, .95).lineBetween(mx + jitter, my - jitter, p2.x, p2.y);
        }
      }
    }
    for (let index = seamCount; index < this.weldSeams.length; index += 1) this.weldSeams[index].setVisible(false);
    this.lavaTile.setDepth(2);
  }  private worldPosition(localX: number, localY: number, out?: { x: number; y: number }): { x: number; y: number } {
    const visualAngle = this.barge.angle + this.planingPitch + this.swellRock;
    const cos = Math.cos(visualAngle), sin = Math.sin(visualAngle);
    const pivotY = this.bargeVisual?.y ?? BARGE_CENTER_Y;
    const point = out ?? { x: 0, y: 0 };
    point.x = this.bargeX + (localX * cos - localY * sin) * this.worldScale;
    point.y = pivotY + (localX * sin + localY * cos) * this.worldScale;
    return point;
  }
  private blockVisualHeight(block: Pick<Block, 'welded'>): number {
    return BLOCK_HEIGHT * (block.welded === true ? INGOT_VISUAL_HEIGHT_SCALE : 1);
  }
  private columnVisualHeight(col: number, belowRow = Number.POSITIVE_INFINITY): number {
    let height = 0;
    for (const block of this.blocks) {
      if (block.col === col && block.row < belowRow) height += this.blockVisualHeight(block);
    }
    return height;
  }
  private worldBlockPosition(cell: Pick<Block, 'col' | 'row'> & Partial<Pick<Block, 'welded'>>, out?: { x: number; y: number }, belowHeight?: number): { x: number; y: number } {
    const deckSurfaceY = -LAYOUT.bargeHeight / 2 + 43;
    const height = this.blockVisualHeight(cell);
    const below = belowHeight ?? this.columnVisualHeight(cell.col, cell.row);
    return this.worldPosition(cellCenterX(cell.col), deckSurfaceY - below - height / 2, out);
  }
  private targetColumn(): number { return Phaser.Math.Clamp(Math.round((this.aimTargetX - this.baseAnchorX) / (CELL_SIZE * this.worldScale) + (GRID_COLUMNS - 1) / 2), 0, GRID_COLUMNS - 1); }
  private deckSlotWorldX(col: number, row: number): number {
    const deckSurfaceY = -LAYOUT.bargeHeight / 2 + 43;
    return this.worldPosition(cellCenterX(col), deckSurfaceY - row * BLOCK_ROW_STEP - BLOCK_HEIGHT / 2).x;
  }
  private craneAimTargetX(): number {
    const col = this.targetColumn();
    const nominalX = this.baseAnchorX + cellCenterX(col) * this.worldScale;
    const liveRearX = this.deckSlotWorldX(0, 0);
    const liveFrontX = this.deckSlotWorldX(GRID_COLUMNS - 1, 0);
    if (col === 0) {
      const delta = liveRearX - nominalX;
      return Math.abs(delta) <= CRANE_EDGE_DEADZONE_PX ? nominalX : liveRearX;
    }
    if (col === GRID_COLUMNS - 1) {
      const delta = liveFrontX - nominalX;
      return Math.abs(delta) <= CRANE_EDGE_DEADZONE_PX ? nominalX : liveFrontX;
    }
    return Phaser.Math.Clamp(nominalX, Math.min(liveRearX, liveFrontX), Math.max(liveRearX, liveFrontX));
  }
}
