import Phaser from 'phaser';
import { BARGE_CENTER_X, BARGE_CENTER_Y, BLOCK_HEIGHT, BLOCK_ROW_STEP, BLOCK_WIDTH, BUFFS, CELL_SIZE, COLORS, COLORS_UNLOCK_AT, GAME_HEIGHT, GAME_WIDTH, GRID_COLUMNS, GRID_ROWS, HAMMER_COOLDOWN, HIT_STOP_MS, LAYOUT, PALETTE, PHYSICS, SHAKE_MS, STORAGE_BEST_KEY, TIP_ANGLE, VFX, WAVE_WELDS } from './config';
import { audio } from './audio';
import { blocksAt, cellCenterX, findWeldClusters, stepBarge, type Block, type BargeState, weldBlocks } from './physics';
import { gameplayStart, gameplayStop, requestRewardedAd } from './portal';

export class GameScene extends Phaser.Scene {
  private blocks: Block[] = [];
  private barge: BargeState = { angle: 0, angularVelocity: 0 };
  private started = false;
  private gameOver = false;
  private wavePaused = false;
  private elapsed = 0;
  private visualTime = 0;
  private magmaBurstClock = 0;
  private smashClock = 0;
  private score = 0;
  private welds = 0;
  private combo = 1;
  private best = 0;
  private doubleUntil = 0;
  private buoyancy = PHYSICS.buoyancy;
  private centerPull: number = PHYSICS.centerPull;
  private cooldownScale = 1;
  private revived = false;
  private doubledScore = false;
  private craneX = BARGE_CENTER_X + CELL_SIZE / 2;
  private aimX = BARGE_CENTER_X + CELL_SIZE / 2;
  private currentColor: string = COLORS[0];
  private hasValidWeld = false;
  private dropInProgress = false;
  private colorBag: string[] = [];
  private gfx!: Phaser.GameObjects.Graphics;
  private magma!: Phaser.GameObjects.Graphics;
  private magmaGlow!: Phaser.GameObjects.Graphics;
  private bargeVisual!: Phaser.GameObjects.Container;
  private crane!: Phaser.GameObjects.Container;
  private hammer!: Phaser.GameObjects.Container;
  private gridGraphics!: Phaser.GameObjects.Graphics;
  private bargeHull!: Phaser.GameObjects.Graphics;
  private blockSprites: Phaser.GameObjects.Image[] = [];
  private ghostSprite!: Phaser.GameObjects.Image;
  private sparkEmitter!: Phaser.GameObjects.Particles.ParticleEmitter;
  private emberEmitter!: Phaser.GameObjects.Particles.ParticleEmitter;
  private hitStopMs = 0;

  public constructor() { super('GameScene'); }

  public create(): void {
    this.tweens.killAll();
    this.time.removeAllEvents();
    for (const event of ['smash', 'retry', 'revive', 'doubleScore', 'buff', 'mute', 'requestHud']) this.events.off(event);
    this.input.off('pointermove'); this.input.off('pointerdown');
    this.input.keyboard?.off('keydown', this.onKeyDown, this);
    this.blocks = []; this.barge = { angle: 0, angularVelocity: 0 };
    this.started = false; this.gameOver = false; this.wavePaused = false;
    this.elapsed = 0; this.visualTime = 0; this.magmaBurstClock = 0; this.smashClock = 0;
    this.score = 0; this.welds = 0; this.combo = 1; this.doubleUntil = 0;
    this.buoyancy = PHYSICS.buoyancy; this.centerPull = PHYSICS.centerPull; this.cooldownScale = 1;
    this.revived = false; this.doubledScore = false; this.aimX = BARGE_CENTER_X + CELL_SIZE / 2; this.craneX = BARGE_CENTER_X + CELL_SIZE / 2;
    this.currentColor = COLORS[0]; this.colorBag = []; this.hasValidWeld = false; this.dropInProgress = false; this.hitStopMs = 0;
    this.cameras.main.setBackgroundColor(PALETTE.BG_OBSIDIAN);
    this.cameras.main.setZoom(1); this.cameras.main.resetFX();
    try { this.best = Number(globalThis.localStorage?.getItem(STORAGE_BEST_KEY) ?? 0) || 0; } catch { this.best = 0; }
    this.drawFoundry();
    this.magma = this.add.graphics();
    this.magmaGlow = this.add.graphics().setBlendMode(Phaser.BlendModes.ADD).setDepth(2);
    this.gridGraphics = this.add.graphics().setDepth(8);
    this.bargeVisual = this.add.container(BARGE_CENTER_X, LAYOUT.bargeY);
    this.bargeHull = this.add.graphics(); this.bargeVisual.add(this.bargeHull);
    this.crane = this.add.container(this.craneX, LAYOUT.craneY);
    this.drawCrane();
    this.hammer = this.add.container(BARGE_CENTER_X, LAYOUT.hammerY).setDepth(8);
    this.drawHammer();
    this.gfx = this.add.graphics().setDepth(7);
    this.createBlockTextures();
    this.blockSprites = Array.from({ length: GRID_COLUMNS * GRID_ROWS }, () => this.add.image(0, 0, `block-${COLORS[0]}`).setDepth(6).setVisible(false));
    this.ghostSprite = this.add.image(0, 0, `block-${COLORS[0]}`).setDepth(5).setAlpha(0.28).setVisible(false);
    if (!this.textures.exists('foundry-spark')) {
      const spark = this.make.graphics({ x: 0, y: 0 });
      spark.fillStyle(0xffffff, 1).fillCircle(4, 4, 4); spark.generateTexture('foundry-spark', 8, 8); spark.destroy();
    }
    this.sparkEmitter = this.add.particles(0, 0, 'foundry-spark', {
      lifespan: { min: VFX.sparkLifeMin, max: VFX.sparkLifeMax }, speed: { min: VFX.sparkSpeedMin, max: VFX.sparkSpeedMax },
      angle: { min: 205, max: 335 }, gravityY: VFX.sparkGravityY, scale: { start: VFX.sparkScaleStart, end: VFX.sparkScaleEnd },
      alpha: { start: 1, end: 0 }, tint: [...VFX.sparkTint], blendMode: 'ADD', emitting: false,
    }).setDepth(11);
    this.emberEmitter = this.add.particles(0, 0, 'foundry-spark', {
      x: { min: 280, max: 1000 }, y: { min: 560, max: 610 },
      lifespan: { min: 1800, max: 3200 }, speedY: { min: -100, max: -28 }, speedX: { min: -16, max: 16 },
      scale: { start: 0.55, end: 0 }, alpha: { start: 0.8, end: 0 }, tint: [0xffd166, 0xff4d1a, 0xffffff],
      blendMode: 'ADD', frequency: 55, quantity: 1,
    }).setDepth(2);
    this.scene.launch('UiScene');
    this.events.on('smash', () => this.smash());
    this.events.on('retry', () => this.retry());
    this.events.on('revive', () => void this.revive());
    this.events.on('doubleScore', () => void this.doubleScore());
    this.events.on('buff', (id: string) => this.applyBuff(id));
    this.events.on('mute', () => { audio.toggleMuted(); this.emitHud(); });
    this.events.on('requestHud', () => this.emitHud());
    this.input.keyboard?.on('keydown', this.onKeyDown, this);
    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      if (pointer.y < LAYOUT.lavaY && !this.gameOver) this.aimX = this.snapAim(pointer.x);
    });
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      audio.unlock();
      if (this.gameOver) return;
      if (pointer.button === 2) { this.smash(); return; }
      if (pointer.y >= 70 && pointer.y < LAYOUT.lavaY) {
        this.aimX = this.snapAim(pointer.x);
        this.craneX = this.aimX;
        this.beginRun();
        this.dropBlock();
      }
    });
    this.input.mouse?.disableContextMenu();
    this.renderWorld();
    this.emitHud();
  }

  private drawFoundry(): void {
    const bg = this.add.graphics();
    bg.fillStyle(0x0d0e14, 1).fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
    for (const [x, width] of [[0, 260], [1020, 260]]) {
      bg.fillStyle(0x171d27, 1).fillRect(x, 0, width, 605);
      bg.fillStyle(0x26313f, 1).fillRect(x + 16, 0, 12, 605);
      bg.fillStyle(0x10151e, 0.9).fillRect(x + width - 32, 0, 16, 605);
      for (let y = 30; y < 600; y += 52) {
        bg.fillStyle(0x303d4c, 1).fillRect(x + 35, y, width - 70, 7);
        bg.fillStyle(0x11151d, 0.8).fillRect(x + 35, y + 7, width - 70, 5);
        for (const rx of [x + 48, x + width - 48]) {
          bg.fillStyle(0xb8c4d2, 0.8).fillCircle(rx, y + 3, 3);
          bg.fillStyle(0x687789, 1).fillCircle(rx - 1, y + 2, 1);
        }
      }
    }
    bg.fillStyle(0x2b3543, 1).fillRect(258, 0, 16, 605).fillRect(1006, 0, 16, 605);
    bg.fillStyle(0x11151d, 1).fillRect(270, 0, 3, 605).fillRect(1007, 0, 3, 605);
    bg.lineStyle(8, 0x303d4c, 0.95).lineBetween(260, 0, 260, 148).lineBetween(1020, 0, 1020, 148);
    bg.lineStyle(7, 0x526071, 0.9).lineBetween(260, 148, 1020, 148);
    bg.lineStyle(3, 0xb8c4d2, 0.72).lineBetween(272, 141, 1008, 141);
    bg.fillStyle(0x11151d, 1).fillRoundedRect(270, 134, 740, 28, 7);
    bg.fillStyle(0xb8c4d2, 0.7).fillRect(280, 139, 720, 3);
    for (const x of [286, 994]) {
      bg.fillStyle(0x394554, 1).fillRoundedRect(x - 18, 505, 36, 34, 5);
      bg.fillStyle(0xff4d1a, 0.95).fillTriangle(x - 12, 539, x + 12, 539, x, 605);
      bg.fillStyle(0xffd166, 0.7).fillTriangle(x - 5, 543, x + 5, 543, x, 601);
      for (const ry of [514, 530]) bg.fillStyle(0xb8c4d2, 0.8).fillCircle(x - 11, ry, 2).fillCircle(x + 11, ry, 2);
    }
    const glow = this.add.graphics().setBlendMode(Phaser.BlendModes.ADD).setDepth(1);
    glow.fillStyle(0xff4d1a, 0.035).fillCircle(BARGE_CENTER_X, 470, 340);
    glow.fillStyle(0xffb800, 0.025).fillCircle(BARGE_CENTER_X, 500, 250);
  }
  private createBlockTextures(): void {
    for (const color of COLORS) {
      const key = `block-${color}`;
      if (this.textures.exists(key)) continue;
      const hex = Number.parseInt(color.slice(1), 16);
      const rgb = Phaser.Display.Color.IntegerToColor(hex);
      const highlight = Phaser.Display.Color.GetColor(Math.min(255, rgb.red + 55), Math.min(255, rgb.green + 55), Math.min(255, rgb.blue + 55));
      const shadow = Phaser.Display.Color.GetColor(Math.max(0, rgb.red - 58), Math.max(0, rgb.green - 58), Math.max(0, rgb.blue - 58));
      const g = this.make.graphics({ x: 0, y: 0 });
      g.fillStyle(0x11151d, 1).fillRoundedRect(0, 0, BLOCK_WIDTH, BLOCK_HEIGHT, 7);
      g.fillStyle(0x526071, 1).fillRoundedRect(2, 2, BLOCK_WIDTH - 4, BLOCK_HEIGHT - 4, 6);
      g.fillGradientStyle(highlight, highlight, hex, hex, 1, 1, 1, 1).fillRoundedRect(5, 5, BLOCK_WIDTH - 10, BLOCK_HEIGHT - 10, 5);
      g.fillStyle(0xffffff, 0.12).fillRoundedRect(7, 7, BLOCK_WIDTH - 14, 11, 4);
      g.fillStyle(0xffffff, 0.24).fillRoundedRect(8, 7, BLOCK_WIDTH - 16, 6, 3);
      g.fillStyle(0x07101a, 0.25).fillRoundedRect(8, 17, BLOCK_WIDTH - 16, 25, 4);
      g.fillStyle(hex, 0.28).fillRoundedRect(8, 16, BLOCK_WIDTH - 16, 27, 5);
      g.fillStyle(hex, 0.56).fillRoundedRect(11, 19, BLOCK_WIDTH - 22, 19, 4);
      g.fillGradientStyle(hex, hex, shadow, shadow, 0, 0, 0.35, 0.35).fillRoundedRect(10, 27, BLOCK_WIDTH - 20, 13, 4);
      g.lineStyle(1, 0xffffff, 0.42).strokeRoundedRect(4, 4, BLOCK_WIDTH - 8, BLOCK_HEIGHT - 8, 5);
      g.fillStyle(0xb8c4d2, 0.8).fillCircle(7, 7, 1.5).fillCircle(BLOCK_WIDTH - 7, 7, 1.5);
      g.fillStyle(0x11151d, 0.8).fillCircle(7, BLOCK_HEIGHT - 7, 1.5).fillCircle(BLOCK_WIDTH - 7, BLOCK_HEIGHT - 7, 1.5);
      g.generateTexture(key, BLOCK_WIDTH, BLOCK_HEIGHT); g.destroy();
    }
  }
  private drawCrane(): void {
    this.crane.removeAll(true);
    const g = this.add.graphics();
    g.fillStyle(0x1e2430, 1).fillRoundedRect(-55, -15, 110, 27, 6).fillRect(-42, -8, 84, 5);
    g.lineStyle(2, 0x8290a3, 0.7).strokeRoundedRect(-55, -15, 110, 27, 6);
    g.lineStyle(4, 0xffb800, 0.8).lineBetween(0, 12, 0, 27);
    this.crane.add(g);
    this.crane.add(this.add.image(0, 51, `block-${this.currentColor}`));
    this.crane.setDepth(9);
  }
  private drawHammer(): void {
    const g = this.add.graphics();
    g.fillStyle(0x11151d, 1).fillRoundedRect(-252, -50, 504, 14, 5);
    g.fillStyle(0x8290a3, 1).fillRoundedRect(-268, -45, 16, 52, 4).fillRoundedRect(252, -45, 16, 52, 4);
    g.fillStyle(0xb8c4d2, 0.9).fillRoundedRect(-264, -42, 5, 46, 2).fillRoundedRect(256, -42, 5, 46, 2);
    g.fillStyle(0x394554, 1).fillRoundedRect(-230, -17, 460, 38, 8);
    g.fillStyle(0x526071, 1).fillRoundedRect(-216, -13, 432, 24, 5);
    g.fillStyle(0xb8c4d2, 0.9).fillRoundedRect(-210, -12, 420, 4, 2);
    g.fillStyle(0x171d27, 1).fillRoundedRect(-230, 14, 460, 10, 3);
    g.lineStyle(2, 0x11151d, 1).strokeRoundedRect(-230, -17, 460, 38, 8);
    for (let x = -218; x < 220; x += 24) {
      g.fillStyle(0xffb800, 0.95).fillTriangle(x, 23, x + 12, 23, x + 7, 15);
      g.fillStyle(0x11151d, 1).fillTriangle(x + 12, 23, x + 24, 23, x + 19, 15);
    }
    for (const x of [-219, 219]) g.fillStyle(0xff4d1a, 0.8).fillCircle(x, 2, 4);
    this.hammer.add(g);
  }

  private beginRun(): void {
    if (this.started) return;
    this.started = true; gameplayStart(); this.emitHud();
  }
  private onKeyDown(event: KeyboardEvent): void {
    audio.unlock();
    if (this.gameOver) { if (event.code === 'Space' || event.code === 'Enter') this.retry(); return; }
    if (event.code === 'KeyM') { this.events.emit('mute'); return; }
    if (event.code === 'ArrowLeft' || event.code === 'KeyA') { this.beginRun(); this.aimX = this.snapAim(this.aimX - CELL_SIZE); }
    if (event.code === 'ArrowRight' || event.code === 'KeyD') { this.beginRun(); this.aimX = this.snapAim(this.aimX + CELL_SIZE); }
    if (event.code === 'ArrowDown' || event.code === 'KeyS') { this.beginRun(); this.dropBlock(); }
    if (event.code === 'Space' || event.code === 'ArrowUp' || event.code === 'KeyW') this.smash();
  }
  private snapAim(x: number): number {
    const col = Phaser.Math.Clamp(Math.round((x - BARGE_CENTER_X) / CELL_SIZE + (GRID_COLUMNS - 1) / 2), 0, GRID_COLUMNS - 1);
    return BARGE_CENTER_X + cellCenterX(col);
  }
  private chooseColor(): string {
    const unlocked = COLORS.filter((_, index) => this.welds >= COLORS_UNLOCK_AT[index]);
    if (!this.colorBag.length) this.colorBag = Phaser.Utils.Array.Shuffle([...unlocked, ...unlocked]);
    return this.colorBag.pop() ?? unlocked[0];
  }
  private dropBlock(): void {
    if (this.gameOver || this.wavePaused || this.dropInProgress) return;
    if (!this.started) { this.started = true; gameplayStart(); }
    const col = this.targetColumn();
    const row = this.blocks.filter((block) => block.col === col).length;
    if (row >= GRID_ROWS) { this.finishRun(); return; }
    const color = this.currentColor;
    this.blocks.push({ col, row, color, colorIndex: COLORS.indexOf(color as typeof COLORS[number]), mass: PHYSICS.standardMass });
    this.hasValidWeld = findWeldClusters(this.blocks).length > 0;
    const landed = this.worldBlockPosition({ col, row });
    const falling = this.add.image(this.craneX, LAYOUT.craneY + 51, `block-${color}`).setDepth(10);
    this.dropInProgress = true;
    this.currentColor = this.chooseColor(); this.drawCrane(); this.renderWorld(); this.emitHud();
    this.tweens.add({ targets: falling, x: landed.x, y: landed.y, duration: 250, ease: 'Quad.In', onComplete: () => {
      falling.destroy(); this.dropInProgress = false; audio.land(); this.renderWorld(); this.emitHud();
    } });
  }
  private smash(): void {
    if (this.gameOver || this.wavePaused || this.dropInProgress || !this.started || this.smashClock < HAMMER_COOLDOWN * this.cooldownScale) return;
    this.smashClock = 0;
    const clusters = findWeldClusters(this.blocks);
    this.hitStopMs = HIT_STOP_MS;
    this.cameras.main.shake(SHAKE_MS, 7 / GAME_WIDTH);
    const targetRow = Math.max(0, ...this.blocks.filter((b) => b.col === this.targetColumn()).map((b) => b.row + 1));
    const impactY = LAYOUT.bargeY - LAYOUT.bargeHeight / 2 - targetRow * BLOCK_ROW_STEP - 20;
    this.tweens.killTweensOf(this.hammer);
    this.tweens.add({ targets: this.hammer, y: impactY, duration: 110, ease: 'Quad.In', onComplete: () => {
      this.tweens.add({ targets: this.hammer, y: LAYOUT.hammerY, duration: 260, ease: 'Cubic.Out' });
    } });
    this.sparkEmitter.explode(Math.max(25, VFX.sparkCount), BARGE_CENTER_X + cellCenterX(this.targetColumn()), LAYOUT.bargeY - LAYOUT.bargeHeight / 2);
    audio.smash();
    const result = weldBlocks(this.blocks, this.centerPull);
    if (result.blocksWelded) {
      this.welds += result.blocksWelded;
      const scoreGain = 100 * result.blocksWelded * this.combo * (this.elapsed < this.doubleUntil ? 2 : 1);
      this.score += scoreGain;
      this.scene.get('UiScene')?.events.emit('scorePopup', scoreGain, this.combo);
      this.combo = Math.min(10, this.combo + 1); this.barge.angularVelocity -= PHYSICS.smashImpulse * this.barge.angle;
      audio.weld(this.combo); this.events.emit('weld', result.blocksWelded);
      this.sparkEmitter.explode(VFX.sparkCount * Math.min(3, result.clusters.length), BARGE_CENTER_X, LAYOUT.bargeY - LAYOUT.bargeHeight / 2 - BLOCK_ROW_STEP);
      if (Math.floor(this.welds / WAVE_WELDS) > Math.floor((this.welds - result.blocksWelded) / WAVE_WELDS)) this.showWave();
    } else {
      this.combo = 1; this.barge.angularVelocity -= PHYSICS.missImpulse * this.barge.angle;
    }
    this.hasValidWeld = findWeldClusters(this.blocks).length > 0;
    this.emitHud();
  }
  private showWave(): void {
    this.wavePaused = true; gameplayStop();
    const choices = Phaser.Utils.Array.Shuffle([...BUFFS]).slice(0, 2);
    this.scene.get('UiScene')?.events.emit('wave', choices);
  }
  private applyBuff(id: string): void {
    if (id === 'keel') this.buoyancy *= 1.15;
    if (id === 'vent') { this.barge.angle = 0; this.barge.angularVelocity = 0; this.doubleUntil = this.elapsed + 10; }
    if (id === 'clamp') this.centerPull = PHYSICS.buffPull;
    if (id === 'turbo') this.cooldownScale *= 0.75;
    this.wavePaused = false; gameplayStart(); this.emitHud();
  }

  private async revive(): Promise<void> {
    if (!this.gameOver || this.revived) return;
    const granted = await requestRewardedAd('revive'); if (!granted) return;
    this.revived = true; this.gameOver = false; this.barge.angle = 0; this.barge.angularVelocity = 0;
    this.tweens.killTweensOf(this.bargeVisual); this.bargeVisual.setY(LAYOUT.bargeY).setAlpha(1);
    this.blocks = this.blocks.filter((block) => block.row < Math.max(0, GRID_ROWS - 2));
    this.hasValidWeld = findWeldClusters(this.blocks).length > 0;
    this.scene.get('UiScene').events.emit('revived'); gameplayStart(); this.emitHud();
  }
  private async doubleScore(): Promise<void> {
    if (!this.gameOver || this.doubledScore) return;
    if (await requestRewardedAd('doubleScore')) {
      this.doubledScore = true;
      this.score *= 2; this.best = Math.max(this.best, this.score);
      try { globalThis.localStorage?.setItem(STORAGE_BEST_KEY, String(this.best)); } catch { /* keep score for this run */ }
      this.scene.get('UiScene')?.events.emit('gameover', this.score, this.best, this.revived, this.doubledScore);
    }
  }
  private retry(): void {
    this.tweens.killAll(); this.time.removeAllEvents(); this.sparkEmitter?.stop(); this.sparkEmitter?.killAll(); this.emberEmitter?.stop(); this.emberEmitter?.killAll();
    gameplayStop(); this.scene.stop('UiScene'); this.scene.restart();
  }
  private finishRun(): void {
    if (this.gameOver) return;
    this.gameOver = true; gameplayStop(); audio.fail(); this.best = Math.max(this.best, this.score);
    try { globalThis.localStorage?.setItem(STORAGE_BEST_KEY, String(this.best)); } catch { /* best score remains available for this run */ }
    this.tweens.add({ targets: this.bargeVisual, y: LAYOUT.bargeY + 40, alpha: 0.55, duration: 350, ease: 'Cubic.In' });
    this.time.delayedCall(350, () => this.scene.get('UiScene')?.events.emit('gameover', this.score, this.best, this.revived, this.doubledScore));
  }
  private emitHud(): void {
    this.hasValidWeld = findWeldClusters(this.blocks).length > 0;
    this.scene.get('UiScene')?.events.emit('hud', { score: this.score, combo: this.combo, angle: this.barge.angle, best: this.best, started: this.started, cooldown: this.smashClock / (HAMMER_COOLDOWN * this.cooldownScale), welds: this.welds, muted: audio.isMuted, nextColor: this.currentColor, hasValidWeld: this.hasValidWeld });
    this.scene.get('UiScene')?.events.emit('weldReady', this.hasValidWeld);
  }

  public update(_time: number, deltaMs: number): void {
    this.visualTime += Math.min(deltaMs / 1000, 0.05);
    const movementDelta = Math.min(deltaMs / 1000, 0.05);
    this.craneX = Phaser.Math.Linear(this.craneX, this.aimX, Math.min(1, movementDelta * 12));
    if (!this.started || this.gameOver || this.wavePaused) { this.renderWorld(); return; }
    if (this.hitStopMs > 0) { this.hitStopMs = Math.max(0, this.hitStopMs - deltaMs); this.renderWorld(); return; }
    const delta = Math.min(deltaMs / 1000, 0.05); this.elapsed += delta; this.smashClock += delta;
    if (stepBarge(this.barge, this.blocks, delta, this.buoyancy, this.elapsed)) { this.finishRun(); }
    this.magmaBurstClock += delta;
    if (Math.abs(this.barge.angle) > Phaser.Math.DegToRad(22) && this.magmaBurstClock > 0.28) {
      this.magmaBurstClock = 0;
      const side = Math.sign(this.barge.angle) || 1;
      const edge = this.worldPosition(side * LAYOUT.bargeWidth / 2, 0);
      this.sparkEmitter.explode(8, edge.x, edge.y);
    }
    this.renderWorld();
    this.scene.get('UiScene')?.events.emit('cooldown', Phaser.Math.Clamp(this.smashClock / (HAMMER_COOLDOWN * this.cooldownScale), 0, 1));
    this.emitHud();
    if (Math.abs(this.barge.angle) >= TIP_ANGLE * 0.77) this.scene.get('UiScene')?.events.emit('danger', true);
  }

  private renderWorld(): void {
    this.drawMagma();
    const angleDeg = Phaser.Math.RadToDeg(this.barge.angle);
    this.bargeVisual.setRotation(this.barge.angle); this.bargeHull.clear();
    const hull = this.bargeHull;
    hull.fillStyle(0x10151e, 1).fillRoundedRect(-LAYOUT.bargeWidth / 2, -LAYOUT.bargeHeight / 2, LAYOUT.bargeWidth, LAYOUT.bargeHeight, 10);
    hull.lineStyle(3, 0x607084, 0.9).strokeRoundedRect(-LAYOUT.bargeWidth / 2, -LAYOUT.bargeHeight / 2, LAYOUT.bargeWidth, LAYOUT.bargeHeight, 10);
    hull.fillStyle(0x1e2430, 1).fillRect(-28, 16, 56, 38);
    hull.fillStyle(0x8290a3, 0.75).fillRect(-LAYOUT.bargeWidth / 2 + 12, -LAYOUT.bargeHeight / 2 + 8, LAYOUT.bargeWidth - 24, 4);
    for (let col = 0; col < GRID_COLUMNS; col += 1) {
      const x = cellCenterX(col);
      hull.lineStyle(2, 0x8290a3, 0.42).lineBetween(x - CELL_SIZE / 2 + 2, -LAYOUT.bargeHeight / 2 + 5, x - CELL_SIZE / 2 + 2, LAYOUT.bargeHeight / 2 - 5);
      hull.lineStyle(1, 0xb8c4d2, 0.5).lineBetween(x - CELL_SIZE / 2 + 8, -LAYOUT.bargeHeight / 2 + 8, x + CELL_SIZE / 2 - 8, -LAYOUT.bargeHeight / 2 + 8);
    }
    for (const x of [-LAYOUT.bargeWidth / 2 + 20, LAYOUT.bargeWidth / 2 - 20]) {
      hull.fillStyle(0xffb800, 0.95).fillRect(x - 10, -14, 20, 28);
      hull.fillStyle(0x11151d, 1);
      for (let stripe = -12; stripe < 16; stripe += 10) hull.fillTriangle(x - 10, stripe, x - 3, stripe, x - 10, stripe + 7).fillTriangle(x + 10, stripe, x + 3, stripe, x + 10, stripe + 7);
      hull.fillStyle(0xffd166, 0.8).fillCircle(x, -12, 3).fillCircle(x, 12, 3);
    }
    const tiltPower = Phaser.Math.Clamp(Math.abs(this.barge.angle) / TIP_ANGLE, 0, 1);
    if (tiltPower > 0.015) {
      const fireSide = this.barge.angle > 0 ? -1 : 1;
      const tx = fireSide * (LAYOUT.bargeWidth / 2 - 16);
      hull.fillStyle(0xff4d1a, 0.35 + tiltPower * 0.48).fillTriangle(tx - fireSide * 8, -2, tx + fireSide * 9, -2, tx, 26 + tiltPower * 42);
      hull.fillStyle(0xffd166, 0.4 + tiltPower * 0.5).fillTriangle(tx - fireSide * 4, 0, tx + fireSide * 4, 0, tx, 18 + tiltPower * 32);
    }
    const keelColor = Math.abs(angleDeg) < 12 ? 0x38bdf8 : Math.abs(angleDeg) < 23 ? 0xffb800 : 0xff4d1a;
    const pulse = Math.abs(angleDeg) >= 23 ? 0.65 + Math.sin(this.elapsed * 12) * 0.25 : 0.9;
    hull.fillStyle(keelColor, pulse).fillRoundedRect(-LAYOUT.bargeWidth / 2 + 20, 27, LAYOUT.bargeWidth - 40, 8, 4);
    for (let col = 0; col < GRID_COLUMNS; col += 1) hull.fillStyle(0x617083, 0.45).fillRect(cellCenterX(col) - (CELL_SIZE - 3) / 2, -LAYOUT.bargeHeight / 2 - 5, CELL_SIZE - 3, 3);
    this.bargeVisual.setDepth(3);
    const targetCol = this.targetColumn();
    this.crane.setX(this.craneX);
    this.gfx.clear();
    this.blockSprites.forEach((sprite, index) => sprite.setVisible(index < this.blocks.length - (this.dropInProgress ? 1 : 0)));
    this.blocks.forEach((block, index) => {
      if (this.dropInProgress && index === this.blocks.length - 1) return;
      const localX = cellCenterX(block.col);
      const localY = -LAYOUT.bargeHeight / 2 - BLOCK_HEIGHT / 2 - block.row * BLOCK_ROW_STEP;
      const position = this.worldPosition(localX, localY);
      const { x, y } = position;
      const image = this.blockSprites[index]; image.setTexture(`block-${block.color}`).setPosition(x, y).setRotation(this.barge.angle).setVisible(true);
      if (block.welded) {
        this.gfx.lineStyle(2, 0xffb800, 0.9).lineBetween(x - 16, y, x + 16, y);
        this.gfx.fillStyle(0xffffff, 0.9).fillCircle(x - 18, y, 2).fillCircle(x + 18, y, 2);
      }
    });
    const ghostRow = this.blocks.filter((block) => block.col === targetCol).length;
    const ghostLocalX = cellCenterX(targetCol), ghostLocalY = -LAYOUT.bargeHeight / 2 - BLOCK_HEIGHT / 2 - ghostRow * BLOCK_ROW_STEP;
    const ghostPosition = this.worldPosition(ghostLocalX, ghostLocalY);
    this.ghostSprite.setTexture(`block-${this.currentColor}`).setPosition(ghostPosition.x, ghostPosition.y).setRotation(this.barge.angle).setVisible(true);
    this.drawLaser();
    this.drawWeldSeams();
  }
  private worldPosition(localX: number, localY: number): { x: number; y: number } {
    const cos = Math.cos(this.barge.angle), sin = Math.sin(this.barge.angle);
    const pivotY = this.bargeVisual?.y ?? BARGE_CENTER_Y;
    return { x: BARGE_CENTER_X + localX * cos - localY * sin, y: pivotY + localX * sin + localY * cos };
  }
  private worldBlockPosition(cell: Pick<Block, 'col' | 'row'>): { x: number; y: number } {
    return this.worldPosition(cellCenterX(cell.col), -LAYOUT.bargeHeight / 2 - BLOCK_HEIGHT / 2 - cell.row * BLOCK_ROW_STEP);
  }
  private drawLaser(): void {
    const x = BARGE_CENTER_X + cellCenterX(this.targetColumn());
    this.gridGraphics.clear(); this.gridGraphics.lineStyle(2, 0xffb800, 0.42);
    for (let y = LAYOUT.laserTop; y < LAYOUT.laserBottom; y += 18) this.gridGraphics.lineBetween(x, y, x, y + 8);
  }
  private targetColumn(): number { return Phaser.Math.Clamp(Math.round((this.aimX - BARGE_CENTER_X) / CELL_SIZE + (GRID_COLUMNS - 1) / 2), 0, GRID_COLUMNS - 1); }
  private drawWeldSeams(): void {
    const clusters = findWeldClusters(this.blocks);
    const pulse = 0.6 + Math.sin(this.elapsed * 9) * 0.28;
    this.gridGraphics.lineStyle(3, 0xffb800, pulse);
    for (const cluster of clusters) for (const block of cluster) for (const [dc, dr] of [[1, 0], [0, 1]]) {
      const next = blocksAt(this.blocks, block.col + dc, block.row + dr);
      if (next?.colorIndex === block.colorIndex) {
        const p1 = this.worldBlockPosition(block), p2 = this.worldBlockPosition(next);
        const dc = next.col - block.col, dr = next.row - block.row;
        const edgeX = dc * BLOCK_WIDTH / 2, edgeY = -dr * BLOCK_HEIGHT / 2;
        const rotate = (x: number, y: number) => ({ x: x * Math.cos(this.barge.angle) - y * Math.sin(this.barge.angle), y: x * Math.sin(this.barge.angle) + y * Math.cos(this.barge.angle) });
        const offset = rotate(edgeX, edgeY);
        const start = { x: p1.x + offset.x, y: p1.y + offset.y }, end = { x: p2.x - offset.x, y: p2.y - offset.y };
        const midX = (start.x + end.x) / 2, midY = (start.y + end.y) / 2;
        const arc = Math.sin(this.visualTime * 16 + block.col * 3 + block.row) * 3;
        this.gridGraphics.lineStyle(4, 0xffb800, pulse).lineBetween(start.x, start.y, midX + arc, midY - arc).lineBetween(midX + arc, midY - arc, end.x, end.y);
        this.gridGraphics.lineStyle(1.5, 0xffffff, 0.55 + pulse * 0.4).lineBetween(start.x, start.y, midX + arc, midY - arc).lineBetween(midX + arc, midY - arc, end.x, end.y);
        this.gridGraphics.fillStyle(0xffd166, pulse).fillCircle(midX, midY, 2 + pulse * 2);
      }
    }
  }
  private drawMagma(): void {
    this.magma.clear();
    this.magmaGlow.clear();
    this.magmaGlow.fillStyle(0xff4d1a, 0.12).fillCircle(BARGE_CENTER_X, 614, 240);
    this.magmaGlow.fillStyle(0xffd166, 0.09).fillCircle(BARGE_CENTER_X, 608, 140);
    for (const x of [286, 994]) this.magmaGlow.fillStyle(0xff4d1a, 0.11).fillCircle(x, 596, 40);
    this.magma.fillStyle(0x1c0909, 1).fillRect(0, LAYOUT.lavaY, GAME_WIDTH, GAME_HEIGHT - LAYOUT.lavaY);
    const drawLayer = (color: number, alpha: number, base: number, a: number, b: number, speed: number): void => {
      this.magma.fillStyle(color, alpha).beginPath().moveTo(0, base);
      for (let x = 0; x <= GAME_WIDTH; x += 10) this.magma.lineTo(x, base + Math.sin(x * a + this.visualTime * speed) * LAYOUT.lavaAmplitude + Math.sin(x * b - this.visualTime * speed * 0.7) * 4);
      this.magma.lineTo(GAME_WIDTH, GAME_HEIGHT).lineTo(0, GAME_HEIGHT).closePath().fillPath();
    };
    drawLayer(0x7c1d0b, 1, LAYOUT.lavaY + 16, 0.012, 0.031, 0.9);
    drawLayer(0xff4d1a, 0.95, LAYOUT.lavaY + 8, 0.018, 0.039, 1.5);
    drawLayer(0xffd166, 0.92, LAYOUT.lavaY + 2, 0.024, 0.051, 2.1);
    this.magma.lineStyle(3, 0xffffff, 0.68).beginPath();
    for (let x = 0; x <= GAME_WIDTH; x += 10) this.magma.lineTo(x, LAYOUT.lavaY + 2 + Math.sin(x * 0.024 + this.visualTime * 2.1) * LAYOUT.lavaAmplitude + Math.sin(x * 0.051 - this.visualTime * 1.47) * 4);
    this.magma.strokePath();
    for (const x0 of [286, 994]) {
      this.magma.lineStyle(14, 0xff4d1a, 0.72).beginPath().moveTo(x0, 542);
      for (let y = 542; y < LAYOUT.lavaY + 2; y += 8) this.magma.lineTo(x0 + Math.sin(y * 0.08 + this.visualTime * 3) * 2, y);
      this.magma.strokePath();
      this.magma.lineStyle(5, 0xffd166, 0.85).beginPath().moveTo(x0, 542);
      for (let y = 542; y < LAYOUT.lavaY + 2; y += 8) this.magma.lineTo(x0 + Math.sin(y * 0.08 + this.visualTime * 3) * 2, y);
      this.magma.strokePath();
    }
    this.magma.lineStyle(2, 0x9cc8d8, 0.12).beginPath();
    for (let x = 300; x < 980; x += 18) this.magma.lineTo(x, 563 + Math.sin(x * 0.07 + this.visualTime * 5) * 3);
    this.magma.strokePath();
    for (let i = 0; i < 16; i += 1) {
      const phase = (this.visualTime * (0.22 + i * 0.004) + i / 16) % 1;
      const x = 280 + (i * 97 + Math.sin(this.visualTime + i) * 28 + GAME_WIDTH) % 720;
      const y = LAYOUT.lavaY + 14 + (1 - phase) * (74 + (i % 4) * 18);
      const pulse = Math.sin(this.visualTime * 5 + i) * 0.5 + 0.5;
      this.magma.fillStyle(i % 2 ? 0xffb800 : 0xff4d1a, 0.3 + pulse * 0.55).fillCircle(x, y, 1.5 + pulse * 2.5);
    }
    for (let i = 0; i < 8; i += 1) {
      const x = 280 + (i * 97 + this.visualTime * 37) % 720, pulse = Math.max(0, Math.sin(this.visualTime * 2.4 + i * 2));
      this.magma.fillStyle(0xffb800, 0.24 + pulse * 0.5).fillCircle(x, LAYOUT.lavaY + 20 + pulse * 7, 3 + pulse * 4);
    }
  }
}
