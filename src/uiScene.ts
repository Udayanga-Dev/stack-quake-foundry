import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH, PORT_AHEAD_ALERT_METERS, PORT_INTERVAL } from './config';
import { hasExternalBannerAd } from './portal';
import type { FailureReason } from './gameScene';

interface HudState { score: number; distance: number; speed: number; combo: number; angle: number; best: number; started: boolean; cooldown: number; welds: number; muted: boolean; nextColor: string; hasValidWeld: boolean; nextPort: number; portProgress: number; loadRatio: number; }
type OverlayMode = 'start' | 'pause' | 'rescue' | 'gameover' | undefined;
type GameOverState = { score: number; best: number; revived: boolean; doubled: boolean; distance: number; reason: FailureReason; newRecord: boolean };

const STEEL = 0x111722;
const BEVEL = 0x334155;
const GOLD = 0xF59E0B;

export class UiScene extends Phaser.Scene {
  private scoreText!: Phaser.GameObjects.Text;
  private scoreCaption!: Phaser.GameObjects.Text;
  private bestText!: Phaser.GameObjects.Text;
  private comboText!: Phaser.GameObjects.Text;
  private tiltText!: Phaser.GameObjects.Text;
  private loadText!: Phaser.GameObjects.Text;
  private nextPreview!: Phaser.GameObjects.Image;
  private nextCaption!: Phaser.GameObjects.Text;
  private nextFrame!: Phaser.GameObjects.Rectangle;
  private pauseButton!: Phaser.GameObjects.Rectangle;
  private pauseText!: Phaser.GameObjects.Text;
  private soundButton!: Phaser.GameObjects.Rectangle;
  private muteText!: Phaser.GameObjects.Text;
  private headerBar!: Phaser.GameObjects.Rectangle;
  private hudModules!: Phaser.GameObjects.Graphics;
  private portText!: Phaser.GameObjects.Text;
  private portTrack!: Phaser.GameObjects.Rectangle;
  private portFill!: Phaser.GameObjects.Rectangle;
  private portBoat!: Phaser.GameObjects.Arc;
  private loadTrack!: Phaser.GameObjects.Rectangle;
  private loadFill!: Phaser.GameObjects.Rectangle;
  private warningText!: Phaser.GameObjects.Text;
  private gateText!: Phaser.GameObjects.Text;
  private smashButton!: Phaser.GameObjects.Container;
  private smashLabel!: Phaser.GameObjects.Text;
  private cooldownFill!: Phaser.GameObjects.Rectangle;
  private overlay?: Phaser.GameObjects.Container;
  private overlayMode: OverlayMode;
  private buttonWeldState?: boolean;
  private dangerPulse = false;
  private loadPulse = false;
  private portNearPulse = false;
  private width = GAME_WIDTH;
  private height = GAME_HEIGHT;
  private gameOverState?: GameOverState;
  private rescueExpiresAt = 0;
  private rescueProgress?: Phaser.GameObjects.Rectangle;
  private state: HudState = { score: 0, distance: 0, speed: 110, combo: 1, angle: 0, best: 0, started: false, cooldown: 0, welds: 0, muted: false, nextColor: '#00B4D8', hasValidWeld: false, nextPort: 500, portProgress: 0, loadRatio: 0 };

  public constructor() { super('UiScene'); }

  public create(): void {
    document.getElementById('ad-banner-slot')?.setAttribute('data-ad-active', String(hasExternalBannerAd()));
    this.tweens.killAll(); this.time.removeAllEvents(); this.overlay?.destroy(true); this.overlay = undefined; this.overlayMode = undefined; this.gameOverState = undefined;
    const oldEvents = ['hud', 'cooldown', 'weldReady', 'scorePopup', 'portCash', 'port', 'danger', 'overdrive', 'spectacle', 'gameover', 'revived', 'gate', 'gateHit', 'rescuePrompt', 'runStarted', 'paused', 'resumed', 'reset'];
    oldEvents.forEach((event) => this.events.off(event));
    this.state = { score: 0, distance: 0, speed: 110, combo: 1, angle: 0, best: 0, started: false, cooldown: 0, welds: 0, muted: false, nextColor: '#00B4D8', hasValidWeld: false, nextPort: 500, portProgress: 0, loadRatio: 0 };
    this.buttonWeldState = undefined; this.dangerPulse = false; this.loadPulse = false; this.portNearPulse = false;
    this.headerBar = this.add.rectangle(GAME_WIDTH / 2, 42, GAME_WIDTH, 84, STEEL, .96).setDepth(-20);
    this.hudModules = this.add.graphics().setDepth(-19);
    this.scoreCaption = this.add.text(0, 0, 'SCORE', { fontFamily: 'sans-serif', fontSize: '11px', color: '#94A3B8', fontStyle: 'bold', letterSpacing: 1.1 });
    this.scoreText = this.add.text(0, 0, '000000', { fontFamily: 'sans-serif', fontSize: '26px', color: '#F8FAFC', fontStyle: 'bold' });
    this.comboText = this.add.text(0, 0, 'COMBO x1', { fontFamily: 'sans-serif', fontSize: '12px', color: '#FFE3A3', fontStyle: 'bold', backgroundColor: '#263244', padding: { x: 8, y: 6 } }).setOrigin(0, .5);
    this.nextCaption = this.add.text(0, 0, 'NEXT', { fontFamily: 'sans-serif', fontSize: '10px', color: '#94A3B8', fontStyle: 'bold' }).setOrigin(.5);
    this.nextFrame = this.add.rectangle(0, 0, 40, 34, 0x1b2230, 1).setStrokeStyle(2, BEVEL);
    this.nextPreview = this.add.image(0, 0, 'block-#00B4D8').setDisplaySize(34, 28);
    this.bestText = this.add.text(0, 0, 'BEST 0', { fontFamily: 'sans-serif', fontSize: '13px', color: '#D8E1EC', fontStyle: 'bold' }).setOrigin(1, .5);
    this.pauseButton = this.add.rectangle(0, 0, 40, 40, STEEL, 1).setStrokeStyle(2, BEVEL).setInteractive({ useHandCursor: true });
    this.pauseText = this.add.text(0, 0, '||', { fontFamily: 'sans-serif', fontSize: '18px', color: '#F8FAFC', fontStyle: 'bold' }).setOrigin(.5);
    this.pauseButton.on('pointerdown', () => this.scene.get('GameScene').events.emit('pause'));
    this.soundButton = this.add.rectangle(0, 0, 40, 40, STEEL, 1).setStrokeStyle(2, BEVEL).setInteractive({ useHandCursor: true });
    this.muteText = this.add.text(0, 0, '♪', { fontFamily: 'sans-serif', fontSize: '18px', color: '#F8FAFC', fontStyle: 'bold' }).setOrigin(.5);
    this.soundButton.on('pointerdown', () => this.scene.get('GameScene').events.emit('mute'));
    this.portText = this.add.text(0, 0, 'PORT 1: 0m / 500m', { fontFamily: 'sans-serif', fontSize: '13px', color: '#F2F5FA', fontStyle: 'bold' }).setOrigin(.5);
    this.portTrack = this.add.rectangle(0, 0, 260, 5, 0x475569, 1);
    this.portFill = this.add.rectangle(0, 0, 0, 5, GOLD, 1).setOrigin(0, .5);
    this.portBoat = this.add.circle(0, 0, 5, 0xFFE7A3).setStrokeStyle(1, 0xffffff);
    this.loadText = this.add.text(0, 0, 'LOAD 0%', { fontFamily: 'sans-serif', fontSize: '12px', color: '#00B4D8', fontStyle: 'bold', backgroundColor: '#1B2230', padding: { x: 7, y: 4 } }).setOrigin(.5);
    this.loadTrack = this.add.rectangle(0, 0, 92, 6, 0x334155, 1).setOrigin(0, .5);
    this.loadFill = this.add.rectangle(0, 0, 0, 4, 0x00B4D8, 1).setOrigin(0, .5);
    this.tiltText = this.add.text(0, 0, 'TILT 0°', { fontFamily: 'sans-serif', fontSize: '12px', color: '#00B4D8', fontStyle: 'bold', backgroundColor: '#1B2230', padding: { x: 7, y: 4 } }).setOrigin(.5);
    this.warningText = this.add.text(0, 0, '', { fontFamily: 'sans-serif', fontSize: '11px', color: '#FB7185', fontStyle: 'bold' }).setOrigin(.5);
    this.gateText = this.add.text(0, 0, '', { fontFamily: 'sans-serif', fontSize: '11px', color: '#FBBF24', fontStyle: 'bold' }).setOrigin(.5);
    this.smashButton = this.add.container(GAME_WIDTH / 2, GAME_HEIGHT - 68).setDepth(20);
    const smashFrame = this.add.graphics(); smashFrame.fillStyle(0x1b2230, 1).fillRoundedRect(-150, -22, 300, 44, 8); smashFrame.lineStyle(2, BEVEL, 1).strokeRoundedRect(-150, -22, 300, 44, 8);
    this.smashLabel = this.add.text(0, 0, 'HYDRAULIC SMASH', { fontFamily: 'sans-serif', fontSize: '14px', color: '#F5F8FF', fontStyle: 'bold', letterSpacing: 1 }).setOrigin(.5);
    this.smashButton.add([smashFrame, this.smashLabel]).setSize(300, 44).setInteractive(new Phaser.Geom.Rectangle(-150, -22, 300, 44), Phaser.Geom.Rectangle.Contains);
    this.smashButton.on('pointerdown', () => this.scene.get('GameScene').events.emit('smash'));
    this.cooldownFill = this.add.rectangle(0, 0, 0, 4, 0x00B4D8).setOrigin(0, .5).setDepth(22);
    this.events.on('hud', (s: HudState) => this.updateHud(s));
    this.events.on('cooldown', (value: number) => { this.state.cooldown = value; this.updateCooldown(); });
    this.events.on('weldReady', (ready: boolean) => { this.state.hasValidWeld = ready; this.updateButton(); });
    this.events.on('scorePopup', (score: number, combo: number) => this.showNotice(`+${score} · COMBO x${combo}`));
    this.events.on('portCash', (score: number, index: number) => this.showNotice(`+${score.toLocaleString()} · INGOT ${index}`));
    this.events.on('port', (number: number) => this.showNotice(`SMELTER PORT ${number} · EXTRACTOR ACTIVE`));
    this.events.on('danger', (danger: boolean) => this.tiltText.setColor(danger ? '#FB7185' : '#00B4D8'));
    this.events.on('gate', (clearance: number, distance: number) => this.gateText.setText(distance < 1 ? '' : `LOW BRIDGE · ${clearance} BLOCK CLEARANCE · ${Math.ceil(distance)}m`));
    this.events.on('gateHit', (cut: number) => this.showNotice(`BRIDGE STRUCK · ${cut} CRATES LOST`));
    this.events.on('overdrive', () => this.showNotice('BOILER OVERDRIVE · 2X POWER'));
    this.events.on('spectacle', (message: string) => this.showNotice(message));
    this.events.on('gameover', (score: number, best: number, revived: boolean, doubled: boolean, distance: number, reason: FailureReason = 'stack', newRecord = false) => this.showGameOver(score, best, revived, doubled, distance, reason, newRecord));
    this.events.on('revived', () => this.clearOverlay()); this.events.on('runStarted', () => this.clearOverlay());
    this.events.on('paused', () => this.showPause()); this.events.on('resumed', () => this.clearOverlay());
    this.events.on('rescuePrompt', () => { this.rescueExpiresAt = Date.now() + 3000; this.showRescuePrompt(); });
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
    this.input.keyboard?.off('keydown', this.onMenuKeyDown, this); this.scale.off('resize', this.handleResize, this); this.clearOverlay();
  }

  private layout(width: number, height: number): void {
    this.width = width; this.height = height;
    this.headerBar?.setPosition(width / 2, 42).setSize(width, 84);
    const narrow = width < 620, compact = width < 430;
    this.hudModules?.clear();
    if (!narrow) {
      const leftW = 360, centerW = 304, rightW = 210;
      this.hudModules.fillStyle(0x1b2230, .5).fillRoundedRect(8, 5, leftW, 74, 7).fillRoundedRect(width / 2 - centerW / 2, 5, centerW, 74, 7).fillRoundedRect(width - rightW - 8, 5, rightW, 74, 7);
      this.hudModules.lineStyle(1, 0x334155, .65).strokeRoundedRect(8, 5, leftW, 74, 7).strokeRoundedRect(width / 2 - centerW / 2, 5, centerW, 74, 7).strokeRoundedRect(width - rightW - 8, 5, rightW, 74, 7);
    }
    const left = compact ? 10 : 22, right = width - (compact ? 10 : 22), cy = compact ? 18 : 42;
    this.scoreCaption?.setPosition(left, 12);
    this.scoreText?.setPosition(left, 27).setFontSize(compact ? 21 : 26);
    this.comboText?.setPosition(compact ? 10 : 150, 61).setFontSize(compact ? 10 : 12);
    const nextX = compact ? right - 20 : 330;
    this.nextCaption?.setPosition(nextX, 15);
    this.nextFrame?.setPosition(nextX, compact ? 61 : 48).setSize(compact ? 34 : 40, compact ? 30 : 34);
    this.nextPreview?.setPosition(nextX, compact ? 61 : 48).setDisplaySize(compact ? 28 : 34, compact ? 24 : 28);
    this.bestText?.setPosition(right - 104, 17).setFontSize(compact ? 10 : 13).setVisible(!compact);
    this.pauseButton?.setPosition(right - 84, cy).setSize(compact ? 34 : 40, compact ? 34 : 40);
    this.pauseText?.setPosition(right - 84, cy).setFontSize(compact ? 15 : 18);
    this.soundButton?.setPosition(right - 36, cy).setSize(compact ? 34 : 40, compact ? 34 : 40);
    this.muteText?.setPosition(right - 36, cy).setFontSize(compact ? 15 : 18);
    this.portText?.setPosition(width / 2, 13).setFontSize(compact ? 10 : narrow ? 11 : 13);
    const trackWidth = Math.min(narrow ? 148 : 266, width * (narrow ? .42 : .28)); const start = width / 2 - trackWidth / 2;
    this.portTrack?.setPosition(width / 2, 24).setSize(trackWidth, 5);
    this.portFill?.setPosition(start, 24);
    this.portBoat?.setPosition(start + trackWidth * this.state.portProgress, 24);
    const telemY = 61;
    this.loadText?.setPosition(width / 2 - (narrow ? 69 : 100), telemY).setFontSize(compact ? 10 : 12);
    this.loadTrack?.setPosition(width / 2 - 47, telemY).setSize(narrow ? 0 : 58, 6).setVisible(!narrow);
    this.loadFill?.setPosition(width / 2 - 47, telemY).setSize(narrow ? 0 : 58 * this.state.loadRatio, 4).setVisible(!narrow);
    this.tiltText?.setPosition(width / 2 + (narrow ? 68 : 87), telemY).setFontSize(compact ? 10 : 12);
    this.warningText?.setPosition(width / 2, 99);
    this.gateText?.setPosition(width / 2, 112);
    this.smashButton?.setPosition(width / 2, height - 62).setScale(Math.min(1, width / 360));
    this.cooldownFill?.setPosition(width / 2 - Math.min(140, width * .38), height - 35);
    this.updateCooldown();
    if (this.overlayMode) this.refreshOverlay();
  }
  private handleResize(size: Phaser.Structs.Size): void { this.layout(size.width, size.height); }
  private updateHud(state: HudState): void {
    this.state = state; this.scoreText.setText(Math.floor(state.score).toString().padStart(6, '0')); this.bestText.setText(`BEST ${Math.floor(state.best)}`);
    this.comboText.setText(`COMBO x${state.combo}`); this.nextPreview.setTexture(`block-${state.nextColor}`);
    const portNo = Math.max(1, Math.round(state.nextPort / PORT_INTERVAL));
    const progress = Phaser.Math.Clamp(state.portProgress, 0, 1);
    const portDistance = Math.min(PORT_INTERVAL, Math.max(0, Math.round(progress * PORT_INTERVAL)));
    const remainingToPort = Math.max(0, state.nextPort - state.distance);
    const nearPort = state.started && (remainingToPort <= PORT_AHEAD_ALERT_METERS || progress >= .76);
    this.portText.setText(`PORT ${portNo}: ${portDistance}m / ${PORT_INTERVAL}m`).setColor(nearPort ? '#7DF9FF' : '#F2F5FA');
    const trackWidth = Math.min(this.width < 620 ? 148 : 266, this.width * (this.width < 620 ? .42 : .28)); const start = this.width / 2 - trackWidth / 2;
    this.portTrack.setFillStyle(nearPort ? 0x16384d : 0x475569, 1).setStrokeStyle(nearPort ? 1.5 : 0, 0x00e5ff, nearPort ? .95 : 0);
    this.portFill.setPosition(start, 24).setSize(trackWidth * progress, nearPort ? 7 : 5).setFillStyle(nearPort ? (progress >= .9 ? 0xffe066 : 0x00e5ff) : GOLD, 1);
    this.portBoat.setPosition(start + trackWidth * progress, 24).setFillStyle(nearPort ? 0x00e5ff : 0xFFE7A3, 1).setStrokeStyle(nearPort ? 2 : 1, nearPort ? 0xffe066 : 0xffffff).setRadius(nearPort ? 6 : 5);
    if (nearPort !== this.portNearPulse) {
      this.portNearPulse = nearPort;
      this.tweens.killTweensOf(this.portText); this.tweens.killTweensOf(this.portFill);
      this.portText.setAlpha(1); this.portFill.setAlpha(1);
      if (this.portNearPulse) this.tweens.add({ targets: [this.portText, this.portFill], alpha: .62, duration: 360, yoyo: true, repeat: -1 });
    }
    const load = Phaser.Math.Clamp(state.loadRatio, 0, 1), loadColor = load >= .78 ? '#FB7185' : load >= .45 ? '#FBBF24' : '#00B4D8';
    this.loadText.setText(`LOAD ${Math.round(load * 100)}%`).setColor(loadColor);
    this.loadFill.setSize(58 * load, 4).setFillStyle(load >= .78 ? 0xfb7185 : load >= .45 ? 0xfbbf24 : 0x00b4d8);
    this.warningText.setText(load >= .78 ? 'OVERLOAD WARNING' : '').setVisible(false); this.gateText.setVisible(false);
    if ((load >= .78) !== this.loadPulse) { this.loadPulse = load >= .78; this.tweens.killTweensOf(this.warningText); this.warningText.setAlpha(1); if (this.loadPulse) this.tweens.add({ targets: this.warningText, alpha: .35, duration: 300, yoyo: true, repeat: -1 }); }
    const degrees = Math.round(Math.abs(Phaser.Math.RadToDeg(state.angle))), tiltColor = degrees >= 23 ? '#FB7185' : degrees >= 14 ? '#FBBF24' : '#00B4D8';
    this.tiltText.setText(`TILT ${degrees}°`).setColor(tiltColor);
    if ((degrees >= 23) !== this.dangerPulse) { this.dangerPulse = degrees >= 23; this.tweens.killTweensOf(this.tiltText); this.tiltText.setAlpha(1); if (this.dangerPulse) this.tweens.add({ targets: this.tiltText, alpha: .4, duration: 360, yoyo: true, repeat: -1 }); }
    this.muteText.setText(state.muted ? '×' : '♪'); this.updateButton(); this.updateCooldown();
  }
  private updateButton(): void {
    if (this.buttonWeldState === this.state.hasValidWeld) return; this.buttonWeldState = this.state.hasValidWeld;
    this.smashLabel.setText(this.state.hasValidWeld ? 'SMASH · WELD READY!' : 'HYDRAULIC SMASH').setColor(this.state.hasValidWeld ? '#FFF3B0' : '#F5F8FF');
    const frame = this.smashButton.first as Phaser.GameObjects.Graphics; frame.clear();
    frame.fillStyle(this.state.hasValidWeld ? 0x3a3020 : 0x1b2230, 1).fillRoundedRect(-150, -22, 300, 44, 8);
    frame.lineStyle(this.state.hasValidWeld ? 3 : 2, this.state.hasValidWeld ? GOLD : BEVEL, .95).strokeRoundedRect(-150, -22, 300, 44, 8);
    this.tweens.killTweensOf(this.smashButton); this.smashButton.setAlpha(1);
    if (this.state.hasValidWeld) this.tweens.add({ targets: this.smashButton, alpha: .72, duration: 380, yoyo: true, repeat: -1 });
  }
  private updateCooldown(): void { const width = Math.min(280, this.width * .76); this.cooldownFill.setSize(width * Phaser.Math.Clamp(this.state.cooldown, 0, 1), 4).setFillStyle(this.state.hasValidWeld ? GOLD : 0x00b4d8); }

  private onMenuKeyDown(event: KeyboardEvent): void {
    if (event.repeat) return; const game = this.scene.get('GameScene');
    if (event.code === 'Escape') {
      if (this.overlayMode === 'pause') game.events.emit('resume');
      else if (this.overlayMode === 'rescue') game.events.emit('skipRescue');
      else if (!this.overlayMode && this.state.started) game.events.emit('pause'); return;
    }
    if (event.code !== 'Space' && event.code !== 'Enter') return;
    if (this.overlayMode === 'start') game.events.emit('play'); else if (this.overlayMode === 'pause') game.events.emit('resume'); else if (this.overlayMode === 'gameover') game.events.emit('retry');
  }

  private panel(parent: Phaser.GameObjects.Container, cx: number, cy: number, width: number, height: number, accent = GOLD): void {
    const g = this.add.graphics();
    g.fillStyle(0x000000, .52).fillRoundedRect(cx - width / 2 + 5, cy - height / 2 + 8, width, height, 12);
    g.fillStyle(STEEL, .99).fillRoundedRect(cx - width / 2, cy - height / 2, width, height, 12);
    g.lineStyle(2, BEVEL, 1).strokeRoundedRect(cx - width / 2, cy - height / 2, width, height, 12);
    g.fillStyle(accent, 1).fillRoundedRect(cx - width / 2 + 2, cy - height / 2 + 2, width - 4, 6, { tl: 10, tr: 10, bl: 0, br: 0 });
    for (const x of [cx - width / 2 + 15, cx + width / 2 - 15]) for (const y of [cy - height / 2 + 18, cy + height / 2 - 18]) {
      g.fillStyle(0x64748b, 1).fillCircle(x, y, 3); g.fillStyle(0x1b2230, 1).fillCircle(x, y, 1.3);
    }
    parent.add(g);
  }
  private addAction(parent: Phaser.GameObjects.Container, y: number, label: string, action: () => void, width = 360, height = 46, primary = false): void {
    const cx = this.width / 2; const bg = this.add.rectangle(cx, y, width, height, primary ? GOLD : 0x1b2230, 1).setStrokeStyle(primary ? 2 : 2, primary ? 0xffd27a : BEVEL).setInteractive({ useHandCursor: true });
    const text = this.add.text(cx, y, label, { fontFamily: 'sans-serif', fontSize: this.width < 500 ? '12px' : primary ? '16px' : '13px', color: primary ? '#1B2230' : '#E2E8F0', fontStyle: 'bold', align: 'center' }).setOrigin(.5);
    bg.on('pointerdown', action); parent.add([bg, text]);
  }
  private showStartScreen(): void {
    this.clearOverlay(); this.overlayMode = 'start'; this.overlay = this.add.container(0, 0).setDepth(80);
    const cx = this.width / 2, cy = this.height / 2, cardW = Math.min(470, this.width - 28), cardH = Math.min(410, this.height - 28);
    const backdrop = this.add.rectangle(cx, cy, this.width, this.height, 0x050913, .62).setInteractive(); backdrop.on('pointerdown', () => this.scene.get('GameScene').events.emit('play'));
    this.overlay.add(backdrop); this.panel(this.overlay, cx, cy, cardW, cardH, GOLD);
    this.overlay.add(this.add.text(cx, cy - cardH * .34, 'STACK-QUAKE FOUNDRY', { fontFamily: 'sans-serif', fontSize: this.width < 500 ? '22px' : '29px', color: '#F8FAFC', fontStyle: 'bold', align: 'center' }).setOrigin(.5));
    this.overlay.add(this.add.text(cx, cy - 104, 'IRON · MAGMA · MOMENTUM', { fontFamily: 'sans-serif', fontSize: '12px', color: '#FBBF24', fontStyle: 'bold', letterSpacing: 1.4 }).setOrigin(.5));
    const items = ['AIM A COLUMN AND DROP', 'MATCH COLORS, THEN SMASH', 'WELDS LIGHTEN YOUR LOAD'];
    items.forEach((item, i) => { const y = cy - 58 + i * 42; this.overlay!.add(this.add.circle(cx - 142, y, 8, [0x00b4d8, 0xf59e0b, 0xf43f5e][i]).setStrokeStyle(2, 0x94a3b8)); this.overlay!.add(this.add.text(cx - 122, y, item, { fontFamily: 'sans-serif', fontSize: this.width < 500 ? '11px' : '13px', color: '#D8E1EC', fontStyle: 'bold' }).setOrigin(0, .5)); });
    this.addAction(this.overlay, cy + cardH * .34, 'PLAY  [SPACE / TAP]', () => this.scene.get('GameScene').events.emit('play'), cardW - 60, 54, true);
  }
  private showPause(): void {
    this.clearOverlay(); this.overlayMode = 'pause'; this.overlay = this.add.container(0, 0).setDepth(80);
    this.overlay.add(this.add.rectangle(this.width / 2, this.height / 2, this.width, this.height, 0x050913, .7).setInteractive());
    const cx = this.width / 2, cy = this.height / 2; this.panel(this.overlay, cx, cy, Math.min(380, this.width - 32), 250, 0xf59e0b);
    this.overlay.add(this.add.text(cx, cy - 78, 'FOUNDRY PAUSED', { fontFamily: 'sans-serif', fontSize: '25px', color: '#F8FAFC', fontStyle: 'bold' }).setOrigin(.5));
    this.addAction(this.overlay, cy - 6, 'RESUME  [ESC / SPACE]', () => this.scene.get('GameScene').events.emit('resume'), Math.min(310, this.width - 56), 48, true);
    this.addAction(this.overlay, cy + 56, 'RESTART RUN', () => this.scene.get('GameScene').events.emit('retry'), Math.min(310, this.width - 56));
  }
  private showRescuePrompt(): void {
    this.clearOverlay(); this.overlayMode = 'rescue'; this.overlay = this.add.container(0, 0).setDepth(80);
    const cx = this.width / 2, cy = this.height / 2, cardW = Math.min(500, this.width - 28), cardH = 236;
    this.overlay.add(this.add.rectangle(cx, cy, this.width, this.height, 0x050913, .66).setInteractive()); this.panel(this.overlay, cx, cy, cardW, cardH, 0xfb7185);
    this.overlay.add(this.add.text(cx, cy - 69, 'HULL CRITICAL', { fontFamily: 'sans-serif', fontSize: this.width < 500 ? '20px' : '25px', color: '#FFF1F2', fontStyle: 'bold' }).setOrigin(.5));
    this.overlay.add(this.add.text(cx, cy - 37, 'EMERGENCY PUMP?  [WATCH AD]', { fontFamily: 'sans-serif', fontSize: '13px', color: '#FDBA74', fontStyle: 'bold' }).setOrigin(.5));
    const remaining = Math.max(0, this.rescueExpiresAt - Date.now());
    const track = this.add.rectangle(cx, cy - 10, Math.min(300, cardW - 72), 5, 0x334155, 1); this.overlay.add(track);
    this.rescueProgress = this.add.rectangle(cx - track.width / 2, cy - 10, track.width * remaining / 3000, 5, 0xfbbf24, 1).setOrigin(0, .5); this.overlay.add(this.rescueProgress);
    if (remaining > 0) this.tweens.add({ targets: this.rescueProgress, width: 0, duration: remaining, ease: 'Linear' });
    this.addAction(this.overlay, cy + 35, 'WATCH AD  ·  PUMP HULL', () => this.scene.get('GameScene').events.emit('revive'), Math.min(310, cardW - 60), 44, true);
    this.addAction(this.overlay, cy + 83, 'SKIP  [ESC]', () => this.scene.get('GameScene').events.emit('skipRescue'), Math.min(310, cardW - 60), 38);
  }
  private showGameOver(score: number, best: number, revived: boolean, doubled: boolean, distance: number, reason: FailureReason, newRecord: boolean): void {
    this.gameOverState = { score, best, revived, doubled, distance, reason, newRecord }; this.clearOverlay(); this.overlayMode = 'gameover'; this.overlay = this.add.container(0, 0).setDepth(80);
    const cx = this.width / 2, cy = this.height / 2, cardW = Math.min(500, this.width - 28), cardH = Math.min(470, this.height - 24);
    this.overlay.add(this.add.rectangle(cx, cy, this.width, this.height, 0x050913, .78).setInteractive()); this.panel(this.overlay, cx, cy, cardW, cardH, reason === 'capsized' ? 0xfb7185 : GOLD);
    const reasonText: Record<FailureReason, string> = { capsized: 'CAPSIZED!', overload: 'SUNK BY OVERLOAD!', stack: 'STACK OVERFLOW!' };
    this.overlay.add(this.add.text(cx, cy - cardH * .38, reasonText[reason], { fontFamily: 'sans-serif', fontSize: this.width < 500 ? '22px' : '28px', color: reason === 'capsized' ? '#FDA4AF' : '#F8FAFC', fontStyle: 'bold', align: 'center' }).setOrigin(.5));
    if (newRecord) this.overlay.add(this.add.text(cx, cy - cardH * .27, '★  NEW RECORD!  ★', { fontFamily: 'sans-serif', fontSize: '14px', color: '#FFE7A3', fontStyle: 'bold', backgroundColor: '#573B12', padding: { x: 10, y: 6 } }).setOrigin(.5));
    const statsY = cy - 46, statW = Math.min(185, cardW * .39);
    for (const [x, title, value] of [[cx - cardW * .22, 'FINAL SCORE', Math.floor(score).toLocaleString()], [cx + cardW * .22, 'DISTANCE', `${Math.floor(distance)} m`]] as const) {
      const card = this.add.rectangle(x, statsY, statW, 76, 0x1b2230, 1).setStrokeStyle(1, BEVEL); this.overlay.add(card);
      this.overlay.add(this.add.text(x, statsY - 17, title, { fontFamily: 'sans-serif', fontSize: '10px', color: '#94A3B8', fontStyle: 'bold' }).setOrigin(.5));
      this.overlay.add(this.add.text(x, statsY + 9, value, { fontFamily: 'sans-serif', fontSize: this.width < 500 ? '16px' : '19px', color: '#F8FAFC', fontStyle: 'bold' }).setOrigin(.5));
    }
    this.overlay.add(this.add.text(cx, statsY + 55, `BEST  ${Math.floor(best).toLocaleString()}`, { fontFamily: 'sans-serif', fontSize: '13px', color: '#FCD34D', fontStyle: 'bold' }).setOrigin(.5));
    this.addAction(this.overlay, cy + cardH * .23, 'PLAY AGAIN  [SPACE / TAP]', () => this.scene.get('GameScene').events.emit('retry'), cardW - 52, 54, true);
    this.addAction(this.overlay, cy + cardH * .36, doubled ? 'SCORE DOUBLED! ✓' : '2X SCORE BONUS · WATCH AD', () => { if (!doubled) this.scene.get('GameScene').events.emit('doubleScore'); }, cardW - 52, 42);
  }
  private refreshOverlay(): void {
    const mode = this.overlayMode; if (!mode) return;
    if (mode === 'start') this.showStartScreen(); else if (mode === 'pause') this.showPause(); else if (mode === 'rescue') this.showRescuePrompt();
    else if (mode === 'gameover' && this.gameOverState) { const g = this.gameOverState; this.showGameOver(g.score, g.best, g.revived, g.doubled, g.distance, g.reason, g.newRecord); }
  }
  private showNotice(label: string): void {
    const y = Math.max(104, this.height * .2);
    const text = this.add.text(this.width / 2, y, label, { fontFamily: 'sans-serif', fontSize: this.width < 500 ? '15px' : '21px', color: '#FFE7A3', fontStyle: 'bold', stroke: '#090C15', strokeThickness: 6 }).setShadow(0, 3, '#050811', 6, true, true).setOrigin(.5).setDepth(50);
    this.tweens.add({ targets: text, alpha: 0, y: y - 24, delay: 650, duration: 450, onComplete: () => text.destroy() });
  }
  private clearOverlay(): void { if (this.rescueProgress) this.tweens.killTweensOf(this.rescueProgress); this.rescueProgress = undefined; this.overlay?.destroy(true); this.overlay = undefined; this.overlayMode = undefined; }
}
