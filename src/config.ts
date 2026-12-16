export const GAME_WIDTH = 900;
export const GAME_HEIGHT = 1200;
export const BARGE_CENTER_X = 450;
export const GRID_COLUMNS = 8;
export const GRID_ROWS = 12;
export const CELL_SIZE = 62;
export const BLOCK_WIDTH = 58;
export const BLOCK_HEIGHT = 50;
export const HITBOX_SCALE = 0.92;
export const TIP_ANGLE = 0.5236;
export const DROP_MIN_SECONDS = 1.15;
export const DROP_BASE_SECONDS = 2.6;
export const DROP_RAMP_PER_SECOND = 0.012;
export const HAMMER_COOLDOWN = 0.65;
export const HIT_STOP_MS = 65;
export const SHAKE_MS = 150;
export const CAMERA_ZOOM_MIN = 0.86;
export const WAVE_WELDS = 5;
export const COLORS = ['#38BDF8', '#A855F7', '#10B981', '#F43F5E'] as const;
export const PALETTE = {
  BG_OBSIDIAN: '#0D0E14', STEEL_DARK: '#1E2430', MAGMA_ORANGE: '#FF4D1A', WELD_GOLD: '#FFB800',
  COBALT: '#38BDF8', TITANIUM: '#A855F7', JADE_BRONZE: '#10B981', CRIMSON_IRON: '#F43F5E',
  TEXT: '#F2F5FA', MUTED: '#AAB4C5', STABLE: '#38BDF8', CAUTION: '#FFB800', DANGER: '#FF4D1A',
} as const;
export const PHYSICS = {
  gravity: 1.15, buoyancy: 26, magmaDamping: 7.5, baseInertia: 3.2, standardMass: 1,
  ingotMass: 1.6, smashImpulse: 0.65, missImpulse: 0.18, centerPull: 1, buffPull: 1,
  blockFriction: 0.92, angularLimit: 2.2,
} as const;
export const LAYOUT = {
  bargeY: 812, bargeWidth: 496, bargeHeight: 46, gridY: 789, craneY: 205, hammerY: 145,
  lavaY: 1040, lavaAmplitude: 12, gridPadding: 14, keelY: 880,
  dropXMin: 170, dropXMax: 730, laserTop: 175, laserBottom: 760,
} as const;
export const AUDIO = {
  landStartHz: 180, landEndHz: 95, landDuration: 0.09, landClankHz: 740,
  hammerStartHz: 110, hammerEndHz: 32, hammerDuration: 0.22, steamDuration: 0.18,
  weldBaseHz: 330, weldScale: 1.12, weldMaxCombo: 12, failStartHz: 75, failEndHz: 28,
  failDuration: 0.5, masterGain: 0.08,
} as const;
export const VFX = {
  sparkCount: 22, sparkLifeMin: 150, sparkLifeMax: 430, sparkSpeedMin: 55, sparkSpeedMax: 230,
  sparkGravityY: 170, sparkScaleStart: 0.9, sparkScaleEnd: 0, sparkTint: [0xFFB800, 0xFF4D1A, 0xFFFFFF],
  hammerFlashMs: 95, weldFlashMs: 240,
} as const;
export const COLORS_UNLOCK_AT = [0, 0, 5, 10] as const;
export const BUFFS = [
  { id: 'keel', title: 'WIDE KEEL', detail: '+15% buoyancy' },
  { id: 'vent', title: 'COOLANT VENT', detail: 'Level + 2x score' },
  { id: 'clamp', title: 'MAG-CLAMP', detail: 'Stronger inward pull' },
  { id: 'turbo', title: 'TURBO ANVIL', detail: '-25% cooldown' },
] as const;
export const STORAGE_BEST_KEY = 'stack-quake-foundry-best';
