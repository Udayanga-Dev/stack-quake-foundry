import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH, TIP_ANGLE } from './config';

interface HudState { score: number; combo: number; angle: number; best: number; started: boolean; cooldown: number; welds: number; muted: boolean; nextColor: string; hasValidWeld: boolean; }

export class UiScene extends Phaser.Scene {
  private scoreText!: Phaser.GameObjects.Text;
  private bestText!: Phaser.GameObjects.Text;
  private comboText!: Phaser.GameObjects.Text;
  private tiltText!: Phaser.GameObjects.Text;
  private nextPreview!: Phaser.GameObjects.Image;
  private muteText!: Phaser.GameObjects.Text;
  private smashRing!: Phaser.GameObjects.Graphics;
  private smashButton!: Phaser.GameObjects.Container;
  private smashLabel!: Phaser.GameObjects.Text;
  private overlay?: Phaser.GameObjects.Container;
  private overdriveBanner?: Phaser.GameObjects.Container;
  private state: HudState = { score: 0, combo: 1, angle: 0, best: 0, started: false, cooldown: 0, welds: 0, muted: false, nextColor: '#00D2FF', hasValidWeld: false };

  public constructor() { super('UiScene'); }
  public create(): void {
    this.tweens.killAll(); this.time.removeAllEvents();
    for (const event of ['hud', 'cooldown', 'weldReady', 'scorePopup', 'danger', 'overdrive', 'gameover', 'revived']) this.events.off(event);
    this.overlay = undefined; this.overdriveBanner = undefined;
    this.state = { score: 0, combo: 1, angle: 0, best: 0, started: false, cooldown: 0, welds: 0, muted: false, nextColor: '#00D2FF', hasValidWeld: false };

    this.add.text(32, 18, 'SCORE', { fontFamily: 'sans-serif', fontSize: '12px', color: '#FFFFFF', fontStyle: 'bold', letterSpacing: 2 });
    this.scoreText = this.add.text(32, 32, '000000', { fontFamily: 'sans-serif', fontSize: '26px', color: '#FFFFFF', fontStyle: 'bold' });
    this.comboText = this.add.text(222, 42, 'COMBO x1', { fontFamily: 'sans-serif', fontSize: '14px', color: '#FFE066', fontStyle: 'bold', backgroundColor: '#202A3B', padding: { x: 11, y: 7 } }).setOrigin(0, 0.5);
    this.add.text(408, 42, 'NEXT', { fontFamily: 'sans-serif', fontSize: '11px', color: '#AAB4C5', fontStyle: 'bold', letterSpacing: 1 }).setOrigin(1, 0.5);
    this.add.rectangle(386, 42, 42, 36, 0x141d2d, 0.96).setStrokeStyle(1, 0x526071);
    this.nextPreview = this.add.image(386, 42, 'block-#00D2FF').setDisplaySize(30, 26);
    this.add.rectangle(660, 42, 460, 30, 0x141d2d, 0.88).setStrokeStyle(1, 0x34435a);
    this.add.text(660, 42, 'MOUSE / A-D: AIM  \u2022  CLICK / S: DROP  \u2022  SPACE: SMASH', { fontFamily: 'sans-serif', fontSize: '11px', color: '#AAB4C5' }).setOrigin(0.5);
    this.bestText = this.add.text(1170, 42, 'BEST  0', { fontFamily: 'sans-serif', fontSize: '16px', color: '#D8E5F7' }).setOrigin(1, 0.5);
    const muteBg = this.add.rectangle(1224, 40, 40, 40, 0x141d2d, 0.96).setStrokeStyle(1, 0x526071).setInteractive({ useHandCursor: true });
    this.muteText = this.add.text(1224, 40, '\u266A', { fontFamily: 'sans-serif', fontSize: '19px', color: '#FFFFFF', fontStyle: 'bold' }).setOrigin(0.5);
    muteBg.on('pointerdown', () => this.scene.get('GameScene').events.emit('mute'));

    this.tiltText = this.add.text(GAME_WIDTH / 2, 576, 'KEEL  0.0\u00B0', { fontFamily: 'sans-serif', fontSize: '14px', color: '#00D2FF', fontStyle: 'bold' }).setOrigin(0.5);
    this.smashRing = this.add.graphics().setDepth(21);
    this.smashButton = this.add.container(GAME_WIDTH / 2, 668).setDepth(20);
    const bg = this.add.graphics();
    bg.fillStyle(0x202A3B, 1).fillRoundedRect(-210, -26, 420, 52, 13);
    bg.lineStyle(2, 0x526071, 0.88).strokeRoundedRect(-210, -26, 420, 52, 13);
    this.smashLabel = this.add.text(0, -5, 'HYDRAULIC SMASH', { fontFamily: 'sans-serif', fontSize: '18px', color: '#F5F8FF', fontStyle: 'bold', letterSpacing: 2 }).setOrigin(0.5);
    this.smashButton.add([bg, this.smashLabel]).setSize(420, 52).setInteractive(new Phaser.Geom.Rectangle(-210, -26, 420, 52), Phaser.Geom.Rectangle.Contains);
    this.smashButton.on('pointerdown', () => this.scene.get('GameScene').events.emit('smash'));

    this.events.on('hud', (state: HudState) => this.updateHud(state));
    this.events.on('cooldown', (value: number) => this.drawCooldown(value));
    this.events.on('weldReady', (ready: boolean) => { this.state.hasValidWeld = ready; this.updateButton(); this.drawCooldown(this.state.cooldown); });
    this.events.on('scorePopup', (score: number, combo: number) => this.showScorePopup(score, combo));
    this.events.on('danger', (danger: boolean) => this.tiltText.setColor(danger ? '#FF3B6B' : '#00D2FF'));
    this.events.on('overdrive', () => this.showOverdrive());
    this.events.on('gameover', (score: number, best: number, revived: boolean, doubled: boolean) => this.showGameOver(score, best, revived, doubled));
    this.events.on('revived', () => this.clearOverlay());
    this.scene.get('GameScene').events.emit('requestHud');
  }
  private updateHud(state: HudState): void {
    this.state = state;
    this.scoreText.setText(Math.floor(state.score).toString().padStart(6, '0'));
    this.bestText.setText(`BEST  ${Math.floor(state.best)}`);
    this.comboText.setText(`COMBO x${state.combo}`);
    this.nextPreview.setTexture(`block-${state.nextColor}`).setDisplaySize(30, 26);
    const degrees = Phaser.Math.RadToDeg(state.angle), danger = Math.abs(state.angle) >= TIP_ANGLE * 0.77;
    this.tiltText.setText(`KEEL  ${degrees >= 0 ? '+' : ''}${degrees.toFixed(1)}\u00B0`).setColor(danger ? '#FF3B6B' : Math.abs(degrees) >= 13 ? '#FFE066' : '#00D2FF');
    this.updateButton(); this.drawCooldown(state.cooldown);
    if (!state.started && !this.overlay) this.showStartHint();
    this.muteText.setText(state.muted ? '\u00D7' : '\u266A');
  }
  private updateButton(): void {
    const weld = this.state.hasValidWeld;
    this.smashLabel.setText(weld ? 'SMASH \u2014 WELD READY!' : 'HYDRAULIC SMASH');
    this.smashLabel.setColor(weld ? '#FFF3B0' : '#F5F8FF');
    const frame = this.smashButton?.list[0] as Phaser.GameObjects.Graphics | undefined;
    if (frame) {
      frame.clear().fillStyle(weld ? 0x413018 : 0x202a3b, 1).fillRoundedRect(-210, -26, 420, 52, 13);
      frame.lineStyle(weld ? 3 : 2, weld ? 0xffe066 : 0x526071, weld ? 0.82 + Math.sin(this.time.now / 95) * 0.18 : 0.88).strokeRoundedRect(-210, -26, 420, 52, 13);
    }
  }
  private drawCooldown(value: number): void {
    if (!this.smashRing || !this.smashButton) return;
    const width = 384, fill = width * Phaser.Math.Clamp(value, 0, 1);
    this.smashRing.clear().fillStyle(0x070b14, 0.96).fillRoundedRect(GAME_WIDTH / 2 - width / 2, 686, width, 5, 2);
    if (fill > 0) this.smashRing.fillStyle(this.state.hasValidWeld ? 0xffe066 : 0x00d2ff, 0.98).fillRoundedRect(GAME_WIDTH / 2 - width / 2, 686, fill, 5, 2);
  }
  private showStartHint(): void {
    const hint = this.add.text(GAME_WIDTH / 2, 340, 'MOVE TO AIM  \u2022  CLICK OR PRESS S TO DROP', { fontFamily: 'sans-serif', fontSize: '18px', color: '#FFE066', fontStyle: 'bold', letterSpacing: 2 }).setOrigin(0.5).setDepth(12);
    this.time.delayedCall(2200, () => { if (hint.active) hint.destroy(); });
  }
  private showScorePopup(score: number, combo: number): void {
    const popup = this.add.text(GAME_WIDTH / 2, 320, `+${score}   COMBO x${combo}`, { fontFamily: 'sans-serif', fontSize: '24px', color: '#FFE066', fontStyle: 'bold', stroke: '#090C15', strokeThickness: 5 }).setOrigin(0.5).setDepth(35);
    this.tweens.add({ targets: popup, y: 270, alpha: 0, duration: 850, ease: 'Cubic.Out', onComplete: () => popup.destroy() });
  }
  private showOverdrive(): void {
    if (this.overdriveBanner?.active) { this.tweens.killTweensOf(this.overdriveBanner); this.overdriveBanner.destroy(true); }
    const banner = this.add.container(GAME_WIDTH / 2, 230).setDepth(45);
    const panel = this.add.rectangle(0, 0, 390, 46, 0x101c2c, 0.93).setStrokeStyle(2, 0x00d2ff);
    const text = this.add.text(0, -1, 'FORGE OVERDRIVE!  2X SCORE', { fontFamily: 'sans-serif', fontSize: '19px', color: '#FFF3B0', fontStyle: 'bold', letterSpacing: 1 }).setOrigin(0.5);
    banner.add([panel, text]); this.overdriveBanner = banner;
    this.tweens.add({ targets: banner, y: 210, alpha: 0, delay: 1050, duration: 350, ease: 'Cubic.Out', onComplete: () => { banner.destroy(true); this.overdriveBanner = undefined; } });
  }
  private showGameOver(score: number, best: number, revived: boolean, doubled: boolean): void {
    this.clearOverlay(); this.overlay = this.add.container(0, 0).setDepth(60);
    this.overlay.add(this.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, 0x070b14, 0.88).setInteractive());
    this.overlay.add(this.add.text(GAME_WIDTH / 2, 190, 'FOUNDRY LOST', { fontFamily: 'sans-serif', fontSize: '40px', color: '#FF3B6B', fontStyle: 'bold', letterSpacing: 3 }).setOrigin(0.5));
    this.overlay.add(this.add.text(GAME_WIDTH / 2, 248, `SCORE  ${Math.floor(score)}`, { fontFamily: 'sans-serif', fontSize: '24px', color: '#FFFFFF' }).setOrigin(0.5));
    this.overlay.add(this.add.text(GAME_WIDTH / 2, 286, `BEST  ${Math.floor(best)}`, { fontFamily: 'sans-serif', fontSize: '17px', color: '#FFE066' }).setOrigin(0.5));
    this.addAction(this.overlay, 364, 'PLAY AGAIN  \u2022  SPACE / ENTER', () => this.scene.get('GameScene').events.emit('retry'));
    if (!revived) this.addAction(this.overlay, 440, 'EMERGENCY STABILIZER', () => this.scene.get('GameScene').events.emit('revive'));
    if (!doubled) this.addAction(this.overlay, 516, 'DOUBLE FINAL SCORE', () => this.scene.get('GameScene').events.emit('doubleScore'));
  }
  private addAction(parent: Phaser.GameObjects.Container, y: number, label: string, action: () => void): void {
    const bg = this.add.rectangle(GAME_WIDTH / 2, y, 430, 54, 0x1e2430).setStrokeStyle(2, 0xffe066).setInteractive({ useHandCursor: true });
    const text = this.add.text(GAME_WIDTH / 2, y, label, { fontFamily: 'sans-serif', fontSize: '16px', color: '#FFFFFF', fontStyle: 'bold', letterSpacing: 1 }).setOrigin(0.5);
    bg.on('pointerdown', action); parent.add([bg, text]);
  }
  private clearOverlay(): void { this.overlay?.destroy(true); this.overlay = undefined; }
}
