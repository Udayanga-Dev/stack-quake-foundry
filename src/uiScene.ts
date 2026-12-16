import Phaser from 'phaser';

export class UiScene extends Phaser.Scene {
  public constructor() {
    super('UiScene');
  }

  public create(): void {
    this.add.text(24, 24, 'SCORE  0', {
      fontFamily: 'sans-serif', fontSize: '22px', color: '#FFFFFF',
      backgroundColor: '#1E2430', padding: { x: 12, y: 8 },
    });
  }
}
