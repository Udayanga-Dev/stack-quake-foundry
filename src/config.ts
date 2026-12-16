export const GAME_WIDTH = 900;
export const GAME_HEIGHT = 1200;
export const GRID_COLUMNS = 8;
export const GRID_ROWS = 12;
export const CELL_SIZE = 48;
export const TIP_ANGLE = 0.5236;

export const PALETTE = {
  BG_OBSIDIAN: '#0D0E14',
  STEEL_DARK: '#1E2430',
  MAGMA_ORANGE: '#FF4D1A',
  WELD_GOLD: '#FFB800',
  COBALT: '#38BDF8',
  TITANIUM: '#A855F7',
  JADE_BRONZE: '#10B981',
  CRIMSON_IRON: '#F43F5E',
} as const;

export const PHYSICS = {
  gravity: 1.45,
  buoyancy: 14,
  magmaDamping: 4.2,
  baseInertia: 3.2,
} as const;
