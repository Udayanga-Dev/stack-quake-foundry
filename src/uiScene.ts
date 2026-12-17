import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH, HUD_HEIGHT, PORT_AHEAD_ALERT_METERS, PORT_INTERVAL } from './config';
import { hasExternalBannerAd } from './portal';
import type { FailureReason } from './gameScene';

export interface HudState {
  score: number;
  distance: number;
  speed: number;
  combo: number;
  angle: number;
  best: number;
  started: boolean;
  cooldown: number;
  welds: number;
  muted: boolean;
  nextColor: string;
  hasValidWeld: boolean;
  weldCount: number;
  nextPort: number;
  portProgress: number;
  loadRatio: number;
  boostRatio: number;
  boostMultiplier: number;
}

type OverlayMode = 'start' | 'pause' | 'rescue' | 'gameover' | undefined;
type GameOverState = { score: number; best: number; revived: boolean; doubled: boolean; distance: number; reason: FailureReason; newRecord: boolean };

const STEEL = 0x0F172A;
const STEEL_CARD = 0x162032;
const BEVEL = 0x334155;
const GOLD = 0xF59E0B;
const CYAN = 0x38BDF8;
const UI_FONT = 'Inter, system-ui, -apple-system, sans-serif';
const NUM_FONT = 'ui-monospace, "Cascadia Mono", SFMono-Regular, Menlo, Consolas, monospace';

function formatCommaPadded(value: number): string {
  const n = Math.max(0, Math.floor(value));
  const raw = n.toString().padStart(6, '0');
  if (raw.length <= 6) return `${raw.slice(0, 3)},${raw.slice(3)}`;
  return n.toLocaleString('en-US');
}

export class UiScene extends Phaser.Scene {
  private scoreCaption!: Phaser.GameObjects.Text;
  private scoreText!: Phaser.GameObjects.Text;
  private comboBg!: Phaser.GameObjects.Graphics;
  private comboText!: Phaser.GameObjects.Text;
  private nextCaption!: Phaser.GameObjects.Text;
  private nextFrame!: Phaser.GameObjects.Rectangle;
  private nextPreview!: Phaser.GameObjects.Image;

  private bestCaption!: Phaser.GameObjects.Text;
  private bestText!: Phaser.GameObjects.Text;
  private pauseButton!: Phaser.GameObjects.Rectangle;
  private pauseIcon!: Phaser.GameObjects.Graphics;
  private soundButton!: Phaser.GameObjects.Rectangle;
  private soundIcon!: Phaser.GameObjects.Graphics;

  private headerBar!: Phaser.GameObjects.Rectangle;
  private hudModules!: Phaser.GameObjects.Graphics;
  private portText!: Phaser.GameObjects.Text;
  private portBarGraphics!: Phaser.GameObjects.Graphics;
  private telemGraphics!: Phaser.GameObjects.Graphics;
  private loadText!: Phaser.GameObjects.Text;
  private tiltText!: Phaser.GameObjects.Text;
  private speedText!: Phaser.GameObjects.Text;

  private smashButton!: Phaser.GameObjects.Container;
  private smashFrame!: Phaser.GameObjects.Graphics;
  private smashLabel!: Phaser.GameObjects.Text;
  private cooldownFill!: Phaser.GameObjects.Graphics;

  private overlay?: Phaser.GameObjects.Container;
  private overlayMode: OverlayMode;
  private buttonWeldState?: string;
  private dangerPulse = false;
  private portNearPulse = false;
  private width = GAME_WIDTH;
  private height = GAME_HEIGHT;
  private gameOverState?: GameOverState;
  private rescueExpiresAt = 0;
  private rescueProgress?: Phaser.GameObjects.Rectangle;
  private lastMutedRendered?: boolean;
  private lastLayoutNarrow = false;

  private state: HudState = {
    score: 0, distance: 0, speed: 110, combo: 1, angle: 0, best: 0,
    started: false, cooldown: 0, welds: 0, muted: false, nextColor: '#00B4D8',
    hasValidWeld: false, weldCount: 0, nextPort: 500, portProgress: 0, loadRatio: 0,
    boostRatio: 0, boostMultiplier: 1,
  };

  public constructor() { super('UiScene'); }

  public create(): void {
    document.getElementById('ad-banner-slot')?.setAttribute('data-ad-active', String(hasExternalBannerAd()));
    this.tweens.killAll();
    this.time.removeAllEvents();
    this.overlay?.destroy(true);
    this.overlay = undefined;
    this.overlayMode = undefined;
    this.gameOverState = undefined;

    const oldEvents = ['hud', 'cooldown', 'weldReady', 'scorePopup', 'portCash', 'port', 'danger', 'overdrive', 'spectacle', 'gameover', 'revived', 'gate', 'gateHit', 'rescuePrompt', 'runStarted', 'paused', 'resumed', 'reset'];
    oldEvents.forEach((event) => this.events.off(event));

    this.state = {
      score: 0, distance: 0, speed: 110, combo: 1, angle: 0, best: 0,
      started: false, cooldown: 0, welds: 0, muted: false, nextColor: '#00B4D8',
      hasValidWeld: false, weldCount: 0, nextPort: 500, portProgress: 0, loadRatio: 0,
      boostRatio: 0, boostMultiplier: 1,
    };
    this.buttonWeldState = undefined;
    this.dangerPulse = false;
    this.portNearPulse = false;
    this.lastMutedRendered = undefined;

    this.headerBar = this.add.rectangle(GAME_WIDTH / 2, HUD_HEIGHT / 2, GAME_WIDTH, HUD_HEIGHT, 0x0B111E, 0.96).setDepth(-20);
    this.hudModules = this.add.graphics().setDepth(-19);

    // Left module
    this.scoreCaption = this.add.text(0, 0, 'SCORE', { fontFamily: UI_FONT, fontSize: '13px', color: '#CBD5E1', fontStyle: 'bold' });
    this.scoreText = this.add.text(0, 0, '000,000', { fontFamily: NUM_FONT, fontSize: '26px', color: '#F8FAFC', fontStyle: 'bold' });
    this.comboBg = this.add.graphics().setDepth(-18);
    this.comboText = this.add.text(0, 0, 'COMBO x1', { fontFamily: NUM_FONT, fontSize: '13px', color: '#FFE3A3', fontStyle: 'bold' }).setOrigin(0.5);
    this.nextCaption = this.add.text(0, 0, 'NEXT', { fontFamily: UI_FONT, fontSize: '13px', color: '#CBD5E1', fontStyle: 'bold' }).setOrigin(0.5);
    this.nextFrame = this.add.rectangle(0, 0, 40, 32, 0x0F172A, 1).setStrokeStyle(1.5, BEVEL);
    this.nextPreview = this.add.image(0, 0, 'block-#00B4D8').setDisplaySize(34, 26);

    // Center module
    this.portText = this.add.text(0, 20, 'PORT 1 · 0 / 500m', { fontFamily: NUM_FONT, fontSize: '14px', color: '#E2E8F0', fontStyle: 'bold' }).setOrigin(0.5);
    this.portBarGraphics = this.add.graphics().setDepth(-17);
    this.telemGraphics = this.add.graphics().setDepth(-17);
    this.loadText = this.add.text(0, 0, 'LOAD 0%', { fontFamily: NUM_FONT, fontSize: '13px', color: '#E2E8F0', fontStyle: 'bold' }).setOrigin(0.5);
    this.tiltText = this.add.text(0, 0, 'TILT 0°', { fontFamily: NUM_FONT, fontSize: '13px', color: '#E2E8F0', fontStyle: 'bold' }).setOrigin(0.5);
    this.speedText = this.add.text(0, 0, 'SPEED 110 KT', { fontFamily: NUM_FONT, fontSize: '13px', color: '#E2E8F0', fontStyle: 'bold' }).setOrigin(0.5);

    // Right module
    this.bestCaption = this.add.text(0, 0, 'BEST', { fontFamily: UI_FONT, fontSize: '13px', color: '#CBD5E1', fontStyle: 'bold' }).setOrigin(1, 0.5);
    this.bestText = this.add.text(0, 0, '000,000', { fontFamily: NUM_FONT, fontSize: '18px', color: '#F8FAFC', fontStyle: 'bold' }).setOrigin(1, 0.5);
    this.pauseButton = this.add.rectangle(0, 0, 40, 40, STEEL_CARD, 1).setStrokeStyle(1.5, BEVEL).setInteractive({ useHandCursor: true });
    this.pauseIcon = this.add.graphics().setDepth(-15);
    this.pauseButton.on('pointerdown', () => this.scene.get('GameScene').events.emit('pause'));
    this.soundButton = this.add.rectangle(0, 0, 40, 40, STEEL_CARD, 1).setStrokeStyle(1.5, BEVEL).setInteractive({ useHandCursor: true });
    this.soundIcon = this.add.graphics().setDepth(-15);
    this.soundButton.on('pointerdown', () => this.scene.get('GameScene').events.emit('mute'));

    // Bottom forged-steel Smash / Weld button
    this.smashButton = this.add.container(GAME_WIDTH / 2, GAME_HEIGHT - 74).setDepth(20);
    this.smashFrame = this.add.graphics();
    this.cooldownFill = this.add.graphics();
    this.smashLabel = this.add.text(0, -3, 'SMASH  [SPACE]', { fontFamily: UI_FONT, fontSize: '14px', color: '#F8FAFC', fontStyle: 'bold', letterSpacing: 1 }).setOrigin(0.5);
    this.smashButton.add([this.smashFrame, this.cooldownFill, this.smashLabel])
      .setSize(316, 44)
      .setInteractive(new Phaser.Geom.Rectangle(-158, -22, 316, 44), Phaser.Geom.Rectangle.Contains);
    this.smashButton.on('pointerdown', () => this.scene.get('GameScene').events.emit('smash'));

    this.events.on('hud', (s: HudState) => this.updateHud(s));
    this.events.on('cooldown', (value: number) => { this.state.cooldown = value; this.updateCooldown(); });
    this.events.on('weldReady', (ready: boolean, count = 0) => {
      this.state.hasValidWeld = ready;
      this.state.weldCount = count;
      this.updateButton();
    });
    this.events.on('scorePopup', (score: number, combo: number) => this.showNotice(`+${score.toLocaleString('en-US')}  ·  COMBO x${combo}`, 0xF59E0B));
    this.events.on('portCash', (score: number, index: number) => this.showNotice(`+${score.toLocaleString('en-US')}  ·  INGOT ${index}`, 0xF59E0B));
    this.events.on('port', (number: number) => this.showNotice(`PORT ${number}  ·  EXTRACTOR ACTIVE`, 0x38BDF8));
    this.events.on('danger', (danger: boolean) => this.tiltText.setColor(danger ? '#FB7185' : '#E2E8F0'));
    this.events.on('gateHit', (cut: number) => this.showNotice(`BRIDGE STRUCK  ·  -${cut} CRATES`, 0xFB7185));
    this.events.on('overdrive', () => this.showNotice('BOILER OVERDRIVE  ·  2X POWER', 0x38BDF8));
    this.events.on('spectacle', (message: string) => this.showNotice(message, 0x38BDF8));
    this.events.on('gameover', (score: number, best: number, revived: boolean, doubled: boolean, distance: number, reason: FailureReason = 'stack', newRecord = false) =>
      this.showGameOver(score, best, revived, doubled, distance, reason, newRecord));
    this.events.on('revived', () => this.clearOverlay());
    this.events.on('runStarted', () => this.clearOverlay());
    this.events.on('paused', () => this.showPause());
    this.events.on('resumed', () => this.clearOverlay());
    this.events.on('rescuePrompt', () => { this.rescueExpiresAt = Date.now() + 3000; this.showRescuePrompt(); });
    this.events.on('reset', () => { this.clearOverlay(); this.gameOverState = undefined; this.state.started = false; });

    this.layout(this.scale.width || GAME_WIDTH, this.scale.height || GAME_HEIGHT);
    this.scale.off('resize', this.handleResize, this);
    this.scale.on('resize', this.handleResize, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off('resize', this.handleResize, this));
    this.input.keyboard?.off('keydown', this.onMenuKeyDown, this);
    this.input.keyboard?.on('keydown', this.onMenuKeyDown, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.input.keyboard?.off('keydown', this.onMenuKeyDown, this));
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.shutdown, this);

    this.scene.get('GameScene').events.emit('requestHud');
    this.showStartScreen();
  }

  private shutdown(): void {
    for (const event of ['hud', 'cooldown', 'weldReady', 'scorePopup', 'portCash', 'port', 'danger', 'overdrive', 'spectacle', 'gameover', 'revived', 'gate', 'gateHit', 'rescuePrompt', 'runStarted', 'paused', 'resumed', 'reset']) {
      this.events.off(event);
    }
    this.input.keyboard?.off('keydown', this.onMenuKeyDown, this);
    this.scale.off('resize', this.handleResize, this);
    this.clearOverlay();
  }

  private layout(width: number, height: number): void {
    this.width = width;
    this.height = height;
    const narrow = width < 780;
    const compact = width < 520;
    this.lastLayoutNarrow = narrow;

    this.headerBar?.setPosition(width / 2, HUD_HEIGHT / 2).setSize(width, HUD_HEIGHT);
    this.hudModules?.clear();
    // Subtle bottom hairline on header bar
    this.hudModules.lineStyle(1, 0x1E293B, 1).lineBetween(0, HUD_HEIGHT - 0.5, width, HUD_HEIGHT - 0.5);

    const centerW = narrow ? Math.min(340, width * 0.44) : Math.min(476, Math.max(380, width * 0.37));
    const centerX = width / 2;

    if (!narrow) {
      const leftW = Math.min(358, Math.max(250, centerX - centerW / 2 - 20));
      const rightW = Math.min(260, Math.max(200, width - (centerX + centerW / 2) - 20));
      for (const [rx, rw] of [[12, leftW], [centerX - centerW / 2, centerW], [width - rightW - 12, rightW]] as const) {
        this.hudModules.fillStyle(STEEL_CARD, 0.88).fillRoundedRect(rx, 6, rw, HUD_HEIGHT - 12, 8);
        this.hudModules.lineStyle(1, BEVEL, 0.85).strokeRoundedRect(rx, 6, rw, HUD_HEIGHT - 12, 8);
      }
    }

    // Left module positioning
    const leftPad = compact ? 10 : 24;
    this.scoreCaption?.setPosition(leftPad, 14);
    this.scoreText?.setPosition(leftPad, 33).setFontSize(compact ? 22 : 26);

    const comboX = compact ? leftPad + 48 : leftPad + 168;
    const comboY = compact ? 74 : 50;
    this.comboBg?.clear();
    if (!compact) {
      this.comboBg.fillStyle(0x233046, 1).fillRoundedRect(comboX - 48, comboY - 13, 96, 26, 5);
      this.comboBg.lineStyle(1, 0x475569, 0.9).strokeRoundedRect(comboX - 48, comboY - 13, 96, 26, 5);
    }
    this.comboText?.setPosition(comboX, comboY).setVisible(!compact);

    const nextX = narrow ? leftPad + (compact ? 132 : 230) : Math.min(332, centerX - centerW / 2 - 42);
    this.nextCaption?.setPosition(nextX, 20).setVisible(!compact);
    this.nextFrame?.setPosition(nextX, compact ? 52 : 55).setSize(40, 32).setVisible(!compact);
    this.nextPreview?.setPosition(nextX, compact ? 52 : 55).setDisplaySize(34, 26).setVisible(!compact);

    // Right module positioning
    const rightEdge = width - (compact ? 10 : 22);
    const soundX = rightEdge - 20;
    const pauseX = rightEdge - 68;
    const btnY = 46;
    this.pauseButton?.setPosition(pauseX, btnY).setSize(40, 40);
    this.soundButton?.setPosition(soundX, btnY).setSize(40, 40);
    this.drawButtonIcons(pauseX, btnY, soundX, btnY, this.state.muted);

    const bestX = pauseX - 30;
    this.bestCaption?.setPosition(bestX, 28).setVisible(!narrow);
    this.bestText?.setPosition(bestX, 53).setVisible(!narrow);

    // Center module: strictly 2 non-overlapping rows
    this.portText?.setPosition(centerX, 20).setFontSize(compact ? 13 : 14);

    // Row 2 telemetry texts
    const telemY = 62;
    const badgeStep = narrow ? Math.min(106, centerW * 0.33) : Math.min(150, centerW * 0.32);
    this.loadText?.setPosition(centerX - badgeStep, telemY).setFontSize(13);
    this.tiltText?.setPosition(centerX, telemY).setFontSize(13);
    this.speedText?.setPosition(centerX + badgeStep, telemY).setFontSize(13);

    // Bottom smash/weld button cleanly above the 52px ad rail
    const btnScale = Math.min(1, (width - 24) / 320);
    this.smashButton?.setPosition(width / 2, height - 80).setScale(btnScale);
    this.updateButton(true);
    this.updateCooldown();
    this.drawPortAndTelemetryBars();

    if (this.overlayMode) this.refreshOverlay();
  }

  private drawButtonIcons(pauseX: number, pauseY: number, soundX: number, soundY: number, muted: boolean): void {
    this.pauseIcon.clear();
    this.pauseIcon.fillStyle(0xF8FAFC, 1);
    this.pauseIcon.fillRoundedRect(pauseX - 6, pauseY - 8, 4, 16, 1.5);
    this.pauseIcon.fillRoundedRect(pauseX + 2, pauseY - 8, 4, 16, 1.5);

    this.soundIcon.clear();
    this.soundIcon.fillStyle(muted ? 0x94A3B8 : 0xF8FAFC, 1);
    // Clean speaker cone
    this.soundIcon.fillRect(soundX - 9, soundY - 4, 5, 8);
    this.soundIcon.fillTriangle(soundX - 4, soundY - 4, soundX + 3, soundY - 9, soundX + 3, soundY + 9);
    this.soundIcon.fillTriangle(soundX - 4, soundY - 4, soundX - 4, soundY + 4, soundX + 3, soundY + 9);
    if (muted) {
      this.soundIcon.lineStyle(2, 0xFB7185, 1);
      this.soundIcon.lineBetween(soundX + 6, soundY - 5, soundX + 12, soundY + 5);
      this.soundIcon.lineBetween(soundX + 12, soundY - 5, soundX + 6, soundY + 5);
    } else {
      this.soundIcon.lineStyle(1.8, 0x38BDF8, 0.95);
      this.soundIcon.beginPath();
      this.soundIcon.arc(soundX + 4, soundY, 5, -0.7, 0.7);
      this.soundIcon.strokePath();
      this.soundIcon.beginPath();
      this.soundIcon.arc(soundX + 4, soundY, 9, -0.65, 0.65);
      this.soundIcon.strokePath();
    }
    this.lastMutedRendered = muted;
  }

  private handleResize(size: Phaser.Structs.Size): void { this.layout(size.width, size.height); }

  private updateHud(state: HudState): void {
    this.state = state;
    this.scoreText.setText(formatCommaPadded(state.score));
    this.bestText.setText(formatCommaPadded(state.best));
    this.comboText.setText(`COMBO x${state.combo}`);
    this.nextPreview.setTexture(`block-${state.nextColor}`);

    const portNo = Math.max(1, Math.round(state.nextPort / PORT_INTERVAL));
    const progress = Phaser.Math.Clamp(state.portProgress, 0, 1);
    const portDistance = Math.min(PORT_INTERVAL, Math.max(0, Math.round(progress * PORT_INTERVAL)));
    const remainingToPort = Math.max(0, state.nextPort - state.distance);
    const nearPort = state.started && (remainingToPort <= PORT_AHEAD_ALERT_METERS || progress >= 0.76);
    this.portText.setText(`PORT ${portNo} · ${portDistance} / ${PORT_INTERVAL}m`).setColor(nearPort ? '#7DF9FF' : '#E2E8F0');

    if (nearPort !== this.portNearPulse) {
      this.portNearPulse = nearPort;
      this.tweens.killTweensOf(this.portText);
      this.portText.setAlpha(1);
      if (this.portNearPulse) {
        this.tweens.add({ targets: this.portText, alpha: 0.7, duration: 380, yoyo: true, repeat: -1 });
      }
    }

    const load = Phaser.Math.Clamp(state.loadRatio, 0, 1);
    const loadColor = load >= 0.78 ? '#FB7185' : load >= 0.45 ? '#FBBF24' : '#E2E8F0';
    this.loadText.setText(`LOAD ${Math.round(load * 100)}%`).setColor(loadColor);

    const degrees = Math.round(Math.abs(Phaser.Math.RadToDeg(state.angle)));
    const tiltColor = degrees >= 23 ? '#FB7185' : degrees >= 14 ? '#FBBF24' : '#E2E8F0';
    this.tiltText.setText(`TILT ${degrees}°`).setColor(tiltColor);
    if ((degrees >= 23) !== this.dangerPulse) {
      this.dangerPulse = degrees >= 23;
      this.tweens.killTweensOf(this.tiltText);
      this.tiltText.setAlpha(1);
      if (this.dangerPulse) this.tweens.add({ targets: this.tiltText, alpha: 0.45, duration: 340, yoyo: true, repeat: -1 });
    }

    const boosting = state.boostRatio > 0.01;
    if (boosting) {
      this.speedText.setText(`BOOST ${state.boostMultiplier.toFixed(1)}x`).setColor('#FFE066');
    } else {
      this.speedText.setText(`SPEED ${Math.round(state.speed)} KT`).setColor('#E2E8F0');
    }

    if (this.lastMutedRendered !== state.muted) {
      const rightEdge = this.width - (this.width < 520 ? 10 : 22);
      this.drawButtonIcons(rightEdge - 68, 46, rightEdge - 20, 46, state.muted);
    }

    this.drawPortAndTelemetryBars(nearPort);
    this.updateButton();
    this.updateCooldown();
  }

  private drawPortAndTelemetryBars(nearPort = false): void {
    const narrow = this.lastLayoutNarrow;
    const centerX = this.width / 2;
    const centerW = narrow ? Math.min(340, this.width * 0.44) : Math.min(476, Math.max(380, this.width * 0.37));

    // Row 1 Progress Bar at y = 40, height = 10px
    const barW = Math.min(narrow ? 210 : 388, centerW - 24);
    const barX = centerX - barW / 2;
    const barY = 35;
    const barH = 10;
    const progress = Phaser.Math.Clamp(this.state.portProgress, 0, 1);

    this.portBarGraphics.clear();
    this.portBarGraphics.fillStyle(0x0B1220, 1).fillRoundedRect(barX, barY, barW, barH, 5);
    this.portBarGraphics.lineStyle(1, nearPort ? 0x38BDF8 : 0x334155, 1).strokeRoundedRect(barX, barY, barW, barH, 5);
    const fillW = Math.max(progress > 0 ? 8 : 0, barW * progress);
    if (fillW > 0) {
      const fillColor = nearPort ? (progress >= 0.9 ? 0xFFE066 : 0x38BDF8) : GOLD;
      this.portBarGraphics.fillStyle(0x0EA5E9, 0.9).fillRoundedRect(barX + 1, barY + 1, Math.max(6, fillW - 2), barH - 2, 4);
      if (fillW > 12) {
        this.portBarGraphics.fillStyle(fillColor, 0.95).fillRoundedRect(barX + fillW * 0.35, barY + 1, Math.max(4, fillW * 0.65 - 1), barH - 2, 4);
      }
      this.portBarGraphics.fillStyle(0xFFFBEB, 1).fillCircle(barX + fillW - 3, barY + barH / 2, 3.5);
    }

    // Row 2 Telemetry Pills & Micro-bars at y = 68
    this.telemGraphics.clear();
    const badgeStep = narrow ? Math.min(106, centerW * 0.33) : Math.min(150, centerW * 0.32);
    const pillW = narrow ? Math.max(88, badgeStep - 6) : 138;
    const pillH = 31;
    const pillTop = 53;
    const microW = pillW - 18;
    const microY = 76;

    // 1. LOAD pill
    const loadX = centerX - badgeStep;
    const load = Phaser.Math.Clamp(this.state.loadRatio, 0, 1);
    const loadBarColor = load >= 0.78 ? 0xFB7185 : load >= 0.45 ? 0xFBBF24 : CYAN;
    this.drawTelemetryPill(loadX, pillTop, pillW, pillH, load >= 0.78 ? 0xFB7185 : 0x334155, microW, microY, load, loadBarColor);

    // 2. TILT pill
    const tiltX = centerX;
    const degrees = Math.abs(Phaser.Math.RadToDeg(this.state.angle));
    const tiltRatio = Phaser.Math.Clamp(degrees / 30, 0, 1);
    const tiltBarColor = degrees >= 23 ? 0xFB7185 : degrees >= 14 ? 0xFBBF24 : CYAN;
    this.drawTelemetryPill(tiltX, pillTop, pillW, pillH, degrees >= 23 ? 0xFB7185 : 0x334155, microW, microY, tiltRatio, tiltBarColor);

    // 3. SPEED / BOOST pill
    const speedX = centerX + badgeStep;
    const boosting = this.state.boostRatio > 0.01;
    const speedRatio = boosting ? Phaser.Math.Clamp(this.state.boostRatio, 0, 1) : Phaser.Math.Clamp((this.state.speed - 90) / 260, 0.15, 1);
    const speedBorder = boosting ? 0xF59E0B : 0x334155;
    const speedFill = boosting ? (this.state.boostRatio > 0.45 ? 0xFFE066 : 0x38BDF8) : 0x64748B;
    this.drawTelemetryPill(speedX, pillTop, pillW, pillH, speedBorder, microW, microY, speedRatio, speedFill, boosting);
  }

  private drawTelemetryPill(
    cx: number,
    top: number,
    w: number,
    h: number,
    borderColor: number,
    microW: number,
    microY: number,
    ratio: number,
    fillColor: number,
    highlight = false,
  ): void {
    const x = cx - w / 2;
    this.telemGraphics.fillStyle(highlight ? 0x1E293B : 0x0E1626, 0.96).fillRoundedRect(x, top, w, h, 6);
    this.telemGraphics.lineStyle(highlight ? 1.5 : 1, borderColor, highlight ? 0.95 : 0.85).strokeRoundedRect(x, top, w, h, 6);
    const barX = cx - microW / 2;
    this.telemGraphics.fillStyle(0x1E293B, 1).fillRoundedRect(barX, microY, microW, 4, 2);
    const fw = Math.max(ratio > 0 ? 4 : 0, microW * Phaser.Math.Clamp(ratio, 0, 1));
    if (fw > 0) {
      this.telemGraphics.fillStyle(fillColor, 1).fillRoundedRect(barX, microY, fw, 4, 2);
    }
  }

  private updateButton(force = false): void {
    const key = `${this.state.hasValidWeld}:${this.state.weldCount}`;
    if (!force && this.buttonWeldState === key) return;
    this.buttonWeldState = key;
    const weldReady = this.state.hasValidWeld && this.state.weldCount >= 2;

    this.smashLabel
      .setText(weldReady ? `WELD x${this.state.weldCount}  [SPACE]` : 'SMASH  [SPACE]')
      .setColor(weldReady ? '#FFF7D6' : '#F8FAFC')
      .setFontSize(weldReady ? 15 : 14);

    this.smashFrame.clear();
    // Outer forged-steel bevel
    this.smashFrame.fillStyle(weldReady ? 0x2F2412 : 0x182232, 1).fillRoundedRect(-158, -22, 316, 44, 7);
    this.smashFrame.lineStyle(1.5, weldReady ? 0xFCD34D : 0x475569, 0.95).strokeRoundedRect(-158, -22, 316, 44, 7);
    // Top specular bevel line + bottom shadow bevel
    this.smashFrame.lineStyle(1.5, weldReady ? 0xFEF08A : 0x94A3B8, 0.45).lineBetween(-150, -20, 150, -20);
    this.smashFrame.lineStyle(2, 0x090D16, 0.85).lineBetween(-150, 20, 150, 20);
    // Left/right forged corner rivets
    for (const rx of [-146, 146]) {
      this.smashFrame.fillStyle(0x64748B, 1).fillCircle(rx, -10, 2).fillCircle(rx, 10, 2);
    }

    this.tweens.killTweensOf(this.smashButton);
    this.smashButton.setAlpha(1);
    if (weldReady) {
      this.tweens.add({ targets: this.smashButton, alpha: 0.84, duration: 420, yoyo: true, repeat: -1 });
    }
  }

  private updateCooldown(): void {
    if (!this.cooldownFill) return;
    const progress = Phaser.Math.Clamp(this.state.cooldown, 0, 1);
    const weldReady = this.state.hasValidWeld && this.state.weldCount >= 2;
    const trackW = 284;
    const trackX = -trackW / 2;
    const trackY = 12;
    this.cooldownFill.clear();
    this.cooldownFill.fillStyle(0x0B1220, 0.95).fillRoundedRect(trackX, trackY, trackW, 5, 2.5);
    const fillW = trackW * progress;
    if (fillW > 1) {
      this.cooldownFill.fillStyle(weldReady ? GOLD : CYAN, 1).fillRoundedRect(trackX, trackY, fillW, 5, 2.5);
    }
  }

  private onMenuKeyDown(event: KeyboardEvent): void {
    if (event.repeat) return;
    const game = this.scene.get('GameScene');
    if (event.code === 'Escape') {
      if (this.overlayMode === 'pause') game.events.emit('resume');
      else if (this.overlayMode === 'rescue') game.events.emit('skipRescue');
      else if (!this.overlayMode && this.state.started) game.events.emit('pause');
      return;
    }
    if (event.code !== 'Space' && event.code !== 'Enter') return;
    if (this.overlayMode === 'start') game.events.emit('play');
    else if (this.overlayMode === 'pause') game.events.emit('resume');
    else if (this.overlayMode === 'gameover') game.events.emit('retry');
  }

  private panel(parent: Phaser.GameObjects.Container, cx: number, cy: number, width: number, height: number, accent = GOLD): void {
    const g = this.add.graphics();
    g.fillStyle(0x000000, 0.56).fillRoundedRect(cx - width / 2 + 5, cy - height / 2 + 8, width, height, 12);
    g.fillStyle(STEEL, 0.99).fillRoundedRect(cx - width / 2, cy - height / 2, width, height, 12);
    g.lineStyle(2, BEVEL, 1).strokeRoundedRect(cx - width / 2, cy - height / 2, width, height, 12);
    g.fillStyle(accent, 1).fillRoundedRect(cx - width / 2 + 2, cy - height / 2 + 2, width - 4, 6, { tl: 10, tr: 10, bl: 0, br: 0 });
    for (const x of [cx - width / 2 + 15, cx + width / 2 - 15]) {
      for (const y of [cy - height / 2 + 18, cy + height / 2 - 18]) {
        g.fillStyle(0x64748B, 1).fillCircle(x, y, 3);
        g.fillStyle(0x1B2230, 1).fillCircle(x, y, 1.3);
      }
    }
    parent.add(g);
  }

  private addAction(parent: Phaser.GameObjects.Container, y: number, label: string, action: () => void, width = 360, height = 46, primary = false): void {
    const cx = this.width / 2;
    const bg = this.add.rectangle(cx, y, width, height, primary ? GOLD : STEEL_CARD, 1)
      .setStrokeStyle(2, primary ? 0xFFD27A : BEVEL)
      .setInteractive({ useHandCursor: true });
    const text = this.add.text(cx, y, label, {
      fontFamily: UI_FONT,
      fontSize: primary ? '16px' : '14px',
      color: primary ? '#0F172A' : '#E2E8F0',
      fontStyle: 'bold',
      align: 'center',
    }).setOrigin(0.5);
    bg.on('pointerdown', action);
    parent.add([bg, text]);
  }

  private showStartScreen(): void {
    this.clearOverlay();
    this.overlayMode = 'start';
    this.overlay = this.add.container(0, 0).setDepth(80);
    const cx = this.width / 2, cy = this.height / 2;
    const cardW = Math.min(470, this.width - 28), cardH = Math.min(410, this.height - 28);
    const backdrop = this.add.rectangle(cx, cy, this.width, this.height, 0x050913, 0.62).setInteractive();
    backdrop.on('pointerdown', () => this.scene.get('GameScene').events.emit('play'));
    this.overlay.add(backdrop);
    this.panel(this.overlay, cx, cy, cardW, cardH, GOLD);
    this.overlay.add(this.add.text(cx, cy - cardH * 0.34, 'STACK-QUAKE FOUNDRY', {
      fontFamily: UI_FONT, fontSize: this.width < 500 ? '22px' : '28px', color: '#F8FAFC', fontStyle: 'bold', align: 'center',
    }).setOrigin(0.5));
    this.overlay.add(this.add.text(cx, cy - 104, 'IRON  ·  MAGMA  ·  MOMENTUM', {
      fontFamily: UI_FONT, fontSize: '13px', color: '#FBBF24', fontStyle: 'bold', letterSpacing: 1.4,
    }).setOrigin(0.5));
    const items = ['AIM A COLUMN AND DROP', 'MATCH COLORS, THEN SMASH', 'WELDS LIGHTEN YOUR LOAD'];
    items.forEach((item, i) => {
      const y = cy - 58 + i * 42;
      this.overlay!.add(this.add.circle(cx - 142, y, 8, [0x00B4D8, 0xF59E0B, 0xF43F5E][i]).setStrokeStyle(2, 0xCBD5E1));
      this.overlay!.add(this.add.text(cx - 122, y, item, {
        fontFamily: UI_FONT, fontSize: '13px', color: '#CBD5E1', fontStyle: 'bold',
      }).setOrigin(0, 0.5));
    });
    this.addAction(this.overlay, cy + cardH * 0.34, 'PLAY  [SPACE / TAP]', () => this.scene.get('GameScene').events.emit('play'), cardW - 60, 54, true);
  }

  private showPause(): void {
    this.clearOverlay();
    this.overlayMode = 'pause';
    this.overlay = this.add.container(0, 0).setDepth(80);
    this.overlay.add(this.add.rectangle(this.width / 2, this.height / 2, this.width, this.height, 0x050913, 0.7).setInteractive());
    const cx = this.width / 2, cy = this.height / 2;
    this.panel(this.overlay, cx, cy, Math.min(380, this.width - 32), 250, GOLD);
    this.overlay.add(this.add.text(cx, cy - 78, 'FOUNDRY PAUSED', { fontFamily: UI_FONT, fontSize: '24px', color: '#F8FAFC', fontStyle: 'bold' }).setOrigin(0.5));
    this.addAction(this.overlay, cy - 6, 'RESUME  [ESC / SPACE]', () => this.scene.get('GameScene').events.emit('resume'), Math.min(310, this.width - 56), 48, true);
    this.addAction(this.overlay, cy + 56, 'RESTART RUN', () => this.scene.get('GameScene').events.emit('retry'), Math.min(310, this.width - 56));
  }

  private showRescuePrompt(): void {
    this.clearOverlay();
    this.overlayMode = 'rescue';
    this.overlay = this.add.container(0, 0).setDepth(80);
    const cx = this.width / 2, cy = this.height / 2, cardW = Math.min(500, this.width - 28), cardH = 236;
    this.overlay.add(this.add.rectangle(cx, cy, this.width, this.height, 0x050913, 0.66).setInteractive());
    this.panel(this.overlay, cx, cy, cardW, cardH, 0xFB7185);
    this.overlay.add(this.add.text(cx, cy - 69, 'HULL CRITICAL', { fontFamily: UI_FONT, fontSize: this.width < 500 ? '20px' : '25px', color: '#FFF1F2', fontStyle: 'bold' }).setOrigin(0.5));
    this.overlay.add(this.add.text(cx, cy - 37, 'EMERGENCY PUMP?  [WATCH AD]', { fontFamily: UI_FONT, fontSize: '13px', color: '#FDBA74', fontStyle: 'bold' }).setOrigin(0.5));
    const remaining = Math.max(0, this.rescueExpiresAt - Date.now());
    const track = this.add.rectangle(cx, cy - 10, Math.min(300, cardW - 72), 5, 0x334155, 1);
    this.overlay.add(track);
    this.rescueProgress = this.add.rectangle(cx - track.width / 2, cy - 10, track.width * remaining / 3000, 5, 0xFBBF24, 1).setOrigin(0, 0.5);
    this.overlay.add(this.rescueProgress);
    if (remaining > 0) this.tweens.add({ targets: this.rescueProgress, width: 0, duration: remaining, ease: 'Linear' });
    this.addAction(this.overlay, cy + 35, 'WATCH AD  ·  PUMP HULL', () => this.scene.get('GameScene').events.emit('revive'), Math.min(310, cardW - 60), 44, true);
    this.addAction(this.overlay, cy + 83, 'SKIP  [ESC]', () => this.scene.get('GameScene').events.emit('skipRescue'), Math.min(310, cardW - 60), 38);
  }

  private showGameOver(score: number, best: number, revived: boolean, doubled: boolean, distance: number, reason: FailureReason, newRecord: boolean): void {
    this.gameOverState = { score, best, revived, doubled, distance, reason, newRecord };
    this.clearOverlay();
    this.overlayMode = 'gameover';
    this.overlay = this.add.container(0, 0).setDepth(80);
    const cx = this.width / 2, cy = this.height / 2, cardW = Math.min(500, this.width - 28), cardH = Math.min(470, this.height - 24);
    this.overlay.add(this.add.rectangle(cx, cy, this.width, this.height, 0x050913, 0.78).setInteractive());
    this.panel(this.overlay, cx, cy, cardW, cardH, reason === 'capsized' ? 0xFB7185 : GOLD);
    const reasonText: Record<FailureReason, string> = { capsized: 'CAPSIZED!', overload: 'SUNK BY OVERLOAD!', stack: 'STACK OVERFLOW!' };
    this.overlay.add(this.add.text(cx, cy - cardH * 0.38, reasonText[reason], {
      fontFamily: UI_FONT, fontSize: this.width < 500 ? '22px' : '28px', color: reason === 'capsized' ? '#FDA4AF' : '#F8FAFC', fontStyle: 'bold', align: 'center',
    }).setOrigin(0.5));
    if (newRecord) {
      this.overlay.add(this.add.text(cx, cy - cardH * 0.27, 'NEW RECORD', {
        fontFamily: UI_FONT, fontSize: '13px', color: '#FFE7A3', fontStyle: 'bold', backgroundColor: '#573B12', padding: { x: 10, y: 5 },
      }).setOrigin(0.5));
    }
    const statsY = cy - 46, statW = Math.min(185, cardW * 0.39);
    for (const [x, title, value] of [[cx - cardW * 0.22, 'FINAL SCORE', Math.floor(score).toLocaleString('en-US')], [cx + cardW * 0.22, 'DISTANCE', `${Math.floor(distance)} m`]] as const) {
      const card = this.add.rectangle(x, statsY, statW, 76, STEEL_CARD, 1).setStrokeStyle(1, BEVEL);
      this.overlay.add(card);
      this.overlay.add(this.add.text(x, statsY - 17, title, { fontFamily: UI_FONT, fontSize: '13px', color: '#CBD5E1', fontStyle: 'bold' }).setOrigin(0.5));
      this.overlay.add(this.add.text(x, statsY + 11, value, { fontFamily: NUM_FONT, fontSize: this.width < 500 ? '18px' : '22px', color: '#F8FAFC', fontStyle: 'bold' }).setOrigin(0.5));
    }
    this.overlay.add(this.add.text(cx, statsY + 55, `BEST  ${Math.floor(best).toLocaleString('en-US')}`, { fontFamily: NUM_FONT, fontSize: '14px', color: '#FCD34D', fontStyle: 'bold' }).setOrigin(0.5));
    this.addAction(this.overlay, cy + cardH * 0.23, 'PLAY AGAIN  [SPACE / TAP]', () => this.scene.get('GameScene').events.emit('retry'), cardW - 52, 54, true);
    this.addAction(this.overlay, cy + cardH * 0.36, doubled ? 'SCORE DOUBLED' : '2X SCORE BONUS · WATCH AD', () => { if (!doubled) this.scene.get('GameScene').events.emit('doubleScore'); }, cardW - 52, 42);
  }

  private refreshOverlay(): void {
    const mode = this.overlayMode;
    if (!mode) return;
    if (mode === 'start') this.showStartScreen();
    else if (mode === 'pause') this.showPause();
    else if (mode === 'rescue') this.showRescuePrompt();
    else if (mode === 'gameover' && this.gameOverState) {
      const g = this.gameOverState;
      this.showGameOver(g.score, g.best, g.revived, g.doubled, g.distance, g.reason, g.newRecord);
    }
  }

  private showNotice(label: string, accentColor = 0x38BDF8): void {
    const y = Math.max(114, this.height * 0.19);
    const container = this.add.container(this.width / 2, y).setDepth(50);
    const text = this.add.text(4, 0, label, {
      fontFamily: NUM_FONT,
      fontSize: '15px',
      color: '#F8FAFC',
      fontStyle: 'bold',
    }).setOrigin(0.5);
    const pillW = Math.max(170, text.width + 32);
    const pillH = 34;
    const bg = this.add.graphics();
    bg.fillStyle(0x0B1220, 0.82).fillRoundedRect(-pillW / 2, -pillH / 2, pillW, pillH, 6);
    bg.lineStyle(1, 0x334155, 0.7).strokeRoundedRect(-pillW / 2, -pillH / 2, pillW, pillH, 6);
    bg.fillStyle(accentColor, 1).fillRoundedRect(-pillW / 2, -pillH / 2, 3, pillH, { tl: 6, bl: 6, tr: 0, br: 0 });
    container.add([bg, text]);
    this.tweens.add({
      targets: container,
      alpha: 0,
      y: y - 22,
      delay: 750,
      duration: 420,
      ease: 'Cubic.Out',
      onComplete: () => container.destroy(),
    });
  }

  private clearOverlay(): void {
    if (this.rescueProgress) this.tweens.killTweensOf(this.rescueProgress);
    this.rescueProgress = undefined;
    this.overlay?.destroy(true);
    this.overlay = undefined;
    this.overlayMode = undefined;
  }
}
