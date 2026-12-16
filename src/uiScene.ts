import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH, TIP_ANGLE } from './config';
import { hasExternalBannerAd } from './portal';

interface HudState { score: number; distance: number; speed: number; combo: number; angle: number; best: number; started: boolean; cooldown: number; welds: number; muted: boolean; nextColor: string; hasValidWeld: boolean; nextPort: number; portProgress: number; }
export class UiScene extends Phaser.Scene {
  private scoreText!: Phaser.GameObjects.Text; private bestText!: Phaser.GameObjects.Text; private comboText!: Phaser.GameObjects.Text;
  private scoreCaption!: Phaser.GameObjects.Text; private nextCaption!: Phaser.GameObjects.Text; private nextFrame!: Phaser.GameObjects.Rectangle;
  private tiltText!: Phaser.GameObjects.Text; private nextPreview!: Phaser.GameObjects.Image; private muteText!: Phaser.GameObjects.Text;
  private smashButton!: Phaser.GameObjects.Container; private smashLabel!: Phaser.GameObjects.Text; private cooldownFill!: Phaser.GameObjects.Rectangle;
  private distanceText!: Phaser.GameObjects.Text; private gateText!: Phaser.GameObjects.Text; private overlay?: Phaser.GameObjects.Container;
  private portText!: Phaser.GameObjects.Text; private portTrack!: Phaser.GameObjects.Rectangle; private portFill!: Phaser.GameObjects.Rectangle; private portBoat!: Phaser.GameObjects.Arc;
  private buttonWeldState?: boolean;
  private dangerPulse = false;
  private width = GAME_WIDTH; private height = GAME_HEIGHT;
  private state: HudState = { score: 0, distance: 0, speed: 110, combo: 1, angle: 0, best: 0, started: false, cooldown: 0, welds: 0, muted: false, nextColor: '#00D2FF', hasValidWeld: false, nextPort: 500, portProgress: 0 };
  public constructor() { super('UiScene'); }
  public create(): void {
    document.getElementById('ad-banner-slot')?.setAttribute('data-ad-active', String(hasExternalBannerAd()));
    this.tweens.killAll(); this.time.removeAllEvents();
    for (const event of ['hud', 'cooldown', 'weldReady', 'scorePopup', 'portCash', 'port', 'danger', 'overdrive', 'gameover', 'revived', 'gate', 'gateHit', 'rescuePrompt']) this.events.off(event);
    this.clearOverlay();
    this.state = { score: 0, distance: 0, speed: 110, combo: 1, angle: 0, best: 0, started: false, cooldown: 0, welds: 0, muted: false, nextColor: '#00D2FF', hasValidWeld: false, nextPort: 500, portProgress: 0 };
    this.buttonWeldState = undefined; this.dangerPulse = false;
    this.scoreCaption = this.add.text(18, 16, 'SCORE', { fontFamily: 'sans-serif', fontSize: '11px', color: '#fff', fontStyle: 'bold', letterSpacing: 2 });
    this.scoreText = this.add.text(18, 30, '000000', { fontFamily: 'sans-serif', fontSize: '24px', color: '#fff', fontStyle: 'bold' });
    this.comboText = this.add.text(150, 42, 'COMBO x1', { fontFamily: 'sans-serif', fontSize: '13px', color: '#FFE066', fontStyle: 'bold', backgroundColor: '#202A3B', padding: { x: 8, y: 6 } }).setOrigin(0, .5);
    this.nextCaption = this.add.text(344, 42, 'NEXT', { fontFamily: 'sans-serif', fontSize: '10px', color: '#AAB4C5' }).setOrigin(1, .5);
    this.nextFrame = this.add.rectangle(365, 42, 38, 34, 0x141d2d, .96).setStrokeStyle(1, 0x526071);
    this.nextPreview = this.add.image(365, 42, 'block-#00D2FF').setDisplaySize(28, 24);
    this.bestText = this.add.text(GAME_WIDTH - 18, 40, 'BEST 0', { fontFamily: 'sans-serif', fontSize: '14px', color: '#D8E5F7' }).setOrigin(1, .5);
    this.muteText = this.add.text(GAME_WIDTH - 24, 76, '♫', { fontFamily: 'sans-serif', fontSize: '20px', color: '#fff' }).setOrigin(.5).setInteractive();
    this.muteText.on('pointerdown', () => this.scene.get('GameScene').events.emit('mute'));
    this.distanceText = this.add.text(GAME_WIDTH / 2, 26, '0 m · 110 px/s', { fontFamily: 'sans-serif', fontSize: '14px', color: '#FFE066', fontStyle: 'bold' }).setOrigin(.5);
    this.portText = this.add.text(GAME_WIDTH / 2, 15, 'BOAT  ─────────  PORT 1 · 500m', { fontFamily: 'sans-serif', fontSize: '11px', color: '#F2F5FA', fontStyle: 'bold' }).setOrigin(.5);
    this.portTrack = this.add.rectangle(GAME_WIDTH / 2, 34, 290, 4, 0x526071, .9);
    this.portFill = this.add.rectangle(GAME_WIDTH / 2 - 145, 34, 0, 4, 0xffb800, 1).setOrigin(0, .5);
    this.portBoat = this.add.circle(GAME_WIDTH / 2 - 145, 34, 5, 0x00d2ff).setStrokeStyle(1, 0xffffff);
    this.gateText = this.add.text(GAME_WIDTH / 2, 96, '', { fontFamily: 'sans-serif', fontSize: '12px', color: '#FFB800', fontStyle: 'bold' }).setOrigin(.5);
    this.tiltText = this.add.text(250, 42, 'TILT 0°', { fontFamily: 'sans-serif', fontSize: '12px', color: '#00D2FF', fontStyle: 'bold', backgroundColor: '#172331', padding: { x: 8, y: 6 } }).setOrigin(0, .5);
    this.smashButton = this.add.container(GAME_WIDTH / 2, GAME_HEIGHT - 82).setDepth(20);
    const frame = this.add.graphics(); frame.fillStyle(0x202a3b, 1).fillRoundedRect(-160, -22, 320, 44, 12); frame.lineStyle(2, 0x526071, .9).strokeRoundedRect(-160, -22, 320, 44, 12);
    this.smashLabel = this.add.text(0, 0, 'HYDRAULIC SMASH', { fontFamily: 'sans-serif', fontSize: '15px', color: '#F5F8FF', fontStyle: 'bold', letterSpacing: 1 }).setOrigin(.5);
    this.smashButton.add([frame, this.smashLabel]).setSize(320, 44).setInteractive(new Phaser.Geom.Rectangle(-160, -22, 320, 44), Phaser.Geom.Rectangle.Contains);
    this.smashButton.on('pointerdown', () => this.scene.get('GameScene').events.emit('smash'));
    this.cooldownFill = this.add.rectangle(0, 0, 0, 5, 0x00d2ff).setOrigin(0, .5).setDepth(22);
    this.events.on('hud', (state: HudState) => this.updateHud(state));
    this.events.on('cooldown', (value: number) => { this.state.cooldown = value; this.updateCooldown(); });
    this.events.on('weldReady', (ready: boolean) => { this.state.hasValidWeld = ready; this.updateButton(); });
    this.events.on('scorePopup', (score: number, combo: number) => this.showNotice(`+${score} · COMBO x${combo}`));
    this.events.on('portCash', (score: number, index: number) => this.showNotice(`+${score.toLocaleString()} · INGOT ${index}`));
    this.events.on('danger', (danger: boolean) => this.tiltText.setColor(danger ? '#FF3B6B' : '#00D2FF'));
    this.events.on('overdrive', () => this.showNotice('OVERDRIVE SURGE · 2X SCORE + DISTANCE'));
    this.events.on('gameover', (score: number, best: number, revived: boolean, doubled: boolean, distance: number) => this.showGameOver(score, best, revived, doubled, distance));
    this.events.on('revived', () => this.clearOverlay());
    this.events.on('gate', (clearance: number, distance: number) => this.gateText.setText(distance < 1 ? '' : `SLAG GATE · ${clearance} BLOCK CLEARANCE · ${Math.ceil(distance)} m`));
    this.events.on('gateHit', (cut: number) => this.showNotice(`BRIDGE GRAZED · ${cut} RAW CRATE${cut === 1 ? '' : 'S'} LOST`));
    this.events.on('port', (number: number) => this.showNotice(`SMELTER PORT ${number} · EXTRACTOR ACTIVE`));
    this.events.on('rescuePrompt', () => this.showRescuePrompt());
    this.layout(this.scale.width || GAME_WIDTH, this.scale.height || GAME_HEIGHT);
    this.scale.off('resize', this.handleResize, this);
    this.scale.on('resize', this.handleResize, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off('resize', this.handleResize, this));
    this.scene.get('GameScene').events.emit('requestHud');
  }
  private layout(width: number, height: number): void {
    this.width = width; this.height = height;
    if (width < 500) {
      this.scoreCaption?.setPosition(10, 7); this.scoreText?.setPosition(10, 19).setFontSize(18);
      this.comboText?.setPosition(10, 72); this.tiltText?.setPosition(108, 72);
      this.nextCaption?.setPosition(width - 42, 72); this.nextFrame?.setPosition(width - 22, 72); this.nextPreview?.setPosition(width - 22, 72);
      this.bestText?.setPosition(width - 8, 15); this.muteText?.setPosition(width - 18, 44);
      this.distanceText?.setPosition(width / 2, 53); this.portText?.setPosition(width / 2, 13); this.gateText?.setPosition(width / 2, 105);
    } else {
      this.scoreCaption?.setPosition(18, 16); this.scoreText?.setPosition(18, 30).setFontSize(24);
      this.comboText?.setPosition(150, 42); this.tiltText?.setPosition(250, 42);
      this.nextCaption?.setPosition(344, 42); this.nextFrame?.setPosition(365, 42); this.nextPreview?.setPosition(365, 42);
      this.bestText?.setPosition(width - 18, 40); this.muteText?.setPosition(width - 24, 76);
      this.distanceText?.setPosition(width / 2, 57); this.portText?.setPosition(width / 2, 14); this.gateText?.setPosition(width / 2, 96);
    }
    const barWidth = Math.min(290, width * .38), left = width / 2 - barWidth / 2;
    this.portTrack?.setPosition(width / 2, 34).setSize(barWidth, 4); this.portFill?.setPosition(left, 34); this.portBoat?.setPosition(left + barWidth * this.state.portProgress, 34);
    this.smashButton?.setPosition(width / 2, height - 80).setScale(Math.min(1, width / 360));
    const cooldownWidth = Math.min(300, width * .76);
    this.cooldownFill?.setPosition(width / 2 - cooldownWidth / 2, height - 56);
  }
  private handleResize(size: Phaser.Structs.Size): void { this.layout(size.width, size.height); }
  private updateHud(state: HudState): void {
    this.state = state; this.scoreText.setText(Math.floor(state.score).toString().padStart(6, '0'));
    this.bestText.setText(`BEST ${Math.floor(state.best)}`); this.comboText.setText(`COMBO x${state.combo}`);
    this.nextPreview.setTexture(`block-${state.nextColor}`); this.distanceText.setText(`${Math.floor(state.distance)} m`);
    const portNumber = Math.ceil(state.nextPort / 500);
    this.portText.setText(this.width < 500 ? `PORT ${portNumber} · ${state.nextPort}m` : `BOAT  ─────────  PORT ${portNumber} · ${state.nextPort}m`);
    const barWidth = Math.min(290, this.width * .38), left = this.width / 2 - barWidth / 2;
    this.portFill.setPosition(left, 34).setSize(barWidth * Phaser.Math.Clamp(state.portProgress, 0, 1), 4);
    this.portBoat.setPosition(left + barWidth * Phaser.Math.Clamp(state.portProgress, 0, 1), 34);
    const degrees = Math.round(Math.abs(Phaser.Math.RadToDeg(state.angle)));
    const keelColor = degrees >= 23 ? '#FF3B6B' : degrees >= 13 ? '#FFB800' : '#00D2FF';
    this.tiltText.setText(`TILT ${degrees}°`).setColor(keelColor);
    const danger = degrees >= 23;
    if (danger !== this.dangerPulse) {
      this.dangerPulse = danger; this.tweens.killTweensOf(this.tiltText); this.tiltText.setAlpha(1);
      if (danger) this.tweens.add({ targets: this.tiltText, alpha: .45, duration: 360, yoyo: true, repeat: -1 });
    }
    this.muteText.setText(state.muted ? '×' : '♫'); this.updateButton(); this.updateCooldown();
  }
  private updateButton(): void {
    if (this.buttonWeldState === this.state.hasValidWeld) return;
    this.buttonWeldState = this.state.hasValidWeld;
    this.smashLabel.setText(this.state.hasValidWeld ? 'SMASH · WELD READY!' : 'HYDRAULIC SMASH').setColor(this.state.hasValidWeld ? '#FFF3B0' : '#F5F8FF');
    const frame = this.smashButton?.first as Phaser.GameObjects.Graphics | undefined;
    if (frame) { frame.clear(); frame.fillStyle(this.state.hasValidWeld ? 0x3a3020 : 0x202a3b, 1).fillRoundedRect(-160, -22, 320, 44, 12); frame.lineStyle(this.state.hasValidWeld ? 3 : 2, this.state.hasValidWeld ? 0xffe066 : 0x526071, .95).strokeRoundedRect(-160, -22, 320, 44, 12); }
  }
  private updateCooldown(): void { const width = Math.min(300, this.width * .76); this.cooldownFill.setSize(width * Phaser.Math.Clamp(this.state.cooldown, 0, 1), 4).setFillStyle(this.state.hasValidWeld ? 0xffe066 : 0x00d2ff); }
  private showNotice(label: string): void {
    const text = this.add.text(this.width / 2, this.height * .39, label, { fontFamily: 'sans-serif', fontSize: this.width < 500 ? '16px' : '22px', color: '#FFE066', fontStyle: 'bold', stroke: '#090C15', strokeThickness: 5 }).setOrigin(.5).setDepth(50);
    this.tweens.add({ targets: text, alpha: 0, y: text.y - 30, delay: 650, duration: 450, onComplete: () => text.destroy() });
  }
  private showRescuePrompt(): void {
    this.clearOverlay(); this.overlay = this.add.container(0, 0).setDepth(60);
    this.overlay.add(this.add.rectangle(this.width / 2, this.height / 2, this.width, this.height, 0x070b14, .72).setInteractive());
    this.overlay.add(this.add.text(this.width / 2, this.height * .4, 'EMERGENCY STABILIZER', { fontFamily: 'sans-serif', fontSize: '23px', color: '#FFE066', fontStyle: 'bold' }).setOrigin(.5));
    this.addAction(this.overlay, this.height * .49, 'WATCH AD · RESCUE HULL', () => this.scene.get('GameScene').events.emit('revive'));
    this.addAction(this.overlay, this.height * .58, 'SKIP', () => this.clearOverlay());
    this.time.delayedCall(3500, () => this.clearOverlay());
  }
  private showGameOver(score: number, best: number, revived: boolean, doubled: boolean, distance: number): void {
    this.clearOverlay(); this.overlay = this.add.container(0, 0).setDepth(60);
    this.overlay.add(this.add.rectangle(this.width / 2, this.height / 2, this.width, this.height, 0x070b14, .88).setInteractive());
    const top = Math.max(62, this.height * .16), gap = Math.min(64, this.height * .095);
    this.overlay.add(this.add.text(this.width / 2, top, 'FOUNDRY LOST', { fontFamily: 'sans-serif', fontSize: this.width < 500 ? '28px' : '36px', color: '#FF3B6B', fontStyle: 'bold' }).setOrigin(.5));
    this.overlay.add(this.add.text(this.width / 2, top + gap * .75, `SCORE ${Math.floor(score)} · ${Math.floor(distance)} m`, { fontFamily: 'sans-serif', fontSize: '18px', color: '#fff' }).setOrigin(.5));
    this.overlay.add(this.add.text(this.width / 2, top + gap * 1.15, `BEST ${Math.floor(best)}`, { fontFamily: 'sans-serif', fontSize: '15px', color: '#FFE066' }).setOrigin(.5));
    const y = Math.min(this.height - 240, top + gap * 1.75);
    this.addAction(this.overlay, y, 'PLAY AGAIN', () => this.scene.get('GameScene').events.emit('retry'));
    if (!doubled) this.addAction(this.overlay, y + 56, 'WATCH AD · 2X SCORE & DISTANCE', () => this.scene.get('GameScene').events.emit('doubleScore'));
    if (!revived) this.addAction(this.overlay, y + 112, 'EMERGENCY HULL RESCUE', () => this.scene.get('GameScene').events.emit('revive'));
  }
  private addAction(parent: Phaser.GameObjects.Container, y: number, label: string, action: () => void): void {
    const bg = this.add.rectangle(this.width / 2, y, Math.min(430, this.width - 28), 46, 0x1e2430).setStrokeStyle(2, 0xffe066).setInteractive({ useHandCursor: true });
    const text = this.add.text(this.width / 2, y, label, { fontFamily: 'sans-serif', fontSize: '13px', color: '#fff', fontStyle: 'bold' }).setOrigin(.5);
    bg.on('pointerdown', action); parent.add([bg, text]);
  }
  private clearOverlay(): void { this.overlay?.destroy(true); this.overlay = undefined; }
}
