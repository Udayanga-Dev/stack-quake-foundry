import Phaser from 'phaser';
import { BARGE_CENTER_X, BARGE_CENTER_Y, BASE_CRUISE_SPEED, BLOCK_HEIGHT, BLOCK_ROW_STEP, BLOCK_WIDTH, CELL_SIZE, COLORS, COLORS_UNLOCK_AT, GAME_HEIGHT, GAME_WIDTH, GRID_COLUMNS, GRID_ROWS, HAMMER_COOLDOWN, LAYOUT, OVERDRIVE_SECONDS, PALETTE, PHYSICS, SHAKE_MS, SLAG_GATE_INTERVAL, STORAGE_BEST_KEY, SURGE_DISTANCE, SURGE_SECONDS, TIP_ANGLE, VFX } from './config';
import { audio } from './audio';
import { cellCenterX, findWeldClusters, settleBlocks, stepBarge, stepCruise, type Block, type BargeState, weldBlocks } from './physics';
import { commercialBreak, gameplayStart, gameplayStop, requestRewardedAd } from './portal';

export class GameScene extends Phaser.Scene {
  private blocks: Block[] = [];
  private barge: BargeState = { angle: 0, angularVelocity: 0 };
  private started = false;
  private gameOver = false;
  private elapsed = 0;
  private visualTime = 0;
  private magmaBurstClock = 0;
  private trailClock = 0;
  private smashClock = 0;
  private score = 0;
  private distanceMeters = 0;
  private cruiseSpeed = BASE_CRUISE_SPEED;
  private surgeUntil = 0;
  private invulnerableUntil = 0;
  private rescuePrompt = false;
  private retries = 0;
  private nextGateAt = SLAG_GATE_INTERVAL;
  private gateX = -1000;
  private gateClearance = 5;
  private viewportWidth = GAME_WIDTH;
  private viewportHeight = GAME_HEIGHT;
  private riverSurfaceY: number = LAYOUT.lavaY;
  private bargeX = BARGE_CENTER_X;
  private worldScale = 1;
  private lavaTile!: Phaser.GameObjects.TileSprite;
  private cavernTile!: Phaser.GameObjects.TileSprite;
  private gateVisual!: Phaser.GameObjects.Image;
  private bowSplash!: Phaser.GameObjects.Image;
  private surgeFlame!: Phaser.GameObjects.Image;
  private totalWelds = 0;
  private combo = 1;
  private best = 0;
  private overdriveUntil = 0;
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
  private bargeVisual!: Phaser.GameObjects.Container;
  private crane!: Phaser.GameObjects.Container;
  private hammer!: Phaser.GameObjects.Container;
  private bargeHull!: Phaser.GameObjects.Image;
  private blockSprites: Phaser.GameObjects.Image[] = [];
  private ghostSprite!: Phaser.GameObjects.Image;
  private sparkEmitter!: Phaser.GameObjects.Particles.ParticleEmitter;
  private emberEmitter!: Phaser.GameObjects.Particles.ParticleEmitter;
  private steamEmitter!: Phaser.GameObjects.Particles.ParticleEmitter;

  public constructor() { super('GameScene'); }

  public create(): void {
    this.tweens.killAll();
    this.time.removeAllEvents();
    for (const event of ['smash', 'retry', 'revive', 'doubleScore', 'mute', 'requestHud']) this.events.off(event);
    this.input.off('pointermove'); this.input.off('pointerdown'); this.input.off('pointerup');
    this.input.keyboard?.off('keydown', this.onKeyDown, this);
    this.blocks = []; this.barge = { angle: 0, angularVelocity: 0 };
    this.started = false; this.gameOver = false;
    this.elapsed = 0; this.visualTime = 0; this.magmaBurstClock = 0; this.smashClock = 0;
    this.score = 0; this.totalWelds = 0; this.combo = 1; this.overdriveUntil = 0;
    this.distanceMeters = 0; this.cruiseSpeed = BASE_CRUISE_SPEED; this.surgeUntil = 0; this.invulnerableUntil = 0; this.rescuePrompt = false; this.nextGateAt = SLAG_GATE_INTERVAL; this.gateX = -1000;
    this.buoyancy = PHYSICS.buoyancy; this.centerPull = PHYSICS.centerPull; this.cooldownScale = 1;
    this.revived = false; this.doubledScore = false; this.aimX = BARGE_CENTER_X + CELL_SIZE / 2; this.craneX = BARGE_CENTER_X + CELL_SIZE / 2;
    this.currentColor = COLORS[0]; this.colorBag = []; this.hasValidWeld = false; this.dropInProgress = false;
    this.cameras.main.setBackgroundColor(PALETTE.BG_OBSIDIAN);
    this.cameras.main.setZoom(1); this.cameras.main.resetFX();
    try { this.best = Number(globalThis.localStorage?.getItem(STORAGE_BEST_KEY) ?? 0) || 0; } catch { this.best = 0; }
    this.createCraftTextures();
    this.bakeRiverTextures();
    this.drawFoundry();
    this.cavernTile = this.add.tileSprite(0, 260, GAME_WIDTH, 520, 'cavern-parallax').setOrigin(0).setDepth(0).setAlpha(0.72);
    this.lavaTile = this.add.tileSprite(0, LAYOUT.lavaY, GAME_WIDTH, GAME_HEIGHT - LAYOUT.lavaY, 'lava-river').setOrigin(0).setDepth(2);
    this.bargeVisual = this.add.container(BARGE_CENTER_X, LAYOUT.bargeY);
    this.bargeHull = this.add.image(0, 0, 'barge-hull').setDisplaySize(LAYOUT.bargeWidth, LAYOUT.bargeHeight);
    this.bakeCanvasTexture('bow-splash', 120, 70, (ctx) => {
      const glow = ctx.createRadialGradient(65, 40, 3, 65, 40, 45); glow.addColorStop(0, 'rgba(255,245,175,.95)'); glow.addColorStop(.3, 'rgba(255,130,20,.8)'); glow.addColorStop(1, 'rgba(255,70,0,0)'); ctx.fillStyle = glow; ctx.fillRect(0, 0, 120, 70);
      ctx.strokeStyle = '#fff0a8'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(6, 48); ctx.quadraticCurveTo(50, 10, 108, 40); ctx.stroke();
    });
    this.bakeCanvasTexture('surge-flame', 100, 60, (ctx) => {
      ctx.fillStyle = '#00d2ff'; ctx.beginPath(); ctx.moveTo(95, 5); ctx.lineTo(4, 30); ctx.lineTo(95, 55); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff3b0'; ctx.beginPath(); ctx.moveTo(88, 20); ctx.lineTo(22, 30); ctx.lineTo(88, 40); ctx.closePath(); ctx.fill();
    });
    this.bowSplash = this.add.image(LAYOUT.bargeWidth / 2 - 28, 18, 'bow-splash').setDisplaySize(105, 62).setBlendMode(Phaser.BlendModes.ADD);
    this.surgeFlame = this.add.image(-LAYOUT.bargeWidth / 2 + 22, 23, 'surge-flame').setDisplaySize(90, 52).setBlendMode(Phaser.BlendModes.ADD).setVisible(false);
    this.bargeVisual.add([this.bargeHull, this.bowSplash, this.surgeFlame]);
    this.crane = this.add.container(this.craneX, LAYOUT.craneY);
    this.drawCrane();
    this.hammer = this.add.container(BARGE_CENTER_X, LAYOUT.hammerY).setDepth(8);
    this.hammer.add(this.add.image(0, 0, 'hammer-press').setDisplaySize(680, 100));
    this.bakeGateTexture();
    this.gateVisual = this.add.image(-1000, 290, 'slag-gate').setDepth(5).setVisible(false);
    this.blockSprites = Array.from({ length: GRID_COLUMNS * GRID_ROWS }, () => this.add.image(0, 0, `block-${COLORS[0]}`).setDisplaySize(BLOCK_WIDTH, BLOCK_HEIGHT).setDepth(6).setVisible(false));
    this.ghostSprite = this.add.image(0, 0, `block-${COLORS[0]}`).setDisplaySize(BLOCK_WIDTH, BLOCK_HEIGHT).setDepth(5).setAlpha(0.34).setVisible(false);
    if (!this.textures.exists('foundry-spark')) {
      const spark = this.make.graphics({ x: 0, y: 0 });
      spark.fillStyle(0xffffff, 1).fillCircle(4, 4, 4); spark.generateTexture('foundry-spark', 8, 8); spark.destroy();
    }
    this.sparkEmitter = this.add.particles(0, 0, 'foundry-spark', {
      maxParticles: 40,
      lifespan: { min: VFX.sparkLifeMin, max: VFX.sparkLifeMax }, speed: { min: VFX.sparkSpeedMin, max: VFX.sparkSpeedMax },
      angle: { min: 205, max: 335 }, gravityY: VFX.sparkGravityY, scale: { start: VFX.sparkScaleStart, end: VFX.sparkScaleEnd },
      alpha: { start: 1, end: 0 }, tint: [...VFX.sparkTint], blendMode: 'ADD', emitting: false,
    }).setDepth(11);
    this.emberEmitter = this.add.particles(0, 0, 'foundry-spark', {
      maxParticles: 40,
      x: { min: 280, max: 1000 }, y: { min: 560, max: 610 },
      lifespan: { min: 1800, max: 3200 }, speedY: { min: -100, max: -28 }, speedX: { min: -16, max: 16 },
      scale: { start: 0.55, end: 0 }, alpha: { start: 0.8, end: 0 }, tint: [0xffe066, 0xff5500, 0xffffff],
      blendMode: 'ADD', frequency: 55, quantity: 1,
    }).setDepth(2);
    this.steamEmitter = this.add.particles(0, 0, 'foundry-spark', {
      maxParticles: 40,
      lifespan: { min: 500, max: 950 }, speed: { min: 50, max: 180 }, angle: { min: 205, max: 335 },
      gravityY: -90, scale: { start: 1.3, end: 0.1 }, alpha: { start: 0.75, end: 0 },
      tint: [0xffffff, 0xc8f9ff, 0xffe066], blendMode: 'ADD', emitting: false,
    }).setDepth(12);
    this.layout(this.scale.width || GAME_WIDTH, this.scale.height || GAME_HEIGHT);
    this.scale.off('resize', this.handleResize, this);
    this.scale.on('resize', this.handleResize, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off('resize', this.handleResize, this));
    this.scene.launch('UiScene');
    this.events.on('smash', () => this.smash());
    this.events.on('retry', () => this.retry());
    this.events.on('revive', () => void this.revive());
    this.events.on('doubleScore', () => void this.doubleScore());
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
      if (pointer.y >= 70 && pointer.y < this.viewportHeight - 90) {
        this.aimX = this.snapAim(pointer.x);
        this.craneX = this.aimX;
        this.beginRun();
        if (!pointer.wasTouch) this.dropBlock();
      }
    });
    this.input.on('pointerup', (pointer: Phaser.Input.Pointer) => { if (pointer.wasTouch && !this.gameOver && pointer.y < this.viewportHeight - 90) this.dropBlock(); });
    this.input.mouse?.disableContextMenu();
    this.renderWorld();
    this.emitHud();
  }

  private drawFoundry(): void {
    const bg = this.add.graphics();
    bg.fillStyle(0x090c15, 1).fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
    this.add.image(120, 302.5, 'furnace-wall').setDisplaySize(240, 605).setDepth(0);
    this.add.image(1160, 302.5, 'furnace-wall').setFlipX(true).setDisplaySize(240, 605).setDepth(0);
    this.add.image(BARGE_CENTER_X, 420, 'hearth-glow').setDisplaySize(960, 620).setBlendMode(Phaser.BlendModes.ADD).setDepth(1);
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
  }
  private createCraftTextures(): void {
    for (let index = 0; index < COLORS.length; index += 1) {
      const color = COLORS[index], key = `block-${color}`;
      this.bakeCanvasTexture(key, BLOCK_WIDTH, BLOCK_HEIGHT, (ctx) => {
        ctx.shadowColor = color; ctx.shadowBlur = 11;
        this.roundedPath(ctx, 2, 2, BLOCK_WIDTH - 4, BLOCK_HEIGHT - 4, 8);
        const outer = ctx.createLinearGradient(0, 0, 0, BLOCK_HEIGHT);
        outer.addColorStop(0, '#46566B'); outer.addColorStop(0.34, '#111A29'); outer.addColorStop(1, '#050811');
        ctx.fillStyle = outer; ctx.fill(); ctx.shadowBlur = 0;
        this.roundedPath(ctx, 5, 5, BLOCK_WIDTH - 10, BLOCK_HEIGHT - 10, 6);
        const metal = ctx.createLinearGradient(0, 5, 0, BLOCK_HEIGHT - 5);
        metal.addColorStop(0, '#F7FDFF'); metal.addColorStop(0.13, '#596B82'); metal.addColorStop(0.24, '#18243A'); metal.addColorStop(1, '#263248');
        ctx.fillStyle = metal; ctx.fill();
        this.roundedPath(ctx, 8, 8, BLOCK_WIDTH - 16, BLOCK_HEIGHT - 16, 4);
        const alloy = ctx.createLinearGradient(0, 8, 0, BLOCK_HEIGHT - 8);
        alloy.addColorStop(0, this.tint(color, 48)); alloy.addColorStop(0.28, color); alloy.addColorStop(0.76, color); alloy.addColorStop(1, this.tint(color, -48));
        ctx.fillStyle = alloy; ctx.fill();
        const core = ctx.createRadialGradient(BLOCK_WIDTH / 2, BLOCK_HEIGHT / 2, 2, BLOCK_WIDTH / 2, BLOCK_HEIGHT / 2, 24);
        core.addColorStop(0, 'rgba(255,255,255,.95)'); core.addColorStop(0.18, `${color}E8`); core.addColorStop(0.7, `${color}70`); core.addColorStop(1, `${color}00`);
        ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = core; ctx.fillRect(11, 9, BLOCK_WIDTH - 22, BLOCK_HEIGHT - 18); ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = 'rgba(255,255,255,.94)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(10, BLOCK_HEIGHT - 11); ctx.lineTo(10, 10); ctx.lineTo(BLOCK_WIDTH - 11, 10); ctx.stroke();
        ctx.fillStyle = 'rgba(2,7,16,.9)';
        for (const points of [ [[5,5],[14,5],[5,14]], [[BLOCK_WIDTH-5,5],[BLOCK_WIDTH-14,5],[BLOCK_WIDTH-5,14]], [[5,BLOCK_HEIGHT-5],[14,BLOCK_HEIGHT-5],[5,BLOCK_HEIGHT-14]], [[BLOCK_WIDTH-5,BLOCK_HEIGHT-5],[BLOCK_WIDTH-14,BLOCK_HEIGHT-5],[BLOCK_WIDTH-5,BLOCK_HEIGHT-14]] ]) {
          ctx.beginPath(); ctx.moveTo(points[0][0], points[0][1]); ctx.lineTo(points[1][0], points[1][1]); ctx.lineTo(points[2][0], points[2][1]); ctx.closePath(); ctx.fill();
        }
        this.drawBlockEmblem(ctx, index, color);
      });
    }
    this.bakeCanvasTexture('barge-hull', LAYOUT.bargeWidth, LAYOUT.bargeHeight, (ctx) => {
      ctx.shadowColor = '#FF5500'; ctx.shadowBlur = 16;
      this.roundedPath(ctx, 1, 2, LAYOUT.bargeWidth - 2, LAYOUT.bargeHeight - 4, 10);
      const hull = ctx.createLinearGradient(0, 0, 0, LAYOUT.bargeHeight);
      hull.addColorStop(0, '#667A91'); hull.addColorStop(0.12, '#26364D'); hull.addColorStop(0.43, '#0C1422'); hull.addColorStop(0.82, '#131C2B'); hull.addColorStop(1, '#030710');
      ctx.fillStyle = hull; ctx.fill(); ctx.shadowBlur = 0;
      ctx.strokeStyle = '#9AB0C8'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(14, 5); ctx.lineTo(LAYOUT.bargeWidth - 14, 5); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,224,102,.55)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(22, 11); ctx.lineTo(LAYOUT.bargeWidth - 22, 11); ctx.stroke();
      const panel = ctx.createLinearGradient(0, 15, 0, 39); panel.addColorStop(0, '#24334A'); panel.addColorStop(1, '#0A101C');
      ctx.fillStyle = panel; this.roundedPath(ctx, 18, 15, LAYOUT.bargeWidth - 36, 23, 4); ctx.fill();
      for (let x = 18; x < LAYOUT.bargeWidth - 12; x += 22) {
        ctx.fillStyle = '#FFB347'; ctx.shadowColor = '#FF5500'; ctx.shadowBlur = 7;
        ctx.beginPath(); ctx.arc(x, 8, 2.3, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
        ctx.fillStyle = '#DDEBFF'; ctx.beginPath(); ctx.arc(x, 34, 1.6, 0, Math.PI * 2); ctx.fill();
      }
      for (const x of [7, LAYOUT.bargeWidth - 7]) {
        ctx.fillStyle = '#FFB800'; ctx.fillRect(x - 7, 17, 14, 17);
        ctx.fillStyle = '#101827';
        for (let y = 18; y < 34; y += 7) { ctx.beginPath(); ctx.moveTo(x - 7, y); ctx.lineTo(x - 1, y); ctx.lineTo(x - 7, y + 5); ctx.fill(); }
      }
    });
    this.bakeCanvasTexture('hammer-press', 680, 100, (ctx) => {
      ctx.shadowColor = '#FF5500'; ctx.shadowBlur = 14;
      this.roundedPath(ctx, 110, 33, 460, 38, 9);
      const steel = ctx.createLinearGradient(0, 32, 0, 74);
      steel.addColorStop(0, '#D8E7F7'); steel.addColorStop(0.12, '#5B6E85'); steel.addColorStop(0.35, '#26364D'); steel.addColorStop(0.8, '#0B1320'); steel.addColorStop(1, '#66778A');
      ctx.fillStyle = steel; ctx.fill(); ctx.shadowBlur = 0;
      this.roundedPath(ctx, 118, 39, 444, 22, 5); const face = ctx.createLinearGradient(0, 39, 0, 61); face.addColorStop(0, '#364A62'); face.addColorStop(1, '#111B2B'); ctx.fillStyle = face; ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.82)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(120, 36); ctx.lineTo(560, 36); ctx.stroke();
      ctx.fillStyle = '#FFB800'; ctx.fillRect(110, 66, 460, 7);
      ctx.fillStyle = '#131B29';
      for (let x = 115; x < 565; x += 24) { ctx.beginPath(); ctx.moveTo(x, 73); ctx.lineTo(x + 12, 73); ctx.lineTo(x + 7, 66); ctx.closePath(); ctx.fill(); }
      for (const x of [40, 640]) {
        this.roundedPath(ctx, x - 8, 4, 16, 53, 5); const piston = ctx.createLinearGradient(x - 8, 0, x + 8, 0); piston.addColorStop(0, '#26354A'); piston.addColorStop(0.35, '#F4FAFF'); piston.addColorStop(0.65, '#8496AC'); piston.addColorStop(1, '#111927'); ctx.fillStyle = piston; ctx.fill();
        ctx.fillStyle = '#DBE8F5'; ctx.fillRect(x - 2, 9, 4, 42);
      }
      for (const x of [128, 552]) { ctx.fillStyle = '#FF6B20'; ctx.beginPath(); ctx.arc(x, 52, 4, 0, Math.PI * 2); ctx.fill(); }
    });
    this.bakeCanvasTexture('furnace-wall', 240, 605, (ctx) => {
      const wall = ctx.createLinearGradient(0, 0, 240, 0); wall.addColorStop(0, '#050914'); wall.addColorStop(0.18, '#1B273B'); wall.addColorStop(0.52, '#10192A'); wall.addColorStop(0.9, '#26334A'); wall.addColorStop(1, '#080D19'); ctx.fillStyle = wall; ctx.fillRect(0, 0, 240, 605);
      for (let y = 20; y < 605; y += 52) {
        ctx.fillStyle = '#26364D'; ctx.fillRect(30, y, 180, 7); ctx.fillStyle = '#080D18'; ctx.fillRect(30, y + 8, 180, 5);
        for (const x of [40, 200]) { ctx.fillStyle = '#CFDDF0'; ctx.beginPath(); ctx.arc(x, y + 3, 3, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#66778E'; ctx.beginPath(); ctx.arc(x - 1, y + 2, 1, 0, Math.PI * 2); ctx.fill(); }
      }
      const edge = ctx.createLinearGradient(210, 0, 240, 0); edge.addColorStop(0, 'rgba(255,85,0,0)'); edge.addColorStop(1, 'rgba(255,100,12,.32)'); ctx.fillStyle = edge; ctx.fillRect(205, 0, 35, 605);
    });
    this.bakeCanvasTexture('hearth-glow', 960, 620, (ctx) => {
      const glow = ctx.createRadialGradient(480, 390, 18, 480, 390, 470);
      glow.addColorStop(0, 'rgba(255,85,0,.28)'); glow.addColorStop(0.52, 'rgba(255,158,0,.12)'); glow.addColorStop(1, 'rgba(255,158,0,0)');
      ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = glow; ctx.fillRect(0, 0, 960, 620);
    });
  }
  private bakeCanvasTexture(key: string, width: number, height: number, draw: (context: CanvasRenderingContext2D) => void): void {
    if (this.textures.exists(key)) return;
    const scale = 2, canvas = document.createElement('canvas');
    canvas.width = width * scale; canvas.height = height * scale;
    const context = canvas.getContext('2d');
    if (!context) throw new Error(`Canvas2D is unavailable while baking ${key}`);
    context.scale(scale, scale); context.imageSmoothingEnabled = true;
    draw(context);
    this.textures.addCanvas(key, canvas);
  }
  private bakeRiverTextures(): void {
    this.bakeCanvasTexture('lava-river', 512, 180, (ctx) => {
      const g = ctx.createLinearGradient(0, 0, 0, 180); g.addColorStop(0, '#ffe066'); g.addColorStop(0.12, '#ff5500'); g.addColorStop(0.46, '#b81d00'); g.addColorStop(1, '#12050b');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 180);
      for (let x = 0; x < 512; x += 8) { const y = 7 + Math.sin(x * .05) * 5 + Math.sin(x * .12) * 3; ctx.fillStyle = x % 3 ? '#ff8a19' : '#fff0a8'; ctx.fillRect(x, y, 5, 2); }
      for (let i = 0; i < 26; i++) { ctx.fillStyle = i % 2 ? '#ffb800' : '#ff5500'; ctx.globalAlpha = .32; ctx.beginPath(); ctx.ellipse((i * 79) % 512, 50 + (i * 31) % 120, 2 + i % 4, 1 + i % 3, 0, 0, Math.PI * 2); ctx.fill(); }
    });
    this.bakeCanvasTexture('cavern-parallax', 512, 520, (ctx) => {
      ctx.fillStyle = '#090c15'; ctx.fillRect(0, 0, 512, 520);
      for (let i = 0; i < 8; i++) { const x = i * 74 - 18; ctx.fillStyle = '#222536'; ctx.fillRect(x, 90 + (i % 3) * 30, 34, 360); ctx.fillStyle = '#ff5a13'; ctx.globalAlpha = .5; ctx.fillRect(x + 8, 140 + (i % 3) * 30, 5, 260); ctx.globalAlpha = 1; }
      for (let i = 0; i < 11; i++) { const x = i * 53; ctx.fillStyle = '#171d2a'; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 26, 0); ctx.lineTo(x + 13, 40 + (i * 29) % 90); ctx.closePath(); ctx.fill(); }
      const glow = ctx.createRadialGradient(250, 420, 10, 250, 420, 250); glow.addColorStop(0, 'rgba(255,90,0,.2)'); glow.addColorStop(1, 'rgba(255,90,0,0)'); ctx.fillStyle = glow; ctx.fillRect(0, 0, 512, 520);
    });
  }
  private bakeGateTexture(): void {
    this.bakeCanvasTexture('slag-gate', 500, 150, (ctx) => {
      ctx.shadowColor = '#ffb800'; ctx.shadowBlur = 20; ctx.fillStyle = '#30323b'; ctx.fillRect(0, 4, 500, 36); ctx.shadowBlur = 0;
      ctx.fillStyle = '#ffb800'; ctx.fillRect(0, 38, 500, 5); ctx.fillStyle = '#ffd166';
      for (let x = 5; x < 500; x += 28) { ctx.beginPath(); ctx.moveTo(x, 43); ctx.lineTo(x + 15, 43); ctx.lineTo(x + 7, 58); ctx.closePath(); ctx.fill(); }
      ctx.fillStyle = '#171d27'; ctx.fillRect(0, 0, 20, 150); ctx.fillRect(480, 0, 20, 150);
    });
  }
  private layout(width: number, height: number): void {
    this.viewportWidth = Math.max(320, width); this.viewportHeight = Math.max(360, height);
    const narrow = width < height * 0.78;
    this.bargeX = narrow ? width * 0.5 : width * 0.36;
    this.worldScale = narrow ? Math.min(1, width / 650) : Math.min(1, height / 720);
    this.aimX = this.bargeX + cellCenterX(4); this.craneX = this.aimX;
    const riverY = Math.min(height - 118, Math.max(height * 0.76, 300));
    this.riverSurfaceY = riverY;
    this.bargeVisual?.setPosition(this.bargeX, riverY - 88).setScale(this.worldScale);
    this.lavaTile?.setPosition(0, riverY).setSize(width, Math.max(60, height - riverY));
    this.cavernTile?.setSize(width, riverY);
    this.hammer?.setPosition(this.bargeX, Math.max(64, height * 0.11)).setScale(Math.min(1, width / 900));
    this.crane?.setY(Math.max(120, height * .2));
    if (this.gateVisual?.active) this.gateVisual.setY(riverY - 240);
    this.cameras.main.setViewport(0, 0, width, height);
  }
  private handleResize(size: Phaser.Structs.Size): void { this.layout(size.width, size.height); }
  private roundedPath(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number): void {
    ctx.beginPath(); ctx.moveTo(x + radius, y); ctx.lineTo(x + width - radius, y); ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
    ctx.lineTo(x + width, y + height - radius); ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
    ctx.lineTo(x + radius, y + height); ctx.quadraticCurveTo(x, y + height, x, y + height - radius); ctx.lineTo(x, y + radius); ctx.quadraticCurveTo(x, y, x + radius, y); ctx.closePath();
  }
  private tint(hex: string, delta: number): string {
    const value = Number.parseInt(hex.slice(1), 16), channels = [(value >> 16) & 255, (value >> 8) & 255, value & 255].map((channel) => Phaser.Math.Clamp(channel + delta, 0, 255));
    return `#${channels.map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('')}`;
  }
  private drawBlockEmblem(ctx: CanvasRenderingContext2D, index: number, color: string): void {
    const cx = BLOCK_WIDTH / 2, cy = BLOCK_HEIGHT / 2;
    ctx.save(); ctx.translate(cx, cy); ctx.strokeStyle = 'rgba(255,255,255,.96)'; ctx.fillStyle = 'rgba(255,255,255,.24)'; ctx.lineWidth = 1.7; ctx.shadowColor = '#FFFFFF'; ctx.shadowBlur = 4;
    ctx.beginPath();
    if (index === 0) { ctx.moveTo(0, -9); ctx.lineTo(8, 0); ctx.lineTo(0, 9); ctx.lineTo(-8, 0); }
    else if (index === 1) { for (let i = 0; i < 6; i += 1) { const a = Math.PI / 3 * i - Math.PI / 6, x = Math.cos(a) * 8, y = Math.sin(a) * 8; if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); } }
    else if (index === 2) { ctx.moveTo(0, -9); ctx.lineTo(9, 7); ctx.lineTo(-9, 7); }
    else ctx.arc(0, 0, 8, 0, Math.PI * 2);
    ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
  }
  private drawCrane(): void {
    this.crane.removeAll(true);
    const g = this.add.graphics();
    g.fillStyle(0x1e2430, 1).fillRoundedRect(-55, -15, 110, 27, 6).fillRect(-42, -8, 84, 5);
    g.lineStyle(2, 0x8290a3, 0.7).strokeRoundedRect(-55, -15, 110, 27, 6);
    g.lineStyle(4, 0xffb800, 0.8).lineBetween(0, 12, 0, 27);
    this.crane.add(g);
    this.crane.add(this.add.image(0, 51, `block-${this.currentColor}`).setDisplaySize(BLOCK_WIDTH, BLOCK_HEIGHT));
    this.crane.setDepth(9);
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
    const col = Phaser.Math.Clamp(Math.round((x - this.bargeX) / CELL_SIZE + (GRID_COLUMNS - 1) / 2), 0, GRID_COLUMNS - 1);
    return this.bargeX + cellCenterX(col);
  }
  private chooseColor(): string {
    const unlocked = COLORS.filter((_, index) => this.totalWelds >= COLORS_UNLOCK_AT[index]);
    if (!this.colorBag.length) this.colorBag = Phaser.Utils.Array.Shuffle([...unlocked, ...unlocked]);
    return this.colorBag.pop() ?? unlocked[0];
  }
  private dropBlock(): void {
    if (this.gameOver || this.dropInProgress) return;
    if (!this.started) { this.started = true; gameplayStart(); }
    const col = this.targetColumn();
    const row = this.blocks.filter((block) => block.col === col).length;
    if (row >= GRID_ROWS) { this.finishRun(); return; }
    const color = this.currentColor;
    this.blocks.push({ col, row, color, colorIndex: COLORS.indexOf(color as typeof COLORS[number]), mass: PHYSICS.standardMass });
    this.hasValidWeld = findWeldClusters(this.blocks).length > 0;
    const landed = this.worldBlockPosition({ col, row });
    const falling = this.add.image(this.craneX, LAYOUT.craneY + 51, `block-${color}`).setDisplaySize(BLOCK_WIDTH * this.worldScale, BLOCK_HEIGHT * this.worldScale).setDepth(10);
    this.dropInProgress = true;
    this.currentColor = this.chooseColor(); this.drawCrane(); this.renderWorld(); this.emitHud();
    this.tweens.add({ targets: falling, x: landed.x, y: landed.y, duration: 250, ease: 'Quad.In', onComplete: () => {
      falling.destroy(); this.dropInProgress = false; audio.land(); this.renderWorld(); this.emitHud();
    } });
  }
  private smash(): void {
    if (this.gameOver || this.dropInProgress || !this.started || this.smashClock < HAMMER_COOLDOWN * this.cooldownScale) return;
    this.smashClock = 0;
    this.cameras.main.shake(SHAKE_MS, 7 / this.viewportWidth);
    const targetRow = Math.max(0, ...this.blocks.filter((b) => b.col === this.targetColumn()).map((b) => b.row + 1));
    const impactY = LAYOUT.bargeY - LAYOUT.bargeHeight / 2 - targetRow * BLOCK_ROW_STEP - 20;
    this.tweens.killTweensOf(this.hammer);
    this.tweens.add({ targets: this.hammer, y: impactY, duration: 110, ease: 'Quad.In', onComplete: () => {
      this.tweens.add({ targets: this.hammer, y: LAYOUT.hammerY, duration: 260, ease: 'Cubic.Out' });
    } });
    this.sparkEmitter.explode(Math.max(25, VFX.sparkCount), this.bargeX + cellCenterX(this.targetColumn()) * this.worldScale, this.bargeVisual.y - LAYOUT.bargeHeight / 2 * this.worldScale);
    audio.smash();
    const result = weldBlocks(this.blocks, this.centerPull);
    if (result.blocksWelded) {
      for (const _cluster of result.clusters) {
        this.totalWelds += 1;
        if (this.totalWelds > 0 && this.totalWelds % 5 === 0) this.activateOverdrive();
      }
      const scoreGain = 100 * result.blocksWelded * this.combo * (this.elapsed < this.overdriveUntil ? 2 : 1);
      this.score += scoreGain;
      this.surgeUntil = this.elapsed + SURGE_SECONDS;
      this.distanceMeters += SURGE_DISTANCE;
      this.blocks.forEach((block) => { block.row = Math.max(0, Math.floor(block.row * 0.78)); });
      this.settleAndRecount();
      this.scene.get('UiScene')?.events.emit('scorePopup', scoreGain, this.combo);
      this.combo = Math.min(10, this.combo + 1); this.barge.angularVelocity -= PHYSICS.smashImpulse * this.barge.angle;
      audio.weld(this.combo); this.events.emit('weld', result.blocksWelded);
      this.sparkEmitter.explode(VFX.sparkCount * Math.min(3, result.clusters.length), this.bargeX, this.bargeVisual.y - LAYOUT.bargeHeight / 2 * this.worldScale - BLOCK_ROW_STEP * this.worldScale);
    } else {
      this.combo = 1; this.barge.angularVelocity -= PHYSICS.missImpulse * this.barge.angle;
    }
    this.hasValidWeld = findWeldClusters(this.blocks).length > 0;
    this.emitHud();
  }
  private activateOverdrive(): void {
    this.overdriveUntil = this.elapsed + OVERDRIVE_SECONDS;
    this.blocks.forEach((block) => { block.row = Math.max(0, block.row - 1); }); this.settleAndRecount();
    this.steamEmitter.explode(34, this.bargeX, this.bargeVisual.y - 8);
    audio.overdrive();
    this.scene.get('UiScene')?.events.emit('overdrive');
  }

  private async revive(): Promise<void> {
    if ((!this.gameOver && !this.rescuePrompt) || this.revived) return;
    const granted = await requestRewardedAd('revive'); if (!granted) return;
    this.revived = true; this.gameOver = false; this.rescuePrompt = false; this.invulnerableUntil = this.elapsed + 2.5; this.barge.angle = 0; this.barge.angularVelocity = 0;
    this.tweens.killTweensOf(this.bargeVisual); this.bargeVisual.setY(LAYOUT.bargeY).setAlpha(1);
    this.blocks = this.blocks.filter((block) => block.row < Math.max(0, GRID_ROWS - 2));
    this.hasValidWeld = findWeldClusters(this.blocks).length > 0;
    this.scene.get('UiScene').events.emit('revived'); gameplayStart(); this.emitHud();
  }
  private async doubleScore(): Promise<void> {
    if (!this.gameOver || this.doubledScore) return;
    if (await requestRewardedAd('doubleScore')) {
      this.doubledScore = true;
      this.score *= 2; this.distanceMeters *= 2; this.best = Math.max(this.best, this.score);
      try { globalThis.localStorage?.setItem(STORAGE_BEST_KEY, String(this.best)); } catch { /* keep score for this run */ }
      this.scene.get('UiScene')?.events.emit('gameover', this.score, this.best, this.revived, this.doubledScore, this.distanceMeters);
    }
  }
  private retry(): void {
    this.retries += 1;
    this.tweens.killAll(); this.time.removeAllEvents(); this.sparkEmitter?.stop(); this.sparkEmitter?.killAll(); this.emberEmitter?.stop(); this.emberEmitter?.killAll(); this.steamEmitter?.stop(); this.steamEmitter?.killAll();
    gameplayStop(); this.scene.stop('UiScene');
    if (this.retries % 3 === 0) void commercialBreak().finally(() => this.scene.restart()); else this.scene.restart();
  }
  private finishRun(): void {
    if (this.gameOver) return;
    this.gameOver = true; gameplayStop(); audio.fail(); this.best = Math.max(this.best, this.score);
    try { globalThis.localStorage?.setItem(STORAGE_BEST_KEY, String(this.best)); } catch { /* best score remains available for this run */ }
    this.tweens.add({ targets: this.bargeVisual, y: LAYOUT.bargeY + 40, alpha: 0.55, duration: 350, ease: 'Cubic.In' });
    this.time.delayedCall(350, () => this.scene.get('UiScene')?.events.emit('gameover', this.score, this.best, this.revived, this.doubledScore, this.distanceMeters));
  }
  private settleAndRecount(): void {
    settleBlocks(this.blocks);
  }
  private advanceGate(delta: number): void {
    if (this.distanceMeters >= this.nextGateAt && this.gateX < -500) {
      this.gateClearance = Phaser.Math.Between(4, 6); this.gateX = this.viewportWidth + 150; this.nextGateAt += SLAG_GATE_INTERVAL;
      this.gateVisual.setVisible(true);
    }
    if (this.gateX > -500) {
      this.gateX -= this.cruiseSpeed * delta * 2.1; this.gateVisual.setX(this.gateX);
      const remaining = Math.max(0, (this.gateX - this.bargeX) / (this.cruiseSpeed * 2.1) * this.cruiseSpeed * .12);
      this.scene.get('UiScene')?.events.emit('gate', this.gateClearance, remaining);
      if (this.gateX <= this.bargeX && this.gateX > this.bargeX - 40) {
        const height = Math.max(0, ...this.blocks.map((block) => block.row + 1));
        if (height > this.gateClearance && this.elapsed > this.invulnerableUntil) {
          const cut = height - this.gateClearance; this.blocks = this.blocks.filter((block) => block.row < this.gateClearance); this.settleAndRecount();
          this.barge.angularVelocity += Phaser.Math.DegToRad(14) * (this.barge.angle >= 0 ? 1 : -1);
          this.cameras.main.shake(280, .012); this.sparkEmitter.explode(38, this.bargeX, this.bargeVisual.y - 80);
          this.scene.get('UiScene')?.events.emit('gateHit', cut);
        }
        this.gateX = -1000; this.gateVisual.setVisible(false);
      }
    }
  }
  private emitHud(): void {
    this.hasValidWeld = findWeldClusters(this.blocks).length > 0;
    this.scene.get('UiScene')?.events.emit('hud', { score: this.score, distance: this.distanceMeters, speed: this.cruiseSpeed, combo: this.combo, angle: this.barge.angle, best: this.best, started: this.started, cooldown: this.smashClock / (HAMMER_COOLDOWN * this.cooldownScale), welds: this.totalWelds, muted: audio.isMuted, nextColor: this.currentColor, hasValidWeld: this.hasValidWeld });
    this.scene.get('UiScene')?.events.emit('weldReady', this.hasValidWeld);
  }

  public update(_time: number, deltaMs: number): void {
    this.visualTime += Math.min(deltaMs / 1000, 0.05);
    if (!this.started || this.gameOver) { this.renderWorld(); return; }
    if (this.rescuePrompt) { this.renderWorld(); return; }
    const delta = Math.min(deltaMs / 1000, 0.05); this.elapsed += delta; this.smashClock += delta;
    const overdrive = this.elapsed < this.overdriveUntil, surge = this.elapsed < this.surgeUntil;
    const cruise = { distanceMeters: this.distanceMeters, speed: this.cruiseSpeed };
    stepCruise(cruise, delta, overdrive, surge);
    this.distanceMeters = cruise.distanceMeters; this.cruiseSpeed = cruise.speed;
    this.trailClock += delta;
    if (this.trailClock >= .18) {
      this.trailClock = 0;
      this.steamEmitter.explode(2, this.bargeX - this.worldScale * LAYOUT.bargeWidth * .42, this.bargeVisual.y + 4);
      this.sparkEmitter.explode(2, this.bargeX + this.worldScale * LAYOUT.bargeWidth * .43, this.bargeVisual.y - 12);
    }
    this.advanceGate(delta);
    const tipped = stepBarge(this.barge, this.blocks, delta, this.buoyancy, this.elapsed);
    if (overdrive) {
      this.barge.angularVelocity *= Math.exp(-delta * 5.5);
      this.barge.angle *= Math.exp(-delta * 2.8);
    }
    if ((tipped && !overdrive) || Math.abs(this.barge.angle) >= TIP_ANGLE || this.blocks.some((block) => block.row >= GRID_ROWS)) {
      if (!this.revived && !this.rescuePrompt && Math.abs(this.barge.angle) >= TIP_ANGLE) {
        this.rescuePrompt = true; this.scene.get('UiScene')?.events.emit('rescuePrompt');
        this.time.delayedCall(3500, () => { if (this.rescuePrompt) { this.rescuePrompt = false; this.finishRun(); } });
      } else if (!this.rescuePrompt && this.elapsed >= this.invulnerableUntil) this.finishRun();
    }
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
    this.lavaTile.tilePositionX += this.cruiseSpeed * .013; this.cavernTile.tilePositionX += this.cruiseSpeed * .003;
    const angleDeg = Phaser.Math.RadToDeg(this.barge.angle);
    this.bargeVisual.setPosition(this.bargeX, this.riverSurfaceY - 88 + Math.sin(this.visualTime * 2.1) * 5 - this.blocks.length * 0.45).setRotation(this.barge.angle);
    this.bowSplash.setAlpha(.58 + Math.sin(this.visualTime * 8) * .25);
    const surgeActive = this.elapsed < this.surgeUntil;
    this.surgeFlame.setVisible(surgeActive).setAlpha(.75 + Math.sin(this.visualTime * 20) * .22);
    this.bargeVisual.setDepth(3);
    const targetCol = this.targetColumn();
    const ghostRow = this.blocks.filter((block) => block.col === targetCol).length;
    const ghostLocalX = cellCenterX(targetCol), ghostLocalY = -LAYOUT.bargeHeight / 2 - BLOCK_HEIGHT / 2 - ghostRow * BLOCK_ROW_STEP;
    const ghostPosition = this.worldPosition(ghostLocalX, ghostLocalY);
    this.craneX = ghostPosition.x;
    this.crane.setX(this.craneX);
    this.blockSprites.forEach((sprite, index) => sprite.setVisible(index < this.blocks.length - (this.dropInProgress ? 1 : 0)));
    this.blocks.forEach((block, index) => {
      if (this.dropInProgress && index === this.blocks.length - 1) return;
      const localX = cellCenterX(block.col);
      const localY = -LAYOUT.bargeHeight / 2 - BLOCK_HEIGHT / 2 - block.row * BLOCK_ROW_STEP;
      const position = this.worldPosition(localX, localY);
      const { x, y } = position;
      const image = this.blockSprites[index]; image.setTexture(`block-${block.color}`).setDisplaySize(BLOCK_WIDTH * this.worldScale, BLOCK_HEIGHT * this.worldScale).setPosition(x, y).setRotation(this.barge.angle).setVisible(true);
    });
    this.ghostSprite.setTexture(`block-${this.currentColor}`).setDisplaySize(BLOCK_WIDTH * this.worldScale, BLOCK_HEIGHT * this.worldScale).setPosition(ghostPosition.x, ghostPosition.y).setRotation(this.barge.angle).setVisible(true);
    this.lavaTile.setDepth(2);
  }
  private worldPosition(localX: number, localY: number): { x: number; y: number } {
    const cos = Math.cos(this.barge.angle), sin = Math.sin(this.barge.angle);
    const pivotY = this.bargeVisual?.y ?? BARGE_CENTER_Y;
    return { x: this.bargeX + (localX * cos - localY * sin) * this.worldScale, y: pivotY + (localX * sin + localY * cos) * this.worldScale };
  }
  private worldBlockPosition(cell: Pick<Block, 'col' | 'row'>): { x: number; y: number } {
    return this.worldPosition(cellCenterX(cell.col), -LAYOUT.bargeHeight / 2 - BLOCK_HEIGHT / 2 - cell.row * BLOCK_ROW_STEP);
  }
  private targetColumn(): number { return Phaser.Math.Clamp(Math.round((this.aimX - this.bargeX) / CELL_SIZE + (GRID_COLUMNS - 1) / 2), 0, GRID_COLUMNS - 1); }
}
