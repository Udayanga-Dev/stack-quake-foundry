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
export const PORT_LEG_BASE = 350;
export const PORT_LEG_STEP = 100;
export const PORT_LEG_CAP = 950;
export function legDistance(portNum: number): number {
  const port = Math.max(1, Math.floor(portNum));
  return Math.min(PORT_LEG_CAP, PORT_LEG_BASE + (port - 1) * PORT_LEG_STEP);
}
export function portQuota(portNum: number): number {
  const port = Math.max(1, Math.floor(portNum));
  if (port <= 2) return 2;
  if (port <= 5) return 3;
  if (port <= 8) return 4;
  return 5;
}
export function isGrandSmelter(portNum: number): boolean {
  return portNum > 0 && portNum % 3 === 0;
}
export const GRAND_SMELTER_SCRAP_MULT = 1.5;
export const GRAND_SMELTER_SCORE_MULT = 1.5;
export const ZONE_LOOP_LENGTH = 10;
export const ZONE_SCRAP_LOOP_BONUS = 0.25;
export const PERK_MAX_STACK = 2;
export const PERK_STRIP_SECONDS = 7;
export const PERK_AUTO_COOLANT_LOAD = 0.55;
export const PERK_AUTO_COOLANT_TILT_DEG = 12;
export const PERKS = [
  { id: 'wideKeel', name: 'WIDE KEEL', short: 'KEEL +12%', desc: '+12% buoyancy stability' },
  { id: 'coolantVent', name: 'COOLANT VENT', short: 'VENT -35%', desc: 'Instant -35% load vent + 0° stabilize' },
  { id: 'magPull', name: 'MAG-PULL', short: 'MAG-PULL +', desc: 'Stronger center-mass pull on weld' },
  { id: 'overdriveAnvil', name: 'OVERDRIVE ANVIL', short: 'SCORE +25%', desc: '+25% ingot score & weld surge' },
] as const;
export type PerkId = typeof PERKS[number]['id'];
export const MUTATORS = [
  { id: 'standard', name: 'STANDARD', detail: 'NORMAL BALANCE' },
  { id: 'thermalSwell', name: 'THERMAL SWELL', detail: '8s WAVES · +20% WELD SURGE' },
  { id: 'fluxVein', name: 'FLUX VEIN', detail: '2X GOLD FLUX RATE' },
  { id: 'expressCurrent', name: 'EXPRESS CURRENT', detail: '+18% SPEED · +300 QUOTA BONUS' },
] as const;
export type MutatorId = typeof MUTATORS[number]['id'];
export const MUTATOR_FX = {
  thermalSwellInterval: 8,
  thermalSwellDuration: 4.5,
  thermalSwellIntensity: 1.45,
  thermalSwellSurge: 1.2,
  fluxVeinRate: 2,
  expressSpeed: 1.18,
  expressDropTimer: 0.9,
  expressQuotaBonus: 300,
} as const;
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
export const CRANE_SPRING_OMEGA = 22;
export const CRANE_EDGE_DEADZONE_PX = 6;
export const AUDIO = {
  landStartHz: 180, landEndHz: 95, landDuration: 0.09, landClankHz: 740,
  hammerStartHz: 110, hammerEndHz: 32, hammerDuration: 0.22, steamDuration: 0.18,
  weldBaseHz: 330, weldScale: 1.12, weldMaxCombo: 12, failStartHz: 75, failEndHz: 28,
  failDuration: 0.5, masterGain: 0.08,
  ambientBaseHz: 150, ambientSpeedHz: 260, ambientBoostHz: 420, ambientMaxHz: 900,
  ambientHumHz: 52, ambientRumbleGain: 0.045, ambientHumGain: 0.014,
  whooshStartHz: 380, whooshPeakHz: 940, whooshEndHz: 260, whooshDuration: 0.62,
  reverbSeconds: 0.3, reverbWet: 0.18,
  sectorBpm: [96, 108, 122] as const,
  musicDuckDb: 5, musicPauseCutoffHz: 280,
  warningIntervalSeconds: 1.45,
} as const;
export const VFX = {
  sparkCount: 22, sparkLifeMin: 150, sparkLifeMax: 430, sparkSpeedMin: 55, sparkSpeedMax: 230,
  sparkGravityY: 170, sparkScaleStart: 0.9, sparkScaleEnd: 0, sparkTint: [0xFFB800, 0xFF4D1A, 0xFFFFFF],
  hammerFlashMs: 95, weldFlashMs: 240,
  maxSparkPool: 16, maxAmbientSpecks: 20,
} as const;
export const COLORS_UNLOCK_AT = [0, 0, 5, 10] as const;
export const STORAGE_BEST_KEY = 'stack-quake-foundry-best';
export const BASE_CRUISE_SPEED = 110;
export const SURGE_SECONDS = 2.5;
export const SURGE_DISTANCE = 150;
export const OVERDRIVE_SECONDS = 8;
export const SLAG_GATE_INTERVAL = legDistance(1);
export const FIRST_SLAG_GATE_DISTANCE = 180;
export const PORT_GATE_SAFE_MIN = 170;
export const PORT_GATE_SAFE_MAX = 230;
export const BRIDGE_LEG_MIN_METERS = 170;
export const BRIDGE_LEG_MAX_METERS = 230;
export const BRIDGE_SPAWN_MAX_LEG_PROGRESS = 240;
export const BRIDGE_PORT_EXIT_CLEARANCE_METERS = 240;
export const BRIDGE_POST_PORT_CLEARANCE_METERS = 260;
export const BRIDGE_LONG_LEG_MIN = 650;
export const BRIDGE_LONG_LEG_FRACTIONS = [0.28, 0.62] as const;
export const BRIDGE_LONG_LEG_PORT_CLEARANCE = 220;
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
export const COMPACT_HUD_HEIGHT = 112;
export const COMPACT_HUD_UI_HEIGHT = 118;
export const PORTRAIT_CRANE_RAIL_DROP = 46;
export const PORTRAIT_RAIL_PERK_CLEARANCE = 74;
export const SMASH_ZONE_HEIGHT = 108;
export const PORTRAIT_BARGE_WIDTH_RATIO = 0.74;
export const PORTRAIT_MAX_TILT_DEG = 18;
export const PORTRAIT_BOAT_SURGE_SCALE = 0.5;
export interface ResponsiveState { width: number; height: number; isPortrait: boolean; isCompactHud: boolean; isTouchDevice: boolean; safeAreaTop: number; safeAreaBottom: number; }
let touchSeen = false;
if (typeof window !== 'undefined') window.addEventListener('touchstart', () => {
  touchSeen = true;
  window.dispatchEvent(new Event('stackquake-touchchange'));
}, { once: true, passive: true });
export function responsiveState(width: number, height: number): ResponsiveState {
  const touchPoints = typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0;
  const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  const rootStyle = typeof document !== 'undefined' ? getComputedStyle(document.documentElement) : undefined;
  const readInset = (key: string): number => Number.parseFloat(rootStyle?.getPropertyValue(key) ?? '0') || 0;
  return { width, height, isPortrait: height > width, isCompactHud: width < 720,
    isTouchDevice: touchSeen || coarse || touchPoints > 0,
    safeAreaTop: readInset('--safe-area-top'), safeAreaBottom: readInset('--safe-area-bottom') };
}
export const GOLD_FLUX_COLOR = '#FFC94A';
export const WELD_TIERS = {
  forged: { min: 2, multiplier: 1, massScale: 0.6 },
  heavy: { min: 3, multiplier: 2.5, massScale: 0.55 },
  mega: { min: 4, multiplier: 4, massScale: 0.45 },
} as const;
export const SECTOR_LENGTH = 1000;
export const SECTORS = [
  { id: 'Z1', name: 'SLAG CANAL', colors: 3, swell: 1, current: 1, scrap: 1, flux: 1, crane: 1, atmoAlpha: 0.96, horizonTint: 0xE8D2B0, skyTint: 0xD8C3A6, hazeTint: 0xEED9B8, lavaTint: 0xFFF1DC },
  { id: 'Z2', name: 'EMBER GORGE', colors: 4, swell: 1.35, current: 1.05, scrap: 1.15, flux: 1, crane: 1, atmoAlpha: 0.98, horizonTint: 0xFFD2A8, skyTint: 0xFFB87A, hazeTint: 0xFFC9A0, lavaTint: 0xFFD9B0 },
  { id: 'Z3', name: 'DEEP CORE', colors: 4, swell: 1.6, current: 1.08, scrap: 1.25, flux: 1.35, crane: 1.25, atmoAlpha: 1, horizonTint: 0xE8A0A0, skyTint: 0xC96A6A, hazeTint: 0xE0A090, lavaTint: 0xFFC0A8 },
  { id: 'Z4', name: 'SULFUR RIFT', colors: 4, swell: 1.85, current: 1.12, scrap: 1.4, flux: 2, crane: 1.05, atmoAlpha: 0.94, horizonTint: 0x5C8D8A, skyTint: 0x355E63, hazeTint: 0x9FB98C, lavaTint: 0xFFE9A0 },
  { id: 'Z5', name: 'WHITE-HEAT CALDERA', colors: 4, swell: 1.55, current: 1.22, scrap: 1.75, flux: 1.2, crane: 1.1, atmoAlpha: 0.98, horizonTint: 0x777E88, skyTint: 0x3D4650, hazeTint: 0xB8C2CC, lavaTint: 0xB8F2FF },
] as const;
export const AMBIENT = {
  hazeParallax: 0.05, farRidgeParallax: 0.14, cableParallax: 0.24,
  hazeAlphaMin: 0.05, hazeAlphaMax: 0.14,
  cableAlpha: 0.22, bucketAlpha: 0.22,
  ashCount: 12,
  sectorBlendSeconds: 5,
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
