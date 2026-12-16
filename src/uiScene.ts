import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH, TIP_ANGLE } from './config';
import { hasExternalBannerAd } from './portal';

interface HudState { score: number; distance: number; speed: number; combo: number; angle: number; best: number; started: boolean; cooldown: number; welds: number; muted: boolean; nextColor: string; hasValidWeld: boolean; }
export class UiScene extends Phaser.Scene {
  private scoreText!: Phaser.GameObjects.Text; private bestText!: Phaser.GameObjects.Text; private comboText!: Phaser.GameObjects.Text;
  private tiltText!: Phaser.GameObjects.Text; private nextPreview!: Phaser.GameObjects.Image; private muteText!: Phaser.GameObjects.Text;
  private smashButton!: Phaser.GameObjects.Container; private smashLabel!: Phaser.GameObjects.Text; private cooldownFill!: Phaser.GameObjects.Rectangle;
  private distanceText!: Phaser.GameObjects.Text; private gateText!: Phaser.GameObjects.Text; private overlay?: Phaser.GameObjects.Container;
  private controlsText!: Phaser.GameObjects.Text;
  private width = GAME_WIDTH; private height = GAME_HEIGHT;
  private state: HudState = { score: 0, distance: 0, speed: 110, combo: 1, angle: 0, best: 0, started: false, cooldown: 0, welds: 0, muted: false, nextColor: '#00D2FF', hasValidWeld: false };
  public constructor() { super('UiScene'); }
  public create(): void {
    document.getElementById('ad-banner-slot')?.setAttribute('data-ad-active', String(hasExternalBannerAd()));
    this.tweens.killAll(); this.time.removeAllEvents();
    for (const event of ['hud', 'cooldown', 'weldReady', 'scorePopup', 'danger', 'overdrive', 'gameover', 'revived', 'gate', 'gateHit', 'rescuePrompt']) this.events.off(event);
    this.clearOverlay();
    this.state = { score: 0, distance: 0, speed: 110, combo: 1, angle: 0, best: 0, started: false, cooldown: 0, welds: 0, muted: false, nextColor: '#00D2FF', hasValidWeld: false };
    this.add.text(18, 16, 'SCORE', { fontFamily: 'sans-serif', fontSize: '11px', color: '#fff', fontStyle: 'bold', letterSpacing: 2 });
    this.scoreText = this.add.text(18, 30, '000000', { fontFamily: 'sans-serif', fontSize: '24px', color: '#fff', fontStyle: 'bold' });
    this.comboText = this.add.text(150, 42, 'COMBO x1', { fontFamily: 'sans-serif', fontSize: '13px', color: '#FFE066', fontStyle: 'bold', backgroundColor: '#202A3B', padding: { x: 8, y: 6 } }).setOrigin(0, .5);
    this.add.text(344, 42, 'NEXT', { fontFamily: 'sans-serif', fontSize: '10px', color: '#AAB4C5' }).setOrigin(1, .5);
    this.add.rectangle(365, 42, 38, 34, 0x141d2d, .96).setStrokeStyle(1, 0x526071);
    this.nextPreview = this.add.image(365, 42, 'block-#00D2FF').setDisplaySize(28, 24);
    this.bestText = this.add.text(GAME_WIDTH - 18, 40, 'BEST 0', { fontFamily: 'sans-serif', fontSize: '14px', color: '#D8E5F7' }).setOrigin(1, .5);
    this.muteText = this.add.text(GAME_WIDTH - 24, 76, '♫', { fontFamily: 'sans-serif', fontSize: '20px', color: '#fff' }).setOrigin(.5).setInteractive();
    this.muteText.on('pointerdown', () => this.scene.get('GameScene').events.emit('mute'));
    this.distanceText = this.add.text(GAME_WIDTH / 2, 26, '0 m · 110 px/s', { fontFamily: 'sans-serif', fontSize: '14px', color: '#FFE066', fontStyle: 'bold' }).setOrigin(.5);
    this.gateText = this.add.text(GAME_WIDTH / 2, 112, '', { fontFamily: 'sans-serif', fontSize: '13px', color: '#FFB800', fontStyle: 'bold' }).setOrigin(.5);
    this.tiltText = this.add.text(250, 42, 'TILT 0°', { fontFamily: 'sans-serif', fontSize: '12px', color: '#00D2FF', fontStyle: 'bold', backgroundColor: '#172331', padding: { x: 8, y: 6 } }).setOrigin(0, .5);
    this.controlsText = this.add.text(GAME_WIDTH / 2, 58, 'AIM: Mouse / A-D  •  DROP: Click / S  •  SMASH: Space', { fontFamily: 'sans-serif', fontSize: '11px', color: '#B8C4D2', backgroundColor: '#111923', padding: { x: 10, y: 4 } }).setOrigin(.5);
    this.smashButton = this.add.container(GAME_WIDTH / 2, GAME_HEIGHT - 92).setDepth(20);
    const frame = this.add.graphics(); frame.fillStyle(0x202a3b, 1).fillRoundedRect(-190, -25, 380, 50, 13); frame.lineStyle(2, 0x526071, .9).strokeRoundedRect(-190, -25, 380, 50, 13);
    this.smashLabel = this.add.text(0, 0, 'HYDRAULIC SMASH', { fontFamily: 'sans-serif', fontSize: '16px', color: '#F5F8FF', fontStyle: 'bold', letterSpacing: 1 }).setOrigin(.5);
    this.smashButton.add([frame, this.smashLabel]).setSize(380, 50).setInteractive(new Phaser.Geom.Rectangle(-190, -25, 380, 50), Phaser.Geom.Rectangle.Contains);
    this.smashButton.on('pointerdown', () => this.scene.get('GameScene').events.emit('smash'));
    this.cooldownFill = this.add.rectangle(0, 0, 0, 5, 0x00d2ff).setOrigin(0, .5).setDepth(22);
    this.events.on('hud', (state: HudState) => this.updateHud(state));
    this.events.on('cooldown', (value: number) => { this.state.cooldown = value; this.updateCooldown(); });
    this.events.on('weldReady', (ready: boolean) => { this.state.hasValidWeld = ready; this.updateButton(); });
    this.events.on('scorePopup', (score: number, combo: number) => this.showNotice(`+${score} · COMBO x${combo}`));
    this.events.on('danger', (danger: boolean) => this.tiltText.setColor(danger ? '#FF3B6B' : '#00D2FF'));
    this.events.on('overdrive', () => this.showNotice('OVERDRIVE SURGE · 2X SCORE + DISTANCE'));
    this.events.on('gameover', (score: number, best: number, revived: boolean, doubled: boolean, distance: number) => this.showGameOver(score, best, revived, doubled, distance));
    this.events.on('revived', () => this.clearOverlay());
    this.events.on('gate', (clearance: number, distance: number) => this.gateText.setText(distance < 1 ? '' : `SLAG GATE · ${clearance} BLOCK CLEARANCE · ${Math.ceil(distance)} m`));
    this.events.on('gateHit', (cut: number) => this.showNotice(`GATE SHEARED ${cut} ROW${cut === 1 ? '' : 'S'}`));
    this.events.on('rescuePrompt', () => this.showRescuePrompt());
    this.layout(this.scale.width || GAME_WIDTH, this.scale.height || GAME_HEIGHT);
    this.scale.off('resize', this.handleResize, this);
    this.scale.on('resize', this.handleResize, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.scale.off('resize', this.handleResize, this));
    this.scene.get('GameScene').events.emit('requestHud');
  }
  private layout(width: number, height: number): void {
    this.width = width; this.height = height;
    this.bestText?.setPosition(width - 18, 40); this.muteText?.setPosition(width - 24, 76);
    this.distanceText?.setPosition(width / 2, 26); this.gateText?.setPosition(width / 2, 112); this.controlsText?.setPosition(width / 2, 58);
    this.tiltText?.setPosition(250, 42);
    this.smashButton?.setPosition(width / 2, height - 104).setScale(Math.min(1, width / 420));
    this.cooldownFill?.setPosition(width / 2 - Math.min(180, width * .38), height - 78);
  }
  private handleResize(size: Phaser.Structs.Size): void { this.layout(size.width, size.height); }
  private updateHud(state: HudState): void {
    this.state = state; this.scoreText.setText(Math.floor(state.score).toString().padStart(6, '0'));
    this.bestText.setText(`BEST ${Math.floor(state.best)}`); this.comboText.setText(`COMBO x${state.combo}`);
    this.nextPreview.setTexture(`block-${state.nextColor}`); this.distanceText.setText(`${Math.floor(state.distance)} m · ${Math.floor(state.speed)} px/s`);
    const degrees = Math.round(Math.abs(Phaser.Math.RadToDeg(state.angle)));
    const keelColor = degrees >= 23 ? '#FF3B6B' : degrees >= 13 ? '#FFB800' : '#00D2FF';
    this.tiltText.setText(`TILT ${degrees}°`).setColor(keelColor);
    this.tweens.killTweensOf(this.tiltText);
    if (degrees >= 23) this.tweens.add({ targets: this.tiltText, alpha: .45, duration: 360, yoyo: true, repeat: -1 }); else this.tiltText.setAlpha(1);
    this.muteText.setText(state.muted ? '×' : '♫'); this.updateButton(); this.updateCooldown();
  }
  private updateButton(): void {
    this.smashLabel.setText(this.state.hasValidWeld ? 'SMASH · WELD READY!' : 'HYDRAULIC SMASH').setColor(this.state.hasValidWeld ? '#FFF3B0' : '#F5F8FF');
    const frame = this.smashButton?.first as Phaser.GameObjects.Graphics | undefined;
    if (frame) { frame.clear(); frame.fillStyle(this.state.hasValidWeld ? 0x3a3020 : 0x202a3b, 1).fillRoundedRect(-190, -25, 380, 50, 13); frame.lineStyle(this.state.hasValidWeld ? 3 : 2, this.state.hasValidWeld ? 0xffe066 : 0x526071, .95).strokeRoundedRect(-190, -25, 380, 50, 13); }
  }
  private updateCooldown(): void { const width = Math.min(360, this.width * .76); this.cooldownFill.setSize(width * Phaser.Math.Clamp(this.state.cooldown, 0, 1), 5).setFillStyle(this.state.hasValidWeld ? 0xffe066 : 0x00d2ff); }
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
