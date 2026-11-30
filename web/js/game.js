// ===== 单机冒险场景 =====
import {
  DESIGN_W, DESIGN_H, LEVELS, BOSSES, ENEMIES, SHOP_UPGRADES, PHYS,
  DEPTH_MIN, DEPTH_MAX, HIT_DY, groundY, scaleAt, clamp, rand, fmtTime,
} from './config.js';
import { CHARS } from './chars.js';
import { input } from './input.js';
import { audio } from './audio.js';
import { FX } from './effects.js';
import { Player, Enemy, Boss, Projectile, Pickup } from './entities.js';
import { buildBackground, createGates, createAtmosphere } from './world.js';

const bus = () => window.MB.bus;

const PALETTES = [
  { motes: [0xffe08a, 0xfff3b0], top: 0x2a1a4a, bottom: 0x1a1226 },
  { motes: [0x8fe6ff, 0x9be36b], top: 0x16263a, bottom: 0x101a24 },
  { motes: [0xff9ad5, 0xd0aaff], top: 0x2a1533, bottom: 0x1a1022 },
  { motes: [0xffe08a, 0xc9a2ff, 0x8fe6ff], top: 0x1d1638, bottom: 0x120c1e },
];

export class PlayScene extends Phaser.Scene {
  constructor() {
    super('play');
    this.levelIndex = 0;
    this.roomIndex = 0;
    this.coins = 0;
    this.kills = 0;
    this.maxCombo = 0;
    this.runTime = 0;
    this.paused = false;
    this.shopOpen = false;
    this.state = 'idle';
  }

  init(data) {
    this.dataIn = data || {};
    this.levelIndex = this.dataIn.levelIndex ?? 0;
    this.charId = this.dataIn.charId || 'naowa';
    this.upgrades = Object.assign({ atk: 0, hp: 0, cd: 0 }, this.dataIn.upgrades || {});
    this.coins = this.dataIn.coins ?? 0;
    this.kills = 0;
    this.maxCombo = 0;
    this.runTime = 0;
    this.paused = false;
    this.shopOpen = false;
    this.startRoom = this.dataIn.startRoom ?? 0;
    this.endShop = false;
    this.levelDone = false;
    this.dmgScale = 0.8 + this.levelIndex * 0.08;
    this.hpScale = 1 + this.levelIndex * 0.15;
  }

  create() {
    this.W = this.scale.width || DESIGN_W;
    this._lastW = this.W;
    this.fx = new FX(this);
    this.fx.init();
    this.makeAnims();
    this.enemies = [];
    this.projectiles = [];
    this.pickups = [];
    this.decoys = [];
    this.boss = null;
    this.bgImg = null;
    this.gates = null;
    this.level = LEVELS[this.levelIndex] || LEVELS[0];
    this.totalRooms = this.level.rooms.length;
    this.player = new Player(this, this.charId, {
      x: this.W / 2, y: 170, upgrades: this.upgrades, index: 0,
    });
    this.player.combo = 0;
    this.hudTick = 0;
    this.cameras.main.fadeIn(280, 0, 0, 0);
    bus().emit('mb:chapter', { sub: this.level.sub, name: this.level.name });
    audio.playBgm('bgm_normal');
    this.loadRoom(this.startRoom);
    this.events.on('shutdown', () => {
      if (this.atmo) { this.atmo(); this.atmo = null; }
      audio.stopBgm(0.2);
      bus().emit('mb:scene-end');
    });
  }

  makeAnims() {
    const A = this.anims;
    const anims = [
      ['hero-idle', 'hero_idle', [0, 1, 2, 3, 4, 5], 8, true],
      ['hero-run', 'hero_run', [0, 1, 2, 3, 4, 5, 6, 7], 14, true],
      ['hero-laugh', 'hero_laugh', [0, 1, 2, 3, 4, 5, 6, 7], 12, true],
      ['hero-guard', 'hero_guard', [0, 1, 2], 10, true],
    ];
    for (const [key, tex, frames, frameRate, repeat] of anims) {
      if (A.exists(key)) continue;
      A.create({
        key,
        frames: frames.map((f) => ({ key: tex, frame: f })),
        frameRate, repeat: repeat ? -1 : 0,
      });
    }
  }

  resolveBg(key) {
    if (key && this.textures.exists(key)) return key;
    if (this.textures.exists('bg_hall')) return 'bg_hall';
    if (this.textures.exists('bg_village')) return 'bg_village';
    return null;
  }

  // ---------------- 房间流程 ----------------
  loadRoom(idx, keepPlayer = true) {
    this.roomIndex = idx;
    this.room = this.level.rooms[idx];
    this.wavesSpawned = 0;
    this.waveTimer = 0;
    this.state = 'battle';
    this.boss = null;
    this.clearEntities();

    if (this.bgImg) { this.destroyBg(); }
    this.palette = PALETTES[this.levelIndex] || PALETTES[0];
    this.buildRoomVisuals();

    if (this.gates) { this.gates.destroy(); this.gates = null; }
    if (!this.room.boss) this.gates = createGates(this, this.W);

    // 恢复玩家位置
    this.player.x = this.W / 2;
    this.player.y = 168;
    this.player.z = 0;
    this.player.vz = 0;
    this.player.grounded = true;
    this.player.state = 'idle';
    this.player.invuln = 1.2;

    bus().emit('mb:room', { idx, total: this.totalRooms, name: this.level.name });
    if (this.room.hint) bus().emit('mb:hint', { text: this.room.hint, dur: 4.2 });

    if (this.room.boss) {
      this.state = 'boss-intro';
      this.time.delayedCall(900, () => this.spawnBoss());
    } else {
      this.time.delayedCall(420, () => this.spawnWave());
    }
  }

  buildRoomVisuals() {
    const bgKey = this.resolveBg(this.room.bg || this.level.bg);
    this.bgImg = buildBackground(this, bgKey, this.W);
    if (this.atmo) { this.atmo(); this.atmo = null; }
    this.atmo = createAtmosphere(this, this.palette || {}, this.W);
  }

  destroyBg() {
    if (!this.bgImg) return;
    if (this.bgImg.__extra) this.bgImg.__extra.forEach((o) => o.destroy());
    this.bgImg.destroy();
    this.bgImg = null;
  }

  /** 视口变宽/变窄后重新铺排 */
  relayout(W) {
    const w = W || this.scale.width;
    if (!w || w === this.W) return;
    this.W = w;
    this.destroyBg();
    this.buildRoomVisuals();
    if (this.gates) { this.gates.destroy(); this.gates = null; if (!this.room.boss) this.gates = createGates(this, this.W); }
    this.player.x = clamp(this.player.x * (w / (this._lastW || w)), 70, w - 70);
    this._lastW = w;
  }

  spawnWave() {
    const waves = this.room.waves || [];
    if (this.wavesSpawned >= waves.length) { this.checkClear(); return; }
    const list = waves[this.wavesSpawned];
    for (const type of list) {
      const fromLeft = Math.random() < 0.35;
      this.spawnEnemy(type, {
        x: fromLeft ? rand(90, 260) : rand(this.W - 380, this.W - 150),
        y: rand(DEPTH_MIN + 16, DEPTH_MAX - 16),
      });
    }
    this.wavesSpawned++;
    this.waveTimer = 0.9;
  }

  getTargets(owner) {
    return this.boss && !this.boss.dead ? [...this.enemies, this.boss] : this.enemies;
  }

  getProjectileTargets() {
    return this.boss && !this.boss.dead ? [...this.enemies, this.boss] : this.enemies;
  }

  spawnEnemy(type, opts = {}) {
    const base = ENEMIES[type];
    if (!base) return null;
    const cfg = Object.assign({}, base, {
      dmg: Math.max(1, Math.round(base.dmg * this.dmgScale)),
      hp: Math.max(1, Math.round(base.hp * this.hpScale)),
    });
    const e = new Enemy(this, type, Object.assign({ cfg, hp: cfg.hp }, opts));
    this.enemies.push(e);
    this.fx.ring(e.x, groundY(e.y), 8, 54, 0xff8a6a, 0.3, 3);
    return e;
  }

  spawnBoss() {
    const base = BOSSES[this.level.boss];
    if (!base) return;
    const cfg = Object.assign({}, base, { hp: Math.round(base.hp * (1 + this.levelIndex * 0.08)) });
    this.boss = new Boss(this, this.level.boss, cfg, { x: this.W - 520, y: 145 });
    this.state = 'boss';
    bus().emit('mb:boss', { name: cfg.name, hp: cfg.hp, maxHp: cfg.hp });
  }

  onBossStart(boss) {
    bus().emit('mb:hint', { text: `${boss.cfg.name}：${boss.cfg.intro}`, dur: 3.2 });
  }

  onBossDead(boss) {
    this.state = 'level-clear';
    this.player.laugh && this.player.laugh();
    this.boss = null;
    this.fx.banner('击败 ' + boss.cfg.name + '！', { y: 240, size: 52, dur: 2.2, color: '#ffe9a8' });
    for (let i = 0; i < 14; i++) {
      this.time.delayedCall(i * 90, () => {
        this.fx.spark(rand(300, this.W - 300), rand(300, 560), 0xffd84d, 6, 260);
      });
    }
    this.time.delayedCall(2200, () => this.finishLevel());
  }

  finishLevel() {
    if (this.levelDone) return;
    this.levelDone = true;
    const bonus = this.level.reward || 60;
    this.coins += bonus;
    this.state = 'level-clear';
    try { audio.stopBgm(0.3); } catch (e) {}
    bus().emit('mb:coins', this.coins);
    // 通关后先开补给站，买完再结算
    this.endShop = true;
    this.shopOpen = true;
    bus().emit('mb:shop', {
      coins: this.coins,
      upgrades: { ...this.upgrades },
      options: SHOP_UPGRADES,
      levelEnd: true,
      bonus,
      levelName: this.level.name,
    });
  }

  emitLevelClear() {
    const bonus = this.level.reward || 60;
    bus().emit('mb:level-clear', {
      levelIndex: this.levelIndex,
      name: this.level.name,
      time: this.runTime,
      timeText: fmtTime(this.runTime),
      kills: this.kills,
      maxCombo: this.maxCombo,
      coins: this.coins,
      bonus,
      upgrades: { ...this.upgrades },
      charId: this.charId,
    });
    this.scene.pause();
  }

  // ---------------- 战斗判定 ----------------
  hitEnemiesBox(x, y, range, dmg, opt = {}) {
    let hit = 0;
    const targets = [...this.enemies, this.boss].filter(Boolean);
    for (const e of targets) {
      if (e.dead) continue;
      if (Math.abs(e.y - y) > HIT_DY + 4) continue;
      if (Math.abs(e.x - x) > range + (e.hitW || 30) * 0.4) continue;
      e.hurt(dmg, this.player, opt);
      this.registerHit();
      hit++;
    }
    return hit;
  }

  hitEnemiesCircle(x, y, r, dmg, opt = {}) {
    let hit = 0;
    const targets = [...this.enemies, this.boss].filter(Boolean);
    for (const e of targets) {
      if (e.dead) continue;
      const dx = e.x - x, dy = (e.y - y) * 0.55;
      if (Math.hypot(dx, dy) > r) continue;
      e.hurt(dmg, this.player, opt);
      this.registerHit();
      hit++;
    }
    return hit;
  }

  hitEnemiesBeam(x, y, face, len, dmg, width) {
    let hit = 0;
    const targets = [...this.enemies, this.boss].filter(Boolean);
    for (const e of targets) {
      if (e.dead) continue;
      if (Math.abs(e.y - y) > HIT_DY + 6) continue;
      const dx = (e.x - x) * face;
      if (dx < -30 || dx > len) continue;
      e.hurt(dmg, this.player, { knock: 160 });
      this.registerHit();
      hit++;
    }
    return hit;
  }

  explodeAoe(x, y, r, dmg, dmgEnemy, src) {
    // 对玩家
    const p = this.player;
    if (p && !p.dead) {
      const dx = p.x - x, dy = (p.y - y) * 0.6;
      if (Math.hypot(dx, dy) < r) p.hurt(dmg, src || { x, y }, { dir: Math.sign(dx) || 1 });
    }
    // 对敌人（友伤可选）
    if (dmgEnemy) {
      for (const e of this.enemies) {
        if (e.dead) continue;
        const dx = e.x - x, dy = (e.y - y) * 0.6;
        if (Math.hypot(dx, dy) < r) e.hurt(dmgEnemy * 0.4, src || e, {});
      }
    }
    this.fx.ring(x, groundY(y), r * 0.25, r, 0xffa24a, 0.4, 5);
    this.fx.dust(x, groundY(y), 10);
    this.fx.spark(x, groundY(y) - 20, 0xffb45a, 10, 260);
  }

  spawnProjectile(cfg) {
    const p = new Projectile(this, cfg);
    this.projectiles.push(p);
    return p;
  }

  spawnDecoy(player, dur, slow) {
    let img;
    if (player.charId === 'naowa') {
      img = this.add.image(player.x + player.face * 40, player.sy, 'hero_idle', 0);
    } else {
      const key = `char_${player.charId}_idle`;
      if (this.textures.exists(key)) img = this.add.image(player.x + player.face * 40, player.sy, key);
    }
    if (!img) img = this.add.rectangle(player.x + player.face * 40, player.sy - 80, 60, 160, 0x6fb8ff, 0.4);
    img.setOrigin(0.5, 1).setAlpha(0.55).setTint(0x9fd8ff);
    img.setScale((player.h * player.scale * 0.92) / (img.height || 300));
    if (typeof img.setFlipX === 'function') img.setFlipX(player.face < 0);
    img.setDepth(150 + player.y + 2);
    this.decoys.push({ img, t: dur, slow, x: player.x, y: player.y });
    this.fx.ring(player.x + player.face * 40, player.sy - player.h * 0.4, 12, 80, 0x9fd8ff, 0.3, 3);
    for (const e of this.enemies) {
      if (!e.dead && Math.hypot(e.x - player.x, (e.y - player.y) * 0.6) < 260) e.slowT = slow * dur;
    }
  }

  addCoin(n) {
    this.coins += n;
    bus().emit('mb:coins', this.coins);
  }

  onEnemyKilled(e) {
    this.kills++;
    this.player.combo++;
    this.player.comboT = 2.2;
    if (this.player.combo > this.maxCombo) this.maxCombo = this.player.combo;
    bus().emit('mb:combo', { combo: this.player.combo });
    const val = 2 + (this.player.combo >= 10 ? 1 : 0);
    const pk = new Pickup(this, e.x, e.y, Math.random() < 0.13 ? 'can' : 'coin', val);
    this.pickups.push(pk);
    this.fx.shake(120, 0.005);
    this.fx.hitstop(0.03);
    audio.sfx('sfx_laugh', { volume: 0.35 });
  }

  registerHit() {
    this.player.combo++;
    this.player.comboT = 2.2;
    if (this.player.combo > this.maxCombo) this.maxCombo = this.player.combo;
    this.fx.hitstop(0.03);
    this.fx.shake(110, 0.005);
    audio.synth('hit');
    bus().emit('mb:combo', { combo: this.player.combo });
  }

  onPlayerDead(p) {
    if (this.state === 'dead') return;
    this.state = 'dead';
    this.fx.slow(0.8);
    this.fx.shake(600, 0.02);
    audio.stopBgm(0.4);
    audio.playBgm('bgm_death', true, 0.8);
    bus().emit('mb:player-dead', { room: this.roomIndex, coins: this.coins });
  }

  checkClear() {
    if (this.state !== 'battle') return;
    if (this.enemies.some((e) => !e.dead)) return;
    this.state = 'clear-wait';
    this.time.delayedCall(380, () => {
      this.state = 'cleared';
      if (this.gates) this.gates.openRight();
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + Math.round(this.player.maxHp * 0.18));
      this.player.laugh && this.player.laugh();
      this.addCoin(10);
      this.fx.banner('补给币 +10', { y: 330, size: 26, dur: 0.9, color: '#ffe08a' });
      bus().emit('mb:hint', { text: '清场！向右走 →', dur: 2.4 });
      if (this.roomIndex + 1 < this.totalRooms && this.roomIndex % 2 === 1) {
        this.openShop();
      }
    });
  }

  openShop() {
    this.shopOpen = true;
    bus().emit('mb:shop', {
      coins: this.coins,
      upgrades: { ...this.upgrades },
      options: SHOP_UPGRADES,
    });
  }
  // UI 调用：购买升级
  applyUpgrade(key) {
    const opt = SHOP_UPGRADES.find((o) => o.key === key);
    if (!opt) return false;
    const lv = this.upgrades[key] || 0;
    if (lv >= opt.max) return false;
    const cost = opt.costs[lv];
    if (this.coins < cost) return false;
    this.coins -= cost;
    this.upgrades[key] = lv + 1;
    this.syncUpgrades();
    audio.synth('pickup');
    bus().emit('mb:coins', this.coins);
    bus().emit('mb:shop', {
      coins: this.coins, upgrades: { ...this.upgrades }, options: SHOP_UPGRADES,
      levelEnd: this.endShop, bonus: this.level.reward || 60, levelName: this.level.name,
    });
    return true;
  }

  syncUpgrades() {
    const p = this.player;
    p.upgrades = this.upgrades;
    const oldMax = p.maxHp;
    const newMax = (p.duelHp ?? p.char.hp) + this.upgrades.hp * 25;
    p.maxHp = newMax;
    if (newMax > oldMax) p.hp += (newMax - oldMax);
    p.hp = Math.min(p.hp, p.maxHp);
    p.atkMul = 1 + this.upgrades.atk * 0.15;
    p.cdMul = Math.max(0.4, 1 - this.upgrades.cd * 0.12);
  }

  closeShop() {
    this.shopOpen = false;
    if (this.endShop) {
      this.endShop = false;
      this.emitLevelClear();
      return;
    }
    this.nextRoom();
  }

  nextRoom() {
    const next = this.roomIndex + 1;
    if (next >= this.totalRooms) return this.finishLevel();
    this.cameras.main.fadeOut(180, 0, 0, 0);
    this.time.delayedCall(200, () => {
      this.loadRoom(next);
      this.cameras.main.fadeIn(220, 0, 0, 0);
    });
  }

  retryRoom() {
    this.state = 'battle';
    this.paused = false;
    this.shopOpen = false;
    this.player.hp = this.player.maxHp;
    this.player.dead = false;
    this.player.state = 'idle';
    if (this.player.sprite) this.player.sprite.setAlpha(1);
    this.player.combo = 0;
    audio.stopBgm(0.1);
    audio.playBgm('bgm_normal');
    this.loadRoom(this.roomIndex);
  }

  clearEntities() {
    for (const e of this.enemies) e.destroy();
    this.enemies = [];
    if (this.boss) { this.boss.destroy(); this.boss = null; }
    for (const p of this.projectiles) if (!p.dead) p.pop();
    this.projectiles = [];
    for (const p of this.pickups) if (!p.dead && p.gfx) p.gfx.destroy();
    this.pickups = [];
    for (const d of this.decoys) if (d.img) d.img.destroy();
    this.decoys = [];
  }

  togglePause(force) {
    if (this.state === 'dead') return;
    this.paused = force === undefined ? !this.paused : force;
    bus().emit('mb:pause', this.paused);
  }

  // ---------------- 主循环 ----------------
  update(time, delta) {
    const raw = Math.min(0.05, delta / 1000);
    this.fx.update(raw);
    if (this.paused || this.state === 'dead' || this.state === 'level-clear' || this.shopOpen) {
      input.endFrame();
      return;
    }
    const dt = raw * this.fx.timeScale;
    this.runTime += raw;

    // 输入
    if (input.pausePressed) { this.togglePause(); input.endFrame(); return; }
    const st = input.get(1);
    this.player.setInput(st);
    this.player.update(dt);

    // 敌人
    for (const e of this.enemies) if (!e.dead) e.update(dt);
    if (this.boss && !this.boss.dead) this.boss.update(dt);
    // 弹幕
    for (const p of this.projectiles) if (!p.dead) p.update(dt);
    // 拾取
    for (const p of this.pickups) if (!p.dead) p.update(dt);
    // 残影
    for (const d of this.decoys) {
      d.t -= raw;
      const alive = this.enemies.filter((e) => !e.dead);
      if (alive.length) {
        const nearest = alive.reduce((a, b) => (Math.hypot(a.x - d.x, a.y - d.y) < Math.hypot(b.x - d.x, b.y - d.y) ? a : b));
        nearest.slowT = Math.max(nearest.slowT, 0.25);
      }
      if (d.img) d.img.setAlpha(0.35 + Math.sin(performance.now() / 120) * 0.15);
      if (d.t <= 0 && d.img) { d.img.destroy(); d.img = null; }
    }
    this.decoys = this.decoys.filter((d) => d.img);

    // 清理
    this.enemies = this.enemies.filter((e) => !e.dead || e.sprite);
    this.projectiles = this.projectiles.filter((p) => !p.dead);
    this.pickups = this.pickups.filter((p) => !p.dead);

    // 波次推进：清空当前波后，下一波
    if (this.state === 'battle') {
      const alive = this.enemies.filter((e) => !e.dead).length;
      if (alive === 0) {
        if (this.waveTimer > 0) this.waveTimer -= dt;
        else if (this.wavesSpawned < (this.room.waves || []).length) this.spawnWave();
        else this.checkClear();
      }
    }

    // 清场后向右走
    if (this.state === 'cleared' && !this.shopOpen && this.player.x > this.W - 144) {
      this.state = 'transition';
      this.nextRoom();
    }

    // 摄像机轻推（打击感）
    this.updateHud(raw);
    input.endFrame();
  }

  updateHud(dt) {
    this.hudTick += dt;
    if (this.hudTick < 1 / 20) return;
    this.hudTick = 0;
    const p = this.player;
    bus().emit('mb:hud', {
      hp: Math.max(0, Math.round(p.hp)),
      maxHp: p.maxHp,
      coins: this.coins,
      combo: p.combo,
      time: this.runTime,
      skills: {
        atk: p.cd.atk / p.char.atk.cd,
        s1: p.cd.s1 / p.char.s1.cd,
        s2: p.cd.s2 / p.char.s2.cd,
      },
      buff: p.buff,
      shield: p.shieldT > 0,
      boss: this.boss && !this.boss.dead ? { name: this.boss.cfg.name, hp: Math.max(0, this.boss.hp), maxHp: this.boss.maxHp, phase: this.boss.phase } : null,
    });
    // 角色跑到右下角技能键后面时，把按钮变淡
    const fade = p.x > this.W - 340 && p.sy > 420;
    if (fade !== this._ctrlFade) {
      this._ctrlFade = fade;
      bus().emit('mb:controls-fade', { fade });
    }
  }
}






