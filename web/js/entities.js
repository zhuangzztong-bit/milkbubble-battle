// ===== 实体：玩家 / 敌人 / Boss / 弹幕 / 拾取物 =====
import {
  DEPTH_MIN, DEPTH_MAX, WORLD, PHYS, HIT_DY, groundY, scaleAt, clamp, rand, pick,
} from './config.js';
import { CHARS } from './chars.js';
import { audio } from './audio.js';

const now = () => performance.now() / 1000;

// ---------- 基类 ----------
export class Entity {
  constructor(scene) {
    this.scene = scene;
    this.dead = false;
    this.x = 640; this.y = 140; this.z = 0;
    this.vx = 0; this.vy = 0; this.vz = 0;
    this.face = 1;
    this.h = 100;
    this.depthOffset = 0;
  }
  get sy() { return groundY(this.y) - this.z * scaleAt(this.y); }
  get scale() { return scaleAt(this.y); }
  setDepth() {
    const d = 100 + this.y + (this.z > 0 ? 2 : 0);
    if (this.sprite) this.sprite.setDepth(d);
    if (this.shadow) this.shadow.setDepth(d - 1);
  }
  destroy() {
    this.dead = true;
    if (this.sprite) { this.sprite.destroy(); this.sprite = null; }
    if (this.shadow) { this.shadow.destroy(); this.shadow = null; }
  }
  hitCheck(x, y, dx, dy, r, tol = HIT_DY) {
    if (Math.abs(y - this.y) > tol) return false;
    return Math.abs(x - this.x) <= r + dx && Math.abs(y - this.y) <= tol;
  }
}

// ---------- 玩家 ----------
export class Player extends Entity {
  constructor(scene, charId, opts = {}) {
    super(scene);
    this.charId = charId;
    this.char = CHARS[charId];
    this.isP2 = !!opts.isP2;
    this.playerIndex = opts.index || 0;
    this.duelHp = opts.duelHp || null;
    this.upgrades = opts.upgrades || { atk: 0, hp: 0, cd: 0 };
    this.x = opts.x ?? 420;
    this.y = opts.y ?? 150;
    this.h = this.char.displayH || 150;
    this.spriteH = this.char.art === 'hero' ? 208 : 800;
    this.maxHp = (this.duelHp ?? this.char.hp) + this.upgrades.hp * 25;
    this.hp = this.maxHp;
    this.speedMul = 1;
    this.atkMul = 1 + this.upgrades.atk * 0.15;
    this.cdMul = Math.max(0.4, 1 - this.upgrades.cd * 0.12);
    this.cd = { atk: 0, s1: 0, s2: 0 };
    this.state = 'idle';
    this.stateT = 0;
    this.invuln = 0;
    this.shieldT = 0;
    this.slowT = 0;
    this.buff = null;
    this.buffT = 0;
    this.coyote = 0;
    this.jumpBuf = 0;
    this.buf = { atk: 0, s1: 0, s2: 0 };
    this.grounded = true;
    this.dashHits = new Set();
    this.combo = 0;
    this.comboT = 0;
    this.iframeBlink = 0;
    this.atkT = 0;
    this.landT = 0;
    this.jumpT = 0;
    this.rollT = 0;
    this.rollDur = 0.3;
    this.dashFxT = 0;
    this.poseT = 0;
    this.runDustT = 0;
    this.wasDashing = false;
    this.input = { mx: 0, my: 0, jumpDown: false, jumpPressed: false, atkDown: false, atkPressed: false, s1Pressed: false, s2Pressed: false };
    this.createVisual();
  }

  createVisual() {
    const s = this.scene;
    if (this.charId === 'naowa') {
      this.sprite = s.add.sprite(this.x, 0, 'hero_idle').setOrigin(0.5, 1);
      this.sprite.play('hero-idle');
    } else {
      const animKey = `char_${this.charId}_anim`;
      if (s.textures.exists(animKey)) {
        this.sprite = s.add.sprite(this.x, 0, animKey, 0).setOrigin(0.5, 1);
        this.animKey = animKey;
        this.hasAnim = true;
        this.makeCharAnims();
        this.sprite.play(animKey + '_idle');
      } else {
        const key = `char_${this.charId}_idle`;
        if (s.textures.exists(key)) this.sprite = s.add.image(this.x, 0, key).setOrigin(0.5, 1);
        else this.sprite = s.add.rectangle(this.x, 0, 60, 140, this.char.color).setOrigin(0.5, 1);
      }
    }
    this.baseH = (this.sprite && this.sprite.height) || 208;
    this.shadow = s.add.ellipse(this.x, 0, 80, 20, 0x000000, 0.3);
    // 脚下光圈：被小怪挡住时也能看清自己
    this.footRing = s.add.ellipse(this.x, 0, 84, 22).setStrokeStyle(2, this.isP2 ? 0x8ecbff : 0xffe08a, 0.28).setDepth(99);
    // 被挡住时头顶的小箭头
    this.marker = s.add.triangle(0, 0, 0, 0, 20, 0, 10, 15, this.isP2 ? 0x8ecbff : 0xffe08a, 0.95)
      .setOrigin(0.5, 0.5).setDepth(9500).setVisible(false);
    if (this.isP2) this.aura = s.add.ellipse(this.x, 0, 90, 24, 0x6fb8ff, 0.22);
    // 奶油护盾泡泡
    this.shieldOrb = s.add.circle(this.x, 0, 50, 0xffe9a8, 0.1)
      .setStrokeStyle(3, 0xffe9a8, 0.85).setDepth(9000).setVisible(false);
    this.shieldOrb.setBlendMode(Phaser.BlendModes.ADD);
    this.shieldOrb2 = s.add.circle(this.x, 0, 62, 0x9fd8ff, 0.05)
      .setStrokeStyle(1.5, 0x9fd8ff, 0.55).setDepth(9000).setVisible(false);
    this.shieldOrb2.setBlendMode(Phaser.BlendModes.ADD);
    // 释放技能时身体周围的光晕
    this.castAura = s.add.image(this.x, 0, 'glow')
      .setTint(this.char.color || 0xffe9a8).setDepth(8990).setAlpha(0)
      .setBlendMode(Phaser.BlendModes.ADD).setDisplaySize(120, 120);
    this.setDepth();
  }

  makeCharAnims() {
    const s = this.scene, A = s.anims, k = this.animKey;
    const total = s.textures.get(k).frameTotal - 1; // 减去 __BASE
    if (!A.exists(k + '_idle')) {
      A.create({ key: k + '_idle', frames: [{ key: k, frame: 0 }], frameRate: 1, repeat: -1 });
    }
    if (total >= 7 && !A.exists(k + '_run')) {
      const n = Math.min(6, total - 1);
      A.create({
        key: k + '_run',
        frames: Array.from({ length: n }, (_, i) => ({ key: k, frame: 1 + i })),
        frameRate: 15, repeat: -1,
      });
    }
    if (total >= 8 && !A.exists(k + '_cast')) {
      const n = total - 7;
      A.create({
        key: k + '_cast',
        frames: Array.from({ length: n }, (_, i) => ({ key: k, frame: 7 + i })),
        frameRate: 10, repeat: 0,
      });
    }
  }

  setSpritePose(pose) {
    if (this.hasAnim) return;
    if (this.charId === 'naowa' || !this.sprite) return;
    const key = `char_${this.charId}_${pose}`;
    if (this.scene.textures.exists(key)) this.sprite.setTexture(key);
  }

  // ---- 输入 ----
  setInput(i) { this.input = i; }
  get canAct() { return this.state !== 'dash' && this.state !== 'hurt' && this.state !== 'dead' && this.state !== 'chargeAim'; }

  // ---- 战斗 ----
  get atkDamage() { return this.char.atk.dmg * this.atkMul * (this.buff === 'atk' ? 1.5 : 1); }
  get skillDamage() { return this.atkMul * (this.buff === 'atk' ? 1.5 : 1); }

  update(dt) {
    if (this.dead) return;
    this.stateT += dt;
    this.atkT = Math.max(0, this.atkT - dt);
    this.landT = Math.max(0, this.landT - dt);
    this.jumpT = Math.max(0, this.jumpT - dt);
    this.rollT = Math.max(0, this.rollT - dt);
    this.poseT = Math.max(0, this.poseT - dt);
    this.runDustT = Math.max(0, this.runDustT - dt);
    for (const k of ['atk', 's1', 's2']) this.cd[k] = Math.max(0, this.cd[k] - dt * this.cdMul);
    this.invuln = Math.max(0, this.invuln - dt);
    this.shieldT = Math.max(0, this.shieldT - dt);
    this.slowT = Math.max(0, this.slowT - dt);
    if (this.buffT > 0) {
      this.buffT -= dt;
      if (this.buffT <= 0) this.buff = null;
    }
    if (this.comboT > 0) this.comboT -= dt; else this.combo = 0;

    const i = this.input;
    // 输入缓冲：受伤/位移中按下的攻击不丢
    if (i.atkPressed) this.buf.atk = 0.18;
    if (i.s1Pressed) this.buf.s1 = 0.18;
    if (i.s2Pressed) this.buf.s2 = 0.18;
    for (const k in this.buf) this.buf[k] = Math.max(0, this.buf[k] - dt);
    const spd = this.char.speed * this.speedMul * (this.slowT > 0 ? 0.55 : 1) * (this.buff === 'speed' ? 1.35 : 1);
    const spdY = this.char.speedY * (this.slowT > 0 ? 0.55 : 1) * (this.buff === 'speed' ? 1.35 : 1);

    if (this.state === 'dash') {
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      this.dashFxT -= dt;
      if (this.dashFxT <= 0) {
        this.dashFxT = 0.045;
        this.scene.fx.afterimage(this.sprite, { tint: this.rollT > 0 ? 0x9be36b : 0xffd84d, alpha: 0.32, dur: 220 });
        if (Math.abs(this.vx) > 120) this.scene.fx.speedLines(this.x, this.sy - this.h * this.scale * 0.5, Math.sign(this.vx) || this.face, this.rollT > 0 ? 0x9be36b : 0xffe9a8, 2);
      }
      if (this.stateT >= this.dashDur) {
        this.state = 'idle'; this.vx = 0; this.vy = 0;
        this.scene.fx.dust(this.x, groundY(this.y), 5);
        if (this.rollT > 0) { this.rollT = 0; }
      }
      this.dashDamageCheck();
    } else if (this.state === 'hurt') {
      this.vx *= 0.88; this.vy *= 0.88;
      this.x += this.vx * dt; this.y += this.vy * dt;
      if (this.stateT > 0.22) this.state = 'idle';
    } else if (this.state === 'laugh') {
      this.vx = 0; this.vy = 0;
    } else if (this.state === 'chargeAim') {
      this.vx = this.vy = 0;
      this.chargeT += dt;
      if (this.chargeT >= this.char.s1.charge || !i.s1Down) {
        this.releaseCharge();
      }
    } else {
      // 移动
      const mx = Math.abs(i.mx) > 0.12 ? i.mx : 0;
      const my = Math.abs(i.my) > 0.12 ? i.my : 0;
      this.vx = mx * spd;
      this.vy = my * spdY;
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      if (mx > 0.1) this.face = 1; else if (mx < -0.1) this.face = -1;
      if (this.grounded && (Math.abs(this.vx) > 60 || Math.abs(this.vy) > 40) && this.runDustT <= 0) {
        this.runDustT = 0.19;
        this.scene.fx.dust(this.x - this.face * 14, groundY(this.y), 1);
      }

      // 跳跃
      if (i.jumpPressed) this.jumpBuf = PHYS.jumpBuffer;
      this.jumpBuf = Math.max(0, this.jumpBuf - dt);
      this.coyote = this.grounded ? PHYS.coyote : Math.max(0, this.coyote - dt);
      if (this.jumpBuf > 0 && this.coyote > 0) {
        this.vz = PHYS.jumpV;
        this.grounded = false;
        this.coyote = 0; this.jumpBuf = 0;
        this.jumpT = 0.1;
        this.scene.fx.afterimage(this.sprite, { tint: 0xffe9a8, alpha: 0.3, dur: 200 });
        audio.synth('jump');
        this.scene.fx.dust(this.x, groundY(this.y), 6);
        this.scene.fx.ring(this.x, groundY(this.y), 6, 30, 0xffe9a8, 0.18, 2);
        this.setSpritePose('run');
      }
      // 攻击 / 技能：普攻按住连发，技能按键触发
      if (this.cd.atk <= 0 && (this.buf.atk > 0 || i.atkDown)) { this.buf.atk = 0; this.doAttack(); }
      if (this.buf.s1 > 0 && this.cd.s1 <= 0) { this.buf.s1 = 0; this.doSkill1(); }
      if (this.buf.s2 > 0 && this.cd.s2 <= 0) { this.buf.s2 = 0; this.doSkill2(); }
    }

    // 跳跃物理
    if (!this.grounded || this.vz > 0) {
      this.vz -= PHYS.gravity * dt;
      this.z += this.vz * dt;
      if (this.z <= 0) {
        if (!this.grounded) {
          this.scene.fx.dust(this.x, groundY(this.y), 7);
          this.landT = 0.13;
          if (this.vz < -300) audio.synth('hit');
          this.setSpritePose('idle');
        }
        this.z = 0; this.vz = 0; this.grounded = true;
      }
    }

    // 边界（世界宽度随屏幕变化）
    const W = (this.scene && this.scene.W) || WORLD.maxX + 70;
    this.x = clamp(this.x, 60, W - 60);
    this.y = clamp(this.y, WORLD.minY + 4, WORLD.maxY - 4);
    this.draw(dt);
  }

  draw(dt) {
    if (!this.sprite) return;
    const sc = this.scale;
    const laughing = this.state === 'laugh';
    const hop = laughing ? Math.abs(Math.sin(this.stateT * 14)) * 10 : 0;
    const moving = Math.abs(this.vx) > 20 || Math.abs(this.vy) > 20;
    const running = this.state === 'idle' && moving;
    const fIdx = (this.sprite.anims && this.sprite.anims.currentFrame) ? this.sprite.anims.currentFrame.index : 1;
    const runPhase = ((fIdx || 1) - 1) / 6 * Math.PI * 2;
    const animBob = (this.hasAnim && running) ? Math.abs(Math.sin(runPhase)) * 7 : 0;
    const bob = (running ? Math.abs(Math.sin(this.stateT * 15)) * 4 : 0) + animBob;
    const recoil = this.atkT > 0 ? this.atkT * 26 : 0;
    const rotating = this.rollT > 0;
    const airborne = !this.grounded && this.z > 1;
    const rollSpin = rotating ? (1 - this.rollT / (this.rollDur || 0.3)) * Math.PI * 2 * this.face : 0;
    const hh = this.h * sc;
    // 空中/奔跑时的倾斜
    let lean = 0;
    if (!rotating) {
      if (airborne) lean = -this.face * clamp(this.vz / PHYS.jumpV, -1, 1) * 0.18;
      else if (running) lean = this.face * (0.03 + (this.hasAnim ? Math.sin(runPhase) * 0.022 : 0));
    }
    if (rotating) {
      // 绕身体中心翻滚：临时把原点换到中心
      this.sprite.setOrigin(0.5, 0.5);
      this.sprite.setPosition(this.x - this.face * recoil, this.sy - hop - bob - hh * 0.5);
      this.sprite.setRotation(rollSpin);
    } else {
      this.sprite.setOrigin(0.5, 1);
      this.sprite.setPosition(this.x - this.face * recoil, this.sy - hop - bob);
      this.sprite.setRotation(lean);
    }
    let sy = 1;
    let sx = 1;
    if (laughing) sy = 1 + 0.05 * Math.sin(this.stateT * 22);
    if (this.jumpT > 0) { sy *= 1.07; sx *= 0.96; }
    if (this.landT > 0) { sy *= 0.93; sx *= 1.05; }
    if (airborne) { if (this.vz > 0) sy *= 1.04; else sy *= 0.98; }
    if (this.hasAnim && running) { sy *= 1 + Math.sin(runPhase * 2) * 0.022; sx *= 1 - Math.sin(runPhase * 2) * 0.018; }
    if (this.rollT > 0) sy *= 0.86;
    const kk = (this.h * sc) / (this.baseH || 208);
    this.sprite.setScale(kk * sx, kk * sy);
    const facesRight = (this.char.artFaces || 'right') === 'right';
    if (typeof this.sprite.setFlipX === 'function') {
      this.sprite.setFlipX(facesRight ? this.face < 0 : this.face > 0);
    }
    // 动画状态：奶娃用原作逐帧动画，其他角色按 idle/run/attack 三套立绘切换
    if (this.charId === 'naowa') {
      if (this.shieldT > 0) { if (this.sprite.anims.currentAnim?.key !== 'hero-guard') this.sprite.play('hero-guard'); }
      else if (this.state === 'idle' && this.sprite.anims.currentAnim?.key === 'hero-guard') this.sprite.play('hero-idle');
      if (this.state === 'idle' || airborne) {
        if (moving || airborne) this.sprite.play('hero-run', true);
        else this.sprite.play('hero-idle', true);
      }
    } else if (this.hasAnim) {
      let anim = 'idle';
      if (this.state === 'dash') anim = 'run';
      else if (this.state === 'chargeAim' || this.poseT > 0) anim = 'cast';
      else if (airborne || moving) anim = 'run';
      const key = this.animKey + '_' + anim;
      const cur = this.sprite.anims && this.sprite.anims.currentAnim;
      if (!cur || cur.key !== key) this.sprite.play(key);
      if (this.sprite.anims) {
        if (anim === 'run') {
          const sp = Math.hypot(this.vx, this.vy) / Math.max(1, this.char.speed);
          this.sprite.anims.timeScale = clamp(0.8 + sp * 0.55, 0.85, 1.5);
        } else {
          this.sprite.anims.timeScale = 1;
        }
      }
    } else {
      let pose = 'idle';
      if (this.state === 'chargeAim' || this.poseT > 0) pose = 'attack';
      else if (airborne || moving) pose = 'run';
      this.setSpritePose(pose);
    }
    // 技能释放光晕
    if (this.castAura) {
      const casting = (this.poseT > 0 || this.state === 'chargeAim') && this.state !== 'dash';
      this.castAura.setVisible(casting);
      if (casting) {
        const cy = this.sy - this.h * sc * 0.5;
        const size = this.h * sc * (1.15 + Math.sin(performance.now() / 70) * 0.06);
        this.castAura.setPosition(this.x, cy).setDisplaySize(size, size);
        this.castAura.setAlpha(0.22 + Math.sin(performance.now() / 55) * 0.1);
      }
    }
    // 闪烁
    this.iframeBlink += dt;
    this.sprite.setAlpha(this.invuln > 0 ? (Math.sin(this.iframeBlink * 40) > 0 ? 0.45 : 1) : 1);
    // 护盾泡泡
    if (this.shieldOrb) {
      const active = this.shieldT > 0;
      this.shieldOrb.setVisible(active);
      this.shieldOrb2.setVisible(active);
      if (active) {
        const cy = this.sy - this.h * sc * 0.5;
        const pulse = 1 + Math.sin(performance.now() / 120) * 0.04;
        this.shieldOrb.setPosition(this.x, cy).setRadius(this.h * sc * 0.58 * pulse);
        this.shieldOrb.setAlpha(0.55 + Math.sin(performance.now() / 90) * 0.2);
        this.shieldOrb2.setPosition(this.x, cy).setRadius(this.h * sc * 0.7 * pulse);
        this.shieldOrb2.setAlpha(0.25 + Math.sin(performance.now() / 70) * 0.12);
      }
    }
    // 影子
    const sh = this.scale;
    this.shadow.setPosition(this.x, groundY(this.y) + 2);
    this.shadow.setSize(84 * sh * (1 - this.z / 900), 20 * sh * (1 - this.z / 900));
    this.shadow.setAlpha(0.28 * (1 - this.z / 700));
    // 脚下光圈 + 遮挡提示箭头
    if (this.footRing) {
      this.footRing.setPosition(this.x, groundY(this.y) + 1);
      this.footRing.setSize(88 * sh, 24 * sh);
      this.footRing.setAlpha(0.18 + Math.abs(Math.sin(performance.now() / 480)) * 0.16);
    }
    if (this.marker) {
      const list = this.scene.enemies || [];
      let occluded = false;
      for (const e of list) {
        if (e && !e.dead && e.y > this.y + 10 && Math.abs(e.x - this.x) < 54) { occluded = true; break; }
      }
      if (!occluded && this.scene.boss && !this.scene.boss.dead && this.scene.boss.y > this.y + 10 && Math.abs(this.scene.boss.x - this.x) < 80) occluded = true;
      this.marker.setVisible(occluded);
      if (occluded) {
        this.marker.setPosition(this.x, this.sy - this.h * sc - 22 + Math.sin(performance.now() / 180) * 4);
        this.marker.setAlpha(0.75 + Math.sin(performance.now() / 140) * 0.25);
      }
    }
    if (this.aura) {
      this.aura.setPosition(this.x, groundY(this.y) + 2);
      this.aura.setSize(96 * sh, 26 * sh);
      this.aura.setStrokeStyle(2, 0x6fb8ff, 0.5);
    }
    this.setDepth();
  }

  /** 豆包：生成蓝色全息 AI 面板 */
  spawnHolo(x, y) {
    const s = this.scene;
    if (!s.textures.exists('holo')) return;
    const img = s.add.image(x, y, 'holo').setDepth(8800).setAlpha(0.9)
      .setFlipX(this.face < 0).setScale(0.5);
    s.tweens.add({ targets: img, scale: 1, alpha: 0, duration: 280, ease: 'Cubic.out', onComplete: () => img.destroy() });
  }

  /** 小浣熊：抽水浒卡 */
  drawCard() {
    const s = this.scene;
    const names = ['武松', '林冲', '李逵', '鲁智深', '燕青', '花荣', '张顺', '时迁'];
    const name = names[(Math.random() * names.length) | 0];
    const x = this.x + this.face * 40, y = this.sy - this.h * 0.7;
    if (s.textures.exists('card')) {
      const c = s.add.image(x, y, 'card').setDepth(8900).setScale(0.4).setAlpha(0).setAngle(-18);
      s.tweens.add({ targets: c, y: y - 60, scale: 1.1, alpha: 1, angle: 6, duration: 260, ease: 'Back.out' });
      s.tweens.add({ targets: c, alpha: 0, y: y - 110, delay: 900, duration: 300, onComplete: () => c.destroy() });
    }
    s.fx.ring(x, y, 12, 70, 0xffe08a, 0.35, 3);
    return name;
  }

  /** 捧腹大笑：奶娃播原作大笑帧，其他人做弹跳笑 + 专属台词 */
  laugh() {
    if (this.dead || this.state === 'laugh') return;
    this.state = 'laugh';
    this.stateT = 0;
    this.vx = 0; this.vy = 0;
    audio.sfx('sfx_laugh', { volume: 0.7 });
    if (this.charId === 'naowa' && this.sprite && this.sprite.anims) {
      this.sprite.play('hero-laugh');
    } else if (this.sprite) {

    }
    const line = this.charId === 'thanos' ? '你扎啤吧' : this.charId === 'doubao' ? '哈哈哈哈哈' : '哈哈哈';
    const color = this.charId === 'thanos' ? '#e0c3ff' : '#ffe9a8';
    const box = this.scene.add.text(this.x, this.sy - this.h * 1.15, line, {
      fontFamily: 'system-ui, "Microsoft YaHei", sans-serif',
      fontSize: '30px', fontStyle: 'bold', color,
      stroke: '#241a36', strokeThickness: 6,
    }).setOrigin(0.5).setDepth(9500).setScale(0.6);
    this.scene.tweens.add({ targets: box, scale: 1, duration: 160, ease: 'Back.out' });
    this.scene.tweens.add({
      targets: box, y: box.y - 46, alpha: 0, delay: 900, duration: 320,
      onComplete: () => box.destroy(),
    });
    this.scene.fx.ring(this.x, this.sy - this.h * 0.45, 16, 90, this.charId === 'thanos' ? 0xb07cff : 0xffe08a, 0.35, 3);
    this.scene.time.delayedCall(1100, () => {
      if (this.state === 'laugh') {
        this.state = 'idle';
        if (this.charId === 'naowa' && this.sprite && this.sprite.anims) this.sprite.play('hero-idle');
      }
    });
  }

  // ---- 普攻 ----
  doAttack() {
    const a = this.char.atk;
    this.cd.atk = a.cd;
    this.atkT = 0.13;
    this.poseT = Math.max(this.poseT, 0.2);
    const handX = this.x + this.face * 26;
    const handY = this.sy - this.h * this.scale * 0.55;
    const handZ = (groundY(this.y) - handY) / scaleAt(this.y);
    if (a.kind === 'melee') {
      audio.synth('hit');
      this.scene.fx.muzzle(handX + this.face * 16, handY, 0xc58bff, 42);
      this.scene.fx.slash(handX + this.face * 52, handY, this.face > 0 ? 0 : Math.PI, 130, 0xffcc66);
      this.scene.fx.slash(handX + this.face * 42, handY - 18, this.face > 0 ? 0.18 : Math.PI - 0.18, 100, 0xffe9a8);
      const hits = this.scene.hitEnemiesBox(this.x + this.face * 40, this.y, a.range, a.dmg * this.atkMul, { knock: 180, attacker: this });
      if (hits) {
        this.scene.fx.impact(this.x + this.face * 70, this.sy - this.h * 0.5, this.face, 0xffd0a0, 1.15);
        this.scene.fx.hitstop(0.05);
        this.scene.fx.shake(160, 0.007);
      }
      this.setSpritePose('attack');
      this.scene.time.delayedCall(120, () => this.setSpritePose('idle'));
    } else if (a.kind === 'homing3') {
      audio.synth('shoot');
      for (let k = 0; k < a.count; k++) {
        this.scene.spawnProjectile({
          x: handX, y: this.y, z: handZ + 6 + k * 10,
          vx: this.face * a.speed * 0.8, vy: 0, vz: 0,
          dmg: a.dmg * this.atkMul, owner: 'player', kind: 'homing', r: a.r,
          life: 1.4, homing: true, src: this, color: 0x8fd0ff,
        });
      }
      this.scene.fx.muzzle(handX, handY, 0x8fd0ff, 34);
      this.spawnHolo(handX, handY);
      this.setSpritePose('attack');
      this.scene.time.delayedCall(160, () => this.setSpritePose('idle'));
    } else if (this.charId === 'raccoon') {
      audio.synth('shoot');
      this.scene.spawnProjectile({
        x: handX, y: this.y, z: handZ,
        vx: this.face * a.speed, vy: 0, vz: 0,
        dmg: a.dmg * this.atkMul, owner: 'player', kind: 'milk', r: 20, life: 1.1, src: this,
        tex: 'noodle', spin: 620,
      });
      this.scene.fx.muzzle(handX, handY, 0xf6d365, 26);
      this.scene.fx.spark(handX, handY, 0xf6d365, 5, 140);
      this.setSpritePose('attack');
      this.scene.time.delayedCall(110, () => this.setSpritePose('idle'));
    } else {
      audio.synth('shoot');
      this.scene.spawnProjectile({
        x: handX, y: this.y, z: handZ,
        vx: this.face * a.speed, vy: 0, vz: 0,
        dmg: a.dmg * this.atkMul, owner: 'player', kind: 'milk', r: a.r, life: 1.1, src: this,
      });
      this.scene.fx.muzzle(handX, handY, 0xfff0b0, 28);
      this.scene.fx.spark(handX, handY, 0xfff0b0, 4, 110);
      this.setSpritePose('attack');
      this.scene.time.delayedCall(100, () => this.setSpritePose('idle'));
    }
  }

  // ---- 技能1 ----
  doSkill1() {
    const s1 = this.char.s1;
    this.cd.s1 = s1.cd;
    if (s1.kind === 'dash') {
      this.state = 'dash'; this.stateT = 0; this.dashDur = s1.dur;
      const dirX = this.input.mx !== 0 ? this.input.mx : this.face;
      const dirY = this.input.my;
      if (Math.abs(dirX) > 0.1) this.face = Math.sign(dirX);
      const len = Math.hypot(dirX, dirY) || 1;
      const sp = s1.dist / s1.dur;
      this.vx = (dirX / len) * sp; this.vy = (dirY / len) * sp * 0.5;
      this.invuln = s1.iframes;
      this.dashFxT = 0;
      this.dashHits.clear();
      this.dashDmg = s1.dmg * this.skillDamage;
      this.dashKnock = s1.knock || 240;
      audio.synth('dash');
      this.scene.fx.dust(this.x, groundY(this.y), 10);
      this.scene.fx.ring(this.x, groundY(this.y), 10, 78, 0xffd84d, 0.3, 3);
      this.scene.fx.muzzle(this.x - this.face * 20, this.sy - this.h * this.scale * 0.45, 0xffd84d, 46);
    } else if (s1.kind === 'chargeAoe') {
      this.state = 'chargeAim'; this.stateT = 0; this.chargeT = 0;
      this.cd.s1 = s1.cd;
      audio.synth('shield');
      this.t = this.scene.time.addEvent({
        delay: 90, repeat: 10, callback: () => {
          this.scene.fx.ring(this.x, groundY(this.y), 14, 40 + this.chargeT * 110, 0x6fb8ff, 0.24, 2);
          this.scene.fx.spark(this.x + rand(-40, 40), this.sy - rand(20, 100), 0x8fd0ff, 2, 60);
        },
      });
      this.scene.fx.muzzle(this.x, this.sy - this.h * this.scale * 0.5, 0x8fd0ff, 40);
    } else if (s1.kind === 'beam') {
      this.poseT = Math.max(this.poseT, 0.5);
      audio.synth('beam');
      const len = s1.len;
      const x0 = this.x + this.face * 26;
      const y0 = this.sy - this.h * 0.52;
      const x1 = x0 + this.face * len;
      this.scene.fx.muzzle(x0, y0, 0xb07cff, 60);
      this.scene.fx.beam(x0, y0, x1, y0, 0xb07cff, 48, 0.28);
      this.scene.fx.ring(x0, y0, 16, 70, 0xd0aaff, 0.32, 3);
      const hits = this.scene.hitEnemiesBeam(this.x, this.y, this.face, len, s1.dmg * this.skillDamage, 40);
      for (let i = 1; i <= 6; i++) {
        this.scene.fx.spark(x0 + this.face * (len * i / 6), y0, 0xd0aaff, 2, 90);
      }
      if (hits) this.scene.fx.impact(x0 + this.face * len * 0.5, y0, this.face, 0xd0aaff, 1.2);
      this.scene.fx.flashScreen(0x9b6bff, 0.10, 0.16);
      this.scene.fx.shake(220, 0.009);
      this.scene.fx.punch(1.02, 170);
      this.scene.fx.hitstop(0.07);
    } else if (s1.kind === 'randomBuff') {
      this.poseT = Math.max(this.poseT, 0.55);
      audio.synth('card');
      const card = this.drawCard();
      const r = Math.random();
      let tip = '';
      if (r < 0.4) { this.buff = 'atk'; this.buffT = s1.dur; tip = '攻击强化'; }
      else if (r < 0.75) { this.buff = 'speed'; this.buffT = s1.dur; tip = '身法强化'; }
      else { this.hp = Math.min(this.maxHp, this.hp + 26); tip = '回血 26'; }
      this.scene.fx.banner('「' + card + '」' + tip + '！', { y: 300, size: 32, dur: 1.1 });
      this.scene.fx.ring(this.x, this.sy - this.h * 0.4, 20, 90, 0xffe08a, 0.35, 3);
      this.scene.fx.spark(this.x, this.sy - this.h * 0.7, 0xffe08a, 14, 220);
      for (let i = 0; i < 8; i++) {
        this.scene.fx.spark(this.x + rand(-60, 60), this.sy - rand(60, 160), 0xffd84d, 1, 60);
      }
    }
  }

  releaseCharge() {
    this.state = 'idle';
    this.poseT = Math.max(this.poseT, 0.35);
    const s1 = this.char.s1;
    const x = this.x, y = this.y;
    audio.synth('crit');
    const cy = groundY(y) - 24;
    this.scene.fx.muzzle(x, cy - 60, 0x8fd0ff, 70);
    this.scene.fx.flashScreen(0x8fd0ff, 0.18, 0.22);
    this.scene.fx.ring(x, cy, 20, s1.radius, 0x6fb8ff, 0.5, 8);
    this.scene.fx.ring(x, cy, 10, s1.radius * 0.6, 0xffffff, 0.3, 4);
    this.scene.fx.spark(x, cy, 0x9fd8ff, 22, 380);
    this.scene.fx.dust(x, groundY(y), 14);
    this.scene.fx.shake(300, 0.013);
    this.scene.hitEnemiesCircle(x, y, s1.radius, s1.dmg * this.skillDamage, { knock: 200 });
    this.scene.fx.hitstop(0.07);
  }

  // ---- 技能2 ----
  doSkill2() {
    const s2 = this.char.s2;
    this.cd.s2 = s2.cd;
    if (s2.kind === 'shield') {
      this.shieldT = s2.dur;
      this.poseT = Math.max(this.poseT, 0.5);
      audio.synth('shield');
      this.scene.fx.ring(this.x, this.sy - this.h * 0.4, 26, 90, 0xffe9a8, 0.38, 4);
      this.scene.fx.spark(this.x, this.sy - this.h * 0.5, 0xffe9a8, 12, 160);
      if (this.charId === 'naowa') this.sprite.play('hero-guard');
    } else if (s2.kind === 'decoy') {
      this.poseT = Math.max(this.poseT, 0.5);
      this.invuln = Math.max(this.invuln, s2.invuln);
      this.scene.spawnDecoy(this, s2.dur, s2.slow);
      audio.synth('dash');
      this.scene.fx.ring(this.x, this.sy - this.h * 0.4, 20, 120, 0x6fb8ff, 0.4, 4);
      this.scene.fx.flashScreen(0x6fb8ff, 0.10, 0.18);
    } else if (s2.kind === 'snap') {
      this.poseT = Math.max(this.poseT, 0.5);
      audio.synth('snap');
      this.scene.fx.slow(0.5);
      this.scene.fx.punch(1.05, 260);
      this.scene.fx.shake(460, 0.022);
      this.scene.fx.flashScreen(0x9b6bff, 0.34, 0.34);
      this.scene.fx.spark(this.x, this.sy - this.h * 0.5, 0xd0aaff, 28, 460);
      this.scene.fx.ring(this.x, this.sy - this.h * 0.4, 20, s2.radius, 0xb07cff, 0.55, 10);
      this.scene.time.delayedCall(90, () => this.scene.fx.ring(this.x, this.sy - this.h * 0.4, 20, s2.radius * 1.25, 0x9b6bff, 0.55, 5));
      this.scene.time.delayedCall(180, () => this.scene.fx.ring(this.x, this.sy - this.h * 0.4, 20, s2.radius * 1.5, 0x7a4bff, 0.6, 3));
      this.scene.fx.spark(this.x, this.sy - 40, 0xd0aaff, 30, 500);
      this.scene.fx.dust(this.x, groundY(this.y), 18);
      this.scene.hitEnemiesCircle(this.x, this.y, s2.radius, s2.dmg * this.skillDamage, { knock: s2.knock });
      this.scene.fx.hitstop(0.09);
    } else if (s2.kind === 'roll') {
      this.state = 'dash'; this.stateT = 0; this.dashDur = s2.dur;
      this.rollT = s2.dur; this.rollDur = s2.dur;
      const dirX = this.input.mx !== 0 ? this.input.mx : this.face;
      const dirY = this.input.my;
      if (Math.abs(dirX) > 0.1) this.face = Math.sign(dirX);
      const len = Math.hypot(dirX, dirY) || 1;
      const sp = s2.dist / s2.dur;
      this.vx = (dirX / len) * sp; this.vy = (dirY / len) * sp * 0.5;
      this.invuln = s2.iframes;
      this.dashFxT = 0;
      this.dashHits.clear();
      this.dashDmg = s2.dmg * this.skillDamage;
      this.dashKnock = 200;
      audio.synth('roll');
      this.scene.fx.dust(this.x, groundY(this.y), 10);
      this.scene.fx.ring(this.x, groundY(this.y), 12, 64, 0x9be36b, 0.28, 3);
    }
  }

  dashDamageCheck() {
    const list = this.scene.getTargets ? this.scene.getTargets(this) : this.scene.enemies;
    for (const e of list) {
      if (!e || e.dead || this.dashHits.has(e)) continue;
      if (Math.abs(e.y - this.y) > HIT_DY + 6) continue;
      if (Math.abs(e.x - this.x) < 62) {
        this.dashHits.add(e);
        const dir = Math.sign(e.x - this.x) || this.face;
        e.hurt(this.dashDmg, this, { knock: this.dashKnock, dir });
        this.scene.fx.impact(e.x, e.sy - e.h * 0.5, dir, this.rollT > 0 ? 0x9be36b : 0xfff0b0, 1.3);
        this.scene.fx.hitstop(0.06);
        this.scene.fx.shake(180, 0.008);
        this.scene.fx.punch(1.014, 130);
        audio.synth('crit');
      }
    }
  }

  hurt(dmg, src, opt = {}) {
    if (this.dead || this.invuln > 0) return false;
    let d = dmg;
    if (this.shieldT > 0) d *= (1 - this.char.s2.reduce);
    this.hp -= d;
    this.invuln = PHYS.iframeHurt;
    this.state = 'hurt'; this.stateT = 0;
    if (this.sprite) {
      this.sprite.setTint(0xff8a8a);
      this.scene.time.delayedCall(90, () => { if (this.sprite && this.sprite.active) this.sprite.clearTint(); });
    }
    this.scene.fx.number(this.x, this.sy - this.h * 0.8, Math.round(d), { color: '#ff8a8a' });
    this.scene.fx.flashScreen(0xff2a2a, 0.13, 0.16);
    this.scene.fx.shake(220, 0.01);
    this.scene.fx.hitstop(0.05);
    audio.synth('hurt');
    const dir = opt.dir ?? (src && src.x ? Math.sign(this.x - src.x) : -this.face);
    this.vx = (dir || 1) * 150; this.vy = 0;
    if (this.hp <= 0) {
      this.hp = 0;
      this.dead = true;
      this.state = 'dead';
      if (this.sprite) this.sprite.setAlpha(0.0001);
      this.scene.onPlayerDead && this.scene.onPlayerDead(this);
    }
    return true;
  }

  heal(n) { this.hp = Math.min(this.maxHp, this.hp + n); }
}

// ---------- 弹幕 ----------
export class Projectile {
  constructor(scene, cfg) {
    this.scene = scene;
    Object.assign(this, {
      x: cfg.x, y: cfg.y, z: cfg.z || 0, vx: cfg.vx || 0, vy: cfg.vy || 0, vz: cfg.vz || 0,
      dmg: cfg.dmg || 5, owner: cfg.owner || 'enemy', kind: cfg.kind || 'milk',
      r: cfg.r || 12, life: cfg.life || 2, homing: !!cfg.homing, slow: cfg.slow || 0,
      dead: false, hitSet: new Set(), target: cfg.target || null, targets: cfg.targets || null, gravity: cfg.gravity || 0,
      onLand: cfg.onLand || null, pierce: cfg.pierce || 0, color: cfg.color, spin: cfg.spin || 0,
      tex: cfg.tex,
    });
    const tex = this.tex || (scene.textures.exists('glow') ? 'glow' : 'px');
    const tint = this.color || (this.owner === 'player' ? 0xffe9a8 : 0xff8a6a);
    this.gfx = scene.add.image(this.x, 0, tex).setDepth(800).setTint(tint);
    this.gfx.setDisplaySize(this.r * 2.6, this.r * 2.6);
    this.gfx.setBlendMode(Phaser.BlendModes.ADD);
    this.trailImg = scene.add.image(this.x, 0, tex).setDepth(799).setTint(tint).setAlpha(0.32);
    this.trailImg.setDisplaySize(this.r * 3.4, this.r * 3.4);
    this.trailImg.setBlendMode(Phaser.BlendModes.ADD);
    this.trail = [];
    this.trailT = 0;
    this.spawnT = performance.now() / 1000;
  }

  get sy() { return groundY(this.y) - this.z * scaleAt(this.y); }

  update(dt) {
    if (this.dead) return;
    this.life -= dt;
    if (this.life <= 0) { this.pop(); return; }
    // 追踪
    if (this.homing && this.owner === 'player') {
      const list = this.scene.getProjectileTargets ? this.scene.getProjectileTargets(this) : this.scene.enemies;
      const targets = list.filter((e) => e && !e.dead && Math.abs(e.y - this.y) < 120);
      let t = targets[0];
      if (t) {
        const dy = t.y - this.y, dx = t.x - this.x;
        const len = Math.hypot(dx, dy) || 1;
        const sp = Math.hypot(this.vx, this.vy) || 600;
        this.vx += ((dx / len) * sp - this.vx) * Math.min(1, dt * 6);
        this.vy += ((dy / len) * sp * 0.6 - this.vy) * Math.min(1, dt * 6);
      }
    }
    if (this.gravity) this.vz -= 1800 * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.z += this.vz * dt;

    if (this.onLand && this.z <= 0 && this.vz < 0) {
      this.onLand(this);
      this.pop();
      return;
    }
    if (this.z < 0) this.z = 0;
    const W = (this.scene && this.scene.W) || 1280;
    if (this.x < -50 || this.x > W + 50 || this.y < 0 || this.y > 260) { this.pop(); return; }

    // 尾迹小光点
    this.trailT -= dt;
    if (this.trailT <= 0) {
      this.trailT = 0.03;
      const d = this.scene.add.image(this.x, this.sy, 'glow').setTint(this.color || (this.owner === 'player' ? 0xffe9a8 : 0xff8a6a)).setDepth(798)
        .setDisplaySize(this.r * 1.2, this.r * 1.2).setAlpha(0.5).setBlendMode(Phaser.BlendModes.ADD);
      this.scene.tweens.add({ targets: d, alpha: 0, displayWidth: 2, displayHeight: 2, duration: 220, onComplete: () => d.destroy() });
    }

    if (this.trailImg) {
      this.trailImg.x += (this.x - this.trailImg.x) * 0.55;
      this.trailImg.y += (this.sy - this.trailImg.y) * 0.55;
      this.trailImg.setDepth(100 + this.y + 5);
      this.trailImg.setAlpha(0.28 + Math.sin(performance.now() / 40) * 0.08);
    }
    this.gfx.setPosition(this.x, this.sy);
    this.gfx.setDepth(100 + this.y + 6);
    if (this.spin) this.gfx.angle += this.spin * dt;
    else this.gfx.setScale(this.gfx.scaleX + Math.sin(performance.now() / 60) * 0.02);
    // 命中：决斗场等显式目标
    if (this.targets && this.targets.length) {
      for (const t of this.targets) {
        if (!t || t.dead || this.hitSet.has(t)) continue;
        if (Math.abs(t.y - this.y) > HIT_DY) continue;
        if (Math.abs(t.x - this.x) < this.r + (t.hitW || 26) * 0.5) {
          this.hitSet.add(t);
          t.hurt(this.dmg, this, { proj: true });
          if (this.scene.registerHit) this.scene.registerHit();
          this.scene.fx.impact(this.x, this.sy - 30, Math.sign(this.vx) || 1, this.owner === 'player' ? 0xfff0b0 : 0xff8a6a, 0.9);
          if (this.pierce > 0) { this.pierce--; } else { this.pop(); return; }
        }
      }
    }
    // 命中（含 Boss）
    if (this.owner === 'player') {
      const list = this.scene.getProjectileTargets ? this.scene.getProjectileTargets(this) : this.scene.enemies;
      for (const e of list) {
        if (!e) continue;
        if (e.dead || this.hitSet.has(e)) continue;
        if (Math.abs(e.y - this.y) > HIT_DY) continue;
        if (Math.abs(e.x - this.x) < this.r + e.hitW * 0.5) {
          const blocked = e.onProjectileHit && e.onProjectileHit(this);
          if (blocked) { this.pop(); return; }
          this.hitSet.add(e);
          e.hurt(this.dmg, this, { proj: true });
          if (this.scene.registerHit) this.scene.registerHit();
          this.scene.fx.impact(this.x, this.sy - 30, Math.sign(this.vx) || 1, 0xfff0b0, 1.0);
          if (this.pierce > 0) { this.pierce--; } else { this.pop(); return; }
        }
      }
    } else {
      const p = this.scene.player;
      if (p && !p.dead && !this.hitSet.has(p)) {
        if (Math.abs(p.y - this.y) < HIT_DY && Math.abs(p.x - this.x) < this.r + 26) {
          this.hitSet.add(p);
          p.hurt(this.dmg, this);
          if (this.slow) { p.slowT = this.slow * 2; }
          this.pop();
        }
      }
    }
  }

  pop() {
    if (this.dead) return;
    this.dead = true;
    this.scene.fx.spark(this.x, this.sy, this.owner === 'player' ? 0xfff0b0 : 0xff8a6a, 5, 120);
    if (this.trailImg && this.trailImg.active) {
      const tg = this.trailImg;
      this.scene.tweens.add({ targets: tg, alpha: 0, duration: 120, onComplete: () => tg.destroy() });
      this.trailImg = null;
    }
    if (this.gfx && this.gfx.active) {
      const g = this.gfx;
      this.scene.tweens.add({ targets: g, alpha: 0, scale: g.scale * 1.8, duration: 90, onComplete: () => g.destroy() });
    }
    this.gfx = null;
  }
}

// ---------- 敌人 ----------
export class Enemy extends Entity {
  constructor(scene, type, opts = {}) {
    super(scene);
    this.type = type;
    this.cfg = opts.cfg;
    this.x = opts.x;
    this.y = opts.y ?? rand(90, 200);
    this.h = this.cfg.h;
    this.maxHp = opts.hp ?? this.cfg.hp;
    this.hp = this.maxHp;
    this.hitW = this.cfg.h * 0.55;
    this.state = 'spawn';
    this.stateT = 0;
    this.atkCd = rand(0.5, 1.4);
    this.spawnT = 0.45;
    this.flashT = 0;
    this.slowT = 0;
    this.minion = !!opts.minion;
    this.buffT = 0;
    this.hidden = type === 'mimic';
    const s = scene;
    this.sprite = s.add.image(this.x, 0, this.artKey()).setOrigin(0.5, 1);
    this.sprite.setAlpha(type === 'mimic' ? 0 : 0);
    this.baseH = (this.sprite && this.sprite.height) || 200;
    this.shadow = s.add.ellipse(this.x, 0, 60, 14, 0x000000, 0.26);
    this.setDepth();
    if (type === 'mimic') {
      this.crateSprite = s.add.image(this.x, 0, 'e_crate').setOrigin(0.5, 1);
      this.crateBaseH = this.crateSprite.height;
    }
  }

  artKey() {
    const art = this.cfg.art;
    return 'e_' + art;
  }

  get sy() { return groundY(this.y) - this.z * scaleAt(this.y); }

  onProjectileHit(p) {
    // 盾卫正面挡弹
    if (this.cfg.behavior === 'shield') {
      const fromFront = (p.vx > 0 && this.face < 0) || (p.vx < 0 && this.face > 0);
      if (fromFront) {
        this.scene.fx.spark(p.x, p.sy, 0x9fd8ff, 8, 140);
        audio.synth('shield');
        return true;
      }
    }
    return false;
  }

  update(dt) {
    if (this.dead) return;
    this.stateT += dt;
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0 && this.sprite) this.sprite.clearTint(); }
    if (this.slowT > 0) this.slowT -= dt;
    this.atkCd -= dt;

    const p = this.scene.player;
    const sc = this.scale;

    if (this.state === 'spawn') {
      this.spawnT -= dt;
      if (this.sprite) this.sprite.setAlpha(1);
      if (this.spawnT <= 0) this.state = 'idle';
      this.draw();
      return;
    }
    if (this.state === 'die') {
      if (this.sprite) { this.sprite.setAlpha(Math.max(0, this.sprite.alpha - dt * 3)); }
      if (this.shadow) this.shadow.setAlpha(Math.max(0, this.shadow.alpha - dt * 2));
      this.draw();
      return;
    }

    const dx = p ? p.x - this.x : 0;
    const dy = p ? p.y - this.y : 0;
    this.face = dx >= 0 ? 1 : -1;
    const dist = Math.hypot(dx, dy);
    const slowK = this.slowT > 0 ? 0.5 : 1;

    switch (this.cfg.behavior) {
      case 'chase': {
        if (dist > this.cfg.range) this.moveToward(dx, dy, this.cfg.speed * slowK, dt);
        else if (this.atkCd <= 0) this.meleeAttack();
        break;
      }
      case 'ranged': {
        if (dist < this.cfg.range * 0.55) this.moveToward(-dx, -dy, this.cfg.speed * slowK * 0.7, dt);
        else if (dist > this.cfg.range) this.moveToward(dx, dy, this.cfg.speed * slowK, dt);
        if (this.atkCd <= 0 && Math.abs(dy) < 140) this.shoot();
        break;
      }
      case 'lob': {
        if (dist > this.cfg.range) this.moveToward(dx, dy, this.cfg.speed * slowK, dt);
        if (this.atkCd <= 0) this.lob();
        break;
      }
      case 'shield': {
        if (dist > this.cfg.range) this.moveToward(dx, dy, this.cfg.speed * slowK, dt);
        else if (this.atkCd <= 0) this.meleeAttack();
        break;
      }
      case 'dash': {
        if (this.state === 'windup') {
          if (this.stateT > 0.4) {
            this.state = 'dashing'; this.stateT = 0;
            const l = Math.hypot(dx, dy) || 1;
            this.vx = (dx / l) * 520; this.vy = (dy / l) * 380;
          }
        } else if (this.state === 'dashing') {
          this.x += this.vx * dt; this.y += this.vy * dt; this.vx *= 0.94; this.vy *= 0.94;
          if (p && Math.abs(p.y - this.y) < HIT_DY && Math.abs(p.x - this.x) < 54) {
            p.hurt(this.cfg.dmg, this); this.state = 'idle'; this.atkCd = this.cfg.atkCd;
          }
          if (this.stateT > 0.4) { this.state = 'idle'; this.atkCd = this.cfg.atkCd; }
        } else if (this.atkCd <= 0 && dist < 340) {
          this.state = 'windup'; this.stateT = 0; this.scene.fx.banner('!', { y: this.sy - this.h * 1.2, size: 30, dur: 0.4, color: '#ff6a6a' });
        } else this.moveToward(dx, dy, this.cfg.speed * 0.6 * slowK, dt);
        break;
      }
      case 'slam': {
        if (dist > this.cfg.range) this.moveToward(dx, dy, this.cfg.speed * slowK, dt);
        else if (this.atkCd <= 0) this.slamTelegraph();
        break;
      }
      case 'ambush': {
        if (!this.hidden) {
          if (dist > this.cfg.range) this.moveToward(dx, dy, 120 * slowK, dt);
          else if (this.atkCd <= 0) this.meleeAttack();
        }
        break;
      }
      case 'buffer': {
        if (dist < 260) this.moveToward(-dx, -dy, this.cfg.speed * slowK, dt);
        else if (dist > this.cfg.range) this.moveToward(dx, dy, this.cfg.speed * slowK, dt);
        if (this.atkCd <= 0) this.buffAllies();
        break;
      }
      case 'jump': {
        if (this.atkCd <= 0) {
          this.atkCd = this.cfg.atkCd;
          this.scene.fx.banner('!', { y: this.sy - this.h * 1.2, size: 26, dur: 0.3, color: '#ff6a6a' });
          const t = this.scene.time.delayedCall(320, () => {
            this.scene.spawnProjectile({ x: p.x, y: p.y, z: 140, vx: 0, vy: 0, vz: -80, dmg: this.cfg.dmg, owner: 'enemy', kind: 'lob', r: 14, gravity: true, color: 0xffa24a });
          });
        }
        break;
      }
    }

    // 朝玩家攻击判定（近战型）
    this.x = clamp(this.x, 40, ((this.scene && this.scene.W) || 1280) - 40);
    this.y = clamp(this.y, DEPTH_MIN + 2, DEPTH_MAX - 2);
    this.draw();
  }

  moveToward(dx, dy, sp, dt) {
    const l = Math.hypot(dx, dy);
    if (l < 1) return;
    this.x += (dx / l) * sp * dt;
    this.y += (dy / l) * sp * dt * 0.6;
  }

  meleeAttack() {
    this.atkCd = this.cfg.atkCd;
    const p = this.scene.player;
    if (!p || p.dead) return;
    const inRange = Math.abs(p.y - this.y) < HIT_DY && Math.abs(p.x - this.x) < this.cfg.range + 30;
    this.scene.fx.flash(this.sprite, 0.12, 0xffffff);
    if (inRange) {
      p.hurt(this.cfg.dmg, this);
      this.scene.fx.spark(p.x, p.sy - 40, 0xff6a6a, 8, 180);
    }
  }

  shoot() {
    this.atkCd = this.cfg.atkCd;
    const p = this.scene.player;
    if (!p) return;
    const sx = this.x + this.face * 20;
    const sy = this.sy - this.h * 0.6;
    this.scene.spawnProjectile({
      x: sx, y: this.y, z: this.sy - sy, vx: this.face * this.cfg.projSpeed, vy: 0,
      dmg: this.cfg.dmg, owner: 'enemy', kind: 'enemy', r: 13, life: 2.2,
      color: this.cfg.projColor || 0xb07cff, slow: this.cfg.slow || 0,
    });
    this.scene.fx.spark(sx, sy, 0xb07cff, 4, 90);
  }

  lob() {
    this.atkCd = this.cfg.atkCd;
    const p = this.scene.player;
    if (!p) return;
    const tx = p.x + rand(-40, 40), ty = p.y;
    this.scene.fx.ring(tx, groundY(ty), 10, 56, 0xff5a5a, 0.5, 2);
    this.scene.time.delayedCall(520, () => {
      if (this.dead) return;
      this.scene.spawnProjectile({
        x: tx, y: ty, z: 220, vx: 0, vy: 0, vz: -40, dmg: this.cfg.dmg, owner: 'enemy',
        kind: 'bomb', r: 20, gravity: true, color: 0xff5a5a,
        onLand: (proj) => { this.scene.explodeAoe(proj.x, proj.y, 70, this.cfg.dmg * 0.8, this.cfg.dmg, this); },
      });
    });
  }

  slamTelegraph() {
    this.atkCd = this.cfg.atkCd;
    const p = this.scene.player;
    if (!p) return;
    const tx = this.x, ty = this.y;
    this.scene.fx.ring(tx, groundY(ty), 20, 120, 0xff5a5a, 0.7, 4);
    this.scene.time.delayedCall(700, () => {
      if (this.dead) return;
      this.scene.fx.shake(300, 0.012);
      this.scene.fx.spark(tx, groundY(ty), 0xffa24a, 14, 300);
      this.scene.explodeAoe(tx, ty, 110, this.cfg.dmg, this.cfg.dmg, this);
      audio.synth('boom');
    });
  }

  buffAllies() {
    this.atkCd = this.cfg.atkCd;
    this.scene.fx.ring(this.x, groundY(this.y), 20, 180, 0x9be36b, 0.5, 3);
    for (const e of this.scene.enemies) {
      if (e === this || e.dead) continue;
      if (Math.abs(e.x - this.x) < 210) {
        e.buffT = 4;
        e.flashT = 0.2;
        if (e.sprite) e.sprite.setTint(0x9be36b);
      }
    }
  }

  reveal() {
    if (this.type !== 'mimic' || !this.hidden) return;
    this.hidden = false;
    if (this.crateSprite) { this.crateSprite.destroy(); this.crateSprite = null; }
    if (this.sprite) { this.sprite.setAlpha(1); this.sprite.setTint(0xff8a8a); this.flashT = 0.2; }
    this.scene.fx.ring(this.x, groundY(this.y), 10, 60, 0xff8a8a, 0.3, 3);
  }

  draw() {
    if (!this.sprite) return;
    const sc = this.scale;
    this.sprite.setPosition(this.x, this.sy);
    const k = (this.h * sc) / (this.baseH || 200);
    this.sprite.setScale(Math.abs(k), Math.abs(k));
    this.sprite.setFlipX(this.face < 0);
    if (this.state === 'windup' || this.buffT > 0) {
      this.sprite.setAlpha(0.85 + Math.sin(this.stateT * 30) * 0.15);
    }
    this.shadow.setPosition(this.x, groundY(this.y) + 2);
    this.shadow.setSize(70 * sc, 16 * sc);
    if (this.crateSprite) {
      this.crateSprite.setPosition(this.x, groundY(this.y));
      this.crateSprite.setScale((70 * sc) / (this.crateBaseH || 70));
      this.crateSprite.setDepth(101 + this.y);
    }
    this.setDepth();
  }

  hurt(dmg, src, opt = {}) {
    if (this.dead || this.state === 'die') return;
    let d = dmg;
    const p = this.scene.player;
    if (this.cfg.behavior === 'shield' && p && src && src.constructor && src.constructor.name === 'Projectile') {
      const fromFront = (p.x < this.x && this.face < 0) || (p.x > this.x && this.face > 0);
      if (fromFront) d *= 0.2;
    }
    this.hp -= d;
    this.flashT = 0.09;
    if (this.sprite) this.sprite.setTint(0xff9a9a);
    this.scene.fx.number(this.x, this.sy - this.h * 0.9, Math.round(d), { crit: d > 20 });
    this.scene.fx.impact(this.x, this.sy - this.h * 0.5, (src && src.x ? Math.sign(this.x - src.x) : 1) || 1, 0xfff0b0, d > 20 ? 1.35 : 0.9);
    if (opt.knock) {
      const dir = opt.dir ?? (src && src.x ? Math.sign(this.x - src.x) : 1);
      this.x += dir * 26;
      this.hurtT = 0.12;
    }
    if (this.hp <= 0) this.die();
    else if (this.hidden) this.reveal();
  }

  die() {
    if (this.state === 'die') return;
    this.state = 'die';
    this.dead = true;
    if (this.crateSprite) { this.crateSprite.destroy(); this.crateSprite = null; }
    this.scene.fx.spark(this.x, this.sy - this.h * 0.5, 0xffd84d, 12, 240);
    this.scene.fx.ring(this.x, this.sy - this.h * 0.4, 10, 70, 0xffd84d, 0.3, 3);
    this.scene.onEnemyKilled && this.scene.onEnemyKilled(this);
    this.scene.time.delayedCall(650, () => this.destroy());
    if (this.sprite) {
      this.scene.tweens.add({ targets: this.sprite, alpha: 0, scaleY: this.sprite.scaleY * 0.85, duration: 600 });
    }
    if (this.shadow) this.scene.tweens.add({ targets: this.shadow, alpha: 0, duration: 500 });
  }
}

// ---------- Boss ----------
export class Boss extends Entity {
  constructor(scene, key, cfg, opts = {}) {
    super(scene);
    this.key = key;
    this.cfg = cfg;
    this.x = opts.x ?? 980;
    this.y = opts.y ?? 150;
    this.h = cfg.h;
    this.maxHp = cfg.hp;
    this.hp = cfg.hp;
    this.phase = 1;
    this.state = 'intro';
    this.stateT = 0;
    this.atkCd = 2.2;
    this.hitW = cfg.h * 0.6;
    this.flashT = 0;
    this.art = cfg.art;
    const s = scene;
    this.sprite = s.add.image(this.x, 0, this.artKey()).setOrigin(0.5, 1).setAlpha(0);
    this.baseH = (this.sprite && this.sprite.height) || 640;
    this.shadow = s.add.ellipse(this.x, 0, 180, 40, 0x000000, 0.32);
    this.setDepth();
    this.introCountdown = 1.4;
    if (key === 'penguin') audio.sfx('sfx_penguin_rage', { volume: 0.5 });
  }

  artKey() {
    const genKey = this.phase === 2 ? `boss_${this.key}_p2` : `boss_${this.key}`;
    if (this.scene.textures.exists(genKey)) return genKey;
    const bid = this.phase === 2 && this.cfg.art2 ? this.cfg.art2 : this.cfg.art;
    if (this.scene.textures.exists('b_' + bid)) return 'b_' + bid;
    return 'b_boss';
  }

  get sy() { return groundY(this.y) - this.z * scaleAt(this.y); }

  update(dt) {
    if (this.dead) return;
    this.stateT += dt;
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0 && this.sprite) this.sprite.clearTint(); }
    if (this.state === 'intro') {
      if (this.sprite) this.sprite.setAlpha(Math.min(1, this.stateT / 0.5));
      if (this.stateT > this.introCountdown) {
        this.state = 'idle';
        this.onPhase();
      }
      this.draw();
      return;
    }
    if (this.state === 'dying') { this.draw(); return; }

    const p = this.scene.player;
    if (!p || p.dead) { this.draw(); return; }
    this.face = p.x >= this.x ? 1 : -1;
    this.atkCd -= dt;

    // 阶段切换
    if (this.phase === 1 && this.hp <= this.maxHp * 0.5 && this.cfg.art2) {
      this.phase = 2;
      this.state = 'phase';
      this.stateT = 0;
      this.atkCd = 1.6;
      if (this.sprite) { this.sprite.setTexture(this.artKey()); }
      this.scene.fx.banner('第二形态！', { y: 220, color: '#ff8a8a', size: 48, dur: 1.2 });
      this.scene.fx.shake(400, 0.02);
      audio.sfx('sfx_penguin_rage', { volume: 0.7 });
      return;
    }
    if (this.state === 'phase') {
      if (this.sprite) this.sprite.setAlpha(0.6 + Math.sin(this.stateT * 30) * 0.4);
      if (this.stateT > 1.2) { this.state = 'idle'; if (this.sprite) this.sprite.setAlpha(1); }
      this.draw();
      return;
    }

    if (this.state === 'idle') {
      this.moveToward(p, dt);
      if (this.atkCd <= 0) this.choosePattern(p);
    } else if (this.state === 'windup') {
      if (this.stateT >= this.windupDur) this.executePattern(p);
    }
    this.x = clamp(this.x, 120, ((this.scene && this.scene.W) || 1280) - 120);
    this.y = clamp(this.y, DEPTH_MIN + 8, DEPTH_MAX - 8);
    this.draw();
  }

  moveToward(p, dt) {
    const dx = p.x - this.x, dy = p.y - this.y;
    const dist = Math.abs(dx);
    const sp = this.phase === 2 ? 120 : 80;
    if (dist > 300) this.x += Math.sign(dx) * sp * dt;
    if (Math.abs(dy) > 50) this.y += Math.sign(dy) * 42 * dt;
  }

  choosePattern(p) {
    this.state = 'windup';
    this.stateT = 0;
    this.windupDur = this.phase === 2 ? 0.5 : 0.7;
    const pool = this.cfg.patterns;
    this.pattern = pool[(Math.random() * pool.length) | 0];
    this.atkCd = (this.phase === 2 ? rand(1.4, 2.2) : rand(2.0, 3.0));
    this.scene.fx.banner('!', { y: this.sy - this.h * 1.1, size: 34, dur: 0.5, color: '#ff6a6a' });
    if (this.sprite) this.sprite.setTint(0xffc0c0);
    this.flashT = 0.5;
  }

  executePattern(p) {
    this.state = 'idle';
    if (this.sprite) { this.sprite.clearTint(); }
    const scene = this.scene;
    const spd = this.phase === 2 ? 1.25 : 1;
    const dmg = Math.round((this.phase === 2 ? 14 : 11) * (this.scene.dmgScale || 1));
    switch (this.pattern) {
      case 'charge': {
        const dx = p.x - this.x, dy = p.y - this.y;
        const l = Math.hypot(dx, dy) || 1;
        const t = scene.time.addEvent({
          delay: 16, repeat: 26, callback: () => {
            this.x += (dx / l) * 18 * spd; this.y += (dy / l) * 10 * spd;
            if (Math.abs(p.y - this.y) < HIT_DY && Math.abs(p.x - this.x) < 90) p.hurt(dmg, this);
          },
        });
        scene.fx.ring(this.x, groundY(this.y), 20, 90, 0xff8a8a, 0.4, 4);
        break;
      }
      case 'slam': {
        const tx = this.x, ty = this.y;
        scene.fx.ring(tx, groundY(ty), 20, 170, 0xff5a5a, 0.6, 5);
        scene.time.delayedCall(420, () => {
          if (this.dead) return;
          scene.fx.shake(360, 0.016);
          audio.synth('boom');
          scene.fx.spark(tx, groundY(ty), 0xffa24a, 20, 380);
          scene.explodeAoe(tx, ty, 160, dmg + 2, dmg + 2, this);
        });
        break;
      }
      case 'minions': {
        for (let i = 0; i < 2; i++) {
          scene.spawnEnemy(this.key === 'penguin' ? 'penguin' : 'chaser', { x: this.x + rand(-80, 80), y: this.y + rand(-40, 40), minion: true });
        }
        scene.fx.banner('叫小弟！', { y: this.sy - this.h - 20, size: 28, dur: 0.8 });
        break;
      }
      case 'volley': {
        for (let i = -1; i <= 1; i++) {
          scene.spawnProjectile({ x: this.x + this.face * 40, y: this.y, z: 30, vx: this.face * 420, vy: i * 90, dmg, owner: 'enemy', kind: 'enemy', r: 14, color: 0xffb04a });
        }
        audio.synth('shoot');
        break;
      }
      case 'advance': {
        const t = scene.time.addEvent({
          delay: 16, repeat: 40, callback: () => {
            this.x += Math.sign(p.x - this.x) * 7 * spd;
            if (Math.abs(p.y - this.y) < HIT_DY && Math.abs(p.x - this.x) < 90) p.hurt(dmg, this);
          },
        });
        break;
      }
      case 'quake': {
        for (let i = 0; i < 3; i++) {
          scene.time.delayedCall(i * 220, () => {
            scene.fx.ring(this.x, groundY(this.y), 20, 260, 0xff8a4a, 0.4, 4);
            if (Math.abs(p.y - this.y) < 70) p.hurt(dmg, this);
            scene.fx.shake(180, 0.008);
            audio.synth('boom');
          });
        }
        break;
      }
      case 'axe': {
        for (let i = 0; i < 2; i++) {
          scene.fx.slash(this.x + this.face * 90, groundY(this.y) - 60 + i * 50, this.face > 0 ? 0 : Math.PI, 220, 0xffc06a, 0.3);
          if (Math.abs(p.y - this.y) < HIT_DY && Math.abs(p.x - this.x) < 200) p.hurt(dmg + 2, this);
        }
        scene.fx.shake(220, 0.01);
        audio.sfx('sfx_penguin_rage', { volume: 0.4 });
        break;
      }
      case 'dash': {
        const dir = Math.sign(p.x - this.x) || 1;
        const t = scene.time.addEvent({
          delay: 16, repeat: 20, callback: () => {
            this.x += dir * 30 * spd;
            if (Math.abs(p.y - this.y) < HIT_DY && Math.abs(p.x - this.x) < 100) p.hurt(dmg, this);
          },
        });
        break;
      }
      case 'alarm': {
        const n = this.phase === 2 ? 12 : 8;
        for (let i = 0; i < n; i++) {
          const a = (Math.PI * 2 * i) / n;
          scene.spawnProjectile({
            x: this.x, y: this.y, z: 60, vx: Math.cos(a) * 300, vy: Math.sin(a) * 150,
            dmg, owner: 'enemy', kind: 'enemy', r: 14, life: 2.4, color: 0xffd84d,
          });
        }
        audio.synth('ui');
        scene.fx.ring(this.x, groundY(this.y), 20, 140, 0xffd84d, 0.4, 4);
        break;
      }
      case 'summon': {
        for (let i = 0; i < 3; i++) scene.spawnEnemy('chaser', { x: this.x + rand(-100, 100), y: this.y + rand(-50, 50) });
        scene.fx.banner('早八大军！', { y: this.sy - this.h - 20, size: 28, dur: 0.9 });
        break;
      }
      case 'finale': {
        for (let i = 0; i < 6; i++) {
          scene.time.delayedCall(i * 180, () => {
            scene.fx.ring(this.x + rand(-200, 200), groundY(rand(120, 220)), 20, 120, 0xff5a5a, 0.5, 4);
            scene.fx.shake(200, 0.01);
          });
        }
        break;
      }
    }
  }

  onPhase() {
    this.scene.onBossStart && this.scene.onBossStart(this);
    this.scene.fx.banner(this.cfg.intro, { y: 200, color: '#ffe9a8', size: 34, dur: 1.4 });
  }

  draw() {
    if (!this.sprite) return;
    const sc = this.scale * (this.phase === 2 ? 1.04 : 1);
    this.sprite.setPosition(this.x, this.sy);
    const k = (this.h * sc) / (this.baseH || 200);
    this.sprite.setScale(Math.abs(k), Math.abs(k));
    this.sprite.setFlipX(this.face < 0);
    this.shadow.setPosition(this.x, groundY(this.y) + 2);
    this.shadow.setSize(160 * sc, 34 * sc);
    this.setDepth();
  }

  hurt(dmg, src, opt = {}) {
    if (this.dead || this.state === 'intro' || this.state === 'dying') return;
    this.hp -= dmg;
    this.flashT = 0.08;
    if (this.sprite) this.sprite.setTint(0xff9a9a);
    this.scene.fx.number(this.x, this.sy - this.h * 0.9, Math.round(dmg), { crit: dmg > 22 });
    this.scene.fx.impact(this.x, this.sy - this.h * 0.45, (src && src.x ? Math.sign(this.x - src.x) : 1) || 1, 0xffd0d0, dmg > 22 ? 1.5 : 1);
    if (this.hp <= 0) this.die();
  }

  die() {
    if (this.state === 'dying') return;
    this.state = 'dying';
    this.dead = true;
    this.scene.fx.slow(0.8);
    this.scene.fx.shake(600, 0.02);
    this.scene.fx.spark(this.x, this.sy - this.h * 0.5, 0xffd84d, 36, 520);
    audio.sfx('sfx_penguin_death', { volume: 0.8 });
    this.scene.time.delayedCall(900, () => {
      if (this.sprite) this.sprite.setAlpha(0.0001);
    });
    this.scene.onBossDead && this.scene.onBossDead(this);
  }
}

// ---------- 拾取物 ----------
export class Pickup {
  constructor(scene, x, y, kind = 'coin', value = 1) {
    this.scene = scene;
    this.x = x; this.y = y; this.kind = kind; this.value = value;
    this.dead = false;
    this.t = 0;
    if (kind === 'coin') {
      this.gfx = scene.add.circle(x, groundY(y) - 26, 9, 0xffd84d).setStrokeStyle(2, 0xb88b2a, 0.9);
    } else {
      this.gfx = scene.add.image(x, groundY(y) - 30, 'item_can').setDisplaySize(30, 30);
    }
    this.gfx.setDepth(100 + y + 4);
  }
  update(dt) {
    if (this.dead) return;
    this.t += dt;
    const p = this.scene.player;
    if (p && !p.dead) {
      const dx = p.x - this.x, dy = p.y - this.y;
      const d = Math.hypot(dx, dy);
      if (d < 90) { this.x += dx * dt * 8; this.y += dy * dt * 6; }
      if (d < 30) {
        this.dead = true;
        this.gfx.destroy();
        if (this.kind === 'coin') { this.scene.addCoin(this.value); audio.synth('pickup'); }
        else { p.heal(30); this.scene.fx.banner('+30', { y: 300, size: 28, color: '#9be36b', dur: 0.6 }); audio.synth('pickup'); }
        return;
      }
    }
    this.gfx.setPosition(this.x, groundY(this.y) - 26 + Math.sin(this.t * 4) * 5);
  }
}














