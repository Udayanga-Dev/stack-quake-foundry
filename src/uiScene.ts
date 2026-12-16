import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH, PORT_INTERVAL } from './config';
import { hasExternalBannerAd } from './portal';
import type { FailureReason } from './gameScene';

interface HudState { score: number; distance: number; speed: number; combo: number; angle: number; best: number; started: boolean; cooldown: number; welds: number; muted: boolean; nextColor: string; hasValidWeld: boolean; nextPort: number; portProgress: number; loadRatio: number; }
type OverlayMode = 'start' | 'pause' | 'rescue' | 'gameover' | undefined;
type GameOverState = { score: number; best: number; revived: boolean; doubled: boolean; distance: number; reason: FailureReason };

export class UiScene extends Phaser.Scene {
  private scoreText!: Phaser.GameObjects.Text; private scoreCaption!: Phaser.GameObjects.Text; private bestText!: Phaser.GameObjects.Text;
  private comboText!: Phaser.GameObjects.Text; private tiltText!: Phaser.GameObjects.Text; private loadText!: Phaser.GameObjects.Text;
  private nextPreview!: Phaser.GameObjects.Image; private nextCaption!: Phaser.GameObjects.Text; private nextFrame!: Phaser.GameObjects.Rectangle;
  private pauseButton!: Phaser.GameObjects.Rectangle; private pauseText!: Phaser.GameObjects.Text; private soundButton!: Phaser.GameObjects.Rectangle; private muteText!: Phaser.GameObjects.Text;
  private headerBar!: Phaser.GameObjects.Rectangle; private portText!: Phaser.GameObjects.Text; private portTrack!: Phaser.GameObjects.Rectangle;
  private portFill!: Phaser.GameObjects.Rectangle; private portBoat!: Phaser.GameObjects.Arc; private loadTrack!: Phaser.GameObjects.Rectangle;
  private loadFill!: Phaser.GameObjects.Rectangle; private warningText!: Phaser.GameObjects.Text; private gateText!: Phaser.GameObjects.Text;
  private smashButton!: Phaser.GameObjects.Container; private smashLabel!: Phaser.GameObjects.Text; private cooldownFill!: Phaser.GameObjects.Rectangle;
  private distanceText!: Phaser.GameObjects.Text; private overlay?: Phaser.GameObjects.Container; private overlayMode: OverlayMode;
  private buttonWeldState?: boolean; private dangerPulse = false; private loadPulse = false;
  private width = GAME_WIDTH; private height = GAME_HEIGHT; private gameOverState?: GameOverState;
  private state: HudState = { score: 0, distance: 0, speed: 110, combo: 1, angle: 0, best: 0, started: false, cooldown: 0, welds: 0, muted: false, nextColor: '#00D2FF', hasValidWeld: false, nextPort: 500, portProgress: 0, loadRatio: 0 };
  public constructor() { super('UiScene'); }

  public create(): void {
    document.getElementById('ad-banner-slot')?.setAttribute('data-ad-active', String(hasExternalBannerAd()));
    this.tweens.killAll(); this.time.removeAllEvents(); this.overlay?.destroy(true); this.overlay = undefined; this.overlayMode = undefined; this.gameOverState = undefined;
    const oldEvents = ['hud', 'cooldown', 'weldReady', 'scorePopup', 'portCash', 'port', 'danger', 'overdrive', 'spectacle', 'gameover', 'revived', 'gate', 'gateHit', 'rescuePrompt', 'runStarted', 'paused', 'resumed', 'reset'];
    oldEvents.forEach((event) => this.events.off(event));
    this.state = { score: 0, distance: 0, speed: 110, combo: 1, angle: 0, best: 0, started: false, cooldown: 0, welds: 0, muted: false, nextColor: '#00D2FF', hasValidWeld: false, nextPort: 500, portProgress: 0, loadRatio: 0 };
    this.buttonWeldState = undefined; this.dangerPulse = false; this.loadPulse = false;
    this.headerBar = this.add.rectangle(GAME_WIDTH / 2, 43, GAME_WIDTH, 86, 0x080d16, .91).setDepth(-20);
    this.scoreCaption = this.add.text(28, 10, 'SCORE', { fontFamily: 'sans-serif', fontSize: '14px', color: '#fff', fontStyle: 'bold', letterSpacing: 1 });
    this.scoreText = this.add.text(28, 27, '000000', { fontFamily: 'sans-serif', fontSize: '26px', color: '#fff', fontStyle: 'bold' });
    this.comboText = this.add.text(154, 27, 'COMBO x1', { fontFamily: 'sans-serif', fontSize: '14px', color: '#FFE066', fontStyle: 'bold', backgroundColor: '#202A3B', padding: { x: 8, y: 6 } }).setOrigin(0, .5);
    this.nextCaption = this.add.text(288, 27, 'NEXT', { fontFamily: 'sans-serif', fontSize: '14px', color: '#AAB4C5', fontStyle: 'bold' }).setOrigin(1, .5);
    this.nextFrame = this.add.rectangle(316, 27, 40, 40, 0x141d2d, .96).setStrokeStyle(1, 0x526071);
    this.nextPreview = this.add.image(316, 27, 'block-#00D2FF').setDisplaySize(32, 26);
    this.bestText = this.add.text(GAME_WIDTH - 164, 27, 'BEST 0', { fontFamily: 'sans-serif', fontSize: '14px', color: '#D8E5F7' }).setOrigin(1, .5);
    this.pauseButton = this.add.rectangle(GAME_WIDTH - 110, 27, 36, 36, 0x202a3b, .34).setStrokeStyle(1, 0x62748b, .8).setInteractive({ useHandCursor: true });
    this.pauseText = this.add.text(GAME_WIDTH - 110, 27, '||', { fontFamily: 'sans-serif', fontSize: '18px', color: '#fff', fontStyle: 'bold' }).setOrigin(.5);
    this.pauseButton.on('pointerdown', () => this.scene.get('GameScene').events.emit('pause'));
    this.soundButton = this.add.rectangle(GAME_WIDTH - 56, 27, 36, 36, 0x202a3b, .34).setStrokeStyle(1, 0x62748b, .8).setInteractive({ useHandCursor: true });
    this.muteText = this.add.text(GAME_WIDTH - 56, 27, 'S', { fontFamily: 'sans-serif', fontSize: '16px', color: '#fff', fontStyle: 'bold' }).setOrigin(.5);
    this.soundButton.on('pointerdown', () => this.scene.get('GameScene').events.emit('mute'));
    this.portText = this.add.text(GAME_WIDTH / 2, 13, 'BOAT  ────●────  PORT 1: 500m', { fontFamily: 'sans-serif', fontSize: '14px', color: '#F2F5FA', fontStyle: 'bold' }).setOrigin(.5);
    this.portTrack = this.add.rectangle(GAME_WIDTH / 2, 39, 280, 4, 0x526071, .9);
    this.portFill = this.add.rectangle(GAME_WIDTH / 2 - 140, 39, 0, 4, 0xffb800, 1).setOrigin(0, .5);
    this.portBoat = this.add.circle(GAME_WIDTH / 2 - 140, 39, 5, 0x00d2ff).setStrokeStyle(1, 0xffffff);
    this.distanceText = this.add.text(GAME_WIDTH / 2, 76, '0 m', { fontFamily: 'sans-serif', fontSize: '12px', color: '#AAB4C5' }).setOrigin(.5);
    this.loadText = this.add.text(GAME_WIDTH / 2 - 150, 62, 'LOAD 0%', { fontFamily: 'sans-serif', fontSize: '14px', color: '#00D2FF', fontStyle: 'bold', backgroundColor: '#172331', padding: { x: 9, y: 5 } }).setOrigin(1, .5);
    this.loadTrack = this.add.rectangle(GAME_WIDTH / 2 - 143, 62, 112, 7, 0x26364d, .95).setOrigin(0, .5);
    this.loadFill = this.add.rectangle(GAME_WIDTH / 2 - 143, 62, 0, 5, 0x00d2ff, 1).setOrigin(0, .5);
    this.tiltText = this.add.text(GAME_WIDTH / 2 + 12, 62, 'TILT 0°', { fontFamily: 'sans-serif', fontSize: '14px', color: '#00D2FF', fontStyle: 'bold', backgroundColor: '#172331', padding: { x: 8, y: 4 } }).setOrigin(0, .5);
    this.warningText = this.add.text(GAME_WIDTH / 2, 79, '', { fontFamily: 'sans-serif', fontSize: '12px', color: '#FF3B55', fontStyle: 'bold' }).setOrigin(.5);
    this.gateText = this.add.text(GAME_WIDTH / 2, 96, '', { fontFamily: 'sans-serif', fontSize: '12px', color: '#FFB800', fontStyle: 'bold' }).setOrigin(.5);
    this.smashButton = this.add.container(GAME_WIDTH / 2, GAME_HEIGHT - 80).setDepth(20);
    const frame = this.add.graphics(); frame.fillStyle(0x202a3b, 1).fillRoundedRect(-160, -22, 320, 44, 12); frame.lineStyle(2, 0x526071, .9).strokeRoundedRect(-160, -22, 320, 44, 12);
    this.smashLabel = this.add.text(0, 0, 'HYDRAULIC SMASH', { fontFamily: 'sans-serif', fontSize: '15px', color: '#F5F8FF', fontStyle: 'bold', letterSpacing: 1 }).setOrigin(.5);
    this.smashButton.add([frame, this.smashLabel]).setSize(320, 44).setInteractive(new Phaser.Geom.Rectangle(-160, -22, 320, 44), Phaser.Geom.Rectangle.Contains);
    this.smashButton.on('pointerdown', () => this.scene.get('GameScene').events.emit('smash'));
    this.cooldownFill = this.add.rectangle(0, 0, 0, 4, 0x00d2ff).setOrigin(0, .5).setDepth(22);
    this.events.on('hud', (s: HudState) => this.updateHud(s));
    this.events.on('cooldown', (value: number) => { this.state.cooldown = value; this.updateCooldown(); });
    this.events.on('weldReady', (ready: boolean) => { this.state.hasValidWeld = ready; this.updateButton(); });
    this.events.on('scorePopup', (score: number, combo: number) => this.showNotice(`+${score} · COMBO x${combo}`));
    this.events.on('portCash', (score: number, index: number) => this.showNotice(`+${score.toLocaleString()} · INGOT ${index}`));
    this.events.on('port', (number: number) => this.showNotice(`SMELTER PORT ${number} · EXTRACTOR ACTIVE`));
    this.events.on('danger', (danger: boolean) => this.tiltText.setColor(danger ? '#FF3B6B' : '#00D2FF'));
    this.events.on('gate', (clearance: number, distance: number) => this.gateText.setText(distance < 1 ? '' : `SLAG GATE · ${clearance} BLOCK CLEARANCE · ${Math.ceil(distance)} m`));
    this.events.on('gateHit', (cut: number) => this.showNotice(`BRIDGE GRAZED · ${cut} CRATES LOST`));
    this.events.on('overdrive', () => this.showNotice('BOILER OVERDRIVE · 2X POWER'));
    this.events.on('spectacle', (message: string) => this.showNotice(message));
    this.events.on('gameover', (score: number, best: number, revived: boolean, doubled: boolean, distance: number, reason: FailureReason = 'stack') => this.showGameOver(score, best, revived, doubled, distance, reason));
    this.events.on('revived', () => this.clearOverlay()); this.events.on('runStarted', () => this.clearOverlay());
    this.events.on('paused', () => this.showPause()); this.events.on('resumed', () => this.clearOverlay());
    this.events.on('rescuePrompt', () => this.showRescuePrompt());
    this.events.on('reset', () => { this.clearOverlay(); this.gameOverState = undefined; this.state.started = false; });
    this.layout(this.scale.width || GAME_WIDTH, this.scale.height || GAME_HEIGHT);
    this.scale.off('resize', this.handleResize, this); this.scale.on('resize', this.handleResize, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off('resize', this.handleResize, this));
    this.input.keyboard?.off('keydown', this.onMenuKeyDown, this); this.input.keyboard?.on('keydown', this.onMenuKeyDown, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.input.keyboard?.off('keydown', this.onMenuKeyDown, this));
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.shutdown, this);
    this.scene.get('GameScene').events.emit('requestHud'); this.showStartScreen();
  }
  private shutdown(): void {
    for (const event of ['hud', 'cooldown', 'weldReady', 'scorePopup', 'portCash', 'port', 'danger', 'overdrive', 'spectacle', 'gameover', 'revived', 'gate', 'gateHit', 'rescuePrompt', 'runStarted', 'paused', 'resumed', 'reset']) this.events.off(event);
    this.input.keyboard?.off('keydown', this.onMenuKeyDown, this);
    this.scale.off('resize', this.handleResize, this);
    this.clearOverlay();
  }
  private layout(width: number, height: number): void {
    this.width = width; this.height = height;
    this.headerBar?.setPosition(width / 2, 43).setSize(width, 86);
    if (width < 520) {
      this.scoreCaption?.setPosition(12, 7); this.scoreText?.setPosition(12, 22).setFontSize(21);
      this.comboText?.setPosition(12, 62); this.nextCaption?.setPosition(width - 38, 62); this.nextFrame?.setPosition(width - 18, 62); this.nextPreview?.setPosition(width - 18, 62);
      this.bestText?.setPosition(width - 12, 11); this.pauseButton?.setPosition(width - 78, 29); this.pauseText?.setPosition(width - 78, 29); this.soundButton?.setPosition(width - 29, 29); this.muteText?.setPosition(width - 29, 29);
      this.portText?.setPosition(width / 2, 13); this.distanceText?.setVisible(false);
      this.loadText?.setPosition(width / 2 - 66, 61).setOrigin(.5, .5);
      this.loadTrack?.setVisible(false); this.loadFill?.setVisible(false); this.tiltText?.setVisible(true).setPosition(width / 2 + 66, 61).setOrigin(.5, .5); this.warningText?.setVisible(false);
      this.gateText?.setVisible(false);
    } else {
      this.scoreCaption?.setPosition(28, 10); this.scoreText?.setPosition(28, 27).setFontSize(26);
      this.comboText?.setPosition(154, 27); this.nextCaption?.setPosition(288, 27); this.nextFrame?.setPosition(316, 27); this.nextPreview?.setPosition(316, 27);
      this.bestText?.setPosition(width - 164, 27); this.pauseButton?.setPosition(width - 110, 27); this.pauseText?.setPosition(width - 110, 27); this.soundButton?.setPosition(width - 56, 27); this.muteText?.setPosition(width - 56, 27);
      this.portText?.setPosition(width / 2, 13); this.distanceText?.setVisible(false); this.loadText?.setPosition(width / 2 - 80, 61).setOrigin(.5, .5);
      this.loadTrack?.setVisible(false); this.loadFill?.setVisible(false); this.tiltText?.setVisible(true).setPosition(width / 2 + 80, 61).setOrigin(.5, .5); this.warningText?.setVisible(false); this.gateText?.setVisible(false);
    }
    const barWidth = Math.min(width < 520 ? 145 : 280, width * (width < 520 ? .46 : .35)), left = width / 2 - barWidth / 2;
    this.portTrack?.setPosition(width / 2, 39).setSize(barWidth, 4); this.portFill?.setPosition(left, 39); this.portBoat?.setPosition(left + barWidth * this.state.portProgress, 39);
    this.smashButton?.setPosition(width / 2, height - 80).setScale(Math.min(1, width / 360));
    this.cooldownFill?.setPosition(width / 2 - Math.min(150, width * .38), height - 56);
    if (this.overlayMode) this.refreshOverlay();
  }
  private handleResize(size: Phaser.Structs.Size): void { this.layout(size.width, size.height); }
  private updateHud(state: HudState): void {
    this.state = state; this.scoreText.setText(Math.floor(state.score).toString().padStart(6, '0')); this.bestText.setText(`BEST ${Math.floor(state.best)}`);
    this.comboText.setText(`COMBO x${state.combo}`); this.nextPreview.setTexture(`block-${state.nextColor}`); this.distanceText.setText(`${Math.floor(state.distance)} m`);
    const portNo = Math.floor(state.distance / PORT_INTERVAL) + 1;
    const portDistance = Math.floor(state.distance % PORT_INTERVAL);
    this.portText.setText(`PORT ${portNo}: ${portDistance}m / ${PORT_INTERVAL}m`);
    const progress = (state.distance % PORT_INTERVAL) / PORT_INTERVAL;
    const barWidth = Math.min(this.width < 520 ? 145 : 280, this.width * (this.width < 520 ? .46 : .35)), left = this.width / 2 - barWidth / 2;
    this.portFill.setPosition(left, 39).setSize(barWidth * progress, 4); this.portBoat.setPosition(left + barWidth * progress, 39);
    const load = Phaser.Math.Clamp(state.loadRatio, 0, 1), loadColor = load >= .78 ? '#FF3B55' : load >= .45 ? '#FFB800' : '#00D2FF';
    this.loadText.setText(this.width < 520 ? `LOAD ${Math.round(load * 100)}% · TILT ${Math.round(Math.abs(Phaser.Math.RadToDeg(state.angle)))}°` : `LOAD ${Math.round(load * 100)}%`).setColor(loadColor);
    this.loadFill.setSize(112 * load, 5).setFillStyle(load >= .78 ? 0xff3b55 : load >= .45 ? 0xffb800 : 0x00d2ff);
    this.warningText.setText(load >= .78 ? 'OVERLOAD WARNING' : ''); this.warningText.setVisible(false); this.distanceText.setVisible(false); this.gateText.setVisible(false);
    if ((load >= .78) !== this.loadPulse) { this.loadPulse = load >= .78; this.tweens.killTweensOf(this.warningText); this.warningText.setAlpha(1); if (this.loadPulse) this.tweens.add({ targets: this.warningText, alpha: .35, duration: 300, yoyo: true, repeat: -1 }); }
    const degrees = Math.round(Math.abs(Phaser.Math.RadToDeg(state.angle))), tiltColor = degrees >= 23 ? '#FF3B55' : degrees >= 14 ? '#FFB800' : '#00D2FF';
    this.tiltText.setText(`TILT ${degrees}°`).setColor(tiltColor);
    if ((degrees >= 23) !== this.dangerPulse) { this.dangerPulse = degrees >= 23; this.tweens.killTweensOf(this.tiltText); this.tiltText.setAlpha(1); if (this.dangerPulse) this.tweens.add({ targets: this.tiltText, alpha: .4, duration: 360, yoyo: true, repeat: -1 }); }
    this.muteText.setText(state.muted ? '×' : '♪'); this.updateButton(); this.updateCooldown();
  }
  private updateButton(): void {
    if (this.buttonWeldState === this.state.hasValidWeld) return; this.buttonWeldState = this.state.hasValidWeld;
    this.smashLabel.setText(this.state.hasValidWeld ? 'SMASH · WELD READY!' : 'HYDRAULIC SMASH').setColor(this.state.hasValidWeld ? '#FFF3B0' : '#F5F8FF');
    const frame = this.smashButton.first as Phaser.GameObjects.Graphics;
    frame.clear(); frame.fillStyle(this.state.hasValidWeld ? 0x3a3020 : 0x202a3b, 1).fillRoundedRect(-160, -22, 320, 44, 12);
    frame.lineStyle(this.state.hasValidWeld ? 3 : 2, this.state.hasValidWeld ? 0xffe066 : 0x526071, .95).strokeRoundedRect(-160, -22, 320, 44, 12);
    this.tweens.killTweensOf(this.smashButton); this.smashButton.setAlpha(1);
    if (this.state.hasValidWeld) this.tweens.add({ targets: this.smashButton, alpha: .72, duration: 380, yoyo: true, repeat: -1 });
  }
  private updateCooldown(): void { const width = Math.min(300, this.width * .76); this.cooldownFill.setSize(width * Phaser.Math.Clamp(this.state.cooldown, 0, 1), 4).setFillStyle(this.state.hasValidWeld ? 0xffe066 : 0x00d2ff); }
  private onMenuKeyDown(event: KeyboardEvent): void {
    if (event.repeat) return;
    const game = this.scene.get('GameScene');
    if (event.code === 'Escape') {
      if (this.overlayMode === 'pause') game.events.emit('resume');
      else if (this.overlayMode === 'rescue') this.clearOverlay();
      else if (!this.overlayMode && this.state.started) game.events.emit('pause');
      return;
    }
    if (event.code !== 'Space' && event.code !== 'Enter') return;
    if (this.overlayMode === 'start') game.events.emit('play');
    else if (this.overlayMode === 'pause') game.events.emit('resume');
    else if (this.overlayMode === 'gameover') game.events.emit('retry');
  }
  private showStartScreen(): void {
    this.clearOverlay(); this.overlayMode = 'start'; this.overlay = this.add.container(0, 0).setDepth(80);
    const backdrop = this.add.rectangle(this.width / 2, this.height / 2, this.width, this.height, 0x050913, .52).setInteractive();
    backdrop.on('pointerdown', () => this.scene.get('GameScene').events.emit('play'));
    this.overlay.add(backdrop);
    const cx = this.width / 2, cy = this.height / 2, cardW = Math.min(480, this.width - 28), cardH = Math.min(410, this.height - 32);
    this.overlay.add(this.add.rectangle(cx, cy, cardW, cardH, 0x141e2c, .98).setStrokeStyle(2, 0x71849a));
    this.overlay.add(this.add.text(cx, cy - cardH * .36, 'STACK-QUAKE FOUNDRY', { fontFamily: 'sans-serif', fontSize: this.width < 500 ? '22px' : '30px', color: '#F4F7FC', fontStyle: 'bold', align: 'center' }).setOrigin(.5));
    const items = ['TAP A COLUMN TO DROP', 'MATCH COLORS, THEN SMASH', 'WELDS LIGHTEN THE BOAT'];
    items.forEach((item, i) => { const y = cy - 74 + i * 48; this.overlay!.add(this.add.circle(cx - 150, y, 12, [0x00d2ff, 0xffb800, 0xff5500][i]).setStrokeStyle(2, 0xffffff)); this.overlay!.add(this.add.text(cx - 128, y, item, { fontFamily: 'sans-serif', fontSize: this.width < 500 ? '12px' : '14px', color: '#D8E5F7', fontStyle: 'bold' }).setOrigin(0, .5)); });
    this.addAction(this.overlay, cy + cardH * .34, 'PLAY  ·  SPACE / TAP', () => this.scene.get('GameScene').events.emit('play'), cardW - 64, 50);
  }
  private showPause(): void {
    this.clearOverlay(); this.overlayMode = 'pause'; this.overlay = this.add.container(0, 0).setDepth(80);
    this.overlay.add(this.add.rectangle(this.width / 2, this.height / 2, this.width, this.height, 0x050913, .62).setInteractive());
    const cx = this.width / 2, cy = this.height / 2;
    this.overlay.add(this.add.rectangle(cx, cy, Math.min(360, this.width - 32), 240, 0x141e2c, .98).setStrokeStyle(2, 0x71849a));
    this.overlay.add(this.add.text(cx, cy - 72, 'FOUNDRY PAUSED', { fontFamily: 'sans-serif', fontSize: '26px', color: '#F4F7FC', fontStyle: 'bold' }).setOrigin(.5));
    this.addAction(this.overlay, cy - 8, 'RESUME  ·  ESC / SPACE', () => this.scene.get('GameScene').events.emit('resume'), Math.min(300, this.width - 56));
    this.addAction(this.overlay, cy + 54, 'RESTART RUN', () => this.scene.get('GameScene').events.emit('retry'), Math.min(300, this.width - 56));
  }
  private showRescuePrompt(): void {
    this.clearOverlay(); this.overlayMode = 'rescue'; this.overlay = this.add.container(0, 0).setDepth(80);
    const cy = this.height / 2; this.overlay.add(this.add.rectangle(this.width / 2, cy, this.width, this.height, 0x050913, .7).setInteractive());
    this.overlay.add(this.add.rectangle(this.width / 2, cy, Math.min(390, this.width - 32), 250, 0x141e2c, .98).setStrokeStyle(2, 0x71849a));
    this.overlay.add(this.add.text(this.width / 2, cy - 72, 'EMERGENCY PUMP', { fontFamily: 'sans-serif', fontSize: '24px', color: '#FFE066', fontStyle: 'bold' }).setOrigin(.5));
    this.addAction(this.overlay, cy + 3, 'WATCH AD  ·  PUMP HULL', () => this.scene.get('GameScene').events.emit('revive'), Math.min(320, this.width - 52));
    this.addAction(this.overlay, cy + 62, 'CONTINUE SINKING  ·  ESC', () => this.clearOverlay(), Math.min(320, this.width - 52));
  }
  private showGameOver(score: number, best: number, revived: boolean, doubled: boolean, distance: number, reason: FailureReason): void {
    this.gameOverState = { score, best, revived, doubled, distance, reason }; this.clearOverlay(); this.overlayMode = 'gameover'; this.overlay = this.add.container(0, 0).setDepth(80);
    const cx = this.width / 2, cy = this.height / 2, cardW = Math.min(430, this.width - 28), cardH = Math.min(410, this.height - 24);
    this.overlay.add(this.add.rectangle(cx, cy, this.width, this.height, 0x050913, .78).setInteractive());
    this.overlay.add(this.add.rectangle(cx, cy, cardW, cardH, 0x141e2c, .99).setStrokeStyle(2, 0x71849a));
    const reasonText: Record<FailureReason, string> = { capsized: 'CAPSIZED!', overload: 'SUNK BY OVERLOAD!', stack: 'STACK OVERFLOW!' };
    this.overlay.add(this.add.text(cx, cy - 145, reasonText[reason], { fontFamily: 'sans-serif', fontSize: this.width < 500 ? '24px' : '30px', color: '#FF3B55', fontStyle: 'bold', align: 'center' }).setOrigin(.5));
    this.overlay.add(this.add.text(cx, cy - 100, `SCORE ${Math.floor(score).toLocaleString()}  ·  ${Math.floor(distance)}m`, { fontFamily: 'sans-serif', fontSize: '16px', color: '#fff' }).setOrigin(.5));
    this.overlay.add(this.add.text(cx, cy - 74, `BEST ${Math.floor(best).toLocaleString()}`, { fontFamily: 'sans-serif', fontSize: '14px', color: '#FFE066' }).setOrigin(.5));
    this.addAction(this.overlay, cy - 28, 'PLAY AGAIN  ·  SPACE / ENTER', () => this.scene.get('GameScene').events.emit('retry'), cardW - 48, 42);
    if (!doubled) this.addAction(this.overlay, cy + 24, 'WATCH AD  ·  2X SCORE', () => this.scene.get('GameScene').events.emit('doubleScore'), cardW - 48, 42);
    if (!revived) this.addAction(this.overlay, cy + 76, 'EMERGENCY PUMP  ·  WATCH AD', () => this.scene.get('GameScene').events.emit('revive'), cardW - 48, 42);
  }
  private addAction(parent: Phaser.GameObjects.Container, y: number, label: string, action: () => void, width = 360, height = 46): void {
    const bg = this.add.rectangle(this.width / 2, y, width, height, 0x202a3b).setStrokeStyle(2, 0x758aa3).setInteractive({ useHandCursor: true });
    const text = this.add.text(this.width / 2, y, label, { fontFamily: 'sans-serif', fontSize: this.width < 500 ? '12px' : '14px', color: '#fff', fontStyle: 'bold', align: 'center' }).setOrigin(.5);
    bg.on('pointerdown', action); parent.add([bg, text]);
  }
  private refreshOverlay(): void {
    const mode = this.overlayMode; if (!mode) return;
    if (mode === 'start') this.showStartScreen(); else if (mode === 'pause') this.showPause(); else if (mode === 'rescue') this.showRescuePrompt();
    else if (mode === 'gameover' && this.gameOverState) { const g = this.gameOverState; this.showGameOver(g.score, g.best, g.revived, g.doubled, g.distance, g.reason); }
  }
  private showNotice(label: string): void {
    const text = this.add.text(this.width / 2, this.height * .4, label, { fontFamily: 'sans-serif', fontSize: this.width < 500 ? '16px' : '22px', color: '#FFE066', fontStyle: 'bold', stroke: '#090C15', strokeThickness: 5 }).setOrigin(.5).setDepth(50);
    this.tweens.add({ targets: text, alpha: 0, y: text.y - 30, delay: 650, duration: 450, onComplete: () => text.destroy() });
  }
  private clearOverlay(): void { this.overlay?.destroy(true); this.overlay = undefined; this.overlayMode = undefined; }
}
