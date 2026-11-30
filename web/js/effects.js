// ===== 打击感：顿帧 / 震屏 / 闪白 / 飘字 / 粒子 =====
import { DESIGN_W, DESIGN_H } from './config.js';

export class FX {
  constructor(scene) {
    this.scene = scene;
    this.freeze = 0;
    this.slowmo = 0;
    this.timeScale = 1;
    this.particles = [];
    this.nums = [];
    this.rings = [];
  }

  init() {
    const s = this.scene;
    if (!s.textures.exists('px')) {
      const g = s.make.graphics({ x: 0, y: 0, add: false });
      g.fillStyle(0xffffff, 1);
      g.fillRect(0, 0, 4, 4);
      g.generateTexture('px', 4, 4);
      g.destroy();
    }
    // 柔和光斑（弹幕/光效）
    if (!s.textures.exists('glow')) {
      const size = 64;
      const tex = s.textures.createCanvas('glow', size, size);
      const ctx = tex.getContext();
      const grd = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
      grd.addColorStop(0, 'rgba(255,255,255,1)');
      grd.addColorStop(0.35, 'rgba(255,255,255,0.85)');
      grd.addColorStop(0.7, 'rgba(255,255,255,0.25)');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grd;
      ctx.fillRect(0, 0, size, size);
      tex.refresh();
    }
    // 干脆面袋子（小浣熊普攻）
    if (!s.textures.exists('noodle')) {
      const tex = s.textures.createCanvas('noodle', 64, 64);
      const c = tex.getContext();
      c.clearRect(0, 0, 64, 64);
      c.save();
      c.translate(32, 34);
      c.fillStyle = '#f6d365';
      c.strokeStyle = '#8a5a12';
      c.lineWidth = 3;
      c.beginPath();
      c.moveTo(-18, -16); c.lineTo(18, -16); c.lineTo(14, 22); c.lineTo(-14, 22); c.closePath();
      c.fill(); c.stroke();
      // 锯齿封口
      c.beginPath();
      for (let i = -18; i <= 18; i += 6) { c.lineTo(i, -16 - ((i / 6) % 2 === 0 ? 5 : 0)); }
      c.strokeStyle = '#8a5a12'; c.lineWidth = 2.4; c.stroke();
      // 标签
      c.fillStyle = '#e2493d';
      c.fillRect(-13, -6, 26, 13);
      c.fillStyle = '#fff3d6';
      c.font = 'bold 9px sans-serif'; c.textAlign = 'center';
      c.fillText('干脆面', 0, 4);
      c.restore();
      tex.refresh();
    }
    // 水浒卡（小浣熊抽卡）
    if (!s.textures.exists('card')) {
      const tex = s.textures.createCanvas('card', 48, 64);
      const c = tex.getContext();
      c.fillStyle = '#f7ecd2'; c.strokeStyle = '#8f2f2a'; c.lineWidth = 3;
      c.beginPath(); c.roundRect ? c.roundRect(2, 2, 44, 60, 6) : c.rect(2, 2, 44, 60); c.fill(); c.stroke();
      c.fillStyle = '#8f2f2a'; c.font = 'bold 16px serif'; c.textAlign = 'center';
      c.fillText('水', 14, 26); c.fillText('浒', 34, 26);
      c.strokeStyle = 'rgba(143,47,42,.45)'; c.lineWidth = 1.5;
      c.beginPath(); c.moveTo(10, 36); c.lineTo(38, 36); c.moveTo(10, 44); c.lineTo(38, 44); c.stroke();
      tex.refresh();
    }
    // AI 全息面板（豆包）
    if (!s.textures.exists('holo')) {
      const tex = s.textures.createCanvas('holo', 120, 80);
      const c = tex.getContext();
      c.clearRect(0, 0, 120, 80);
      c.fillStyle = 'rgba(90,190,255,0.22)';
      c.fillRect(4, 4, 112, 72);
      c.strokeStyle = 'rgba(150,220,255,0.9)'; c.lineWidth = 2;
      c.strokeRect(4, 4, 112, 72);
      c.fillStyle = 'rgba(190,240,255,0.85)';
      for (let y = 16; y < 70; y += 10) c.fillRect(12, y, 40 + Math.random() * 55, 3);
      tex.refresh();
    }
    // 门（能量墙）
    if (!s.textures.exists('gate')) {
      const w = 46, h = 460;
      const tex = s.textures.createCanvas('gate', w, h);
      const ctx = tex.getContext();
      const grd = ctx.createLinearGradient(0, 0, 0, h);
      grd.addColorStop(0, 'rgba(255,255,255,0)');
      grd.addColorStop(0.18, 'rgba(255,255,255,0.35)');
      grd.addColorStop(0.55, 'rgba(255,255,255,0.75)');
      grd.addColorStop(0.85, 'rgba(255,255,255,0.35)');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grd;
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'destination-out';
      for (let i = 0; i < 40; i++) {
        ctx.fillStyle = 'rgba(0,0,0,' + (Math.random() * 0.5) + ')';
        ctx.fillRect(0, Math.random() * h, w, 4 + Math.random() * 12);
      }
      tex.refresh();
    }
  }

  update(dt) {
    // 顿帧倒计时（真实时间）
    if (this.freeze > 0) this.freeze = Math.max(0, this.freeze - dt);
    if (this.slowmo > 0) this.slowmo = Math.max(0, this.slowmo - dt);
    this.timeScale = this.freeze > 0 ? 0.02 : this.slowmo > 0 ? 0.35 : 1;
    // 粒子：必须推进并回收，否则技能火花会一直留在画面上
    if (this.particles.length) {
      for (const p of this.particles) {
        if (!p || !p.active) { p && (p.__t = -1); continue; }
        p.__t -= dt;
        if (p.__t <= 0) { p.destroy(); continue; }
        p.x += p.__vx * dt;
        p.y += p.__vy * dt;
        p.__vy += 460 * dt;
        p.setAlpha(Math.max(0, p.__t / p.__life));
        p.setScale(Math.max(0.2, p.scaleY * 0.995));
      }
      this.particles = this.particles.filter((p) => p && p.active && p.__t > 0);
    }
    if (this.nums.length) this.nums = this.nums.filter((t) => t && t.active);
    if (this.rings.length) this.rings = this.rings.filter((r) => r && r.active);
  }

  hitstop(sec = 0.06) {
    this.freeze = Math.max(this.freeze, sec);
  }

  slow(sec = 0.5) {
    this.slowmo = Math.max(this.slowmo, sec);
  }

  shake(ms = 160, intensity = 0.006) {
    if (window.MB && window.MB.shakeEnabled === false) return;
    const cam = this.scene.cameras.main;
    if (cam) cam.shake(ms, intensity, true);
  }

  /** 镜头轻微推近再回弹（大招/命中） */
  punch(zoom = 1.03, ms = 150) {
    if (window.MB && window.MB.shakeEnabled === false) return;
    const cam = this.scene.cameras.main;
    if (!cam) return;
    cam.zoomTo(zoom, ms * 0.3, 'Sine.easeOut');
    this.scene.time.delayedCall(Math.max(30, ms * 0.45), () => {
      if (cam && cam.active) cam.zoomTo(1, ms * 0.7, 'Sine.easeInOut');
    });
  }

  flash(sprite, dur = 0.07, tint = 0xffffff) {
    if (!sprite) return;
    try {
      sprite.setTintFill(tint);
      this.scene.time.delayedCall(dur * 1000, () => {
        if (sprite && sprite.active) sprite.clearTint();
      });
    } catch (e) {}
  }

  /** 飘伤害数字（世界坐标） */
  number(x, y, value, { color = '#ffe9a8', crit = false, prefix = '' } = {}) {
    const s = this.scene;
    const t = s.add.text(x, y, prefix + value, {
      fontFamily: 'system-ui, "Microsoft YaHei", sans-serif',
      fontSize: crit ? '34px' : '24px',
      fontStyle: 'bold',
      color,
      stroke: '#2a1f3a',
      strokeThickness: 5,
    }).setOrigin(0.5).setDepth(9000);
    t.setScale(crit ? 1.15 : 0.85);
    s.tweens.add({ targets: t, scale: 1, duration: 90, ease: 'Back.out' });
    s.tweens.add({
      targets: t, y: y - (crit ? 92 : 66), alpha: 0, duration: crit ? 900 : 650, ease: 'Cubic.out',
      onComplete: () => t.destroy(),
    });
    this.nums.push(t);
  }

  /** 命中火花 */
  spark(x, y, color = 0xffda6a, count = 8, power = 220) {
    const s = this.scene;
    for (let i = 0; i < count; i++) {
      const p = s.add.image(x, y, 'px').setDepth(8800).setTint(color).setScale(0.6 + Math.random() * 0.9);
      const a = Math.random() * Math.PI * 2;
      const v = power * (0.4 + Math.random() * 0.9);
      p.__vx = Math.cos(a) * v;
      p.__vy = Math.sin(a) * v * 0.55 + 60;
      p.__life = 0.22 + Math.random() * 0.22;
      p.__t = p.__life;
      this.particles.push(p);
    }
  }

  dust(x, y, count = 4) {
    const s = this.scene;
    for (let i = 0; i < count; i++) {
      const p = s.add.image(x + (Math.random() - 0.5) * 26, y, 'px')
        .setDepth(200).setTint(0xd9c9a8).setScale(1.2 + Math.random()).setAlpha(0.5);
      p.__vx = (Math.random() - 0.5) * 90;
      p.__vy = -40 - Math.random() * 40;
      p.__life = 0.35 + Math.random() * 0.25;
      p.__t = p.__life;
      this.particles.push(p);
    }
  }

  /** 扩散圆环（冲击波） */
  ring(x, y, r0, r1, color = 0xffda6a, dur = 0.35, thick = 4) {
    const s = this.scene;
    const g = s.add.circle(x, y, r0).setStrokeStyle(thick, color, 0.9).setDepth(8700);
    g.setFillStyle();
    s.tweens.add({
      targets: g, radius: r1, alpha: 0, duration: dur * 1000, ease: 'Cubic.out',
      onUpdate: () => { g.setStrokeStyle(thick, color, g.alpha); },
      onComplete: () => g.destroy(),
    });
    this.rings.push(g);
  }

  /** 大字提示（屏幕上） */
  banner(text, { y = 250, color = '#ffe9a8', size = 46, dur = 1.2 } = {}) {
    const s = this.scene;
    const W = (s.scale && s.scale.width) || DESIGN_W;
    const t = s.add.text(W / 2, y, text, {
      fontFamily: 'system-ui, "Microsoft YaHei", sans-serif',
      fontSize: size + 'px', fontStyle: 'bold', color,
      stroke: '#20182e', strokeThickness: 8,
    }).setOrigin(0.5).setDepth(9500).setScrollFactor(0);
    t.setAlpha(0).setScale(0.6);
    s.tweens.add({ targets: t, alpha: 1, scale: 1, duration: 200, ease: 'Back.out' });
    s.tweens.add({ targets: t, alpha: 0, y: y - 40, delay: dur * 1000, duration: 300, onComplete: () => t.destroy() });
    return t;
  }

  /** 一条延伸到屏幕外的光带 */
  slash(x, y, angle, len, color, dur = 0.18) {
    const s = this.scene;
    const g = s.add.rectangle(x, y, len, 14, color, 0.9).setDepth(8750).setRotation(angle);
    s.tweens.add({ targets: g, alpha: 0, scaleY: 0.2, duration: dur * 1000, onComplete: () => g.destroy() });
  }

  /** 全屏闪光（大招/结算） */
  flashScreen(color = 0xffd84d, alpha = 0.35, dur = 0.25) {
    const s = this.scene;
    const W = (s.scale && s.scale.width) || DESIGN_W;
    const H = (s.scale && s.scale.height) || DESIGN_H;
    const r = s.add.rectangle(W / 2, H / 2, W, H, color, alpha)
      .setDepth(9600).setScrollFactor(0);
    s.tweens.add({ targets: r, alpha: 0, duration: dur * 1000, ease: 'Cubic.out', onComplete: () => r.destroy() });
  }

  /** 冲刺残影：复制当前帧，淡出 */
  afterimage(sprite, { tint = 0xffd84d, alpha = 0.38, dur = 240 } = {}) {
    const s = this.scene;
    if (!sprite || !sprite.texture) return;
    const g = s.add.image(sprite.x, sprite.y, sprite.texture.key, sprite.frame && sprite.frame.name)
      .setOrigin(sprite.originX, sprite.originY)
      .setScale(Math.abs(sprite.scaleX), Math.abs(sprite.scaleY))
      .setFlipX(sprite.flipX).setTint(tint).setAlpha(alpha)
      .setDepth(sprite.depth - 1);
    s.tweens.add({ targets: g, alpha: 0, scaleX: g.scaleX * 0.92, scaleY: g.scaleY * 0.92, duration: dur, ease: 'Cubic.out', onComplete: () => g.destroy() });
  }

  /** 速度线：冲刺/翻滚时从身后掠过 */
  speedLines(x, y, face, color = 0xffe9a8, count = 4) {
    const s = this.scene;
    for (let i = 0; i < count; i++) {
      const yy = y + (Math.random() - 0.5) * 90;
      const len = 40 + Math.random() * 70;
      const r = s.add.rectangle(x - face * (20 + Math.random() * 40), yy, len, 2 + Math.random() * 3, color, 0.55)
        .setDepth(8700).setRotation(0);
      s.tweens.add({
        targets: r, x: r.x - face * 90, alpha: 0, duration: 180 + Math.random() * 120,
        ease: 'Cubic.out', onComplete: () => r.destroy(),
      });
    }
  }

  /** 枪口/手心蓄力光 */
  muzzle(x, y, color = 0xfff0b0, size = 26) {
    const s = this.scene;
    const g = s.add.image(x, y, 'glow').setTint(color).setDepth(8900)
      .setDisplaySize(size * 0.5, size * 0.5).setAlpha(0.95).setBlendMode(Phaser.BlendModes.ADD);
    s.tweens.add({
      targets: g, displayWidth: size * 2, displayHeight: size * 2, alpha: 0,
      duration: 160, ease: 'Cubic.out', onComplete: () => g.destroy(),
    });
  }

  /** 光束：白色核心 + 彩色外圈 */
  beam(x0, y0, x1, y1, color = 0xd0aaff, width = 30, dur = 0.24) {
    const s = this.scene;
    const len = Math.hypot(x1 - x0, y1 - y0);
    const ang = Math.atan2(y1 - y0, x1 - x0);
    const outer = s.add.rectangle((x0 + x1) / 2, (y0 + y1) / 2, len, width, color, 0.55)
      .setRotation(ang).setDepth(8760).setBlendMode(Phaser.BlendModes.ADD).setScale(1, 0.4);
    const core = s.add.rectangle((x0 + x1) / 2, (y0 + y1) / 2, len, Math.max(6, width * 0.28), 0xffffff, 0.95)
      .setRotation(ang).setDepth(8761).setScale(1, 0.5);
    s.tweens.add({
      targets: [outer, core], scaleY: { from: 0.5, to: 1.05 }, alpha: { from: 1, to: 0 },
      duration: dur * 1000, ease: 'Cubic.out', onComplete: () => { outer.destroy(); core.destroy(); },
    });
  }

  /** 命中冲击：方向性火花 + 小环 + 顿帧 */
  impact(x, y, dir = 1, color = 0xfff0b0, power = 1) {
    this.spark(x, y, color, Math.round(6 * power), 170 * power);
    for (let i = 0; i < 4 * power; i++) {
      const p = this.scene.add.image(x, y, 'px').setTint(color).setDepth(8800).setScale(1.4);
      p.__vx = dir * (120 + Math.random() * 260) * power;
      p.__vy = (Math.random() - 0.6) * 160;
      p.__life = 0.16 + Math.random() * 0.14; p.__t = p.__life;
      this.particles.push(p);
    }
    this.ring(x, y, 6, 34 * power, color, 0.22, 2);
  }

  shakeAt(x, y, dur = 0.18) {
    this.shake(dur * 1000, 0.004);
  }
}

