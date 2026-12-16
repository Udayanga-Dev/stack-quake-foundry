import Phaser from 'phaser';
import { BARGE_CENTER_X, BLOCK_HEIGHT, BLOCK_WIDTH, BUFFS, CAMERA_ZOOM_MIN, CELL_SIZE, COLORS, COLORS_UNLOCK_AT, GAME_HEIGHT, GAME_WIDTH, GRID_COLUMNS, GRID_ROWS, HAMMER_COOLDOWN, HIT_STOP_MS, LAYOUT, PALETTE, PHYSICS, SHAKE_MS, STORAGE_BEST_KEY, TIP_ANGLE, VFX, WAVE_WELDS } from './config';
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
  private craneX = GAME_WIDTH / 2;
  private currentColor: string = COLORS[0];
  private colorBag: string[] = [];
  private gfx!: Phaser.GameObjects.Graphics;
  private magma!: Phaser.GameObjects.Graphics;
  private bargeVisual!: Phaser.GameObjects.Container;
  private crane!: Phaser.GameObjects.Container;
  private hammer!: Phaser.GameObjects.Container;
  private gridGraphics!: Phaser.GameObjects.Graphics;
  private bargeHull!: Phaser.GameObjects.Graphics;
  private blockSprites: Phaser.GameObjects.Image[] = [];
  private sparkEmitter!: Phaser.GameObjects.Particles.ParticleEmitter;
  private hitStopMs = 0;
  private touchDropPending = false;

  public constructor() { super('GameScene'); }

  public create(): void {
    this.cameras.main.setBackgroundColor(PALETTE.BG_OBSIDIAN);
    try { this.best = Number(globalThis.localStorage?.getItem(STORAGE_BEST_KEY) ?? 0) || 0; } catch { this.best = 0; }
    this.drawFoundry();
    this.magma = this.add.graphics();
    this.gridGraphics = this.add.graphics();
    this.bargeVisual = this.add.container(BARGE_CENTER_X, LAYOUT.bargeY);
    this.bargeHull = this.add.graphics(); this.bargeVisual.add(this.bargeHull);
    this.crane = this.add.container(this.craneX, LAYOUT.craneY);
    this.drawCrane();
    this.hammer = this.add.container(BARGE_CENTER_X, LAYOUT.hammerY).setDepth(8);
    this.drawHammer();
    this.gfx = this.add.graphics().setDepth(7);
    this.createBlockTextures();
    this.blockSprites = Array.from({ length: GRID_COLUMNS * GRID_ROWS }, () => this.add.image(0, 0, `block-${COLORS[0]}`).setDepth(6).setVisible(false));
    if (!this.textures.exists('foundry-spark')) {
      const spark = this.make.graphics({ x: 0, y: 0 });
      spark.fillStyle(0xffffff, 1).fillCircle(4, 4, 4); spark.generateTexture('foundry-spark', 8, 8); spark.destroy();
    }
    this.sparkEmitter = this.add.particles(0, 0, 'foundry-spark', {
      lifespan: { min: VFX.sparkLifeMin, max: VFX.sparkLifeMax }, speed: { min: VFX.sparkSpeedMin, max: VFX.sparkSpeedMax },
      angle: { min: 205, max: 335 }, gravityY: VFX.sparkGravityY, scale: { start: VFX.sparkScaleStart, end: VFX.sparkScaleEnd },
      alpha: { start: 1, end: 0 }, tint: [...VFX.sparkTint], blendMode: 'ADD', emitting: false,
    }).setDepth(11);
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
      if (pointer.y < 1030 && !this.gameOver) this.craneX = Phaser.Math.Clamp(pointer.x, LAYOUT.dropXMin, LAYOUT.dropXMax);
    });
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      audio.unlock();
      if (this.gameOver) return;
      if (pointer.y >= 1030 || pointer.button === 2) { this.smash(); return; }
      this.craneX = Phaser.Math.Clamp(pointer.x, LAYOUT.dropXMin, LAYOUT.dropXMax);
      const wasStarted = this.started;
      if (!wasStarted) this.beginRun();
      else if (pointer.button === 2) this.smash();
      this.touchDropPending = wasStarted;
    });
    this.input.on('pointerup', (pointer: Phaser.Input.Pointer) => {
      if (this.touchDropPending && pointer.y < 1030 && this.started && !this.gameOver) this.dropBlock();
      this.touchDropPending = false;
    });
    this.input.mouse?.disableContextMenu();
    this.renderWorld();
    this.emitHud();
  }

  private drawFoundry(): void {
    const bg = this.add.graphics();
    bg.fillStyle(0x0d0e14, 1).fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
    for (let x = 90; x <= GAME_WIDTH - 90; x += 90) {
      bg.fillStyle(0x1e2430, 0.45).fillRect(x, 0, 10, LAYOUT.lavaY);
      bg.fillStyle(0x344050, 0.4).fillRect(x - 6, 100, 22, 8);
      bg.fillStyle(0x11151d, 0.7).fillRect(x + 8, 0, 5, LAYOUT.lavaY);
      for (let y = 155; y < LAYOUT.lavaY - 40; y += 170) {
        bg.fillStyle(0x526071, 0.52).fillCircle(x + 5, y, 3);
        bg.fillStyle(0x11151d, 0.8).fillCircle(x + 5, y + 82, 3);
      }
    }
    bg.lineStyle(3, 0x344050, 0.42);
    for (let y = 220; y < LAYOUT.lavaY - 90; y += 230) {
      bg.lineBetween(0, y, 160, y + 105); bg.lineBetween(GAME_WIDTH - 160, y + 105, GAME_WIDTH, y);
    }
    for (let radius = 340; radius > 30; radius -= 35) bg.fillStyle(0xff4d1a, 0.004).fillCircle(GAME_WIDTH / 2, LAYOUT.lavaY + 14, radius);
    bg.lineStyle(2, 0x526071, 0.45).lineBetween(170, LAYOUT.craneY, 730, LAYOUT.craneY);
    bg.fillStyle(0x11151d, 0.8).fillRoundedRect(170, LAYOUT.craneY - 8, 560, 16, 6);
    bg.fillStyle(0xb8c4d2, 0.6).fillRect(180, LAYOUT.craneY - 2, 540, 3);
  }
  private createBlockTextures(): void {
    for (const color of COLORS) {
      const key = `block-${color}`;
      if (this.textures.exists(key)) continue;
      const hex = Number.parseInt(color.slice(1), 16);
      const g = this.make.graphics({ x: 0, y: 0 });
      g.fillStyle(0x11151d, 1).fillRoundedRect(0, 0, BLOCK_WIDTH, BLOCK_HEIGHT, 7);
      g.fillStyle(0x526071, 1).fillRoundedRect(2, 2, BLOCK_WIDTH - 4, BLOCK_HEIGHT - 4, 6);
      g.fillStyle(hex, 1).fillRoundedRect(5, 5, BLOCK_WIDTH - 10, BLOCK_HEIGHT - 10, 5);
      g.fillStyle(0xffffff, 0.24).fillRoundedRect(8, 7, BLOCK_WIDTH - 16, 6, 3);
      g.fillStyle(0x07101a, 0.25).fillRoundedRect(8, 17, BLOCK_WIDTH - 16, 25, 4);
      g.fillStyle(hex, 0.28).fillRoundedRect(8, 16, BLOCK_WIDTH - 16, 27, 5);
      g.fillStyle(hex, 0.56).fillRoundedRect(11, 19, BLOCK_WIDTH - 22, 19, 4);
      g.lineStyle(1, 0xffffff, 0.42).strokeRoundedRect(4, 4, BLOCK_WIDTH - 8, BLOCK_HEIGHT - 8, 5);
      g.fillStyle(0xb8c4d2, 0.8).fillCircle(7, 7, 1.5).fillCircle(BLOCK_WIDTH - 7, 7, 1.5);
      g.fillStyle(0x11151d, 0.8).fillCircle(7, BLOCK_HEIGHT - 7, 1.5).fillCircle(BLOCK_WIDTH - 7, BLOCK_HEIGHT - 7, 1.5);
      g.generateTexture(key, BLOCK_WIDTH, BLOCK_HEIGHT); g.destroy();
    }
  }
  private drawCrane(): void {
    this.crane.removeAll(true);
    const g = this.add.graphics();
    g.fillStyle(0x1e2430, 1).fillRoundedRect(-76, -24, 152, 32, 7).fillRect(-62, -17, 124, 6);
    g.lineStyle(2, 0x8290a3, 0.6).strokeRoundedRect(-76, -24, 152, 32, 7);
    g.lineStyle(4, 0xffb800, 0.7).lineBetween(0, 10, 0, 30);
    this.crane.add(g);
    this.crane.add(this.add.image(0, 43, `block-${this.currentColor}`));
    this.crane.setDepth(4);
  }
  private drawHammer(): void {
    const g = this.add.graphics();
    g.fillStyle(0x11151d, 1).fillRoundedRect(-204, -72, 408, 17, 6);
    g.fillStyle(0x8290a3, 1).fillRoundedRect(-198, -65, 18, 84, 5).fillRoundedRect(180, -65, 18, 84, 5);
    g.fillStyle(0xb8c4d2, 0.85).fillRoundedRect(-194, -63, 6, 75, 3).fillRoundedRect(184, -63, 6, 75, 3);
    g.fillStyle(0x394554, 1).fillRoundedRect(-210, -20, 420, 42, 8);
    g.fillStyle(0x526071, 1).fillRoundedRect(-198, -15, 396, 25, 5);
    g.fillStyle(0xb8c4d2, 0.9).fillRoundedRect(-194, -13, 388, 5, 3);
    g.fillStyle(0xffb800, 0.95).fillRoundedRect(-210, 17, 420, 9, 4);
    g.lineStyle(2, 0xe2e8f0, 0.8).strokeRoundedRect(-210, -20, 420, 46, 8);
    this.hammer.add(g);
  }

  private beginRun(): void {
    if (this.started) return;
    this.started = true; gameplayStart(); this.emitHud(); this.dropBlock();
  }
  private onKeyDown(event: KeyboardEvent): void {
    audio.unlock();
    if (this.gameOver) { if (event.code === 'Space' || event.code === 'Enter') this.retry(); return; }
    const wasStarted = this.started;
    if (!wasStarted && event.code !== 'KeyM') this.beginRun();
    if (event.code === 'ArrowLeft' || event.code === 'KeyA') this.craneX = Math.max(LAYOUT.dropXMin, this.craneX - CELL_SIZE);
    if (event.code === 'ArrowRight' || event.code === 'KeyD') this.craneX = Math.min(LAYOUT.dropXMax, this.craneX + CELL_SIZE);
    if ((event.code === 'ArrowDown' || event.code === 'KeyS') && wasStarted) this.dropBlock();
    if (event.code === 'Space' || event.code === 'ArrowUp' || event.code === 'KeyW') this.smash();
    if (event.code === 'KeyM') this.events.emit('mute');
  }
  private chooseColor(): string {
    const unlocked = COLORS.filter((_, index) => this.welds >= COLORS_UNLOCK_AT[index]);
    if (!this.colorBag.length) this.colorBag = Phaser.Utils.Array.Shuffle([...unlocked, ...unlocked]);
    return this.colorBag.pop() ?? unlocked[0];
  }
  private dropBlock(): void {
    if (this.gameOver || this.wavePaused) return;
    if (!this.started) { this.started = true; gameplayStart(); }
    const col = this.targetColumn();
    const row = this.blocks.filter((block) => block.col === col).length;
    if (row >= GRID_ROWS) { this.finishRun(); return; }
    const color = this.currentColor; this.blocks.push({ col, row, color, mass: PHYSICS.standardMass });
    audio.land(); this.currentColor = this.chooseColor(); this.drawCrane();
    this.emitHud();
  }
  private smash(): void {
    if (this.gameOver || this.wavePaused || !this.started || this.smashClock < HAMMER_COOLDOWN * this.cooldownScale) return;
    this.smashClock = 0;
    const clusters = findWeldClusters(this.blocks);
    this.hitStopMs = HIT_STOP_MS;
    this.cameras.main.shake(SHAKE_MS, 7 / GAME_WIDTH);
    const targetRow = Math.max(0, ...this.blocks.filter((b) => b.col === this.targetColumn()).map((b) => b.row + 1));
    const impactY = LAYOUT.bargeY - LAYOUT.bargeHeight / 2 - targetRow * CELL_SIZE - 26 - 26;
    this.tweens.killTweensOf(this.hammer);
    this.tweens.add({ targets: this.hammer, y: impactY, duration: 110, ease: 'Quad.In', onComplete: () => {
      this.tweens.add({ targets: this.hammer, y: LAYOUT.hammerY, duration: 260, ease: 'Cubic.Out' });
    } });
    this.sparkEmitter.explode(Math.max(25, VFX.sparkCount), GAME_WIDTH / 2 + cellCenterX(this.targetColumn()), LAYOUT.bargeY - LAYOUT.bargeHeight / 2);
    audio.smash();
    const result = weldBlocks(this.blocks, this.centerPull);
    if (result.blocksWelded) {
      this.welds += result.blocksWelded;
      const scoreGain = 100 * result.blocksWelded * this.combo * (this.elapsed < this.doubleUntil ? 2 : 1);
      this.score += scoreGain;
      this.scene.get('UiScene')?.events.emit('scorePopup', scoreGain, this.combo);
      this.combo = Math.min(10, this.combo + 1); this.barge.angularVelocity -= PHYSICS.smashImpulse * this.barge.angle;
      audio.weld(this.combo); this.events.emit('weld', result.blocksWelded);
      this.sparkEmitter.explode(VFX.sparkCount * Math.min(3, result.clusters.length), GAME_WIDTH / 2, LAYOUT.bargeY - LAYOUT.bargeHeight / 2 - CELL_SIZE);
      if (Math.floor(this.welds / WAVE_WELDS) > Math.floor((this.welds - result.blocksWelded) / WAVE_WELDS)) this.showWave();
    } else {
      this.combo = 1; this.barge.angularVelocity -= PHYSICS.missImpulse * this.barge.angle;
    }
    this.emitHud();
  }
  private showWave(): void {
    this.wavePaused = true; gameplayStop();
    const choices = Phaser.Utils.Array.Shuffle([...BUFFS]).slice(0, 2);
    this.events.emit('wave', choices);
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
    this.scene.get('UiScene').events.emit('revived'); gameplayStart(); this.emitHud();
  }
  private async doubleScore(): Promise<void> {
    if (!this.gameOver || this.doubledScore) return;
    if (await requestRewardedAd('doubleScore')) {
      this.doubledScore = true;
      this.score *= 2; this.best = Math.max(this.best, this.score);
      try { globalThis.localStorage?.setItem(STORAGE_BEST_KEY, String(this.best)); } catch { /* keep score for this run */ }
      this.events.emit('gameover', this.score, this.best, this.revived, this.doubledScore);
    }
  }
  private retry(): void {
    this.scene.stop('UiScene'); this.scene.restart();
  }
  private finishRun(): void {
    if (this.gameOver) return;
    this.gameOver = true; gameplayStop(); audio.fail(); this.best = Math.max(this.best, this.score);
    try { globalThis.localStorage?.setItem(STORAGE_BEST_KEY, String(this.best)); } catch { /* best score remains available for this run */ }
    this.tweens.add({ targets: this.bargeVisual, y: LAYOUT.bargeY + 40, alpha: 0.55, duration: 350, ease: 'Cubic.In' });
    this.time.delayedCall(350, () => this.events.emit('gameover', this.score, this.best, this.revived, this.doubledScore));
  }
  private emitHud(): void { this.scene.get('UiScene')?.events.emit('hud', { score: this.score, combo: this.combo, angle: this.barge.angle, best: this.best, started: this.started, cooldown: this.smashClock / (HAMMER_COOLDOWN * this.cooldownScale), welds: this.welds, muted: audio.isMuted, nextColor: this.currentColor }); }

  public update(_time: number, deltaMs: number): void {
    this.visualTime += Math.min(deltaMs / 1000, 0.05);
    if (!this.started || this.gameOver || this.wavePaused) { this.renderWorld(); return; }
    if (this.hitStopMs > 0) { this.hitStopMs = Math.max(0, this.hitStopMs - deltaMs); this.renderWorld(); return; }
    const delta = Math.min(deltaMs / 1000, 0.05); this.elapsed += delta; this.smashClock += delta;
    if (stepBarge(this.barge, this.blocks, delta, this.buoyancy, this.elapsed)) { this.finishRun(); }
    this.magmaBurstClock += delta;
    if (Math.abs(this.barge.angle) > Phaser.Math.DegToRad(22) && this.magmaBurstClock > 0.28) {
      this.magmaBurstClock = 0;
      const side = Math.sign(this.barge.angle) || 1;
      this.sparkEmitter.explode(8, GAME_WIDTH / 2 + side * 225, LAYOUT.bargeY + 18);
    }
    this.cameras.main.zoom = Phaser.Math.Linear(this.cameras.main.zoom, Math.max(CAMERA_ZOOM_MIN, 1 - this.blocks.length * 0.008), delta * 0.8);
    this.renderWorld();
    const weldReady = findWeldClusters(this.blocks).length > 0;
    this.scene.get('UiScene')?.events.emit('cooldown', Phaser.Math.Clamp(this.smashClock / (HAMMER_COOLDOWN * this.cooldownScale), 0, 1));
    this.scene.get('UiScene')?.events.emit('weldReady', weldReady);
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
      hull.fillStyle(0x38bdf8, 0.8).fillRoundedRect(x - 13, 24, 26, 7, 3);
    }
    const keelColor = Math.abs(angleDeg) < 12 ? 0x38bdf8 : Math.abs(angleDeg) < 23 ? 0xffb800 : 0xff4d1a;
    const pulse = Math.abs(angleDeg) >= 23 ? 0.65 + Math.sin(this.elapsed * 12) * 0.25 : 0.9;
    hull.fillStyle(keelColor, pulse).fillRoundedRect(-LAYOUT.bargeWidth / 2 + 20, 33, LAYOUT.bargeWidth - 40, 9, 4);
    for (let col = 0; col < GRID_COLUMNS; col += 1) hull.fillStyle(0x617083, 0.45).fillRect(cellCenterX(col) - (CELL_SIZE - 3) / 2, -LAYOUT.bargeHeight / 2 - 5, CELL_SIZE - 3, 3);
    this.bargeVisual.setDepth(3);
    const targetCol = this.targetColumn();
    const snappedX = GAME_WIDTH / 2 + cellCenterX(targetCol);
    this.crane.setX(snappedX);
    this.gfx.clear();
    this.blockSprites.forEach((sprite, index) => sprite.setVisible(index < this.blocks.length));
    this.blocks.forEach((block, index) => {
      const localX = cellCenterX(block.col);
      const localY = -LAYOUT.bargeHeight / 2 - (block.row + 0.5) * CELL_SIZE;
      const x = GAME_WIDTH / 2 + localX * Math.cos(this.barge.angle) - localY * Math.sin(this.barge.angle);
      const y = LAYOUT.bargeY + localX * Math.sin(this.barge.angle) + localY * Math.cos(this.barge.angle);
      const image = this.blockSprites[index]; image.setTexture(`block-${block.color}`).setPosition(x, y).setVisible(true);
      if (block.welded) {
        this.gfx.lineStyle(2, 0xffb800, 0.9).lineBetween(x - 16, y, x + 16, y);
        this.gfx.fillStyle(0xffffff, 0.9).fillCircle(x - 18, y, 2).fillCircle(x + 18, y, 2);
      }
    });
    const ghostRow = this.blocks.filter((block) => block.col === targetCol).length;
    const ghostLocalX = cellCenterX(targetCol), ghostLocalY = -LAYOUT.bargeHeight / 2 - (ghostRow + 0.5) * CELL_SIZE;
    const ghostX = BARGE_CENTER_X + ghostLocalX * Math.cos(this.barge.angle) - ghostLocalY * Math.sin(this.barge.angle);
    const ghostY = LAYOUT.bargeY + ghostLocalX * Math.sin(this.barge.angle) + ghostLocalY * Math.cos(this.barge.angle);
    this.gfx.lineStyle(2, 0xffffff, 0.68).strokeRoundedRect(ghostX - BLOCK_WIDTH / 2, ghostY - BLOCK_HEIGHT / 2, BLOCK_WIDTH, BLOCK_HEIGHT, 7);
    this.gfx.fillStyle(Number.parseInt(this.currentColor.slice(1), 16), 0.12).fillRoundedRect(ghostX - BLOCK_WIDTH / 2, ghostY - BLOCK_HEIGHT / 2, BLOCK_WIDTH, BLOCK_HEIGHT, 7);
    this.drawLaser();
    this.drawWeldSeams();
  }
  private drawLaser(): void {
    const x = GAME_WIDTH / 2 + cellCenterX(this.targetColumn());
    this.gridGraphics.clear(); this.gridGraphics.lineStyle(2, 0xffb800, 0.42);
    for (let y = LAYOUT.laserTop; y < LAYOUT.laserBottom; y += 18) this.gridGraphics.lineBetween(x, y, x, y + 8);
  }
  private targetColumn(): number { return Phaser.Math.Clamp(Math.round((this.craneX - GAME_WIDTH / 2) / CELL_SIZE + 3.5), 0, GRID_COLUMNS - 1); }
  private drawWeldSeams(): void {
    const clusters = findWeldClusters(this.blocks);
    const pulse = 0.6 + Math.sin(this.elapsed * 9) * 0.28;
    this.gridGraphics.lineStyle(3, 0xffb800, pulse);
    for (const cluster of clusters) for (const block of cluster) for (const [dc, dr] of [[1, 0], [0, 1]]) {
      const next = blocksAt(this.blocks, block.col + dc, block.row + dr);
      if (next?.color === block.color) {
        const point = (b: Block) => {
          const lx = cellCenterX(b.col), ly = -LAYOUT.bargeHeight / 2 - (b.row + 0.5) * CELL_SIZE;
          return { x: GAME_WIDTH / 2 + lx * Math.cos(this.barge.angle) - ly * Math.sin(this.barge.angle), y: LAYOUT.bargeY + lx * Math.sin(this.barge.angle) + ly * Math.cos(this.barge.angle) };
        };
        const p1 = point(block), p2 = point(next), midX = (p1.x + p2.x) / 2, midY = (p1.y + p2.y) / 2;
        this.gridGraphics.lineStyle(2, 0xffffff, 0.8).lineBetween(p1.x, p1.y, p2.x, p2.y);
        this.gridGraphics.lineStyle(3, 0xffb800, pulse).lineBetween(midX - 5, midY - 5, midX + 5, midY + 5);
        this.gridGraphics.fillStyle(0xffb800, pulse).fillCircle(midX, midY, 2 + pulse * 2);
      }
    }
  }
  private drawMagma(): void {
    this.magma.clear();
    this.magma.fillStyle(0x1c0909, 1).fillRect(0, LAYOUT.lavaY - 15, GAME_WIDTH, GAME_HEIGHT - LAYOUT.lavaY + 15);
    const drawLayer = (color: number, alpha: number, base: number, a: number, b: number, speed: number): void => {
      this.magma.fillStyle(color, alpha).beginPath().moveTo(0, base);
      for (let x = 0; x <= GAME_WIDTH; x += 12) this.magma.lineTo(x, base + Math.sin(x * a + this.visualTime * speed) * LAYOUT.lavaAmplitude + Math.sin(x * b - this.visualTime * speed * 0.7) * 5);
      this.magma.lineTo(GAME_WIDTH, GAME_HEIGHT).lineTo(0, GAME_HEIGHT).closePath().fillPath();
    };
    drawLayer(0x9a1b0e, 1, LAYOUT.lavaY + 14, 0.015, 0.037, 1.1);
    drawLayer(0xff4d1a, 0.92, LAYOUT.lavaY + 7, 0.019, 0.043, 1.6);
    drawLayer(0xffb800, 0.9, LAYOUT.lavaY, 0.023, 0.051, 2.1);
    this.magma.lineStyle(3, 0xffd36a, 0.72).beginPath();
    for (let x = 0; x <= GAME_WIDTH; x += 12) this.magma.lineTo(x, LAYOUT.lavaY + Math.sin(x * 0.023 + this.visualTime * 2.1) * LAYOUT.lavaAmplitude + Math.sin(x * 0.051 - this.visualTime * 1.47) * 5);
    this.magma.strokePath();
    for (let i = 0; i < 16; i += 1) {
      const phase = (this.visualTime * (0.22 + i * 0.004) + i / 16) % 1;
      const x = (i * 173 + Math.sin(this.visualTime + i) * 28 + GAME_WIDTH) % GAME_WIDTH;
      const y = LAYOUT.lavaY + 18 + (1 - phase) * (80 + (i % 4) * 24);
      const pulse = Math.sin(this.visualTime * 5 + i) * 0.5 + 0.5;
      this.magma.fillStyle(i % 2 ? 0xffb800 : 0xff4d1a, 0.3 + pulse * 0.55).fillCircle(x, y, 1.5 + pulse * 2.5);
    }
    for (let i = 0; i < 8; i += 1) {
      const x = (i * 137 + this.visualTime * 7) % GAME_WIDTH, pulse = Math.max(0, Math.sin(this.visualTime * 2.4 + i * 2));
      this.magma.fillStyle(0xffb800, 0.24 + pulse * 0.5).fillCircle(x, LAYOUT.lavaY + 20 + pulse * 7, 3 + pulse * 4);
    }
  }
}
