import Phaser from 'phaser';
import { SMASH_ZONE_HEIGHT } from './config';
import { audio } from './audio';
import { AD_RAIL_HEIGHT, COMPACT_HUD_HEIGHT, GAME_HEIGHT, GAME_WIDTH, GOLD_FLUX_COLOR, HUD_HEIGHT, HULLS, PERK_MAX_STACK, PERK_STRIP_SECONDS, PORT_AHEAD_ALERT_METERS, STORAGE_SCRAP_KEY, STORAGE_HULLS_KEY, STORAGE_SELECTED_HULL_KEY, legDistance, responsiveState } from './config';
import { hasExternalBannerAd } from './portal';
import type { FailureReason } from './gameScene';

export interface HudState {
  score: number;
  distance: number;
  speed: number;
  combo: number;
  angle: number;
  best: number;
  started: boolean;
  cooldown: number;
  welds: number;
  muted: boolean;
  musicMuted: boolean;
  nextColor: string;
  hasValidWeld: boolean;
  weldCount: number;
  nextPort: number;
  portNum: number;
  legTarget: number;
  portProgress: number;
  quotaTarget: number;
  grandSmelter: boolean;
  loadRatio: number;
  boostRatio: number;
  boostMultiplier: number;
  streak: number;
  quotaPips: number;
  scrap: number;
  hull: string;
  sector: string;
  sectorId: string;
}

type OverlayMode = 'start' | 'pause' | 'rescue' | 'gameover' | undefined;
type GameOverState = { score: number; best: number; revived: boolean; doubled: boolean; distance: number; reason: FailureReason; newRecord: boolean };
export interface PerkChoice { id: string; name: string; short: string; desc: string; stacks: number; }

const STEEL = 0x0F172A;
const STEEL_CARD = 0x162032;
const BEVEL = 0x334155;
const GOLD = 0xF59E0B;
const CYAN = 0x38BDF8;
const UI_FONT = 'Inter, system-ui, -apple-system, sans-serif';
const NUM_FONT = 'ui-monospace, "Cascadia Mono", SFMono-Regular, Menlo, Consolas, monospace';

function formatCommaPadded(value: number): string {
  const n = Math.max(0, Math.floor(value));
  const raw = n.toString().padStart(6, '0');
  if (raw.length <= 6) return `${raw.slice(0, 3)},${raw.slice(3)}`;
  return n.toLocaleString('en-US');
}

export class UiScene extends Phaser.Scene {
  public topHudBottomY = HUD_HEIGHT;
  public smashZoneTopY = GAME_HEIGHT - AD_RAIL_HEIGHT - SMASH_ZONE_HEIGHT;
  public activePerkRects: Phaser.Geom.Rectangle[] = [];
  public get isMenuOpen(): boolean { return !!this.overlayMode; }
  private scoreCaption!: Phaser.GameObjects.Text;
  private scoreText!: Phaser.GameObjects.Text;
  private comboBg!: Phaser.GameObjects.Graphics;
  private comboText!: Phaser.GameObjects.Text;
  private nextCaption!: Phaser.GameObjects.Text;
  private nextFrame!: Phaser.GameObjects.Rectangle;
  private nextPreview!: Phaser.GameObjects.Image;

  private bestCaption!: Phaser.GameObjects.Text;
  private bestText!: Phaser.GameObjects.Text;
  private pauseButton!: Phaser.GameObjects.Rectangle;
  private pauseIcon!: Phaser.GameObjects.Graphics;
  private musicButton!: Phaser.GameObjects.Rectangle;
  private musicIcon!: Phaser.GameObjects.Graphics;
  private soundButton!: Phaser.GameObjects.Rectangle;
  private soundIcon!: Phaser.GameObjects.Graphics;

  private headerBar!: Phaser.GameObjects.Rectangle;
  private hudModules!: Phaser.GameObjects.Graphics;
  private portText!: Phaser.GameObjects.Text;
  private portBarGraphics!: Phaser.GameObjects.Graphics;
  private telemGraphics!: Phaser.GameObjects.Graphics;
  private loadText!: Phaser.GameObjects.Text;
  private tiltText!: Phaser.GameObjects.Text;
  private speedText!: Phaser.GameObjects.Text;
  private quotaGraphics!: Phaser.GameObjects.Graphics;
  private sectorText!: Phaser.GameObjects.Text;
  private scrapText!: Phaser.GameObjects.Text;

  private smashButton!: Phaser.GameObjects.Container;
  private smashZone!: Phaser.GameObjects.Rectangle;
  private smashFrame!: Phaser.GameObjects.Graphics;
  private smashLabel!: Phaser.GameObjects.Text;
  private cooldownFill!: Phaser.GameObjects.Graphics;

  private overlay?: Phaser.GameObjects.Container;
  private overlayMode: OverlayMode;
  private buttonWeldState?: string;
  private dangerPulse = false;
  private portNearPulse = false;
  private width = GAME_WIDTH;
  private height = GAME_HEIGHT;
  private gameOverState?: GameOverState;
  private rescueExpiresAt = 0;
  private rescueProgress?: Phaser.GameObjects.Rectangle;
  private lastMutedRendered?: boolean;
  private lastMusicMutedRendered?: boolean;
  private lastLayoutNarrow = false;
  private perkStrip?: Phaser.GameObjects.Container;
  private perkStripChoices: PerkChoice[] = [];
  private perkStripTimerFill?: Phaser.GameObjects.Rectangle;
  private perkStripDuration = PERK_STRIP_SECONDS;
  private perkStripRemaining = 0;
  private perkStripLastScale = -1;
  private lastNextTexture = '';
  private lastBarsKey = '';
  private lastCooldownKey = '';
  private lastNumericHudAt = -Infinity;
  private lastHudBoosting?: boolean;
  private lastPortDiscreteKey = '';
  private lastQuotaDiscreteKey = '';
  private lastCooldownWeldReady?: boolean;
  private compactHud = false;
  private touchDevice = false;
  private safeTop = 0;
  private safeBottom = 0;
  private smashW = 316;
  private smashH = 44;

  private state: HudState = {
    score: 0, distance: 0, speed: 110, combo: 1, angle: 0, best: 0,
    started: false, cooldown: 0, welds: 0, muted: false, musicMuted: false, nextColor: '#00B4D8',
    hasValidWeld: false, weldCount: 0, nextPort: legDistance(1), portNum: 1, legTarget: legDistance(1), portProgress: 0,
    quotaTarget: 2, grandSmelter: false, loadRatio: 0,
    boostRatio: 0, boostMultiplier: 1, streak: 1, quotaPips: 0, scrap: 0, hull: 'standard',
    sector: 'SLAG CANAL', sectorId: 'Z1',
  };

  public constructor() { super('UiScene'); }

  public create(): void {
    document.getElementById('ad-banner-slot')?.setAttribute('data-ad-active', String(hasExternalBannerAd()));
    this.tweens.killAll();
    this.time.removeAllEvents();
    this.overlay?.destroy(true);
    this.overlay = undefined;
    this.overlayMode = undefined;
    this.gameOverState = undefined;
    this.perkStrip?.destroy(true);
    this.perkStrip = undefined;
    this.perkStripTimerFill = undefined;
    this.perkStripChoices = [];
    this.perkStripRemaining = 0;
    this.perkStripLastScale = -1;
    this.lastNumericHudAt = -Infinity;
    this.lastHudBoosting = undefined;
    this.lastPortDiscreteKey = '';
    this.lastQuotaDiscreteKey = '';
    this.lastCooldownWeldReady = undefined;

    const oldEvents = ['hud', 'cooldown', 'weldReady', 'scorePopup', 'portCash', 'port', 'danger', 'overdrive', 'spectacle', 'gameover', 'revived', 'gate', 'gateHit', 'rescuePrompt', 'runStarted', 'paused', 'resumed', 'reset', 'mutator', 'perkOffer', 'perkPicked', 'perkDismissed'];
    oldEvents.forEach((event) => this.events.off(event));

    this.state = {
      score: 0, distance: 0, speed: 110, combo: 1, angle: 0, best: 0,
      started: false, cooldown: 0, welds: 0, muted: false, musicMuted: audio.isMusicMuted, nextColor: '#00B4D8',
      hasValidWeld: false, weldCount: 0, nextPort: legDistance(1), portNum: 1, legTarget: legDistance(1), portProgress: 0,
      quotaTarget: 2, grandSmelter: false, loadRatio: 0,
      boostRatio: 0, boostMultiplier: 1, streak: 1, quotaPips: 0, scrap: 0, hull: 'standard',
      sector: 'SLAG CANAL', sectorId: 'Z1',
    };
    this.lastNextTexture = '';
    this.lastBarsKey = '';
    this.lastCooldownKey = '';
    this.buttonWeldState = undefined;
    this.dangerPulse = false;
    this.portNearPulse = false;
    this.lastMutedRendered = undefined;
    this.lastMusicMutedRendered = undefined;

    this.headerBar = this.add.rectangle(GAME_WIDTH / 2, HUD_HEIGHT / 2, GAME_WIDTH, HUD_HEIGHT, 0x080C14, 0.82).setDepth(-20);
    this.hudModules = this.add.graphics().setDepth(-19);

    // Left: compact SCORE + inline streak combo + NEXT icon
    this.scoreCaption = this.add.text(0, 0, 'SCORE', { fontFamily: UI_FONT, fontSize: '11px', color: '#94A3B8', fontStyle: 'bold', letterSpacing: 1 });
    this.scoreText = this.add.text(0, 0, '000,000', { fontFamily: UI_FONT, fontSize: '26px', color: '#F8FAFC', fontStyle: 'bold' });
    this.comboBg = this.add.graphics().setDepth(-18);
    this.comboText = this.add.text(0, 0, '', { fontFamily: UI_FONT, fontSize: '16px', color: '#FFD166', fontStyle: 'bold' }).setOrigin(0, 0.5).setVisible(false);
    this.nextCaption = this.add.text(0, 0, 'NEXT', { fontFamily: UI_FONT, fontSize: '10px', color: '#94A3B8', fontStyle: 'bold', letterSpacing: 1 }).setOrigin(0.5);
    this.nextFrame = this.add.rectangle(0, 0, 36, 30, 0x0F172A, 1).setStrokeStyle(1, BEVEL);
    this.nextPreview = this.add.image(0, 0, 'block-#00B4D8').setDisplaySize(32, 26);

    // Center: port distance, thin bar, quota pips, inline telemetry
    this.portText = this.add.text(0, 0, 'PORT 1 · 0/500m', { fontFamily: UI_FONT, fontSize: '13px', color: '#E2E8F0', fontStyle: 'bold' }).setOrigin(0.5);
    this.portBarGraphics = this.add.graphics().setDepth(-17);
    this.quotaGraphics = this.add.graphics().setDepth(-17);
    this.telemGraphics = this.add.graphics().setDepth(-17);
    this.loadText = this.add.text(0, 0, 'LOAD 0%', { fontFamily: UI_FONT, fontSize: '12px', color: '#E2E8F0', fontStyle: 'bold' }).setOrigin(0.5);
    this.tiltText = this.add.text(0, 0, 'TILT 0°', { fontFamily: UI_FONT, fontSize: '12px', color: '#E2E8F0', fontStyle: 'bold' }).setOrigin(0.5);
    this.speedText = this.add.text(0, 0, '110 KT', { fontFamily: UI_FONT, fontSize: '12px', color: '#E2E8F0', fontStyle: 'bold' }).setOrigin(0.5);

    // Right: BEST + PAUSE + MUSIC + MUTE
    this.bestCaption = this.add.text(0, 0, 'BEST', { fontFamily: UI_FONT, fontSize: '11px', color: '#94A3B8', fontStyle: 'bold', letterSpacing: 1 }).setOrigin(1, 0.5);
    this.bestText = this.add.text(0, 0, '000,000', { fontFamily: UI_FONT, fontSize: '16px', color: '#F8FAFC', fontStyle: 'bold' }).setOrigin(1, 0.5);
    this.sectorText = this.add.text(0, 0, 'S1 · SLAG CANAL', { fontFamily: UI_FONT, fontSize: '12px', color: '#94A3B8', fontStyle: 'bold' }).setOrigin(1, 0.5);
    this.scrapText = this.add.text(0, 0, 'SCRAP 0', { fontFamily: UI_FONT, fontSize: '12px', color: '#FCD34D', fontStyle: 'bold' }).setOrigin(1, 0.5);
    this.pauseButton = this.add.rectangle(0, 0, 36, 36, STEEL_CARD, 1).setStrokeStyle(1, BEVEL).setInteractive({ useHandCursor: true });
    this.pauseIcon = this.add.graphics().setDepth(1);
    this.pauseButton.on('pointerdown', (p: Phaser.Input.Pointer, _x: number, _y: number, e: Phaser.Types.Input.EventData) => { e.stopPropagation(); this.scene.get('GameScene').events.emit('uiPointerClaim', p.id); audio.unlock(); audio.playUiClick(); this.scene.get('GameScene').events.emit('pause'); });
    this.musicButton = this.add.rectangle(0, 0, 36, 36, STEEL_CARD, 1).setStrokeStyle(1, BEVEL).setInteractive({ useHandCursor: true });
    this.musicIcon = this.add.graphics().setDepth(1);
    this.musicButton.on('pointerdown', (p: Phaser.Input.Pointer, _x: number, _y: number, e: Phaser.Types.Input.EventData) => { e.stopPropagation(); this.scene.get('GameScene').events.emit('uiPointerClaim', p.id); audio.unlock(); audio.playUiClick(); this.scene.get('GameScene').events.emit('music'); });
    this.soundButton = this.add.rectangle(0, 0, 36, 36, STEEL_CARD, 1).setStrokeStyle(1, BEVEL).setInteractive({ useHandCursor: true });
    this.soundIcon = this.add.graphics().setDepth(1);
    this.soundButton.on('pointerdown', (p: Phaser.Input.Pointer, _x: number, _y: number, e: Phaser.Types.Input.EventData) => { e.stopPropagation(); this.scene.get('GameScene').events.emit('uiPointerClaim', p.id); audio.unlock(); audio.playUiClick(); this.scene.get('GameScene').events.emit('mute'); });

    // Bottom forged-steel Smash / Weld button
    this.smashButton = this.add.container(GAME_WIDTH / 2, GAME_HEIGHT - 74).setDepth(20);
    this.smashFrame = this.add.graphics();
    this.cooldownFill = this.add.graphics();
    this.smashLabel = this.add.text(0, -3, 'SMASH  [SPACE]', { fontFamily: UI_FONT, fontSize: '14px', color: '#F8FAFC', fontStyle: 'bold', letterSpacing: 1 }).setOrigin(0.5);
    this.smashButton.add([this.smashFrame, this.cooldownFill, this.smashLabel])
      .setSize(316, 44)
      .setInteractive(new Phaser.Geom.Rectangle(-158, -22, 316, 44), Phaser.Geom.Rectangle.Contains);
    this.smashButton.on('pointerdown', () => this.scene.get('GameScene').events.emit('smash'));
    this.smashButton.on('pointerdown', () => { if (this.compactHud || this.touchDevice) this.smashButton.setScale(.96); });
    this.smashButton.on('pointerup', () => this.smashButton.setScale(this.compactHud ? 1 : Math.min(1, (this.width - 24) / 320)));
    this.smashButton.on('pointerupoutside', () => this.smashButton.setScale(this.compactHud ? 1 : Math.min(1, (this.width - 24) / 320)));
    this.smashZone = this.add.rectangle(0, 0, 1, 1, 0x000000, 0.001).setDepth(21).setInteractive();
    this.smashZone.on('pointerdown', (pointer: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
      event.stopPropagation();
      this.scene.get('GameScene').events.emit('uiPointerClaim', pointer.id);
      const weldReady = this.state.hasValidWeld && this.state.weldCount >= 2;
      if (weldReady && typeof navigator !== 'undefined') navigator.vibrate?.(15);
      this.tweens.killTweensOf(this.smashButton);
      this.smashButton.setScale(.97);
      this.tweens.add({ targets: this.smashButton, scale: 1, duration: 110, ease: 'Back.Out', onComplete: () => {
        if (this.state.hasValidWeld && this.state.weldCount >= 2) this.tweens.add({ targets: this.smashButton, alpha: .88, duration: 420, yoyo: true, repeat: -1 });
      } });
      this.scene.get('GameScene').events.emit('smash');
    });

    this.events.on('hud', (s: HudState) => this.updateHud(s));
    this.events.on('cooldown', (value: number) => { this.state.cooldown = value; this.updateCooldown(); });
    this.events.on('weldReady', (ready: boolean, count = 0) => {
      this.state.hasValidWeld = ready;
      this.state.weldCount = count;
      this.updateButton();
    });
    this.events.on('scorePopup', (score: number, combo: number) => this.showNotice(`+${score.toLocaleString('en-US')}  ·  COMBO x${combo}`, 0xF59E0B));
    this.events.on('portCash', (score: number, index: number) => this.showNotice(`+${score.toLocaleString('en-US')}  ·  INGOT ${index}`, 0xF59E0B));
    this.events.on('port', (number: number, grand = false) => this.showNotice(`${grand ? 'GRAND SMELTER' : 'PORT'} ${number}  ·  EXTRACTOR ACTIVE`, grand ? 0xFFD166 : 0x38BDF8));
    this.events.on('danger', (danger: boolean) => this.tiltText.setColor(danger ? '#FB7185' : '#E2E8F0'));
    this.events.on('mutator', (name: string, detail = '') => this.showNotice(`${name}${detail ? `  ·  ${detail}` : ''}`, 0xFBBF24));
    this.events.on('perkOffer', (choices: PerkChoice[]) => this.showPerkStrip(choices));
    this.events.on('perkPicked', (label: string) => { this.dismissPerkStrip(); this.showNotice(label, 0xFBBF24); });
    this.events.on('perkDismissed', () => this.dismissPerkStrip());
    this.events.on('gateHit', (cut: number) => this.showNotice(`BRIDGE STRUCK  ·  -${cut} CRATES`, 0xFB7185));
    this.events.on('overdrive', () => this.showNotice('BOILER OVERDRIVE  ·  2X POWER', 0x38BDF8));
    this.events.on('spectacle', (message: string) => this.showNotice(message, 0x38BDF8));
    this.events.on('gameover', (score: number, best: number, revived: boolean, doubled: boolean, distance: number, reason: FailureReason = 'stack', newRecord = false) =>
      this.showGameOver(score, best, revived, doubled, distance, reason, newRecord));
    this.events.on('revived', () => this.clearOverlay());
    this.events.on('runStarted', () => this.clearOverlay());
    this.events.on('paused', () => this.showPause());
    this.events.on('resumed', () => this.clearOverlay());
    this.events.on('rescuePrompt', () => { this.rescueExpiresAt = Date.now() + 3000; this.showRescuePrompt(); });
    this.events.on('reset', () => { this.clearOverlay(); this.dismissPerkStrip(); this.gameOverState = undefined; this.state.started = false; });

    this.layout(this.scale.width || GAME_WIDTH, this.scale.height || GAME_HEIGHT);
    this.scale.off('resize', this.handleResize, this);
    this.scale.on('resize', this.handleResize, this);
    window.addEventListener('stackquake-touchchange', this.handleTouchChange);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => { this.scale.off('resize', this.handleResize, this); window.removeEventListener('stackquake-touchchange', this.handleTouchChange); });
    this.input.keyboard?.off('keydown', this.onMenuKeyDown, this);
    this.input.keyboard?.on('keydown', this.onMenuKeyDown, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.input.keyboard?.off('keydown', this.onMenuKeyDown, this));
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.shutdown, this);

    this.scene.get('GameScene').events.emit('requestHud');
    this.showStartScreen();
  }

  private shutdown(): void {
    for (const event of ['hud', 'cooldown', 'weldReady', 'scorePopup', 'portCash', 'port', 'danger', 'overdrive', 'spectacle', 'gameover', 'revived', 'gate', 'gateHit', 'rescuePrompt', 'runStarted', 'paused', 'resumed', 'reset', 'mutator', 'perkOffer', 'perkPicked', 'perkDismissed']) {
      this.events.off(event);
    }
    this.input.keyboard?.off('keydown', this.onMenuKeyDown, this);
    this.scale.off('resize', this.handleResize, this);
    window.removeEventListener('stackquake-touchchange', this.handleTouchChange);
    this.destroyPerkStrip();
    this.clearOverlay();
  }

  private layout(width: number, height: number): void {
    this.width = width;
    this.height = height;
    const responsive = responsiveState(width, height);
    this.compactHud = responsive.isCompactHud;
    this.touchDevice = responsive.isTouchDevice;
    this.safeTop = responsive.safeAreaTop;
    this.safeBottom = responsive.safeAreaBottom;
    this.topHudBottomY = (this.compactHud ? COMPACT_HUD_HEIGHT : HUD_HEIGHT) + this.safeTop;
    this.smashZoneTopY = height - AD_RAIL_HEIGHT - this.safeBottom - SMASH_ZONE_HEIGHT;
    this.activePerkRects = [];
    const narrow = width < 780;
    const compact = width < 520;
    this.lastLayoutNarrow = narrow;

    if (this.compactHud) {
      const top = this.safeTop;
      const edge = Math.max(8, Math.min(14, width * .03));
      this.headerBar?.setOrigin(.5, 0).setPosition(width / 2, 0).setSize(width, 112 + top);
      this.hudModules?.clear();
      this.hudModules.fillStyle(0x080C14, .96).fillRect(0, 0, width, 112 + top);
      this.hudModules.fillStyle(0x080C14, .72).fillRect(0, 112 + top, width, 8);
      this.hudModules.lineStyle(1, 0x334155, .75).lineBetween(0, 112 + top, width, 112 + top);
      this.scoreCaption?.setPosition(12, top + 8);
      this.scoreText?.setPosition(12, top + 24).setFontSize(width < 380 ? 20 : 22);
      this.comboBg?.clear();
      this.comboText?.setPosition(12 + (width < 380 ? 92 : 104), top + 39).setFontSize(13);
      const soundX = width - 30, pauseX = soundX - 44, musicX = pauseX - 44;
      const btnY = top + 30;
      for (const [button, x] of [[this.musicButton, musicX], [this.pauseButton, pauseX], [this.soundButton, soundX]] as const) {
        button?.setPosition(x, btnY).setSize(36, 36);
        button?.setInteractive(new Phaser.Geom.Rectangle(-22, -22, 44, 44), Phaser.Geom.Rectangle.Contains);
      }
      this.drawButtonIcons(pauseX, btnY, musicX, btnY, soundX, btnY, this.state.muted, this.state.musicMuted);
      const metaX = Math.max(124, musicX - 30);
      this.bestCaption?.setPosition(metaX, top + 9).setOrigin(1, .5).setFontSize(9).setVisible(true);
      this.bestText?.setPosition(metaX, top + 27).setFontSize(12).setVisible(true);
      this.sectorText?.setPosition(12, top + 53).setOrigin(0, .5).setFontSize(9).setVisible(true);
      this.scrapText?.setVisible(false);
      const nextX = 33;
      this.nextCaption?.setPosition(nextX, top + 72).setVisible(true);
      this.nextFrame?.setPosition(nextX, top + 94).setSize(32, 26);
      this.nextPreview?.setPosition(nextX, top + 94).setDisplaySize(28, 24);
      const barLeft = 64;
      const barRight = width - 12;
      const centerX = (barLeft + barRight) / 2;
      this.portText?.setPosition(barLeft, top + 63).setFontSize(width < 380 ? 10 : 11).setOrigin(0, .5);
      this.loadText?.setPosition(barLeft, top + 101).setFontSize(9).setOrigin(0, .5);
      this.tiltText?.setPosition(centerX, top + 101).setFontSize(9).setOrigin(.5, .5);
      this.speedText?.setPosition(barRight, top + 101).setFontSize(9).setOrigin(1, .5);
      this.smashW = Math.min(width - 20, 520);
      this.smashH = 68;
      const smashZoneY = this.smashZoneTopY + SMASH_ZONE_HEIGHT / 2;
      this.smashButton?.setPosition(width / 2, smashZoneY).setScale(1).setSize(this.smashW, this.smashH);
      this.smashButton?.disableInteractive();
      this.smashZone?.setPosition(width / 2, smashZoneY).setSize(width, SMASH_ZONE_HEIGHT)
        .setInteractive(new Phaser.Geom.Rectangle(-width / 2, -SMASH_ZONE_HEIGHT / 2, width, SMASH_ZONE_HEIGHT), Phaser.Geom.Rectangle.Contains);
      this.lastBarsKey = '';
      this.lastCooldownKey = '';
      this.updateButton(true);
      this.updateCooldown();
      this.drawPortAndTelemetryBars();
      if (this.perkStripChoices.length && this.perkStripRemaining > 0) this.buildPerkStrip(this.perkStripChoices, this.perkStripRemaining, false);
      if (this.overlayMode) this.refreshOverlay();
      return;
    }
    this.smashW = 316; this.smashH = 44;
    this.headerBar?.setOrigin(.5, .5);

    this.headerBar?.setPosition(width / 2, HUD_HEIGHT / 2).setSize(width, HUD_HEIGHT);
    this.hudModules?.clear();
    this.hudModules.lineStyle(1, 0x1E293B, 0.8).lineBetween(0, HUD_HEIGHT - 0.5, width, HUD_HEIGHT - 0.5);

    const centerX = width / 2;
    const centerW = narrow ? Math.min(300, width * 0.42) : Math.min(440, Math.max(340, width * 0.36));
    const leftPad = compact ? 8 : 20;

    // Left
    this.scoreCaption?.setPosition(leftPad, 7);
    this.scoreText?.setPosition(leftPad, 18).setFontSize(compact ? 21 : 26);
    this.comboBg?.clear();
    this.comboText?.setPosition(leftPad + (compact ? 100 : 128), 32);
    const nextX = compact ? leftPad + 150 : leftPad + 176;
    this.nextCaption?.setPosition(nextX, 12).setVisible(!compact);
    this.nextFrame?.setPosition(nextX, 38).setSize(36, 30);
    this.nextPreview?.setPosition(nextX, 38).setDisplaySize(32, 26);

    // Center
    this.portText?.setPosition(centerX, 11).setFontSize(compact ? 12 : 13);
    const telemY = 56;
    const badgeStep = narrow ? Math.min(88, centerW * 0.32) : Math.min(130, centerW * 0.31);
    this.loadText?.setPosition(centerX - badgeStep, telemY).setFontSize(compact ? 11 : 12);
    this.tiltText?.setPosition(centerX, telemY).setFontSize(compact ? 11 : 12);
    this.speedText?.setPosition(centerX + badgeStep, telemY).setFontSize(compact ? 11 : 12);

    // Right
    const rightEdge = width - (compact ? 8 : 16);
    const soundX = rightEdge - 18, pauseX = soundX - 42, musicX = pauseX - 42, btnY = 32;
    this.pauseButton?.setPosition(pauseX, btnY).setSize(36, 36);
    this.musicButton?.setPosition(musicX, btnY).setSize(36, 36);
    this.soundButton?.setPosition(soundX, btnY).setSize(36, 36);
    this.drawButtonIcons(pauseX, btnY, musicX, btnY, soundX, btnY, this.state.muted, this.state.musicMuted);
    const bestX = musicX - 22;
    this.bestCaption?.setPosition(bestX, 11).setVisible(!narrow);
    this.bestText?.setPosition(bestX, 27).setVisible(!narrow);
    this.sectorText?.setPosition(bestX, 46).setVisible(!narrow);
    this.scrapText?.setPosition(bestX, 62).setVisible(!narrow);

    // Bottom smash/weld button above minimal 48px ad safe rail
    const btnScale = Math.min(1, (width - 24) / 320);
    this.smashButton?.setPosition(width / 2, height - AD_RAIL_HEIGHT - 32).setScale(btnScale).disableInteractive();
    this.smashButton?.setSize(this.smashW, this.smashH);
    if (this.touchDevice) {
      this.smashW = Math.min(width - 20, 520); this.smashH = 68;
      const smashZoneY = this.smashZoneTopY + SMASH_ZONE_HEIGHT / 2;
      this.smashButton?.setPosition(width / 2, smashZoneY).setScale(1).setSize(this.smashW, this.smashH).disableInteractive();
      this.smashZone?.setPosition(width / 2, smashZoneY).setSize(width, SMASH_ZONE_HEIGHT)
        .setInteractive(new Phaser.Geom.Rectangle(-width / 2, -SMASH_ZONE_HEIGHT / 2, width, SMASH_ZONE_HEIGHT), Phaser.Geom.Rectangle.Contains);
    } else {
      const smashZoneY = this.smashZoneTopY + SMASH_ZONE_HEIGHT / 2;
      this.smashButton?.setPosition(width / 2, height - AD_RAIL_HEIGHT - 32).setScale(btnScale).setSize(this.smashW, this.smashH).disableInteractive();
      this.smashZone?.setPosition(width / 2, smashZoneY).setSize(width, SMASH_ZONE_HEIGHT)
        .setInteractive(new Phaser.Geom.Rectangle(-width / 2, -SMASH_ZONE_HEIGHT / 2, width, SMASH_ZONE_HEIGHT), Phaser.Geom.Rectangle.Contains);
    }
    this.lastBarsKey = '';
    this.lastCooldownKey = '';
    this.updateButton(true);
    this.updateCooldown();
    this.drawPortAndTelemetryBars();
    if (this.perkStripChoices.length && this.perkStripRemaining > 0) {
      this.buildPerkStrip(this.perkStripChoices, this.perkStripRemaining, false);
    }

    if (this.overlayMode) this.refreshOverlay();
  }

  private drawButtonIcons(pauseX: number, pauseY: number, musicX: number, musicY: number, soundX: number, soundY: number, muted: boolean, musicMuted: boolean): void {
    this.pauseIcon.clear();
    this.pauseIcon.fillStyle(0xF8FAFC, 1);
    this.pauseIcon.fillRoundedRect(pauseX - 6, pauseY - 8, 4, 16, 1.5);
    this.pauseIcon.fillRoundedRect(pauseX + 2, pauseY - 8, 4, 16, 1.5);

    this.musicIcon.clear();
    this.musicIcon.fillStyle(musicMuted ? 0x94A3B8 : 0xF8FAFC, 1);
    this.musicIcon.fillCircle(musicX - 5.5, musicY + 5, 3);
    this.musicIcon.fillCircle(musicX + 5.5, musicY + 3, 3);
    this.musicIcon.fillRect(musicX - 3.4, musicY - 8, 1.9, 13);
    this.musicIcon.fillRect(musicX + 7.6, musicY - 10, 1.9, 13);
    this.musicIcon.fillRect(musicX - 3.4, musicY - 8, 12.9, 3.2);
    if (musicMuted) {
      this.musicIcon.lineStyle(2, 0xFB7185, 1);
      this.musicIcon.lineBetween(musicX + 4, musicY - 7, musicX + 11, musicY + 6);
    } else {
      this.musicIcon.fillStyle(0x38BDF8, 0.95);
      this.musicIcon.fillCircle(musicX + 11.5, musicY - 7.5, 1.4);
    }

    this.soundIcon.clear();
    this.soundIcon.fillStyle(muted ? 0x94A3B8 : 0xF8FAFC, 1);
    // Clean speaker cone
    this.soundIcon.fillRect(soundX - 9, soundY - 4, 5, 8);
    this.soundIcon.fillTriangle(soundX - 4, soundY - 4, soundX + 3, soundY - 9, soundX + 3, soundY + 9);
    this.soundIcon.fillTriangle(soundX - 4, soundY - 4, soundX - 4, soundY + 4, soundX + 3, soundY + 9);
    if (muted) {
      this.soundIcon.lineStyle(2, 0xFB7185, 1);
      this.soundIcon.lineBetween(soundX + 6, soundY - 5, soundX + 12, soundY + 5);
      this.soundIcon.lineBetween(soundX + 12, soundY - 5, soundX + 6, soundY + 5);
    } else {
      this.soundIcon.lineStyle(1.8, 0x38BDF8, 0.95);
      this.soundIcon.beginPath();
      this.soundIcon.arc(soundX + 4, soundY, 5, -0.7, 0.7);
      this.soundIcon.strokePath();
      this.soundIcon.beginPath();
      this.soundIcon.arc(soundX + 4, soundY, 9, -0.65, 0.65);
      this.soundIcon.strokePath();
    }
    this.lastMutedRendered = muted;
    this.lastMusicMutedRendered = musicMuted;
  }

  private handleResize(size: Phaser.Structs.Size): void { this.layout(size.width, size.height); }
  private handleTouchChange = (): void => this.layout(this.scale.width || GAME_WIDTH, this.scale.height || GAME_HEIGHT);

  public update(_time: number, deltaMs: number): void {
    if (!this.perkStrip || !this.perkStripTimerFill || this.perkStripRemaining <= 0) return;
    if (this.scene.isPaused('GameScene')) return;
    this.perkStripRemaining = Math.max(0, this.perkStripRemaining - Math.min(deltaMs / 1000, 0.05));
    const scale = Math.max(0, this.perkStripRemaining / this.perkStripDuration);
    if (Math.abs(scale - this.perkStripLastScale) >= .002) { this.perkStripLastScale = scale; this.perkStripTimerFill.setScale(scale, 1); }
  }

  private setTextCached(target: Phaser.GameObjects.Text, value: string): void {
    if (target.text !== value) target.setText(value);
  }
  private setColorCached(target: Phaser.GameObjects.Text, color: string): void {
    if (target.style.color !== color) target.setColor(color);
  }
  private updateHud(state: HudState): void {
    this.state = state;
    const now = this.time.now;
    const numericDue = now - this.lastNumericHudAt >= 100;
    this.setTextCached(this.scoreText, formatCommaPadded(state.score));
    this.setTextCached(this.bestText, formatCommaPadded(state.best));
    const streak = state.streak ?? 1;
    const comboLabel = `x${streak}`;
    if (this.comboText.text !== comboLabel) this.comboText.setText(comboLabel);
    this.comboText.setVisible(streak > 1).setPosition(this.scoreText.x + this.scoreText.width + 8, this.comboText.y);
    const nextTexture = state.nextColor === GOLD_FLUX_COLOR ? 'block-gold' : `block-${state.nextColor}`;
    if (nextTexture !== this.lastNextTexture) {
      this.lastNextTexture = nextTexture;
      this.nextPreview.setTexture(nextTexture);
    }
    this.setTextCached(this.sectorText, this.compactHud ? `${state.sectorId} · SCRAP ${state.scrap ?? 0}` : `${state.sectorId} · ${state.sector}`.toUpperCase());
    this.setTextCached(this.scrapText, `SCRAP ${state.scrap ?? 0}`);

    const portNo = state.portNum ?? 1;
    const legTarget = state.legTarget ?? legDistance(portNo);
    const progress = Phaser.Math.Clamp(state.portProgress, 0, 1);
    const portDistance = Math.min(legTarget, Math.max(0, Math.round(progress * legTarget)));
    const remainingToPort = Math.max(0, state.nextPort - state.distance);
    const nearPort = state.started && (remainingToPort <= PORT_AHEAD_ALERT_METERS || progress >= 0.76);
    const portLabel = `PORT ${portNo}${state.grandSmelter ? ' ★GRAND' : ''} · ${portDistance}/${legTarget}m`;
    const portDiscreteKey = `${portNo}:${state.grandSmelter ? 1 : 0}:${legTarget}`;
    if (numericDue || portDiscreteKey !== this.lastPortDiscreteKey) {
      this.lastPortDiscreteKey = portDiscreteKey;
      this.setTextCached(this.portText, portLabel);
    }
    this.setColorCached(this.portText, nearPort ? '#7DF9FF' : state.grandSmelter ? '#FFE08A' : '#E2E8F0');

    if (nearPort !== this.portNearPulse) {
      this.portNearPulse = nearPort;
      this.tweens.killTweensOf(this.portText);
      this.portText.setAlpha(1);
      if (this.portNearPulse) {
        this.tweens.add({ targets: this.portText, alpha: 0.7, duration: 380, yoyo: true, repeat: -1 });
      }
    }

    const boosting = state.boostRatio > 0.01;
    const motionHudDue = numericDue || boosting !== this.lastHudBoosting;
    if (motionHudDue) {
    this.lastNumericHudAt = now;
    this.lastHudBoosting = boosting;
    const load = Phaser.Math.Clamp(state.loadRatio, 0, 1);
    const loadColor = load >= 0.78 ? '#FB7185' : load >= 0.45 ? '#FBBF24' : '#E2E8F0';
    this.setTextCached(this.loadText, `LOAD ${Math.round(load * 100)}%`);
    this.setColorCached(this.loadText, loadColor);

    const degrees = Math.round(Math.abs(Phaser.Math.RadToDeg(state.angle)));
    const tiltColor = degrees >= 23 ? '#FB7185' : degrees >= 14 ? '#FBBF24' : '#E2E8F0';
    this.setTextCached(this.tiltText, `TILT ${degrees}°`);
    this.setColorCached(this.tiltText, tiltColor);
    if ((degrees >= 23) !== this.dangerPulse) {
      this.dangerPulse = degrees >= 23;
      this.tweens.killTweensOf(this.tiltText);
      this.tiltText.setAlpha(1);
      if (this.dangerPulse) this.tweens.add({ targets: this.tiltText, alpha: 0.45, duration: 340, yoyo: true, repeat: -1 });
    }

    if (boosting) {
      this.setTextCached(this.speedText, this.compactHud ? 'BOOST' : `BOOST ${state.boostMultiplier.toFixed(1)}x`);
      this.setColorCached(this.speedText, '#FFB800');
    } else {
      this.setTextCached(this.speedText, `${Math.round(state.speed)} KT`);
      this.setColorCached(this.speedText, '#E2E8F0');
    }
    }

    if (this.lastMutedRendered !== state.muted || this.lastMusicMutedRendered !== state.musicMuted) {
      const rightEdge = this.width - (this.width < 520 ? 8 : 16);
      const soundX = rightEdge - 18, pauseX = soundX - 42, musicX = pauseX - 42;
      this.drawButtonIcons(pauseX, 32, musicX, 32, soundX, 32, state.muted, state.musicMuted);
    }

    const quotaTarget = Phaser.Math.Clamp(state.quotaTarget ?? 3, 1, 5);
    const quotaPips = Phaser.Math.Clamp(state.quotaPips ?? 0, 0, quotaTarget);
    const quotaDiscreteKey = `${quotaPips}:${quotaTarget}:${nearPort ? 1 : 0}`;
    const barsKey = `${Math.round(progress * 200)}:${nearPort ? 1 : 0}:${quotaPips}:${quotaTarget}:${Math.round((state.boostRatio ?? 0) * 20)}`;
    if ((numericDue || quotaDiscreteKey !== this.lastQuotaDiscreteKey) && barsKey !== this.lastBarsKey) {
      this.lastBarsKey = barsKey;
      this.lastQuotaDiscreteKey = quotaDiscreteKey;
      this.drawPortAndTelemetryBars(nearPort);
    }
    this.updateButton();
    const weldReadyNow = state.hasValidWeld && state.weldCount >= 2;
    if (this.lastCooldownWeldReady !== weldReadyNow) { this.lastCooldownWeldReady = weldReadyNow; this.updateCooldown(); }
    else if (motionHudDue) this.updateCooldown();
  }

  private drawPortAndTelemetryBars(nearPort = false): void {
    const narrow = this.lastLayoutNarrow;
    const centerX = this.width / 2;
    const top = this.safeTop;
    const centerW = narrow ? Math.min(300, this.width * 0.42) : Math.min(440, Math.max(340, this.width * 0.36));

    // Thin 6px progress bar
    const barW = this.compactHud ? Math.max(80, this.width - 76) : Math.min(narrow ? 190 : 330, centerW - 16);
    const barX = this.compactHud ? 64 : centerX - barW / 2;
    const barY = this.compactHud ? top + 79 : 25;
    const barH = 6;
    const progress = Phaser.Math.Clamp(this.state.portProgress, 0, 1);

    this.portBarGraphics.clear();
    this.portBarGraphics.fillStyle(0x0B1220, 0.95).fillRoundedRect(barX, barY, barW, barH, 3);
    this.portBarGraphics.lineStyle(1, nearPort ? 0x38BDF8 : 0x334155, 0.9).strokeRoundedRect(barX, barY, barW, barH, 3);
    const fillW = Math.max(progress > 0 ? 4 : 0, barW * progress);
    if (fillW > 0) {
      this.portBarGraphics.fillStyle(nearPort ? 0xFBBF24 : 0x38BDF8, 0.95).fillRoundedRect(barX + 1, barY + 1, Math.max(4, fillW - 2), barH - 2, 2);
    }

    // Dynamic quota pips (2-5), gold when filled
    this.quotaGraphics.clear();
    const quotaTarget = Phaser.Math.Clamp(this.state.quotaTarget ?? 3, 1, 5);
    const pips = Phaser.Math.Clamp(this.state.quotaPips ?? 0, 0, quotaTarget);
    const pipStep = quotaTarget > 3 ? 14 : 16;
    for (let i = 0; i < quotaTarget; i += 1) {
      const cx = this.compactHud ? this.width - 18 - (quotaTarget - 1 - i) * 12 : centerX + (i - (quotaTarget - 1) / 2) * pipStep;
      const cy = this.compactHud ? top + 63 : 41;
      const filled = i < pips;
      this.quotaGraphics.fillStyle(filled ? 0xFFD166 : 0x1E293B, filled ? 1 : 0.9);
      this.quotaGraphics.lineStyle(1, filled ? 0xFFFBEB : 0x475569, 0.95);
      this.quotaGraphics.beginPath();
      this.quotaGraphics.moveTo(cx, cy - 5); this.quotaGraphics.lineTo(cx + 5, cy);
      this.quotaGraphics.lineTo(cx, cy + 5); this.quotaGraphics.lineTo(cx - 5, cy);
      this.quotaGraphics.closePath(); this.quotaGraphics.fillPath(); this.quotaGraphics.strokePath();
    }

    // Inline BOOST bar when surging (under the speed readout)
    this.telemGraphics.clear();
    if ((this.state.boostRatio ?? 0) > 0.01) {
      const badgeStep = narrow ? Math.min(88, centerW * 0.32) : Math.min(130, centerW * 0.31);
      if (this.compactHud) return;
      const boostW = 56, boostX = centerX + badgeStep - boostW / 2, boostY = 65;
      this.telemGraphics.fillStyle(0x111722, 0.9).fillRoundedRect(boostX, boostY, boostW, 3, 1.5);
      this.telemGraphics.fillStyle(0xF59E0B, 1).fillRoundedRect(boostX, boostY, Math.max(2, boostW * Phaser.Math.Clamp(this.state.boostRatio, 0, 1)), 3, 1.5);
    }
  }

  private updateButton(force = false): void {
    const key = `${this.state.hasValidWeld}:${this.state.weldCount}`;
    if (!force && this.buttonWeldState === key) return;
    this.buttonWeldState = key;
    const weldReady = this.state.hasValidWeld && this.state.weldCount >= 2;

    const liveResponsive = responsiveState(this.width, this.height);
    this.touchDevice = liveResponsive.isTouchDevice;
    const showKeys = !this.touchDevice && !this.compactHud;
    this.smashLabel
      .setText(weldReady ? `WELD x${this.state.weldCount}${showKeys ? '  [SPACE]' : ''}` : `SMASH${showKeys ? '  [SPACE]' : ''}`)
      .setColor(weldReady ? '#FFF7D6' : '#F8FAFC')
      .setFontSize(weldReady ? 15 : 14);

    this.smashFrame.clear();
    // Outer forged-steel bevel
    const halfW = this.smashW / 2, halfH = this.smashH / 2;
    this.smashFrame.fillStyle(weldReady ? 0x2F2412 : 0x182232, 1).fillRoundedRect(-halfW, -halfH, this.smashW, this.smashH, 7);
    this.smashFrame.lineStyle(1.5, weldReady ? 0xFCD34D : 0x475569, 0.95).strokeRoundedRect(-halfW, -halfH, this.smashW, this.smashH, 7);
    // Top specular bevel line + bottom shadow bevel
    this.smashFrame.lineStyle(1.5, weldReady ? 0xFEF08A : 0x94A3B8, 0.45).lineBetween(-halfW + 8, -halfH + 2, halfW - 8, -halfH + 2);
    this.smashFrame.lineStyle(2, 0x090D16, 0.85).lineBetween(-halfW + 8, halfH - 2, halfW - 8, halfH - 2);
    // Left/right forged corner rivets
    for (const rx of [-halfW + 12, halfW - 12]) {
      this.smashFrame.fillStyle(0x64748B, 1).fillCircle(rx, -10, 2).fillCircle(rx, 10, 2);
    }

    this.tweens.killTweensOf(this.smashButton);
    this.smashButton.setAlpha(1);
    if (weldReady) {
      this.tweens.add({ targets: this.smashButton, alpha: 0.84, duration: 420, yoyo: true, repeat: -1 });
    }
  }

  private updateCooldown(): void {
    if (!this.cooldownFill) return;
    const progress = Phaser.Math.Clamp(this.state.cooldown, 0, 1);
    const weldReady = this.state.hasValidWeld && this.state.weldCount >= 2;
    const key = `${Math.round(progress * 60)}:${weldReady ? 1 : 0}`;
    if (key === this.lastCooldownKey) return;
    this.lastCooldownKey = key;
    const trackW = Math.max(90, this.smashW - 32);
    const trackX = -trackW / 2;
    const trackY = this.compactHud ? 19 : 12;
    this.cooldownFill.clear();
    this.cooldownFill.fillStyle(0x0B1220, 0.95).fillRoundedRect(trackX, trackY, trackW, 5, 2.5);
    const fillW = trackW * progress;
    if (fillW > 1) {
      this.cooldownFill.fillStyle(weldReady ? GOLD : CYAN, 1).fillRoundedRect(trackX, trackY, fillW, 5, 2.5);
    }
  }

  private onMenuKeyDown(event: KeyboardEvent): void {
    if (event.repeat) return;
    const game = this.scene.get('GameScene');
    if (event.code === 'Escape') {
      if (this.overlayMode === 'pause') game.events.emit('resume');
      else if (this.overlayMode === 'rescue') game.events.emit('skipRescue');
      else if (!this.overlayMode && this.state.started) game.events.emit('pause');
      return;
    }
    if (event.code !== 'Space' && event.code !== 'Enter') return;
    if (this.overlayMode === 'start') game.events.emit('play');
    else if (this.overlayMode === 'pause') game.events.emit('resume');
    else if (this.overlayMode === 'gameover') game.events.emit('retry');
  }

  private panel(parent: Phaser.GameObjects.Container, cx: number, cy: number, width: number, height: number, accent = GOLD): void {
    const g = this.add.graphics();
    g.fillStyle(0x000000, 0.56).fillRoundedRect(cx - width / 2 + 5, cy - height / 2 + 8, width, height, 12);
    g.fillStyle(STEEL, 0.99).fillRoundedRect(cx - width / 2, cy - height / 2, width, height, 12);
    g.lineStyle(2, BEVEL, 1).strokeRoundedRect(cx - width / 2, cy - height / 2, width, height, 12);
    g.fillStyle(accent, 1).fillRoundedRect(cx - width / 2 + 2, cy - height / 2 + 2, width - 4, 6, { tl: 10, tr: 10, bl: 0, br: 0 });
    for (const x of [cx - width / 2 + 15, cx + width / 2 - 15]) {
      for (const y of [cy - height / 2 + 18, cy + height / 2 - 18]) {
        g.fillStyle(0x64748B, 1).fillCircle(x, y, 3);
        g.fillStyle(0x1B2230, 1).fillCircle(x, y, 1.3);
      }
    }
    parent.add(g);
  }

  private addAction(parent: Phaser.GameObjects.Container, y: number, label: string, action: () => void, width = 360, height = 46, primary = false): void {
    const cx = this.width / 2;
    const bg = this.add.rectangle(cx, y, width, height, primary ? GOLD : STEEL_CARD, 1)
      .setStrokeStyle(2, primary ? 0xFFD27A : BEVEL)
      .setInteractive({ useHandCursor: true });
    const text = this.add.text(cx, y, label, {
      fontFamily: UI_FONT,
      fontSize: primary ? '16px' : '14px',
      color: primary ? '#0F172A' : '#E2E8F0',
      fontStyle: 'bold',
      align: 'center',
    }).setOrigin(0.5);
    bg.on('pointerdown', (pointer: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => { event.stopPropagation(); this.scene.get('GameScene').events.emit('uiPointerClaim', pointer.id); this.scene.get('GameScene').events.emit('requireFreshDown'); audio.unlock(); audio.playUiClick(); action(); });
    parent.add([bg, text]);
  }

  private showStartScreen(): void {
    this.clearOverlay();
    this.overlayMode = 'start';
    this.smashZone.disableInteractive();
    this.overlay = this.add.container(0, 0).setDepth(80);
    const cx = this.width / 2, cy = this.height / 2;
    const mobile = this.width < 720, pad = mobile ? 20 : 28;
    const cardW = Math.min(this.width - (mobile ? 24 : this.width < 1024 ? 64 : 96), mobile ? 400 : this.width < 1024 ? 460 : 480);
    const innerW = cardW - pad * 2, cardH = Math.min(this.height - 24, this.height < 520 ? 370 : 420);
    const backdrop = this.add.rectangle(cx, cy, this.width, this.height, 0x050913, 0.62).setInteractive();
    backdrop.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => event.stopPropagation());
    this.overlay.add(backdrop);
    this.panel(this.overlay, cx, cy, cardW, cardH, GOLD);
    let curY = cy - cardH / 2 + (this.height < 520 ? 22 : 30);
    const addLine = (text: string, size: number, color: string, height: number, style = 'bold') => {
      this.overlay!.add(this.add.text(cx, curY + height / 2, text, { fontFamily: UI_FONT, fontSize: `${size}px`, color, fontStyle: style, align: 'center', wordWrap: { width: innerW } }).setOrigin(.5));
      curY += height;
    };
    addLine('STACK-QUAKE FOUNDRY', Math.min(25, innerW / 18), '#F8FAFC', 32);
    addLine('IRON · MAGMA · MOMENTUM', 10, '#94A3B8', 18);
    curY += 8;
    this.overlay.add(this.add.text(cx, curY + 11, '●  AIM   ·   MATCH   ·   SMASH  ●', { fontFamily: UI_FONT, fontSize: '12px', color: '#CBD5E1', fontStyle: 'bold' }).setOrigin(.5));
    curY += 34;
    const prog = this.readHullProgress();
    addLine(`BEST  ${this.state.best.toLocaleString('en-US')}     ·     SCRAP  ${prog.scrap}`, 12, '#FCD34D', 22);
    curY += 8;
    this.addHullSelector(this.overlay, cx, curY + 32, innerW);
    curY += 68;
    this.addAction(this.overlay, curY + 28, 'PLAY', () => this.scene.get('GameScene').events.emit('play'), innerW, 56, true);
    if (!this.touchDevice) this.overlay.add(this.add.text(cx, curY + 66, 'Press Space or Click', { fontFamily: UI_FONT, fontSize: '10px', color: '#94A3B8' }).setOrigin(.5));
  }

  private readHullProgress(): { scrap: number; unlocked: string[]; selected: string } {
    try {
      const scrap = Math.max(0, Number(globalThis.localStorage?.getItem(STORAGE_SCRAP_KEY) ?? 0) || 0);
      const raw = JSON.parse(globalThis.localStorage?.getItem(STORAGE_HULLS_KEY) ?? '["standard"]') as unknown;
      const unlocked = Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string') : ['standard'];
      if (!unlocked.includes('standard')) unlocked.unshift('standard');
      const selected = String(globalThis.localStorage?.getItem(STORAGE_SELECTED_HULL_KEY) ?? 'standard');
      return { scrap, unlocked, selected };
    } catch { return { scrap: 0, unlocked: ['standard'], selected: 'standard' }; }
  }

  private addHullSelector(parent: Phaser.GameObjects.Container, cx: number, y: number, width: number): void {
    const prog = this.readHullProgress();
    const gap = 8, bw = (width - gap * 2) / 3, bh = 58;
    const shortNames: Record<string, string> = { standard: 'Standard', wide: 'Wide-Keel', ironclad: 'Ironclad' };
    HULLS.forEach((hull, index) => {
      const x = cx + (index - 1) * (bw + gap);
      const unlocked = prog.unlocked.includes(hull.id);
      const selected = prog.selected === hull.id;
      const affordable = prog.scrap >= hull.cost;
      const bg = this.add.rectangle(x, y, bw, bh, selected ? 0x2F2412 : 0x0F172A, 1)
        .setStrokeStyle(1.5, selected ? 0xFCD34D : unlocked ? 0x475569 : affordable ? 0x38BDF8 : 0x334155, 1)
        .setInteractive({ useHandCursor: unlocked || affordable });
      bg.on('pointerdown', (pointer: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => {
        event.stopPropagation();
        this.scene.get('GameScene').events.emit('uiPointerClaim', pointer.id);
        audio.unlock();
        let next = this.readHullProgress();
        if (unlocked || next.scrap >= hull.cost) {
          audio.playUiClick();
          if (!unlocked) next = { ...next, scrap: next.scrap - hull.cost, unlocked: [...next.unlocked, hull.id] };
          try {
            globalThis.localStorage?.setItem(STORAGE_HULLS_KEY, JSON.stringify(next.unlocked));
            globalThis.localStorage?.setItem(STORAGE_SELECTED_HULL_KEY, hull.id);
            globalThis.localStorage?.setItem(STORAGE_SCRAP_KEY, String(next.scrap));
          } catch { /* storage may be unavailable */ }
          this.scene.get('GameScene').events.emit('selectHull');
          if (!unlocked) audio.playHullUnlock();
          this.refreshOverlay();
        }
      });
      const title = this.add.text(x, y - 9, shortNames[hull.id] ?? hull.name, { fontFamily: UI_FONT, fontSize: bw < 82 ? '8px' : '10px', color: selected ? '#FFE7A3' : '#E2E8F0', fontStyle: 'bold' }).setOrigin(0.5);
      const subText = selected ? 'ACTIVE' : unlocked ? 'OWNED' : `${hull.cost} SCRAP`;
      const sub = this.add.text(x, y + 11, subText, { fontFamily: UI_FONT, fontSize: bw < 82 ? '7px' : '9px', color: selected ? '#FCD34D' : unlocked ? '#94A3B8' : affordable ? '#7DD3FC' : '#64748B', fontStyle: 'bold' }).setOrigin(0.5);
      parent.add([bg, title, sub]);
    });
  }

  private showPause(): void {
    this.clearOverlay();
    this.overlayMode = 'pause';
    this.smashZone.disableInteractive();
    this.overlay = this.add.container(0, 0).setDepth(80);
    const pauseScrim = this.add.rectangle(this.width / 2, this.height / 2, this.width, this.height, 0x050913, 0.7).setInteractive();
    pauseScrim.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => event.stopPropagation());
    this.overlay.add(pauseScrim);
    const cx = this.width / 2, cy = this.height / 2;
    const mobile = this.width < 720, pad = mobile ? 20 : 28;
    const panelW = Math.min(this.width - (mobile ? 24 : this.width < 1024 ? 64 : 96), mobile ? 400 : this.width < 1024 ? 460 : 480);
    const innerW = panelW - pad * 2, panelH = Math.min(this.height - 24, 300);
    this.panel(this.overlay, cx, cy, panelW, panelH, GOLD);
    let curY = cy - panelH / 2 + (this.height < 520 ? 22 : 30);
    this.overlay.add(this.add.text(cx, curY + 16, 'PAUSED', { fontFamily: UI_FONT, fontSize: '24px', color: '#F8FAFC', fontStyle: 'bold' }).setOrigin(.5));
    curY += 48;
    this.addAction(this.overlay, curY + 27, 'RESUME', () => this.scene.get('GameScene').events.emit('resume'), innerW, 54, true);
    curY += 70;
    this.addAction(this.overlay, curY + 23, 'RESTART', () => this.scene.get('GameScene').events.emit('retry'), innerW, 46);
    curY += 62;
    const toggleGap = 8, toggleW = (innerW - toggleGap) / 2, toggleY = curY + 13;
    [[`MUSIC ${this.state.musicMuted ? 'OFF' : 'ON'}`, 'music'], [`SFX ${this.state.muted ? 'OFF' : 'ON'}`, 'mute']].forEach(([label, eventName], index) => {
      const x = cx + (index === 0 ? -1 : 1) * (toggleW + toggleGap) / 2;
      const button = this.add.rectangle(x, toggleY, toggleW, 30, STEEL_CARD, 1).setStrokeStyle(1, BEVEL).setInteractive({ useHandCursor: true });
      const text = this.add.text(x, toggleY, label, { fontFamily: UI_FONT, fontSize: '10px', color: '#CBD5E1', fontStyle: 'bold' }).setOrigin(.5);
      button.on('pointerdown', (p: Phaser.Input.Pointer, _x: number, _y: number, e: Phaser.Types.Input.EventData) => { e.stopPropagation(); this.scene.get('GameScene').events.emit('uiPointerClaim', p.id); this.scene.get('GameScene').events.emit(eventName); audio.playUiClick(); this.refreshOverlay(); });
      this.overlay!.add([button, text]);
    });
  }

  private showRescuePrompt(): void {
    this.clearOverlay();
    this.overlayMode = 'rescue';
    this.smashZone.disableInteractive();
    this.overlay = this.add.container(0, 0).setDepth(80);
    const cx = this.width / 2, cy = this.height / 2, cardW = this.compactHud ? Math.min(this.width - 28, 460) : Math.min(500, this.width - 28), cardH = 236;
    const rescueScrim = this.add.rectangle(cx, cy, this.width, this.height, 0x050913, 0.66).setInteractive();
    rescueScrim.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => event.stopPropagation());
    this.overlay.add(rescueScrim);
    this.panel(this.overlay, cx, cy, cardW, cardH, 0xFB7185);
    this.overlay.add(this.add.text(cx, cy - 69, 'HULL CRITICAL', { fontFamily: UI_FONT, fontSize: this.width < 500 ? '20px' : '25px', color: '#FFF1F2', fontStyle: 'bold' }).setOrigin(0.5));
    this.overlay.add(this.add.text(cx, cy - 37, 'EMERGENCY PUMP?  [WATCH AD]', { fontFamily: UI_FONT, fontSize: '13px', color: '#FDBA74', fontStyle: 'bold' }).setOrigin(0.5));
    const remaining = Math.max(0, this.rescueExpiresAt - Date.now());
    const track = this.add.rectangle(cx, cy - 10, Math.min(300, cardW - 72), 5, 0x334155, 1);
    this.overlay.add(track);
    this.rescueProgress = this.add.rectangle(cx - track.width / 2, cy - 10, track.width * remaining / 3000, 5, 0xFBBF24, 1).setOrigin(0, 0.5);
    this.overlay.add(this.rescueProgress);
    if (remaining > 0) this.tweens.add({ targets: this.rescueProgress, width: 0, duration: remaining, ease: 'Linear' });
    this.addAction(this.overlay, cy + 35, 'WATCH AD  ·  PUMP HULL', () => this.scene.get('GameScene').events.emit('revive'), Math.min(310, cardW - 60), 44, true);
    this.addAction(this.overlay, cy + 83, 'SKIP  [ESC]', () => this.scene.get('GameScene').events.emit('skipRescue'), Math.min(310, cardW - 60), 38);
  }

  private showGameOver(score: number, best: number, revived: boolean, doubled: boolean, distance: number, reason: FailureReason, newRecord: boolean): void {
    this.gameOverState = { score, best, revived, doubled, distance, reason, newRecord };
    this.clearOverlay();
    this.overlayMode = 'gameover';
    this.smashZone.disableInteractive();
    this.overlay = this.add.container(0, 0).setDepth(80);
    const cx = this.width / 2, cy = this.height / 2;
    const mobile = this.width < 720, pad = mobile ? 20 : 28;
    const cardW = Math.min(this.width - (mobile ? 24 : this.width < 1024 ? 64 : 96), mobile ? 400 : this.width < 1024 ? 460 : 480);
    const innerW = cardW - pad * 2, cardH = Math.min(this.height - 24, this.height < 520 ? 360 : 440);
    const gameOverScrim = this.add.rectangle(cx, cy, this.width, this.height, 0x050913, 0.78).setInteractive();
    gameOverScrim.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, event: Phaser.Types.Input.EventData) => event.stopPropagation());
    this.overlay.add(gameOverScrim);
    this.panel(this.overlay, cx, cy, cardW, cardH, reason === 'capsized' ? 0xFB7185 : GOLD);
    let curY = cy - cardH / 2 + (this.height < 520 ? 18 : 24);
    this.overlay.add(this.add.text(cx, curY + 15, 'RUN OVER', { fontFamily: UI_FONT, fontSize: '22px', color: reason === 'capsized' ? '#FDA4AF' : '#F8FAFC', fontStyle: 'bold' }).setOrigin(.5));
    curY += 38;
    this.overlay.add(this.add.text(cx, curY + 27, Math.floor(score).toLocaleString('en-US'), { fontFamily: NUM_FONT, fontSize: '34px', color: '#F8FAFC', fontStyle: 'bold' }).setOrigin(.5));
    curY += 57;
    const scrap = this.readHullProgress().scrap;
    this.overlay.add(this.add.text(cx, curY + 10, `BEST ${Math.floor(best).toLocaleString('en-US')}   ·   +SCRAP ${scrap}`, { fontFamily: NUM_FONT, fontSize: this.width < 360 ? '9px' : '11px', color: '#FCD34D', fontStyle: 'bold' }).setOrigin(.5));
    curY += 25;
    this.addHullSelector(this.overlay, cx, curY + 30, innerW);
    curY += 65;
    if (!doubled) { this.addAction(this.overlay, curY + 19, '2X SCRAP', () => this.scene.get('GameScene').events.emit('doubleScore'), innerW, 38); curY += 46; }
    this.addAction(this.overlay, curY + 27, 'PLAY AGAIN', () => this.scene.get('GameScene').events.emit('retry'), innerW, 54, true);
  }

  private showPerkStrip(choices: PerkChoice[]): void {
    this.destroyPerkStrip();
    this.perkStripChoices = choices.slice(0, 2);
    this.perkStripDuration = PERK_STRIP_SECONDS;
    this.perkStripRemaining = PERK_STRIP_SECONDS;
    this.perkStripLastScale = this.perkStripRemaining / this.perkStripDuration;
    this.buildPerkStrip(this.perkStripChoices, this.perkStripRemaining, true);
  }

  private buildPerkStrip(choices: PerkChoice[], remaining: number, animateIn: boolean): void {
    this.destroyPerkStrip();
    if (!choices.length) return;
    const compact = this.compactHud || this.width < 520;
    const touchLayout = compact || this.touchDevice;
    const startX = compact ? 8 : 14;
    const targetY = this.compactHud ? 112 + this.safeTop + 6 : HUD_HEIGHT + 8;
    const container = this.add.container(startX, targetY).setDepth(40);
    const gap = 7;
    const pillH = touchLayout ? 48 : 36;
    const pillW = choices.map((choice) => {
      const short = choice.short ?? choice.name;
      const stack = `${Math.min(PERK_MAX_STACK, choice.stacks + 1)}/${PERK_MAX_STACK}`;
      const approxLabel = short.length * (compact ? 6.8 : 7.6);
      const approxStack = stack.length * 5.9;
      return Math.max(compact ? 116 : 132, 34 + approxLabel + 10 + approxStack + 10);
    });
    const totalW = pillW.reduce((sum, width) => sum + width, 0) + gap * (choices.length - 1);
    const scale = Math.min(1, (this.width - startX * 2) / totalW);
    container.setScale(scale);
    if (this.compactHud) container.x = (this.width - totalW * scale) / 2;
    this.activePerkRects = [];
    const game = this.scene.get('GameScene');
    let cursorX = 0;
    choices.forEach((choice, index) => {
      const width = pillW[index];
      this.activePerkRects.push(new Phaser.Geom.Rectangle(container.x + cursorX * scale, targetY, width * scale, pillH * scale));
      const bg = this.add.graphics();
      bg.fillStyle(0x0D141F, 0.96).fillRoundedRect(cursorX, 0, width, pillH, 7);
      bg.lineStyle(1, 0xA87828, 0.85).strokeRoundedRect(cursorX + 0.5, 0.5, width - 1, pillH - 1, 7);
      bg.fillStyle(0x04070C, 0.55).fillRoundedRect(cursorX + 2, pillH - 5, width - 4, 3, 1.5);
      if (!touchLayout) { bg.fillStyle(0x1B2635, 1).fillRoundedRect(cursorX + 7, 8, 20, 20, 5); bg.lineStyle(1, 0xD9A441, 0.55).strokeRoundedRect(cursorX + 7, 8, 20, 20, 5); }
      const keyText = this.add.text(cursorX + 17, 18, String(index + 1), {
        fontFamily: NUM_FONT, fontSize: '11px', color: '#FFE08A', fontStyle: 'bold',
      }).setOrigin(0.5);
      keyText.setVisible(!touchLayout);
      const short = choice.short ?? choice.name;
      const labelText = this.add.text(cursorX + (touchLayout ? 12 : 34), pillH / 2, short, {
        fontFamily: UI_FONT, fontSize: compact ? '11px' : '12px', color: '#F1F5F9', fontStyle: 'bold',
      }).setOrigin(0, 0.5);
      const stackText = this.add.text(cursorX + width - 8, 18, `${Math.min(PERK_MAX_STACK, choice.stacks + 1)}/${PERK_MAX_STACK}`, {
        fontFamily: NUM_FONT, fontSize: '10px', color: '#FCD34D', fontStyle: 'bold',
      }).setOrigin(1, 0.5);
      const hit = this.add.rectangle(cursorX + width / 2, pillH / 2, width, pillH, 0x000000, 0.001)
        .setInteractive({ useHandCursor: true });
      hit.on('pointerdown', (pointer: Phaser.Input.Pointer, _lx: number, _ly: number, event: Phaser.Types.Input.EventData) => {
        event?.stopPropagation();
        if (pointer.button !== 0) return;
        game.events.emit('uiPointerClaim', pointer.id);
        audio.unlock();
        audio.playUiClick();
        game.events.emit('pickPerk', index);
      });
      container.add([bg, keyText, labelText, stackText, hit]);
      cursorX += width + gap;
    });
    const track = this.add.rectangle(0, pillH + 7, totalW, 3, 0x1E293B, 0.9).setOrigin(0, 0.5);
    const timerFill = this.add.rectangle(0, pillH + 7, totalW, 3, 0xFBBF24, 0.95).setOrigin(0, 0.5);
    timerFill.setScale(Phaser.Math.Clamp(remaining / Math.max(0.1, this.perkStripDuration), 0, 1), 1);
    container.add([track, timerFill]);
    this.perkStrip = container;
    this.perkStripTimerFill = timerFill;
    if (animateIn) {
      this.tweens.add({ targets: container, alpha: 1, duration: 180, ease: 'Cubic.Out' });
    }
  }

  private destroyPerkStrip(): void {
    if (this.perkStrip) this.tweens.killTweensOf(this.perkStrip);
    this.perkStrip?.destroy(true);
    this.perkStrip = undefined;
    this.activePerkRects = [];
    this.perkStripTimerFill = undefined;
  }

  private dismissPerkStrip(): void {
    const strip = this.perkStrip;
    this.perkStrip = undefined;
    this.perkStripTimerFill = undefined;
    this.perkStripChoices = [];
    this.perkStripRemaining = 0;
    this.perkStripLastScale = -1;
    if (!strip) return;
    strip.each((child: Phaser.GameObjects.GameObject) => {
      const interactive = child as Phaser.GameObjects.GameObject & { disableInteractive?: () => Phaser.GameObjects.GameObject };
      interactive.disableInteractive?.();
    });
    this.tweens.killTweensOf(strip);
    this.tweens.add({
      targets: strip, y: strip.y - 10, alpha: 0, duration: 170, ease: 'Cubic.In',
      onComplete: () => strip.destroy(true),
    });
  }

  private refreshOverlay(): void {
    const mode = this.overlayMode;
    if (!mode) return;
    if (mode === 'start') this.showStartScreen();
    else if (mode === 'pause') this.showPause();
    else if (mode === 'rescue') this.showRescuePrompt();
    else if (mode === 'gameover' && this.gameOverState) {
      const g = this.gameOverState;
      this.showGameOver(g.score, g.best, g.revived, g.doubled, g.distance, g.reason, g.newRecord);
    }
  }

  private showNotice(label: string, accentColor = 0x38BDF8): void {
    const y = Math.max(114, this.height * 0.19);
    const container = this.add.container(this.width / 2, y).setDepth(50);
    const text = this.add.text(4, 0, label, {
      fontFamily: NUM_FONT,
      fontSize: '15px',
      color: '#F8FAFC',
      fontStyle: 'bold',
    }).setOrigin(0.5);
    const pillW = Math.max(170, text.width + 32);
    const pillH = 34;
    const bg = this.add.graphics();
    bg.fillStyle(0x0B1220, 0.82).fillRoundedRect(-pillW / 2, -pillH / 2, pillW, pillH, 6);
    bg.lineStyle(1, 0x334155, 0.7).strokeRoundedRect(-pillW / 2, -pillH / 2, pillW, pillH, 6);
    bg.fillStyle(accentColor, 1).fillRoundedRect(-pillW / 2, -pillH / 2, 3, pillH, { tl: 6, bl: 6, tr: 0, br: 0 });
    container.add([bg, text]);
    this.tweens.add({
      targets: container,
      alpha: 0,
      y: y - 22,
      delay: 750,
      duration: 420,
      ease: 'Cubic.Out',
      onComplete: () => container.destroy(),
    });
  }

  private clearOverlay(): void {
    if (this.rescueProgress) this.tweens.killTweensOf(this.rescueProgress);
    this.rescueProgress = undefined;
    this.overlay?.destroy(true);
    this.overlay = undefined;
    this.overlayMode = undefined;
    const y = this.smashZoneTopY + SMASH_ZONE_HEIGHT / 2;
    this.smashZone?.setPosition(this.width / 2, y).setSize(this.width, SMASH_ZONE_HEIGHT)
      .setInteractive(new Phaser.Geom.Rectangle(-this.width / 2, -SMASH_ZONE_HEIGHT / 2, this.width, SMASH_ZONE_HEIGHT), Phaser.Geom.Rectangle.Contains);
  }
}
