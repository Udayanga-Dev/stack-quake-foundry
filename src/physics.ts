import { CELL_SIZE, GRID_COLUMNS, GRID_ROWS, PHYSICS, TIP_ANGLE } from './config';

export interface Block {
  readonly col: number;
  readonly row: number;
  readonly color: string;
  readonly mass: number;
}

export interface BargeState {
  angle: number;
  angularVelocity: number;
}

export function cellCenterX(col: number): number {
  return (col - (GRID_COLUMNS - 1) / 2) * CELL_SIZE;
}

export function isValidCell(col: number, row: number): boolean {
  return col >= 0 && col < GRID_COLUMNS && row >= 0 && row < GRID_ROWS;
}

export function stepBarge(state: BargeState, blocks: readonly Block[], deltaSeconds: number): boolean {
  const torque = blocks.reduce((sum, block) => sum + block.mass * (block.col - 3.5) * PHYSICS.gravity, 0);
  const acceleration = (torque - PHYSICS.buoyancy * state.angle - PHYSICS.magmaDamping * state.angularVelocity) / PHYSICS.baseInertia;
  state.angularVelocity += acceleration * deltaSeconds;
  state.angle += state.angularVelocity * deltaSeconds;
  return Math.abs(state.angle) >= TIP_ANGLE || blocks.some((block) => block.row >= GRID_ROWS);
}
