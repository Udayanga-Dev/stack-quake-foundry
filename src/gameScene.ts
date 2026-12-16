import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH, PALETTE } from './config';
import { audio } from './audio';
import { gameplayStart } from './portal';

export class GameScene extends Phaser.Scene {
  private started = false;

  public constructor() {
    super('GameScene');
  }

  public create(): void {
    this.cameras.main.setBackgroundColor(PALETTE.BG_OBSIDIAN);
    const graphics = this.add.graphics();
    graphics.fillStyle(0x1e2430, 1).fillRoundedRect(180, 790, 540, 54, 10);
    graphics.fillStyle(0xff4d1a, 0.8).fillEllipse(GAME_WIDTH / 2, 1050, 760, 130);
    graphics.lineStyle(2, 0xffb800, 0.45).lineBetween(0, 120, GAME_WIDTH, 120);
    this.add.text(GAME_WIDTH / 2, 90, 'STACK-QUAKE FOUNDRY', {
      fontFamily: 'sans-serif', fontSize: '28px', color: '#FFB800',
    }).setOrigin(0.5);
    this.add.text(GAME_WIDTH / 2, GAME_HEIGHT - 90, 'DROP  •  BALANCE  •  SMASH', {
      fontFamily: 'sans-serif', fontSize: '20px', color: '#AAB4C5',
    }).setOrigin(0.5);
    this.input.once('pointerdown', () => this.beginRun());
    this.input.keyboard?.once('keydown', () => this.beginRun());
    this.input.keyboard?.on('keydown', () => audio.unlock());
  }

  private beginRun(): void {
    if (this.started) return;
    this.started = true;
    audio.unlock();
    gameplayStart();
  }
}
