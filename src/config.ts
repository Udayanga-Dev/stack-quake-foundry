export const GAME_WIDTH = 1280;
export const GAME_HEIGHT = 720;
export const BARGE_CENTER_X = 640;
export const BARGE_CENTER_Y = 515;
export const GRID_COLUMNS = 8;
export const GRID_ROWS = 8;
export const MAX_STACK_ROWS = 8;
export const CELL_SIZE = 66;
export const BLOCK_WIDTH = 66;
export const BLOCK_HEIGHT = 50;
export const INGOT_VISUAL_HEIGHT_SCALE = 0.72;
export const BLOCK_ROW_STEP = 48;
export const HITBOX_SCALE = 0.92;
export const MAX_TILT_DEG = 30;
export const TIP_ANGLE = MAX_TILT_DEG * Math.PI / 180;
export const DROP_MIN_SECONDS = 1.15;
export const DROP_BASE_SECONDS = 2.6;
export const DROP_RAMP_PER_SECOND = 0.012;
export const HAMMER_COOLDOWN = 0.65;
export const DROP_ACCELERATION = 3400;
export const DROP_DURATION_MS = 110;
export const INPUT_BUFFER_MS = 120;
export const KEY_REPEAT_MS = 140;
export const PORT_INTERVAL = 500;
export const RAW_CRATE_VALUE = 50;
export const FORGED_INGOT_VALUE = 250;
export const AUTO_DROP_START_SECONDS = 2.8;
export const ONBOARDING_DROP_SECONDS = 4.2;
export const ONBOARDING_DISTANCE = 250;
export const AUTO_DROP_MIN_SECONDS = 1.35;
export const AUTO_DROP_RAMP_DISTANCE = 2500;
export const HULL_CRITICAL_MASS = 16;
export const HULL_WARNING_RATIO = 0.78;
export const SHAKE_MS = 150;
export const COLORS = ['#00B4D8', '#A855F7', '#10B981', '#F43F5E'] as const;
export const PALETTE = {
  BG_OBSIDIAN: '#090C15', STEEL_DARK: '#1B2230', STEEL_PLATE: '#1B2230', STEEL_BEVEL: '#334155', STEEL_SHADOW: '#111722',
  MAGMA_ORANGE: '#FF6B2B', WELD_GOLD: '#FFE066', MOLTEN_GOLD: '#F59E0B',
  COBALT: '#00B4D8', TITANIUM: '#A855F7', JADE_BRONZE: '#10B981', CRIMSON_IRON: '#F43F5E',
  TEXT: '#F2F5FA', MUTED: '#AAB4C5', STABLE: '#38BDF8', CAUTION: '#FFB800', DANGER: '#FF4D1A',
} as const;
export const PHYSICS = {
  gravity: 1.10, buoyancy: 33.04, magmaDamping: 9.2, baseInertia: 3.2, standardMass: 1,
  ingotMass: 0.6, criticalHullMass: HULL_CRITICAL_MASS, smashImpulse: 0.65, missImpulse: 0.18, centerPull: 1,
  blockFriction: 0.92, angularLimit: 2.2,
  boatDraftPerMass: 2.8, maxBoatDraft: 40, boatVerticalSpring: 8.5, boatVerticalDamping: 4.6,
  boatSurgeSpring: 96, boatSurgeDamping: 18,
  debrisGravity: 980, gateDebrisMinX: -440, gateDebrisMaxX: -240,
} as const;
export const LAYOUT = {
  bargeY: BARGE_CENTER_Y, bargeWidth: 590, bargeHeight: 136, deckOffset: -25, gridY: 493, craneY: 88, hammerY: 138,
  lavaY: 605, lavaAmplitude: 8, gridPadding: 14, keelY: 545,
  dropXMin: BARGE_CENTER_X - (GRID_COLUMNS - 1) * CELL_SIZE / 2,
  dropXMax: BARGE_CENTER_X + (GRID_COLUMNS - 1) * CELL_SIZE / 2,
  laserTop: 176, laserBottom: 438,
} as const;
export const AUDIO = {
  landStartHz: 180, landEndHz: 95, landDuration: 0.09, landClankHz: 740,
  hammerStartHz: 110, hammerEndHz: 32, hammerDuration: 0.22, steamDuration: 0.18,
  weldBaseHz: 330, weldScale: 1.12, weldMaxCombo: 12, failStartHz: 75, failEndHz: 28,
  failDuration: 0.5, masterGain: 0.08,
  ambientBaseHz: 150, ambientSpeedHz: 260, ambientBoostHz: 420, ambientMaxHz: 900,
  ambientHumHz: 52, ambientRumbleGain: 0.045, ambientHumGain: 0.014,
  whooshStartHz: 380, whooshPeakHz: 940, whooshEndHz: 260, whooshDuration: 0.62,
  reverbSeconds: 0.55, reverbWet: 0.18,
  sectorBpm: [96, 108, 122] as const,
  musicDuckDb: 5, musicPauseCutoffHz: 280,
  warningIntervalSeconds: 1.45,
} as const;
export const VFX = {
  sparkCount: 22, sparkLifeMin: 150, sparkLifeMax: 430, sparkSpeedMin: 55, sparkSpeedMax: 230,
  sparkGravityY: 170, sparkScaleStart: 0.9, sparkScaleEnd: 0, sparkTint: [0xFFB800, 0xFF4D1A, 0xFFFFFF],
  hammerFlashMs: 95, weldFlashMs: 240,
} as const;
export const COLORS_UNLOCK_AT = [0, 0, 5, 10] as const;
export const STORAGE_BEST_KEY = 'stack-quake-foundry-best';
export const BASE_CRUISE_SPEED = 110;
export const SURGE_SECONDS = 2.5;
export const SURGE_DISTANCE = 150;
export const OVERDRIVE_SECONDS = 8;
export const SLAG_GATE_INTERVAL = PORT_INTERVAL;
export const FIRST_SLAG_GATE_DISTANCE = 180;
export const PORT_GATE_SAFE_MIN = 170;
export const PORT_GATE_SAFE_MAX = 230;
export const BRIDGE_LEG_MIN_METERS = 170;
export const BRIDGE_LEG_MAX_METERS = 230;
export const BRIDGE_SPAWN_MAX_LEG_PROGRESS = 240;
export const BRIDGE_PORT_EXIT_CLEARANCE_METERS = 240;
export const BRIDGE_POST_PORT_CLEARANCE_METERS = 260;
export const LANDMARK_OFFSCREEN_EXIT_PX = 120;
export const PORT_AHEAD_ALERT_METERS = 120;
export const BRIDGE_BASE_DECK_OFFSET = 74;
export const BRIDGE_PIER_BED_DEPTH = 120;
export const BOAT_SURGE_LUNGE_PX = 72;
export const BOAT_SURGE_RECOVERY_SECONDS = 1.8;
export const BOAT_WAVE_SURGE_PX = 12;
export const BOAT_PLANING_PITCH_DEG = -1.8;
export const BOOST_CAMERA_ZOOM = 0.965;
export const BOOST_SPEED_MULTIPLIER = 1.7;
export const MAX_BOOST_MULTIPLIER = 2.0;
export const HUD_HEIGHT = 76;
export const AD_RAIL_HEIGHT = 48;
export const GOLD_FLUX_COLOR = '#FFC94A';
export const WELD_TIERS = {
  forged: { min: 2, multiplier: 1, massScale: 0.6 },
  heavy: { min: 3, multiplier: 2.5, massScale: 0.55 },
  mega: { min: 4, multiplier: 4, massScale: 0.45 },
} as const;
export const SECTOR_LENGTH = 1000;
export const SECTORS = [
  { id: 'S1', name: 'SLAG CANAL', colors: 3, swell: 1, current: 1, horizonTint: 0xEEF4FC, skyTint: 0xD9E4F2, hazeTint: 0xEAF1FB, lavaTint: 0xFFFFFF },
  { id: 'S2', name: 'EMBER GORGE', colors: 4, swell: 1.35, current: 1.08, horizonTint: 0xFFE9D2, skyTint: 0xFFDFC2, hazeTint: 0xFFE2C8, lavaTint: 0xFFE7CE },
  { id: 'S3', name: 'DEEP CORE', colors: 4, swell: 1.7, current: 1.16, horizonTint: 0xFFD8CE, skyTint: 0xFFC8B8, hazeTint: 0xFFCEB6, lavaTint: 0xFFDAC0 },
] as const;
export const AMBIENT = {
  hazeParallax: 0.05, farRidgeParallax: 0.14, cableParallax: 0.24,
  hazeAlphaMin: 0.05, hazeAlphaMax: 0.14,
  cableAlpha: 0.22, bucketAlpha: 0.22,
  ashCount: 14,
  sectorBlendSeconds: 4.5,
  portMoodRange: PORT_AHEAD_ALERT_METERS, portMoodAlpha: 0.16, portMoodBlend: 1.15,
  boostHazeAlpha: 0.12, boostHazeLift: 18,
  dangerVignetteAlpha: 0.34, dangerVignetteBlend: 4.5,
  weldPulseMs: 150,
  swellInterval: 40, swellDuration: 9,
  emberFrequency: 55, swellEmberFrequency: 20,
  waterlineLoadWarn: 0.75, waterlineTiltWarnDeg: 21,
} as const;
export const STORAGE_SCRAP_KEY = 'stack-quake-foundry-scrap';
export const STORAGE_SFX_MUTED_KEY = 'stack-quake-foundry-sfx-muted';
export const STORAGE_MUSIC_MUTED_KEY = 'stack-quake-foundry-music-muted';
export const STORAGE_HULLS_KEY = 'stack-quake-foundry-unlocked-hulls';
export const STORAGE_SELECTED_HULL_KEY = 'stack-quake-foundry-selected-hull';
export const HULLS = [
  { id: 'standard', name: 'Standard Barge', cost: 0, stability: 1, maxLoad: 1, boost: 1, weldPush: 1 },
  { id: 'wide', name: 'Wide-Keel Tanker', cost: 250, stability: 1.18, maxLoad: 1.18, boost: 1, weldPush: 1 },
  { id: 'ironclad', name: 'Ironclad Twin-Jet', cost: 600, stability: 1, maxLoad: 1, boost: 1.2, weldPush: 1.1 },
] as const;
export type HullId = typeof HULLS[number]['id'];
export const BRIDGE_RECOIL_PX = 48;
export const ENVIRONMENT_OFFSCREEN_BUFFER = 160;
export const ENVIRONMENT_SCROLL_FACTOR = 2.1;
export const ENV_PX_PER_METER = ENVIRONMENT_SCROLL_FACTOR / 0.12;
