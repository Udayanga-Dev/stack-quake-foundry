import { BLOCK_ROW_STEP, CELL_SIZE, GRID_COLUMNS, GRID_ROWS, PHYSICS, TIP_ANGLE } from './config';

export const PERK_MULTIPLIERS = {
  wideKeelStability: 1.12,
  coolantVentLoadCut: 0.35,
  magPullCenter: 1.5,
  overdriveAnvilScore: 1.25,
  overdriveAnvilSurge: 1.25,
} as const;

export interface Block { col: number; row: number; color: string; colorIndex: number; mass: number; welded?: boolean; wildcard?: boolean; tier?: number; }
export interface BargeState { angle: number; angularVelocity: number; y?: number; vy?: number; targetDraftY?: number; tiltAssistSeconds?: number; }
export interface CruiseState { distanceMeters: number; speed: number; }
export interface BoatSurgeState { offset: number; velocity: number; }
export interface SpeedBoostState { timer: number; duration: number; envelope: number; }
export interface DynamicDebris { x: number; y: number; vx: number; vy: number; rotation: number; angularVel: number; color: string; colorIndex: number; mass: number; }
export interface WeldResult { blocksWelded: number; clusters: Block[][]; }

export function cellCenterX(col: number): number { return (col - (GRID_COLUMNS - 1) / 2) * CELL_SIZE; }
/** Computes a bridge girder's static world underside Y anchored strictly to the fixed riverbed baseline. */
export function fixedBridgeUndersideY(baseLavaSurfaceY: number, clearanceRows: number, baseDeckOffset: number, rowStep = BLOCK_ROW_STEP, scale = 1): number {
  return baseLavaSurfaceY - (baseDeckOffset + clearanceRows * rowStep) * scale;
}
/** Computes the static pier footing Y deep below the lava surface. */
export function fixedPierBottomY(baseLavaSurfaceY: number, bedDepth = 120): number {
  return baseLavaSurfaceY + bedDepth;
}
export function isValidCell(col: number, row: number): boolean { return col >= 0 && col < GRID_COLUMNS && row >= 0 && row < GRID_ROWS; }
export function blocksAt(blocks: readonly Block[], col: number, row: number): Block | undefined { return blocks.find((b) => b.col === col && b.row === row); }
export function columnHeight(blocks: readonly Block[], col: number): number { return blocks.filter((b) => b.col === col).reduce((height, b) => Math.max(height, b.row + 1), 0); }
export function colorsMatch(a: Block, b: Block): boolean {
  return a.wildcard === true || b.wildcard === true || a.colorIndex === b.colorIndex;
}
export function dropWouldMatch(blocks: readonly Block[], col: number, colorIndex: number, wildcard = false): boolean {
  const row = columnHeight(blocks, col);
  return [[col - 1, row], [col + 1, row], [col, row - 1]].some(([neighborCol, neighborRow]) =>
    blocks.some((block) => block.col === neighborCol && block.row === neighborRow && (wildcard || block.wildcard === true || block.colorIndex === colorIndex)),
  );
}
export function isForgedIngot(block: Block): boolean { return block.welded === true; }
export function hullLoadRatio(blocks: readonly Block[], criticalMass: number = PHYSICS.criticalHullMass): number {
  return clampRatio(blocks.reduce((sum, block) => sum + block.mass, 0) / criticalMass, 0, 1);
}
function clampRatio(value: number, min: number, max: number): number { return Math.min(max, Math.max(min, value)); }

export function stepBoatSurge(state: BoatSurgeState, deltaSeconds: number, targetOffset: number): number {
  const dt = Math.min(deltaSeconds, .05);
  const acceleration = (targetOffset - state.offset) * PHYSICS.boatSurgeSpring - state.velocity * PHYSICS.boatSurgeDamping;
  state.velocity += acceleration * dt;
  state.offset += state.velocity * dt;
  return state.offset;
}

export function triggerSpeedBoost(state: SpeedBoostState, duration: number): void {
  state.timer = Math.max(state.timer, duration);
  state.duration = Math.max(state.duration, duration);
}

export function boostRatio(state: SpeedBoostState): number {
  return state.duration > 0 ? clampRatio(state.timer / state.duration, 0, 1) : 0;
}

export function stepSpeedBoost(state: SpeedBoostState, deltaSeconds: number): number {
  const dt = Math.min(deltaSeconds, 0.05);
  if (state.timer > 0) {
    state.timer = Math.max(0, state.timer - dt);
  }
  const ratio = boostRatio(state);
  const targetEnvelope = state.timer > 0 ? Math.min(1, ratio * 2.2) : 0;
  const rate = targetEnvelope > state.envelope ? 11 : 4.5;
  state.envelope += (targetEnvelope - state.envelope) * (1 - Math.exp(-rate * dt));
  if (state.timer <= 0 && state.envelope < 0.002) state.envelope = 0;
  return ratio;
}

export function computePlaningPitch(envelope: number, planingDeg = -1.8): number {
  return (planingDeg * Math.PI / 180) * clampRatio(envelope, 0, 1);
}

export function stepBarge(state: BargeState, blocks: readonly Block[], deltaSeconds: number, buoyancy: number = PHYSICS.buoyancy, time = 0, baseY = 0): boolean {
  // Spread cargo load through the buoyant hull; edge stacks still build a clear, gradual lean.
  const torque = blocks.reduce((sum, block) => sum + block.mass * (block.col - 3.5) * PHYSICS.gravity * 0.58, 0);
  const waveBob = Math.sin(time * 1.35) * 0.01047;
  const tiltDegrees = Math.abs(state.angle) * 180 / Math.PI;
  const gyroAssist = Math.max(0, Math.min(1, (tiltDegrees - 24) / 5));
  const acceleration = (torque - buoyancy * (state.angle - waveBob) - (PHYSICS.magmaDamping + gyroAssist * 24) * state.angularVelocity) / PHYSICS.baseInertia;
  const dt = Math.min(deltaSeconds, 0.05);
  state.angularVelocity = Math.max(-PHYSICS.angularLimit, Math.min(PHYSICS.angularLimit, state.angularVelocity + acceleration * dt));
  state.angularVelocity *= Math.exp(-gyroAssist * 3.2 * dt);
  state.angle += state.angularVelocity * dt;
  state.tiltAssistSeconds = tiltDegrees >= 24 ? (state.tiltAssistSeconds ?? 0) + dt : 0;
  const cargoMass = blocks.reduce((sum, block) => sum + block.mass, 0);
  const draft = Math.min(PHYSICS.maxBoatDraft, cargoMass * PHYSICS.boatDraftPerMass);
  const waveHeave = Math.sin(time * 1.8 + Math.sin(time * .57) * .65) * 5;
  state.targetDraftY = baseY + draft + waveHeave;
  state.y ??= state.targetDraftY;
  state.vy ??= 0;
  const verticalAcceleration = (state.targetDraftY - state.y) * PHYSICS.boatVerticalSpring - state.vy * PHYSICS.boatVerticalDamping;
  state.vy += verticalAcceleration * dt;
  state.y += state.vy * dt;
  return Math.abs(state.angle) >= TIP_ANGLE && (state.tiltAssistSeconds ?? 0) >= 1.5;
}

export function applyLandingImpulse(state: BargeState, impactMomentum: number, column: number): void {
  state.vy = (state.vy ?? 0) + Math.min(150, impactMomentum * .11);
  state.angularVelocity += (column - (GRID_COLUMNS - 1) / 2) * impactMomentum * .000035;
}

export function stepDebris(body: DynamicDebris, deltaSeconds: number, gravity = PHYSICS.debrisGravity): void {
  const dt = Math.min(deltaSeconds, .05);
  body.vy += gravity * dt;
  body.x += body.vx * dt;
  body.y += body.vy * dt;
  body.rotation += body.angularVel * dt;
  body.vx *= Math.exp(-.18 * dt);
  body.angularVel *= Math.exp(-.12 * dt);
}

export function stepCruise(state: CruiseState, deltaSeconds: number, overdrive: boolean, surge: boolean, speedScale = 1): number {
  state.speed = 110 + Math.min(115, Math.sqrt(state.distanceMeters) * 2.1);
  if (surge) state.speed *= 1.7;
  if (overdrive) state.speed *= 2;
  state.speed *= speedScale;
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
        if (colorsMatch(candidate, current) && Math.abs(candidate.col - current.col) + Math.abs(candidate.row - current.row) === 1) {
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
      const tier = cluster.length >= 4 ? 3 : cluster.length === 3 ? 2 : 1;
      const massScale = tier === 3 ? 0.45 : tier === 2 ? 0.55 : 0.6;
      anchor.mass = totalMass * massScale;
      anchor.tier = tier;
      anchor.welded = true;
      anchor.wildcard = false;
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
