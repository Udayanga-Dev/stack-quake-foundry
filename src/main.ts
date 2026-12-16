import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH, PALETTE } from './config';
import { GameScene } from './gameScene';
import { UiScene } from './uiScene';

document.documentElement.style.cssText = 'margin:0;padding:0;width:100%;height:100%;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at center, #141923 0%, #07090E 100%);overflow:hidden;';
document.body.style.cssText = 'margin:0;padding:0;width:100%;height:100%;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at center, #141923 0%, #07090E 100%);overflow:hidden;';

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'app',
  width: GAME_WIDTH,
  height: GAME_HEIGHT,
  backgroundColor: PALETTE.BG_OBSIDIAN,
  scene: [GameScene, UiScene],
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  render: { antialias: true, pixelArt: false },
});

export default game;
