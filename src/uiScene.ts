import Phaser from 'phaser';
import { BUFFS, GAME_HEIGHT, GAME_WIDTH, HAMMER_COOLDOWN, PALETTE, TIP_ANGLE } from './config';

interface HudState { score: number; combo: number; angle: number; best: number; started: boolean; cooldown: number; welds: number; muted: boolean; nextColor: string; }
type Buff = typeof BUFFS[number];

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
  private state: HudState = { score: 0, combo: 1, angle: 0, best: 0, started: false, cooldown: 0, welds: 0, muted: false, nextColor: '#38BDF8' };

  public constructor() { super('UiScene'); }
  public create(): void {
    this.add.text(44, 28, 'SCORE', { fontFamily: 'sans-serif', fontSize: '13px', color: '#AAB4C5', letterSpacing: 3 });
    this.scoreText = this.add.text(44, 42, '000000', { fontFamily: 'sans-serif', fontSize: '32px', color: '#FFFFFF', fontStyle: 'bold' });
    this.bestText = this.add.text(785, 37, 'BEST  0', { fontFamily: 'sans-serif', fontSize: '16px', color: '#AAB4C5' }).setOrigin(1, 0);
    this.comboText = this.add.text(44, 92, 'COMBO  x1', { fontFamily: 'sans-serif', fontSize: '16px', color: '#FFB800', fontStyle: 'bold' });
    this.tiltText = this.add.text(GAME_WIDTH / 2, 1005, 'KEEL  0.0°', { fontFamily: 'sans-serif', fontSize: '15px', color: '#38BDF8', fontStyle: 'bold' }).setOrigin(0.5);
    this.add.text(432, 44, 'NEXT', { fontFamily: 'sans-serif', fontSize: '12px', color: '#AAB4C5', fontStyle: 'bold', letterSpacing: 1 }).setOrigin(1, 0.5);
    this.add.rectangle(475, 48, 42, 40, 0x1e2430, 0.95).setStrokeStyle(1, 0x526071);
    this.nextPreview = this.add.image(475, 48, 'block-#38BDF8').setDisplaySize(30, 26);
    const muteBg = this.add.rectangle(836, 48, 44, 44, 0x1e2430, 0.95).setStrokeStyle(1, 0x526071).setInteractive({ useHandCursor: true });
    this.muteText = this.add.text(836, 48, '♪', { fontFamily: 'sans-serif', fontSize: '20px', color: '#FFFFFF', fontStyle: 'bold' }).setOrigin(0.5);
    muteBg.on('pointerdown', () => this.scene.get('GameScene').events.emit('mute'));
    this.add.text(GAME_WIDTH / 2, 104, 'A/D or Drag: Aim • S/Release: Drop • SPACE: Smash', { fontFamily: 'sans-serif', fontSize: '12px', color: '#728095', letterSpacing: 0.5 }).setOrigin(0.5);
    this.smashRing = this.add.graphics().setDepth(21);
    this.smashButton = this.add.container(GAME_WIDTH / 2, 1125).setDepth(20);
    const bg = this.add.graphics(); bg.fillStyle(0x252d3a, 1).fillRoundedRect(-280, -42, 560, 84, 15); bg.lineStyle(2, 0xffb800, 0.7).strokeRoundedRect(-280, -42, 560, 84, 15);
    this.smashLabel = this.add.text(0, -4, 'HYDRAULIC SMASH', { fontFamily: 'sans-serif', fontSize: '22px', color: '#FFFFFF', fontStyle: 'bold', letterSpacing: 2 }).setOrigin(0.5);
    this.smashButton.add([bg, this.smashLabel]).setSize(560, 84).setInteractive(new Phaser.Geom.Rectangle(-280, -42, 560, 84), Phaser.Geom.Rectangle.Contains);
    this.smashButton.on('pointerdown', () => this.scene.get('GameScene').events.emit('smash'));
    this.events.on('hud', (state: HudState) => this.updateHud(state));
    this.events.on('cooldown', (value: number) => this.drawCooldown(value));
    this.events.on('weldReady', (ready: boolean) => { this.smashButton.setData('weldReady', ready); this.updateButton(); });
    this.events.on('scorePopup', (score: number, combo: number) => this.showScorePopup(score, combo));
    this.events.on('danger', (danger: boolean) => this.tiltText.setColor(danger ? '#FF4D1A' : '#38BDF8'));
    this.events.on('wave', (buffs: Buff[]) => this.showWave(buffs));
    this.events.on('gameover', (score: number, best: number, revived: boolean, doubled: boolean) => this.showGameOver(score, best, revived, doubled));
    this.events.on('revived', () => this.clearOverlay());
    this.scene.get('GameScene').events.emit('requestHud');
  }
  private updateHud(state: HudState): void {
    this.state = state;
    this.scoreText.setText(Math.floor(state.score).toString().padStart(6, '0'));
    this.bestText.setText(`BEST  ${Math.floor(state.best)}`);
    this.comboText.setText(`COMBO  ×${state.combo}`);
    this.nextPreview.setTexture(`block-${state.nextColor}`).setDisplaySize(30, 26);
    const degrees = Phaser.Math.RadToDeg(state.angle);
    const danger = Math.abs(state.angle) >= TIP_ANGLE * 23 / 30;
    this.tiltText.setText(`KEEL  ${degrees >= 0 ? '+' : ''}${degrees.toFixed(1)}°`).setColor(danger ? '#FF4D1A' : Math.abs(degrees) >= 13 ? '#FFB800' : '#38BDF8');
    this.updateButton();
    this.drawCooldown(state.cooldown);
    if (!state.started && !this.overlay) this.showStartHint();
    this.muteText.setText(state.muted ? '×' : '♪');
  }
  private updateButton(): void {
    const ready = this.state.cooldown >= 1, weld = Boolean(this.smashButton?.getData('weldReady'));
    this.smashLabel.setText(weld ? 'SMASH — WELD READY!' : ready ? 'HYDRAULIC SMASH' : `SMASH READY IN ${(HAMMER_COOLDOWN * (1 - this.state.cooldown)).toFixed(1)}s`);
    this.smashLabel.setColor(weld ? '#FFB800' : ready ? '#FFFFFF' : '#AAB4C5');
    const frame = this.smashButton?.list[0] as Phaser.GameObjects.Graphics | undefined;
    if (frame) {
      frame.clear().fillStyle(weld ? 0x342a15 : 0x252d3a, 1).fillRoundedRect(-280, -42, 560, 84, 15);
      frame.lineStyle(weld ? 3 : 2, weld ? 0xffb800 : 0x526071, weld ? 0.8 + Math.sin(this.time.now / 110) * 0.2 : 0.8).strokeRoundedRect(-280, -42, 560, 84, 15);
    }
  }
  private drawCooldown(value: number): void {
    if (!this.smashRing) return;
    const fill = 548 * Phaser.Math.Clamp(value, 0, 1);
    this.smashRing.clear().fillStyle(0x080a0f, 0.75).fillRoundedRect(GAME_WIDTH / 2 - 274, 1150, 548, 12, 6);
    if (fill > 0) this.smashRing.fillStyle(this.smashButton.getData('weldReady') ? 0xffb800 : 0x38bdf8, 0.95).fillRoundedRect(GAME_WIDTH / 2 - 274, 1150, fill, 12, 6);
  }
  private showStartHint(): void {
    const hint = this.add.text(GAME_WIDTH / 2, 560, 'TAP TO DROP YOUR FIRST INGOT', { fontFamily: 'sans-serif', fontSize: '19px', color: '#FFB800', fontStyle: 'bold', letterSpacing: 2 }).setOrigin(0.5).setDepth(12);
    this.time.delayedCall(1800, () => { if (hint.active) hint.destroy(); });
  }
  private showScorePopup(score: number, combo: number): void {
    const popup = this.add.text(GAME_WIDTH / 2, 720, `+${score}   COMBO x${combo}`, { fontFamily: 'sans-serif', fontSize: '24px', color: '#FFB800', fontStyle: 'bold', stroke: '#11151d', strokeThickness: 5 }).setOrigin(0.5).setDepth(35);
    this.tweens.add({ targets: popup, y: 660, alpha: 0, duration: 850, ease: 'Cubic.Out', onComplete: () => popup.destroy() });
  }
  private showWave(buffs: Buff[]): void {
    this.clearOverlay();
    this.overlay = this.add.container(0, 0).setDepth(50);
    const veil = this.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, 0x080a0f, 0.9);
    this.overlay.add(veil);
    this.overlay.add(this.add.text(GAME_WIDTH / 2, 390, 'TEMPERING WAVE', { fontFamily: 'sans-serif', fontSize: '34px', color: '#FFB800', fontStyle: 'bold', letterSpacing: 3 }).setOrigin(0.5));
    this.overlay.add(this.add.text(GAME_WIDTH / 2, 438, `${this.state.welds} WELDS  /  SELECT AN UPGRADE`, { fontFamily: 'sans-serif', fontSize: '15px', color: '#AAB4C5', letterSpacing: 2 }).setOrigin(0.5));
    buffs.forEach((buff, index) => {
      const x = GAME_WIDTH / 2 + (index ? 150 : -150);
      const card = this.add.container(x, 605);
      const cardBg = this.add.rectangle(0, 0, 258, 228, 0x1e2430, 1).setStrokeStyle(2, 0xffb800).setInteractive({ useHandCursor: true });
      card.add(cardBg);
      card.add(this.add.text(0, -48, this.buffIcon(buff.id), { fontFamily: 'sans-serif', fontSize: '38px', color: '#FFB800' }).setOrigin(0.5));
      card.add(this.add.text(0, 12, buff.title, { fontFamily: 'sans-serif', fontSize: '20px', color: '#FFFFFF', fontStyle: 'bold', align: 'center' }).setOrigin(0.5));
      card.add(this.add.text(0, 57, buff.detail, { fontFamily: 'sans-serif', fontSize: '14px', color: '#AAB4C5', align: 'center' }).setOrigin(0.5));
      cardBg.on('pointerdown', () => this.scene.get('GameScene').events.emit('buff', buff.id));
      this.overlay?.add(card);
    });
  }
  private buffIcon(id: string): string { return ({ keel: '⬡', vent: '◉', clamp: '↔', turbo: 'ϟ' } as Record<string, string>)[id] ?? '✦'; }
  private showGameOver(score: number, best: number, revived: boolean, doubled: boolean): void {
    this.clearOverlay(); this.overlay = this.add.container(0, 0).setDepth(60);
    const veil = this.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, 0x080a0f, 0.88).setInteractive();
    veil.on('pointerdown', () => this.scene.get('GameScene').events.emit('retry'));
    this.overlay.add(veil);
    this.overlay.add(this.add.text(GAME_WIDTH / 2, 365, 'BARGE LOST', { fontFamily: 'sans-serif', fontSize: '40px', color: '#FF4D1A', fontStyle: 'bold', letterSpacing: 3 }).setOrigin(0.5));
    this.overlay.add(this.add.text(GAME_WIDTH / 2, 447, `SCORE  ${Math.floor(score)}`, { fontFamily: 'sans-serif', fontSize: '24px', color: '#FFFFFF' }).setOrigin(0.5));
    this.overlay.add(this.add.text(GAME_WIDTH / 2, 490, `BEST  ${Math.floor(best)}`, { fontFamily: 'sans-serif', fontSize: '17px', color: '#FFB800' }).setOrigin(0.5));
    this.addAction(this.overlay, 590, 'RESTART  ·  SPACE / TAP', () => this.scene.get('GameScene').events.emit('retry'));
    if (!revived) this.addAction(this.overlay, 680, 'EMERGENCY STABILIZER', () => this.scene.get('GameScene').events.emit('revive'));
    if (!doubled) this.addAction(this.overlay, 770, 'DOUBLE FINAL SCORE', () => this.scene.get('GameScene').events.emit('doubleScore'));
  }
  private addAction(parent: Phaser.GameObjects.Container, y: number, label: string, action: () => void): void {
    const bg = this.add.rectangle(GAME_WIDTH / 2, y, 430, 62, 0x1e2430).setStrokeStyle(2, 0xffb800).setInteractive({ useHandCursor: true });
    const text = this.add.text(GAME_WIDTH / 2, y, label, { fontFamily: 'sans-serif', fontSize: '17px', color: '#FFFFFF', fontStyle: 'bold', letterSpacing: 1 }).setOrigin(0.5);
    bg.on('pointerdown', action); parent.add([bg, text]);
  }
  private clearOverlay(): void { this.overlay?.destroy(true); this.overlay = undefined; }
}
