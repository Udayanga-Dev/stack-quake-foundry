import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH, PALETTE } from './config';
import { GameScene } from './gameScene';
import { UiScene } from './uiScene';

import { audio } from './audio';

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'app',
  width: GAME_WIDTH,
  height: GAME_HEIGHT,
  backgroundColor: PALETTE.BG_OBSIDIAN,
  audio: { noAudio: true },
  scene: [GameScene, UiScene],
  scale: { mode: Phaser.Scale.RESIZE, autoCenter: Phaser.Scale.NO_CENTER },
  render: { antialias: true, pixelArt: false, powerPreference: 'default' },
  fps: { target: 60 },
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { game.loop.sleep(); void audio.suspend(); }
  else { game.loop.wake(); void audio.resume(); }
});

export default game;
