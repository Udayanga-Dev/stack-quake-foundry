import Phaser from 'phaser';
import { BLOCK_HEIGHT, BLOCK_WIDTH, BUFFS, CAMERA_ZOOM_MIN, CELL_SIZE, COLORS, COLORS_UNLOCK_AT, DROP_BASE_SECONDS, DROP_MIN_SECONDS, DROP_RAMP_PER_SECOND, GAME_HEIGHT, GAME_WIDTH, GRID_COLUMNS, GRID_ROWS, HAMMER_COOLDOWN, HIT_STOP_MS, LAYOUT, PALETTE, PHYSICS, SHAKE_MS, STORAGE_BEST_KEY, TIP_ANGLE, VFX, WAVE_WELDS } from './config';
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
  private dropClock = 0;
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
    this.bargeVisual = this.add.container(GAME_WIDTH / 2, LAYOUT.bargeY);
    this.bargeHull = this.add.graphics(); this.bargeVisual.add(this.bargeHull);
    this.crane = this.add.container(this.craneX, LAYOUT.craneY);
    this.drawCrane();
    this.hammer = this.add.container(GAME_WIDTH / 2, 320).setDepth(8);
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
      if (pointer.y < GAME_HEIGHT * 0.76 && !this.gameOver) this.craneX = Phaser.Math.Clamp(pointer.x, LAYOUT.dropXMin, LAYOUT.dropXMax);
    });
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      audio.unlock();
      if (this.gameOver) return;
      if (pointer.y >= GAME_HEIGHT * 0.76 || pointer.button === 2) { this.smash(); return; }
      this.craneX = Phaser.Math.Clamp(pointer.x, LAYOUT.dropXMin, LAYOUT.dropXMax);
      const wasStarted = this.started;
      if (!wasStarted) this.beginRun();
      else if (pointer.button !== 2 && !pointer.wasTouch) this.dropBlock();
      this.touchDropPending = pointer.wasTouch && wasStarted;
    });
    this.input.on('pointerup', (pointer: Phaser.Input.Pointer) => {
      if (this.touchDropPending && pointer.wasTouch && pointer.y < GAME_HEIGHT * 0.76 && this.started && !this.gameOver) this.dropBlock();
      this.touchDropPending = false;
    });
    this.input.mouse?.disableContextMenu();
    this.renderWorld();
    this.emitHud();
  }

  private drawFoundry(): void {
    const bg = this.add.graphics();
    bg.fillStyle(0x0d0e14, 1).fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
    for (let x = 32; x < GAME_WIDTH; x += 145) {
      bg.fillStyle(0x1e2430, 0.45).fillRect(x, 0, 10, 660);
      bg.fillStyle(0x344050, 0.4).fillRect(x - 6, 100, 22, 8);
      bg.fillStyle(0x11151d, 0.7).fillRect(x + 8, 0, 5, 660);
    }
    bg.lineStyle(2, 0x526071, 0.45).lineBetween(0, 130, GAME_WIDTH, 130);
    bg.fillStyle(0x11151d, 0.75).fillRoundedRect(100, 92, 700, 42, 8);
    this.add.text(450, 112, 'STACK-QUAKE  /  FOUNDRY 09', { fontFamily: 'sans-serif', fontSize: '18px', color: '#AAB4C5', letterSpacing: 4 }).setOrigin(0.5);
  }
  private createBlockTextures(): void {
    for (const color of COLORS) {
      const key = `block-${color}`;
      if (this.textures.exists(key)) continue;
      const hex = Number.parseInt(color.slice(1), 16);
      const g = this.make.graphics({ x: 0, y: 0 });
      g.fillStyle(hex, 1).fillRoundedRect(2, 2, BLOCK_WIDTH - 4, BLOCK_HEIGHT - 4, 7);
      g.lineStyle(2, 0xffffff, 0.55).strokeRoundedRect(3, 3, BLOCK_WIDTH - 6, BLOCK_HEIGHT - 6, 6);
      g.fillStyle(0xffffff, 0.17).fillRoundedRect(7, 6, BLOCK_WIDTH - 14, 6, 3);
      g.generateTexture(key, BLOCK_WIDTH, BLOCK_HEIGHT); g.destroy();
    }
  }
  private drawCrane(): void {
    this.crane.removeAll(true);
    const g = this.add.graphics();
    g.fillStyle(0x1e2430, 1).fillRoundedRect(-76, -24, 152, 32, 7).fillRect(-62, -17, 124, 6);
    g.lineStyle(2, 0x8290a3, 0.6).strokeRoundedRect(-76, -24, 152, 32, 7);
    g.lineStyle(4, 0xffb800, 0.7).lineBetween(0, 9, 0, 67);
    this.crane.add(g);
    this.crane.add(this.add.image(0, 93, `block-${this.currentColor}`).setScale(0.78));
    this.crane.setDepth(4);
  }
  private drawHammer(): void {
    const g = this.add.graphics();
    g.fillStyle(0x1e2430, 1).fillRoundedRect(-50, -12, 100, 76, 12);
    g.fillStyle(0xffb800, 0.95).fillRoundedRect(-42, 42, 84, 16, 5);
    g.lineStyle(3, 0x8290a3, 0.8).strokeRoundedRect(-50, -12, 100, 76, 12);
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
    const col = Phaser.Math.Clamp(Math.round(this.craneX / CELL_SIZE + 3.5), 0, GRID_COLUMNS - 1);
    const row = this.blocks.filter((block) => block.col === col).length;
    if (row >= GRID_ROWS) { this.finishRun(); return; }
    const color = this.currentColor; this.blocks.push({ col, row, color, mass: PHYSICS.standardMass });
    audio.land(); this.currentColor = this.chooseColor(); this.drawCrane(); this.dropClock = 0;
    this.emitHud();
  }
  private smash(): void {
    if (this.gameOver || this.wavePaused || !this.started || this.smashClock < HAMMER_COOLDOWN * this.cooldownScale) return;
    this.smashClock = 0;
    const clusters = findWeldClusters(this.blocks);
    this.hitStopMs = HIT_STOP_MS;
    this.cameras.main.shake(SHAKE_MS, 6 / GAME_WIDTH);
    this.tweens.add({ targets: this.hammer, y: 615, duration: 110, yoyo: true, hold: 40, ease: 'Quad.In', onComplete: () => { this.hammer.y = 320; } });
    this.sparkEmitter.explode(VFX.sparkCount, GAME_WIDTH / 2, LAYOUT.bargeY - LAYOUT.bargeHeight / 2);
    audio.smash();
    const result = weldBlocks(this.blocks, this.centerPull);
    if (result.blocksWelded) {
      this.welds += result.blocksWelded; this.score += 100 * result.blocksWelded * this.combo * (this.elapsed < this.doubleUntil ? 2 : 1);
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
    this.events.emit('gameover', this.score, this.best, this.revived, this.doubledScore);
  }
  private emitHud(): void { this.scene.get('UiScene')?.events.emit('hud', { score: this.score, combo: this.combo, angle: this.barge.angle, best: this.best, started: this.started, cooldown: this.smashClock / (HAMMER_COOLDOWN * this.cooldownScale), welds: this.welds, muted: audio.isMuted }); }

  public update(_time: number, deltaMs: number): void {
    if (!this.started || this.gameOver || this.wavePaused) { this.renderWorld(); return; }
    if (this.hitStopMs > 0) { this.hitStopMs = Math.max(0, this.hitStopMs - deltaMs); this.renderWorld(); return; }
    const delta = Math.min(deltaMs / 1000, 0.05); this.elapsed += delta; this.smashClock += delta;
    this.dropClock += delta;
    const interval = Math.max(DROP_MIN_SECONDS, DROP_BASE_SECONDS - DROP_RAMP_PER_SECOND * this.elapsed);
    this.craneX += Math.sin(this.elapsed * (0.8 + (DROP_BASE_SECONDS - interval) * 0.35)) * delta * 36;
    this.craneX = Phaser.Math.Clamp(this.craneX, LAYOUT.dropXMin, LAYOUT.dropXMax);
    if (this.dropClock >= interval) this.dropBlock();
    if (stepBarge(this.barge, this.blocks, delta, this.buoyancy)) { this.finishRun(); }
    this.cameras.main.zoom = Phaser.Math.Linear(this.cameras.main.zoom, Math.max(CAMERA_ZOOM_MIN, 1 - this.blocks.length * 0.008), delta * 0.8);
    this.renderWorld();
    this.scene.get('UiScene')?.events.emit('cooldown', Phaser.Math.Clamp(this.smashClock / (HAMMER_COOLDOWN * this.cooldownScale), 0, 1));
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
    const keelColor = Math.abs(angleDeg) < 12 ? 0x38bdf8 : Math.abs(angleDeg) < 23 ? 0xffb800 : 0xff4d1a;
    const pulse = Math.abs(angleDeg) >= 23 ? 0.65 + Math.sin(this.elapsed * 12) * 0.25 : 0.9;
    hull.fillStyle(keelColor, pulse).fillRoundedRect(-LAYOUT.bargeWidth / 2 + 20, 33, LAYOUT.bargeWidth - 40, 9, 4);
    for (let col = 0; col < GRID_COLUMNS; col += 1) hull.fillStyle(0x617083, 0.45).fillRect(cellCenterX(col) - (CELL_SIZE - 3) / 2, -LAYOUT.bargeHeight / 2 - 5, CELL_SIZE - 3, 3);
    this.bargeVisual.setDepth(3);
    this.crane.setX(this.craneX);
    this.gfx.clear();
    this.blockSprites.forEach((sprite, index) => sprite.setVisible(index < this.blocks.length));
    this.blocks.forEach((block, index) => {
      const localX = cellCenterX(block.col);
      const localY = -LAYOUT.bargeHeight / 2 - (block.row + 0.5) * CELL_SIZE;
      const x = GAME_WIDTH / 2 + localX * Math.cos(this.barge.angle) - localY * Math.sin(this.barge.angle);
      const y = LAYOUT.bargeY + localX * Math.sin(this.barge.angle) + localY * Math.cos(this.barge.angle);
      this.gfx.fillStyle(0xffffff, 0.07).fillRoundedRect(x - BLOCK_WIDTH / 2, y - BLOCK_HEIGHT / 2, BLOCK_WIDTH, BLOCK_HEIGHT, 6);
      const image = this.blockSprites[index]; image.setTexture(`block-${block.color}`).setPosition(x, y).setVisible(true);
      image.setScale(block.welded ? 1.08 : 1, block.welded ? 0.88 : 1);
    });
    this.drawLaser();
    this.drawWeldSeams();
  }
  private drawLaser(): void {
    const col = Phaser.Math.Clamp(Math.round(this.craneX / CELL_SIZE + 3.5), 0, GRID_COLUMNS - 1);
    const x = GAME_WIDTH / 2 + cellCenterX(col);
    this.gridGraphics.clear(); this.gridGraphics.lineStyle(2, 0xffb800, 0.42);
    for (let y = LAYOUT.laserTop; y < LAYOUT.laserBottom; y += 18) this.gridGraphics.lineBetween(x, y, x, y + 8);
  }
  private drawWeldSeams(): void {
    const clusters = findWeldClusters(this.blocks);
    this.gridGraphics.lineStyle(3, 0xffb800, 0.6 + Math.sin(this.elapsed * 6) * 0.25);
    for (const cluster of clusters) for (const block of cluster) for (const [dc, dr] of [[1, 0], [0, 1]]) {
      const next = blocksAt(this.blocks, block.col + dc, block.row + dr);
      if (next?.color === block.color) {
        const x = GAME_WIDTH / 2 + cellCenterX(block.col) + dc * CELL_SIZE / 2;
        const y = LAYOUT.bargeY - LAYOUT.bargeHeight / 2 - (block.row + 0.5) * CELL_SIZE - dr * CELL_SIZE / 2;
        this.gridGraphics.lineBetween(x - 8, y - 4, x + 8, y + 4);
      }
    }
  }
  private drawMagma(): void {
    this.magma.clear();
    this.magma.fillStyle(0x1c0909, 1).fillRect(0, LAYOUT.lavaY, GAME_WIDTH, GAME_HEIGHT - LAYOUT.lavaY);
    this.magma.fillStyle(0xff4d1a, 0.85).beginPath().moveTo(0, LAYOUT.lavaY);
    for (let x = 0; x <= GAME_WIDTH; x += 15) {
      const y = LAYOUT.lavaY + Math.sin(x * 0.018 + this.elapsed * 2) * LAYOUT.lavaAmplitude + Math.sin(x * 0.041 - this.elapsed * 1.2) * 5;
      this.magma.lineTo(x, y);
    }
    this.magma.lineTo(GAME_WIDTH, GAME_HEIGHT).lineTo(0, GAME_HEIGHT).closePath().fillPath();
    this.magma.lineStyle(4, 0xffb800, 0.55).beginPath();
    for (let x = 0; x <= GAME_WIDTH; x += 15) this.magma.lineTo(x, LAYOUT.lavaY + Math.sin(x * 0.018 + this.elapsed * 2) * LAYOUT.lavaAmplitude + Math.sin(x * 0.041 - this.elapsed * 1.2) * 5);
    this.magma.strokePath();
    for (let i = 0; i < 7; i += 1) {
      const x = (i * 157 + this.elapsed * (18 + i)) % GAME_WIDTH;
      const y = LAYOUT.lavaY + 35 + Math.sin(this.elapsed * 1.5 + i) * 28;
      this.magma.fillStyle(0xffb800, 0.22).fillCircle(x, y, 3 + (i % 3));
    }
  }
}
