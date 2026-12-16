import { BLOCK_ROW_STEP, CELL_SIZE, GRID_COLUMNS, GRID_ROWS, PHYSICS, TIP_ANGLE } from './config';

export interface Block { col: number; row: number; color: string; colorIndex: number; mass: number; welded?: boolean; }
export interface BargeState { angle: number; angularVelocity: number; }
export interface CruiseState { distanceMeters: number; speed: number; }
export interface WeldResult { blocksWelded: number; clusters: Block[][]; }

export function cellCenterX(col: number): number { return (col - (GRID_COLUMNS - 1) / 2) * CELL_SIZE; }
export function isValidCell(col: number, row: number): boolean { return col >= 0 && col < GRID_COLUMNS && row >= 0 && row < GRID_ROWS; }
export function blocksAt(blocks: readonly Block[], col: number, row: number): Block | undefined { return blocks.find((b) => b.col === col && b.row === row); }
export function columnHeight(blocks: readonly Block[], col: number): number { return blocks.filter((b) => b.col === col).reduce((height, b) => Math.max(height, b.row + 1), 0); }

export function stepBarge(state: BargeState, blocks: readonly Block[], deltaSeconds: number, buoyancy = PHYSICS.buoyancy, time = 0): boolean {
  // Spread cargo load through the buoyant hull; edge stacks still build a clear, gradual lean.
  const torque = blocks.reduce((sum, block) => sum + block.mass * (block.col - 3.5) * PHYSICS.gravity * 0.58, 0);
  const waveBob = Math.sin(time * 1.35) * 0.01047;
  const acceleration = (torque - buoyancy * (state.angle - waveBob) - PHYSICS.magmaDamping * state.angularVelocity) / PHYSICS.baseInertia;
  const dt = Math.min(deltaSeconds, 0.05);
  state.angularVelocity = Math.max(-PHYSICS.angularLimit, Math.min(PHYSICS.angularLimit, state.angularVelocity + acceleration * dt));
  state.angle += state.angularVelocity * dt;
  return Math.abs(state.angle) >= TIP_ANGLE || blocks.some((block) => block.row >= GRID_ROWS);
}

export function stepCruise(state: CruiseState, deltaSeconds: number, overdrive: boolean, surge: boolean): number {
  state.speed = 110 + Math.min(115, Math.sqrt(state.distanceMeters) * 2.1);
  if (surge) state.speed *= 1.7;
  if (overdrive) state.speed *= 2;
  const travelled = state.speed * deltaSeconds * 0.12;
  state.distanceMeters += travelled;
  return travelled;
}

export function settleBlocks(blocks: Block[]): void {
  for (let col = 0; col < GRID_COLUMNS; col += 1) {
    const stack = blocks.filter((b) => b.col === col).sort((a, b) => a.row - b.row);
    stack.forEach((block, row) => { block.row = row; });
  }
}

export function findWeldClusters(blocks: readonly Block[]): Block[][] {
  const unseen = new Set(blocks.map((block) => block));
  const clusters: Block[][] = [];
  while (unseen.size) {
    const seed = unseen.values().next().value as Block;
    unseen.delete(seed);
    const queue = [seed];
    const cluster = [seed];
    while (queue.length) {
      const current = queue.pop()!;
      for (const candidate of [...unseen]) {
        if (candidate.colorIndex === current.colorIndex && Math.abs(candidate.col - current.col) + Math.abs(candidate.row - current.row) === 1) {
          unseen.delete(candidate); queue.push(candidate); cluster.push(candidate);
        }
      }
    }
    if (cluster.length >= 2) clusters.push(cluster);
  }
  return clusters;
}

export function weldBlocks(blocks: Block[], pull: number = PHYSICS.centerPull): WeldResult {
  const clusters = findWeldClusters(blocks);
  const weldedSet = new Set(clusters.flat());
  if (clusters.length) {
    for (const cluster of clusters) {
      const anchor = cluster.reduce((lowest, block) => block.row < lowest.row || (block.row === lowest.row && Math.abs(block.col - 3.5) < Math.abs(lowest.col - 3.5)) ? block : lowest);
      const totalMass = cluster.reduce((sum, block) => sum + block.mass, 0);
      cluster.slice(1).forEach((block) => { const index = blocks.indexOf(block); if (index >= 0) blocks.splice(index, 1); });
      anchor.mass = Math.max(PHYSICS.ingotMass, totalMass * PHYSICS.ingotMass / cluster.length);
      anchor.welded = true;
    }
  }
  settleBlocks(blocks);
  if (clusters.length) {
    const moves: Array<[Block, number]> = [];
    const outerBlocks = blocks.filter((block) => Math.abs(block.col - 3.5) >= 1.5).sort((a, b) => Math.abs(b.col - 3.5) - Math.abs(a.col - 3.5));
    const moveLimit = Math.ceil(outerBlocks.length * Math.min(1, pull));
    for (const block of outerBlocks) {
      if (moves.length >= moveLimit) break;
      const inwardCol = block.col < 3.5 ? block.col + 1 : block.col - 1;
      if (!blocksAt(blocks, inwardCol, block.row)) moves.push([block, inwardCol]);
    }
    for (const [block, col] of moves) { block.col = col; }
    settleBlocks(blocks);
  }
  return { blocksWelded: weldedSet.size, clusters };
}

export function cellScreenPosition(col: number, row: number, originY: number): { x: number; y: number } {
  return { x: cellCenterX(col), y: originY - (row + 0.5) * BLOCK_ROW_STEP };
}

export function gridOccupancy(blocks: readonly Block[]): number { return blocks.length / (GRID_COLUMNS * GRID_ROWS); }
