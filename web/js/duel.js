// ===== 决斗场：本地双人 + 跨网联机（房主权威 + 客机预测） =====
import { clamp } from './config.js';
import { CHARS, DUEL } from './chars.js';
import { DESIGN_W, DESIGN_H, groundY, scaleAt, DEPTH_MIN, DEPTH_MAX } from './config.js';
import { input } from './input.js';
import { audio } from './audio.js';
import { FX } from './effects.js';
import { Player, Projectile } from './entities.js';
import { buildBackground, createAtmosphere } from './world.js';

const bus = () => window.MB.bus;

export class DuelScene extends Phaser.Scene {
  constructor() { super('duel'); }

  init(data) {
    this.dataIn = data || {};
    this.local = !!this.dataIn.local;
    this.role = this.dataIn.role || 'host';
    this.net = this.dataIn.net || null;
    this.p1char = this.dataIn.p1 || 'naowa';
    this.p2char = this.dataIn.p2 || 'thanos';
    this.matchOver = false;
    this.sendAcc = 0;
    this.inputSeq = 0;
  }

  create() {
    this.W = this.scale.width || DESIGN_W;
    this._lastW = this.W;
    this.fx = new FX(this);
    this.fx.init();
    this.enemies = [];
    this.projectiles = [];
    this.pickups = [];
    this.makePlayerAnims();
    this.bg = buildBackground(this, 'bg_throne', this.W);
    this.atmo = createAtmosphere(this, { motes: [0xffe08a, 0xc9a2ff], top: 0x2a1533, bottom: 0x120c1e }, this.W);
    this.tintRect = this.add.rectangle(this.W / 2, DESIGN_H / 2, this.W, DESIGN_H, 0x0b0714, 0.18).setDepth(-80);

    // 玩家
    this.p1 = new Player(this, this.p1char, { x: this.W * 0.3, y: 168, index: 0, duelHp: DUEL.HP });
    this.p2 = new Player(this, this.p2char, { x: this.W * 0.7, y: 168, index: 1, duelHp: DUEL.HP });
    this.p2.face = -1;
    this.heals = { p1: 0, p2: 0 };
    this.timeLeft = 99;
    this.state = 'vs';
    this.cameras.main.fadeIn(250);

    this.buildHud();
    bus().emit('mb:hud', { hp: DUEL.HP, maxHp: DUEL.HP, coins: 0, combo: 0, time: 0 });
    bus().emit('mb:duel-start');

    this.time.delayedCall(1200, () => {
      this.state = 'fight';
      this.showBanner('开战！');
      audio.playBgm('bgm_normal');
      if (this.net && this.role === 'host') this.send({ t: 'begin', p1: this.p1char, p2: this.p2char, chars: [this.p1char, this.p2char] });
    });

    // 联机消息
    if (this.net) {
      this.net.onMessage = (d, from) => this.onNetMessage(d, from);
    }
  }

  makePlayerAnims() {
    const A = this.anims;
    const anims = [
      ['hero-idle', 'hero_idle', [0, 1, 2, 3, 4, 5], 8, true],
      ['hero-run', 'hero_run', [0, 1, 2, 3, 4, 5, 6, 7], 14, true],
      ['hero-guard', 'hero_guard', [0, 1, 2], 10, true],
    ];
    for (const [key, tex, frames, frameRate] of anims) {
      if (A.exists(key)) continue;
      A.create({ key, frames: frames.map((f) => ({ key: tex, frame: f })), frameRate, repeat: -1 });
    }
  }

  buildHud() {
    const mk = (x, flip) => {
      const box = this.add.container(0, 0).setDepth(9200);
      const barBg = this.add.rectangle(x, 52, 420, 20, 0x120d1d, 0.9).setStrokeStyle(2, 0xd6b76c, 0.8);
      const fill = this.add.rectangle(x - 209, 52, 414, 14, 0xff5f6d).setOrigin(0, 0.5);
      const name = this.add.text(x - 200, 10, '', {
        fontFamily: 'system-ui, "Microsoft YaHei", sans-serif', fontSize: '22px', fontStyle: 'bold',
        color: '#fff3d6', stroke: '#241a36', strokeThickness: 5,
      });
      box.add([barBg, fill, name]);
      if (flip) fill.setOrigin(1, 0.5).setPosition(x + 209, 52);
      return { box, barBg, fill, name };
    };
    this.hudP1 = mk(250);
    this.hudP2 = mk(this.W - 250, true);
    this.hudP2.name.setOrigin(1, 0).setPosition(this.W - 50, 10);
    this.hudP1.name.setText(CHARS[this.p1char].name + '  P1');
    this.hudP2.name.setText(CHARS[this.p2char].name + '  P2');
    this.centerText = this.add.text(this.W / 2, 40, 'VS', {
      fontFamily: 'system-ui, sans-serif', fontSize: '34px', fontStyle: 'bold', color: '#ffda6a',
      stroke: '#241a36', strokeThickness: 6,
    }).setOrigin(0.5).setDepth(9200);
    this.clockText = this.add.text(this.W / 2, 84, '99', {
      fontFamily: 'system-ui, sans-serif', fontSize: '26px', fontStyle: 'bold', color: '#fff3d6',
      stroke: '#241a36', strokeThickness: 5,
    }).setOrigin(0.5).setDepth(9200);
  }

  /** 视口变化：重铺背景并挪 HUD/玩家 */
  relayout(W) {
    const w = W || this.scale.width;
    if (!w || w === this.W) return;
    const old = this.W;
    const k = w / old;
    this.W = w;
    if (this.bg) { if (this.bg.__extra) this.bg.__extra.forEach((o) => o.destroy()); this.bg.destroy(); }
    this.bg = buildBackground(this, 'bg_throne', w);
    if (this.atmo) { this.atmo(); }
    this.atmo = createAtmosphere(this, { motes: [0xffe08a, 0xc9a2ff], top: 0x2a1533, bottom: 0x120c1e }, w);
    if (this.tintRect) { this.tintRect.destroy(); this.tintRect = this.add.rectangle(w / 2, DESIGN_H / 2, w, DESIGN_H, 0x0b0714, 0.18).setDepth(-80); }
    this.p1.x *= k; this.p2.x *= k;
    for (const h of [this.hudP1, this.hudP2]) {
      if (!h) continue;
      h.barBg.x = h === this.hudP1 ? 250 : w - 250;
      h.name.x = h === this.hudP1 ? 50 : w - 50;
      if (h.fill.originX === 0) h.fill.x = 250 - 209;
      else h.fill.x = w - 250 + 209;
    }
    if (this.centerText) this.centerText.x = w / 2;
    if (this.clockText) this.clockText.x = w / 2;
  }

  showBanner(text) {
    this.fx.banner(text, { y: 260, size: 56, dur: 1.1, color: '#ffe9a8' });
  }

  // ---------- 网络 ----------
  send(obj) {
    if (this.net && this.net.send) this.net.send(obj);
  }

  onNetMessage(d, from) {
    if (!d) return;
    if (d.t === 'input' && this.role === 'host') {
      this.remoteInput = d;
    } else if (d.t === 'state' && this.role === 'guest') {
      this.applyState(d);
    } else if (d.t === 'end') {
      this.finish(d.winner === 0 ? 1 : 2, true);
    } else if (d.t === 'left') {
      this.showBanner('对手掉线了…');
      this.time.delayedCall(1500, () => this.finish(1, true));
    }
  }

  applyState(d) {
    if (!d || !d.p) return;
    const [s1, s2] = d.p;
    const me = this.role === 'guest' ? this.p2 : this.p1;
    const foe = this.role === 'guest' ? this.p1 : this.p2;
    // 对手插值
    foe.x = Phaser.Math.Linear(foe.x, s1 ? (this.role === 'guest' ? s1.x : s2.x) : foe.x, 0.35);
    // 自己轻微校正
    const mine = this.role === 'guest' ? s2 : s1;
    if (mine) {
      const dx = mine.x - me.x;
      if (Math.abs(dx) > 90) me.x = mine.x;
      else me.x += dx * 0.25;
      me.y += (mine.y - me.y) * 0.25;
      me.hp = mine.hp;
    }
    if (s1) this.p1.hp = s1.hp;
    if (s2) this.p2.hp = s2.hp;
  }

  buildState() {
    const pack = (p) => ({ x: p.x, y: p.y, z: p.z, hp: Math.max(0, p.hp), face: p.face, st: p.state });
    return { t: 'state', p: [pack(this.p1), pack(this.p2)], ts: Date.now() };
  }

  getTargets(owner) {
    return owner === this.p1 ? [this.p2] : [this.p1];
  }
  getProjectileTargets() { return []; }

  // ---------- 场景钩子（供 Player/Projectile 调用）----------
  spawnProjectile(cfg) {
    if (cfg.src) {
      cfg.targets = this.getTargets(cfg.src);
    }
    const p = new Projectile(this, cfg);
    this.projectiles.push(p);
    return p;
  }
  hitEnemiesBox(x, y, range, dmg, opt = {}) {
    const list = this.getTargets(opt.attacker || this.p1);
    for (const t of list) {
      if (!t || t.dead) continue;
      if (Math.abs(t.y - y) > 40) continue;
      if (Math.abs(t.x - x) > range + 20) continue;
      t.hurt(dmg, opt.attacker, { dir: Math.sign(t.x - x) || 1 });
    }
  }
  hitEnemiesCircle(x, y, r, dmg, opt = {}) {
    for (const t of this.getTargets(opt.attacker || this.p1)) {
      if (!t || t.dead) continue;
      const dx = t.x - x, dy = (t.y - y) * 0.6;
      if (Math.hypot(dx, dy) > r) continue;
      t.hurt(dmg, opt.attacker, { dir: Math.sign(dx) || 1 });
    }
  }
  hitEnemiesBeam(x, y, face, len, dmg) {
    for (const t of this.getTargets(this.p1)) {
      if (!t || t.dead) continue;
      if (Math.abs(t.y - y) > 44) continue;
      const dx = (t.x - x) * face;
      if (dx < -30 || dx > len) continue;
      t.hurt(dmg, this.p1, {});
    }
  }
  explodeAoe(x, y, r, dmg, dmgEnemy, src) {
    for (const t of [this.p1, this.p2]) {
      if (!t || t.dead) continue;
      const dx = t.x - x, dy = (t.y - y) * 0.6;
      if (Math.hypot(dx, dy) < r) t.hurt(dmg, src, { dir: Math.sign(dx) || 1 });
    }
  }
  spawnDecoy(player, dur, slow) {
    player.invuln = Math.max(player.invuln, 0.6);
  }
  addCoin() {}
  onEnemyKilled() {}

  // ---------- 主循环 ----------
  update(time, delta) {
    const raw = Math.min(0.05, delta / 1000);
    this.fx.update(raw);
    const dt = raw * this.fx.timeScale;
    if (this.state === 'end') { input.endFrame(); return; }

    // 输入
    if (this.local) {
      this.p1.setInput(input.get(1));
      this.p2.setInput(input.get(2));
    } else if (this.role === 'host') {
      this.p1.setInput(input.get(1));
      this.p2.setInput(this.remoteToState(this.remoteInput));
      // 30Hz 上报
      this.sendAcc += raw;
      if (this.sendAcc >= 1 / 30) { this.sendAcc = 0; this.send(this.buildState()); }
    } else {
      // 客机：本地预测自己
      this.p1.setInput({ mx: 0, my: 0, jumpDown: false, jumpPressed: false, atkDown: false, atkPressed: false, s1Pressed: false, s2Pressed: false });
      this.p2.setInput(input.get(1));
      this.sendAcc += raw;
      if (this.sendAcc >= 1 / 30) {
        this.sendAcc = 0;
        const st = input.get(1);
        this.send({ t: 'input', seq: ++this.inputSeq, x: st.mx, y: st.my, b: this.packButtons(st) });
      }
    }

    if (this.state === 'fight') {
      this.p1.update(dt);
      this.p2.update(dt);
    }
    // 弹幕
    for (const p of this.projectiles) if (!p.dead) p.update(dt);
    this.projectiles = this.projectiles.filter((p) => !p.dead);

    // HP 条
    this.hudP1.fill.width = 414 * clamp(this.p1.hp / this.p1.maxHp, 0, 1);
    this.hudP2.fill.width = 414 * clamp(this.p2.hp / this.p2.maxHp, 0, 1);
    if (this.hudP2.fill.originX === 1) this.hudP2.fill.x = this.W - 250 + 209;

    // 触屏技能冷却（本地玩家）
    this.hudTick = (this.hudTick || 0) + raw;
    if (this.hudTick > 0.1) {
      this.hudTick = 0;
      const me = this.local ? this.p1 : (this.role === 'guest' ? this.p2 : this.p1);
      const ch = CHARS[me.charId] || CHARS[this.p1char] || CHARS.naowa;
      bus().emit('mb:hud', {
        hp: me.hp, maxHp: me.maxHp, coins: 0, combo: 0, time: 0,
        skills: {
          atk: me.cd.atk / ch.atk.cd,
          s1: me.cd.s1 / ch.s1.cd,
          s2: me.cd.s2 / ch.s2.cd,
        },
      });
    }

    // 计时
    if (this.state === 'fight') {
      this.timeLeft = Math.max(0, this.timeLeft - raw);
      this.clockText.setText(Math.ceil(this.timeLeft));
      if (this.timeLeft <= 0) this.finish(this.p1.hp >= this.p2.hp ? 1 : 2);
    }

    // 胜负
    if (!this.matchOver) {
      if (this.p1.hp <= 0 && this.p2.hp <= 0) this.finish(0);
      else if (this.p1.hp <= 0) this.finish(2);
      else if (this.p2.hp <= 0) this.finish(1);
    }

    // 对阵分离（防止完全重叠）
    if (this.p1 && this.p2) {
      const d = Math.hypot(this.p1.x - this.p2.x, (this.p1.y - this.p2.y) * 0.6);
      if (d < 46) {
        const dir = Math.sign(this.p1.x - this.p2.x) || 1;
        this.p1.x += dir * 30 * raw;
        this.p2.x -= dir * 30 * raw;
      }
    }
    input.endFrame();
  }

  remoteToState(r) {
    const b = r ? r.b | 0 : 0;
    return {
      mx: r ? r.x : 0, my: r ? r.y : 0,
      jumpDown: !!(b & 8), jumpPressed: !!(b & 8),
      atkDown: !!(b & 16), atkPressed: !!(b & 1),
      s1Pressed: !!(b & 2), s2Pressed: !!(b & 4),
    };
  }
  packButtons(st) {
    return (st.atkPressed ? 1 : 0) | (st.s1Pressed ? 2 : 0) | (st.s2Pressed ? 4 : 0) | (st.jumpPressed ? 8 : 0) | (st.atkDown ? 16 : 0);
  }

  finish(winner, fromNet) {
    if (this.matchOver) return;
    this.matchOver = true;
    this.state = 'end';
    if (!fromNet && this.net) this.send({ t: 'end', winner: winner === 1 ? 0 : 1 });
    const txt = winner === 0 ? '平局！' : winner === 1 ? `P1 ${CHARS[this.p1char].name} 获胜！` : `P2 ${CHARS[this.p2char].name} 获胜！`;
    this.fx.banner(txt, { y: 300, size: 52, dur: 2.2, color: '#ffe9a8' });
    audio.sfx('sfx_superlaugh', { volume: 0.7 });
    this.time.delayedCall(2200, () => {
      this.hideTouch && this.hideTouch();
      window.MB.toTitle();
    });
  }
}

// ================= 联机大厅 =================
const sess = { conn: null, room: null, role: null, char: null, name: null };

export const duelNet = {
  create({ room, name, charId }) {
    if (!window.MBNet) return bus().emit('mb:duel-status', { text: '联机模块尚未就绪' });
    this.leave();
    sess.role = 'host';
    sess.char = charId; sess.name = name;
    sess.conn = window.MBNet.connect({
      room, name, char: charId,
      onRoom: (d) => {
        sess.room = d.room;
        bus().emit('mb:duel-room', { code: d.room, role: 'host', peer: d.peer || null });
        if (d.peer) this.maybeStart(d.peer);
      },
      onPeer: (peer) => {
        bus().emit('mb:duel-room', { code: sess.room, role: 'host', peer });
        if (peer) this.maybeStart(peer);
        else bus().emit('mb:duel-status', { text: '对手离开了房间' });
      },
      onRelay: (d, from) => {
        if (sess.conn && sess.conn._duelSink) return sess.conn._duelSink(d, from);
        if (d && d.t === 'begin' && sess.role === 'guest') startMatch({ role: 'guest', p1: d.p1, p2: d.p2 });
      },
      onError: (code) => {
        const map = { full: '房间已满', bad_room: '房号不对', bad_char: '角色无效' };
        bus().emit('mb:duel-status', { text: map[code] || ('连接出错：' + code) });
      },
      onClose: () => bus().emit('mb:duel-status', { text: '连接已断开' }),
    });
    bus().emit('mb:duel-room', { code: room, role: 'host', peer: null });
    bus().emit('mb:duel-status', { text: '房间已创建，等同学加入…' });
  },

  join({ room, name, charId }) {
    if (!window.MBNet) return bus().emit('mb:duel-status', { text: '联机模块尚未就绪' });
    this.leave();
    sess.role = 'guest';
    sess.room = room; sess.char = charId; sess.name = name;
    sess.conn = window.MBNet.connect({
      room, name, char: charId,
      onRoom: (d) => {
        bus().emit('mb:duel-room', { code: d.room, role: 'guest', peer: d.peer || null });
        bus().emit('mb:duel-status', { text: '已进入房间，等待房主开始…' });
      },
      onPeer: (peer) => {
        bus().emit('mb:duel-room', { code: sess.room, role: 'guest', peer });
      },
      onRelay: (d, from) => {
        if (sess.conn && sess.conn._duelSink) return sess.conn._duelSink(d, from);
        if (d && d.t === 'begin') startMatch({ role: 'guest', p1: d.p1, p2: d.p2 });
      },
      onError: (code) => {
        const map = { full: '房间已满', bad_room: '房号不对', bad_char: '角色无效' };
        bus().emit('mb:duel-status', { text: map[code] || ('连接出错：' + code) });
      },
      onClose: () => bus().emit('mb:duel-status', { text: '连接已断开' }),
    });
    bus().emit('mb:duel-status', { text: '正在加入房间…' });
  },

  maybeStart(peer) {
    if (sess.role !== 'host' || !peer) return;
    bus().emit('mb:duel-status', { text: '对手已加入，2 秒后开战…' });
    setTimeout(() => {
      startMatch({ role: 'host', p1: sess.char, p2: peer.char });
    }, 2000);
  },

  leave() {
    if (sess.conn && sess.conn.close) sess.conn.close();
    sess.conn = null;
  },
};

function startMatch({ role, p1, p2 }) {
  const conn = sess.conn;
  const net = {
    send: (o) => conn && conn.send && conn.send(o),
    onMessage: null,
  };
  const scene = window.MB.game.scene.getScene('duel');
  window.MB.startDuel({ role, p1, p2, net, online: true });
  // 等场景创建后挂上回调
  setTimeout(() => {
    const s = window.MB.game.scene.getScene('duel');
    if (s && s.scene.isActive()) {
      s.net = net;
      s.role = role;
      net.onMessage = (d, from) => s.onNetMessage && s.onNetMessage(d, from);
    }
    if (conn && conn.onRelay !== undefined) {
      // 交由 MBNet 全局回调把消息送进来（见下）
    }
  }, 60);
  // 全局消息入口：MBNet 回调已被占用时，用事件把它转给场景
  if (conn) {
    conn._duelSink = (d, from) => {
      const s = window.MB.game.scene.getScene('duel');
      if (s && s.scene.isActive() && s.onNetMessage) s.onNetMessage(d, from);
    };
  }
}









