import Phaser from 'phaser';
import { BUFFS, GAME_HEIGHT, GAME_WIDTH, TIP_ANGLE } from './config';

interface HudState { score: number; combo: number; angle: number; best: number; started: boolean; cooldown: number; welds: number; muted: boolean; nextColor: string; hasValidWeld: boolean; }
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
  private state: HudState = { score: 0, combo: 1, angle: 0, best: 0, started: false, cooldown: 0, welds: 0, muted: false, nextColor: '#38BDF8', hasValidWeld: false };

  public constructor() { super('UiScene'); }
  public create(): void {
    this.tweens.killAll(); this.time.removeAllEvents();
    for (const event of ['hud', 'cooldown', 'weldReady', 'scorePopup', 'danger', 'wave', 'gameover', 'revived']) this.events.off(event);
    this.overlay = undefined;
    this.state = { score: 0, combo: 1, angle: 0, best: 0, started: false, cooldown: 0, welds: 0, muted: false, nextColor: '#38BDF8', hasValidWeld: false };
    this.add.text(36, 16, 'SCORE', { fontFamily: 'sans-serif', fontSize: '12px', color: '#AAB4C5', letterSpacing: 2 });
    this.scoreText = this.add.text(36, 30, '000000', { fontFamily: 'sans-serif', fontSize: '26px', color: '#FFFFFF', fontStyle: 'bold' });
    this.comboText = this.add.text(244, 42, 'COMBO x1', { fontFamily: 'sans-serif', fontSize: '14px', color: '#FFB800', fontStyle: 'bold', backgroundColor: '#1E2430', padding: { x: 11, y: 7 } }).setOrigin(0, 0.5);
    this.add.text(408, 42, 'NEXT', { fontFamily: 'sans-serif', fontSize: '11px', color: '#AAB4C5', fontStyle: 'bold', letterSpacing: 1 }).setOrigin(1, 0.5);
    this.add.rectangle(386, 42, 42, 36, 0x1e2430, 0.95).setStrokeStyle(1, 0x526071);
    this.nextPreview = this.add.image(386, 42, 'block-#38BDF8').setDisplaySize(30, 26);
    this.add.rectangle(640, 42, 440, 32, 0x1e2430, 0.92).setStrokeStyle(1, 0x394554);
    this.add.text(640, 42, 'A/D or Mouse: Aim  •  S/Click: Drop  •  SPACE: Smash', { fontFamily: 'sans-serif', fontSize: '12px', color: '#AAB4C5' }).setOrigin(0.5);
    this.bestText = this.add.text(1170, 42, 'BEST  0', { fontFamily: 'sans-serif', fontSize: '16px', color: '#AAB4C5' }).setOrigin(1, 0.5);
    const muteBg = this.add.rectangle(1222, 42, 40, 40, 0x1e2430, 0.95).setStrokeStyle(1, 0x526071).setInteractive({ useHandCursor: true });
    this.muteText = this.add.text(1222, 42, '♪', { fontFamily: 'sans-serif', fontSize: '19px', color: '#FFFFFF', fontStyle: 'bold' }).setOrigin(0.5);
    muteBg.on('pointerdown', () => this.scene.get('GameScene').events.emit('mute'));
    this.tiltText = this.add.text(GAME_WIDTH / 2, 576, 'KEEL  0.0°', { fontFamily: 'sans-serif', fontSize: '14px', color: '#38BDF8', fontStyle: 'bold' }).setOrigin(0.5);
    this.smashRing = this.add.graphics().setDepth(21);
    this.smashButton = this.add.container(GAME_WIDTH / 2, 668).setDepth(20);
    const bg = this.add.graphics();
    bg.fillStyle(0x252d3a, 1).fillRoundedRect(-220, -27, 440, 54, 13);
    bg.lineStyle(2, 0x526071, 0.85).strokeRoundedRect(-220, -27, 440, 54, 13);
    this.smashLabel = this.add.text(0, -5, 'HYDRAULIC SMASH', { fontFamily: 'sans-serif', fontSize: '19px', color: '#FFFFFF', fontStyle: 'bold', letterSpacing: 2 }).setOrigin(0.5);
    this.smashButton.add([bg, this.smashLabel]).setSize(440, 54).setInteractive(new Phaser.Geom.Rectangle(-220, -27, 440, 54), Phaser.Geom.Rectangle.Contains);
    this.smashButton.on('pointerdown', () => this.scene.get('GameScene').events.emit('smash'));
    this.events.on('hud', (state: HudState) => this.updateHud(state));
    this.events.on('cooldown', (value: number) => this.drawCooldown(value));
    this.events.on('weldReady', (ready: boolean) => { this.state.hasValidWeld = ready; this.updateButton(); this.drawCooldown(this.state.cooldown); });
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
    this.comboText.setText(`COMBO x${state.combo}`);
    this.nextPreview.setTexture(`block-${state.nextColor}`).setDisplaySize(30, 26);
    const degrees = Phaser.Math.RadToDeg(state.angle);
    const danger = Math.abs(state.angle) >= TIP_ANGLE * 0.77;
    this.tiltText.setText(`KEEL  ${degrees >= 0 ? '+' : ''}${degrees.toFixed(1)}°`).setColor(danger ? '#FF4D1A' : Math.abs(degrees) >= 13 ? '#FFB800' : '#38BDF8');
    this.updateButton();
    this.drawCooldown(state.cooldown);
    if (!state.started && !this.overlay) this.showStartHint();
    this.muteText.setText(state.muted ? '×' : '♪');
  }
  private updateButton(): void {
    const weld = this.state.hasValidWeld;
    this.smashLabel.setText(weld ? 'SMASH — WELD READY!' : 'HYDRAULIC SMASH');
    this.smashLabel.setColor(weld ? '#FFD166' : '#F2F5FA');
    const frame = this.smashButton?.list[0] as Phaser.GameObjects.Graphics | undefined;
    if (frame) {
      frame.clear().fillStyle(weld ? 0x342a15 : 0x252d3a, 1).fillRoundedRect(-220, -27, 440, 54, 13);
      frame.lineStyle(weld ? 3 : 2, weld ? 0xffb800 : 0x526071, weld ? 0.8 + Math.sin(this.time.now / 110) * 0.2 : 0.85).strokeRoundedRect(-220, -27, 440, 54, 13);
    }
  }
  private drawCooldown(value: number): void {
    if (!this.smashRing || !this.smashButton) return;
    const width = 404, fill = width * Phaser.Math.Clamp(value, 0, 1);
    this.smashRing.clear().fillStyle(0x080a0f, 0.9).fillRoundedRect(GAME_WIDTH / 2 - width / 2, 686, width, 5, 2);
    if (fill > 0) this.smashRing.fillStyle(this.state.hasValidWeld ? 0xffb800 : 0x38bdf8, 0.95).fillRoundedRect(GAME_WIDTH / 2 - width / 2, 686, fill, 5, 2);
  }
  private showStartHint(): void {
    const hint = this.add.text(GAME_WIDTH / 2, 340, 'MOVE TO AIM  •  CLICK OR PRESS S TO DROP', { fontFamily: 'sans-serif', fontSize: '18px', color: '#FFD166', fontStyle: 'bold', letterSpacing: 2 }).setOrigin(0.5).setDepth(12);
    this.time.delayedCall(2200, () => { if (hint.active) hint.destroy(); });
  }
  private showScorePopup(score: number, combo: number): void {
    const popup = this.add.text(GAME_WIDTH / 2, 320, `+${score}   COMBO x${combo}`, { fontFamily: 'sans-serif', fontSize: '24px', color: '#FFD166', fontStyle: 'bold', stroke: '#11151d', strokeThickness: 5 }).setOrigin(0.5).setDepth(35);
    this.tweens.add({ targets: popup, y: 270, alpha: 0, duration: 850, ease: 'Cubic.Out', onComplete: () => popup.destroy() });
  }
  private showWave(buffs: Buff[]): void {
    this.clearOverlay();
    this.overlay = this.add.container(0, 0).setDepth(50);
    this.overlay.add(this.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, 0x080a0f, 0.9));
    this.overlay.add(this.add.text(GAME_WIDTH / 2, 210, 'TEMPERING WAVE', { fontFamily: 'sans-serif', fontSize: '34px', color: '#FFD166', fontStyle: 'bold', letterSpacing: 3 }).setOrigin(0.5));
    this.overlay.add(this.add.text(GAME_WIDTH / 2, 254, `${this.state.welds} WELDS  /  SELECT AN UPGRADE`, { fontFamily: 'sans-serif', fontSize: '15px', color: '#AAB4C5', letterSpacing: 2 }).setOrigin(0.5));
    buffs.forEach((buff, index) => {
      const x = GAME_WIDTH / 2 + (index ? 150 : -150), y = 390;
      const card = this.add.container(x, y);
      const cardBg = this.add.rectangle(0, 0, 258, 190, 0x1e2430, 1).setStrokeStyle(2, 0xffb800).setInteractive({ useHandCursor: true });
      card.add(cardBg);
      card.add(this.add.text(0, -50, this.buffIcon(buff.id), { fontFamily: 'sans-serif', fontSize: '34px', color: '#FFD166' }).setOrigin(0.5));
      card.add(this.add.text(0, 0, buff.title, { fontFamily: 'sans-serif', fontSize: '19px', color: '#FFFFFF', fontStyle: 'bold', align: 'center' }).setOrigin(0.5));
      card.add(this.add.text(0, 42, buff.detail, { fontFamily: 'sans-serif', fontSize: '14px', color: '#AAB4C5', align: 'center' }).setOrigin(0.5));
      cardBg.on('pointerdown', () => this.scene.get('GameScene').events.emit('buff', buff.id));
      this.overlay?.add(card);
    });
  }
  private buffIcon(id: string): string { return ({ keel: '↑', vent: '◉', clamp: '↔', turbo: '⚡' } as Record<string, string>)[id] ?? '✦'; }
  private showGameOver(score: number, best: number, revived: boolean, doubled: boolean): void {
    this.clearOverlay(); this.overlay = this.add.container(0, 0).setDepth(60);
    const veil = this.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, 0x080a0f, 0.88).setInteractive();
    this.overlay.add(veil);
    this.overlay.add(this.add.text(GAME_WIDTH / 2, 190, 'FOUNDRY LOST', { fontFamily: 'sans-serif', fontSize: '40px', color: '#FF4D1A', fontStyle: 'bold', letterSpacing: 3 }).setOrigin(0.5));
    this.overlay.add(this.add.text(GAME_WIDTH / 2, 248, `SCORE  ${Math.floor(score)}`, { fontFamily: 'sans-serif', fontSize: '24px', color: '#FFFFFF' }).setOrigin(0.5));
    this.overlay.add(this.add.text(GAME_WIDTH / 2, 286, `BEST  ${Math.floor(best)}`, { fontFamily: 'sans-serif', fontSize: '17px', color: '#FFD166' }).setOrigin(0.5));
    this.addAction(this.overlay, 364, 'PLAY AGAIN  •  SPACE / ENTER', () => this.scene.get('GameScene').events.emit('retry'));
    if (!revived) this.addAction(this.overlay, 440, 'EMERGENCY STABILIZER', () => this.scene.get('GameScene').events.emit('revive'));
    if (!doubled) this.addAction(this.overlay, 516, 'DOUBLE FINAL SCORE', () => this.scene.get('GameScene').events.emit('doubleScore'));
  }
  private addAction(parent: Phaser.GameObjects.Container, y: number, label: string, action: () => void): void {
    const bg = this.add.rectangle(GAME_WIDTH / 2, y, 430, 54, 0x1e2430).setStrokeStyle(2, 0xffb800).setInteractive({ useHandCursor: true });
    const text = this.add.text(GAME_WIDTH / 2, y, label, { fontFamily: 'sans-serif', fontSize: '16px', color: '#FFFFFF', fontStyle: 'bold', letterSpacing: 1 }).setOrigin(0.5);
    bg.on('pointerdown', action); parent.add([bg, text]);
  }
  private clearOverlay(): void { this.overlay?.destroy(true); this.overlay = undefined; }
}
