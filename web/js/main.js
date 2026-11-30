// ===== 启动与流程编排 =====
import { PlayScene } from './game.js';
import { DuelScene, duelNet } from './duel.js';
import { UI } from './ui.js';
import { input } from './input.js';
import { audio } from './audio.js';
import { preloadAll } from './assets.js';
import { getSave, patchSave } from './save.js';
import { LEVELS, fmtTime, computeDesignWidth, DESIGN_H } from './config.js';

const bus = new EventTarget();
bus.emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));
const ui = new UI();

window.__MB_GEN = null;
window.MB = {
  bus,
  ui,
  game: null,
  shakeEnabled: true,
  scene: null,
  startPlay(cfg) {
    if (!window.__BOOT_DONE) { setTimeout(() => MB.startPlay(cfg), 150); return; }
    this.stopAll();
    const old = this.game.scene.getScene('play');
    if (old && old.scene && old.scene.isActive()) old.scene.stop();
    const boot = (tryN) => {
      if (this.game.scene.isActive('play')) return;
      this.game.scene.start('play', cfg);
      const s = this.game.scene.getScene('play');
      if (s) audio.init(s);
      if (tryN < 2) setTimeout(() => { if (!this.game.scene.isActive('play')) boot(tryN + 1); }, 180);
    };
    setTimeout(() => boot(0), 120);
    this.scene = 'play';
  },
  startDuel(cfg) {
    if (!window.__BOOT_DONE) { setTimeout(() => MB.startDuel(cfg), 150); return; }
    this.stopAll();
    setTimeout(() => { this.game.scene.start('duel', cfg); }, 90);
    this.scene = 'duel';
  },
  stopAll() {
    for (const k of ['play', 'duel']) {
      const s = this.game.scene.getScene(k);
      if (s && (s.scene.isActive() || s.scene.isPaused())) s.scene.stop();
    }
  },
  pause() { const s = this.game.scene.getScene('play'); if (s && s.scene.isActive()) s.togglePause(true); },
  resume() { const s = this.game.scene.getScene('play'); if (s && s.scene.isActive()) s.togglePause(false); },
  restartRoom() { const s = this.game.scene.getScene('play'); if (s) s.retryRoom(); },
  retryRoom() { const s = this.game.scene.getScene('play'); if (s) s.retryRoom(); },
  shopBuy(key) { const s = this.game.scene.getScene('play'); return s ? s.applyUpgrade(key) : false; },
  shopClose() { const s = this.game.scene.getScene('play'); if (s) s.closeShop(); },
  toTitle() {
    this.stopAll();
    audio.stopBgm(0.2);
    ui.setHud(false);
    ui.showScreen('screen-title');
    audio.playBgm('bgm_normal');
    const save = getSave();
    document.getElementById('btn-continue').classList.toggle('hidden', !(save.levelUnlocked > 1));
  },
  nextLevel() {
    const last = this._lastResult;
    if (!last) return this.toTitle();
    if (last.levelIndex + 1 >= LEVELS.length) return this.toTitle();
    ui.startPlay({
      levelIndex: last.levelIndex + 1, charId: ui.charId, startRoom: 0,
      coins: last.coins || 0, upgrades: last.upgrades || { atk: 0, hp: 0, cd: 0 },
    });
  },
  replayLevel() {
    const last = this._lastResult;
    if (!last) return this.toTitle();
    ui.startPlay({
      levelIndex: last.levelIndex, charId: ui.charId, startRoom: 0,
      coins: last.coins || 0, upgrades: last.upgrades || { atk: 0, hp: 0, cd: 0 },
    });
  },
  setShake(v) { this.shakeEnabled = v !== false; },
  // 视口宽度变化：通知当前场景按新逻辑宽度重新铺排
  onResize(W) {
    for (const k of ['play', 'duel']) {
      const s = this.game && this.game.scene.getScene(k);
      if (s && s.scene.isActive() && typeof s.relayout === 'function') s.relayout(W);
    }
  },
  // ---- 联机入口（duel.js 实现）----
  createRoom(cfg) { duelNet.create(cfg); },
  joinRoom(cfg) { duelNet.join(cfg); },
  leaveRoom() { duelNet.leave(); },
  startLocalDuel(cfg) {
    ui.hideScreens();
    ui.setHud(true);
    document.getElementById('hud').classList.add('duel');
    ui.mode = 'duel';
    this.startDuel({ local: true, p1: cfg.p1, p2: cfg.p2 });
    this.scene = 'duel';
  },
};

class BootScene extends Phaser.Scene {
  constructor() { super('boot'); this.onLoadProgress = (p) => ui.setLoading(p); }
  preload() {
    preloadAll(this, window.__MB_GEN);
    this.load.on('progress', (v) => ui.setLoading(v));
  }
  create() {
    window.__BOOT_DONE = true;
    ui.setLoading(1, '即将准备好出发…');
    setTimeout(() => ui.showScreen('screen-title'), 320);
    audio.playBgm('bgm_normal');
  }
}

async function fetchGen() {
  try {
    const r = await fetch('assets/gen/manifest.json', { cache: 'no-store' });
    if (r.ok) return await r.json();
  } catch (e) {}
  return null;
}

async function boot() {
  ui.init(bus);
  // 解锁音频（首次交互）
  const unlock = () => { audio._ensureCtx(); window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);

  ui.setLoading(0.02, '正在准备冒险…');
  window.__MB_GEN = await fetchGen();

  // 关卡结算 → 保存进度
  bus.addEventListener('mb:level-clear', (e) => {
    const d = e.detail;
    MB._lastResult = d;
    const save = getSave();
    const unlocked = Math.max(save.levelUnlocked, Math.min(LEVELS.length, d.levelIndex + 2));
    const cleared = Array.from(new Set([...(save.cleared || []), d.levelIndex]));
    const best = Object.assign({}, save.bestTimes);
    if (!best[d.levelIndex] || d.time < best[d.levelIndex]) best[d.levelIndex] = d.time;
    patchSave({ levelUnlocked: unlocked, cleared, bestTimes: best, coins: d.coins });
  });
  bus.addEventListener('mb:scene-end', () => { /* 场景关闭 */ });

  const DESIGN_W_VIEW = computeDesignWidth();
  window.__MB_W = DESIGN_W_VIEW;
  const config = {
    type: Phaser.AUTO,
    width: DESIGN_W_VIEW,
    height: DESIGN_H,
    parent: 'canvas-host',
    backgroundColor: '#100c1b',
    transparent: false,
    scale: { mode: Phaser.Scale.NONE, autoCenter: Phaser.Scale.NO_CENTER, width: DESIGN_W_VIEW, height: DESIGN_H },
    render: { antialias: true, roundPixels: false, powerPreference: 'high-performance' },
    audio: { disableWebAudio: false },
    input: { activePointers: 3 },
    scene: [BootScene, PlayScene, DuelScene],
  };
  MB.game = new Phaser.Game(config);
  audio.init(MB.game.scene.getScene('boot') || null);
  // Phaser 音频管理器准备好后重新绑定
  setTimeout(() => {
    const s = MB.game.scene.getScene('boot') || MB.game.scene.getScene('play');
    if (s) audio.init(s);
  }, 400);
}

// 动态设置 audio.init 依赖的场景
const _origStart = MB.startPlay.bind(MB);
MB.startPlay = (cfg) => {
  ui.mode = 'sp';
  if (cfg && cfg.charId) ui.charId = cfg.charId;
  ui.refreshTouchIcons(ui.charId);
  const hud = document.getElementById('hud');
  if (hud) hud.classList.remove('duel');
  _origStart(cfg);
  const s = MB.game.scene.getScene('play');
  if (s) audio.init(s);
};

boot().catch((e) => {
  console.error('boot failed', e);
  (window.__errs = window.__errs || []).push('boot: ' + (e && (e.stack || e.message) || e));
  const note = document.getElementById('loading-note');
  if (note) note.textContent = '加载遇到问题，请刷新重试';
});






