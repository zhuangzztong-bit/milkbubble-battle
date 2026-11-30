// ===== 关卡场景元素：背景、门、章节提示、魔幻氛围 =====
import { DESIGN_W, DESIGN_H, groundY, DEPTH_MIN, DEPTH_MAX } from './config.js';

const sceneW = (scene, w) => w || (scene && scene.scale && scene.scale.width) || DESIGN_W;

/** 铺满屏幕的背景（等比铺满宽度、底部对齐保留地面） */
export function buildBackground(scene, key, width) {
  const W = sceneW(scene, width);
  let img;
  if (scene.textures.exists(key)) {
    img = scene.add.image(W / 2, DESIGN_H / 2, key);
    const src = scene.textures.get(key).getSourceImage();
    const s = Math.max(W / src.width, DESIGN_H / src.height);
    img.setScale(s);
    // 底部对齐：宽度增加时只裁掉上方天空，地面和房子位置不动
    img.setPosition(W / 2, DESIGN_H - (src.height * s) / 2);
  } else {
    img = scene.add.rectangle(W / 2, DESIGN_H / 2, W, DESIGN_H, 0x2b2440);
  }
  img.setDepth(-100);
  // 顶部/底部暗角，让 HUD 与近景更清晰
  const top = scene.add.rectangle(W / 2, 0, W, 200, 0x0b0714, 0.35).setOrigin(0.5, 0).setDepth(-90);
  const bottom = scene.add.rectangle(W / 2, DESIGN_H, W, 120, 0x0b0714, 0.25).setOrigin(0.5, 1).setDepth(5000);
  img.__extra = [top, bottom];
  return img;
}

/** 战斗房间左右各一道能量墙，清场后右侧打开 */
export function createGates(scene, width) {
  const W = sceneW(scene, width);
  const mk = (x, color) => {
    let g;
    if (scene.textures.exists('gate')) {
      g = scene.add.image(x, 520, 'gate').setTint(color).setAlpha(0.9).setDepth(6000);
      g.setDisplaySize(46, 430);
    } else {
      g = scene.add.rectangle(x, 520, 26, 420, color, 0.25).setDepth(6000).setStrokeStyle(3, color, 0.7);
    }
    g.setScale(g.scaleX * 0.001, g.scaleY);
    scene.tweens.add({ targets: g, scaleX: g.scaleX * 1000, duration: 260, ease: 'Back.out' });
    scene.tweens.add({
      targets: g, alpha: { from: 0.9, to: 0.55 }, duration: 900, yoyo: true, repeat: -1, ease: 'Sine.inOut',
    });
    return g;
  };
  const left = mk(30, 0x6fb8ff);
  const right = mk(W - 30, 0xffd84d);
  return {
    left, right,
    openRight() {
      scene.tweens.add({ targets: right, scaleX: right.scaleX * 0.001, alpha: 0.15, duration: 300, ease: 'Sine.in' });
    },
    closeBoth() {
      left.setScale(left.scaleX * 0.001, left.scaleY);
      right.setScale(right.scaleX * 0.001, right.scaleY);
      scene.tweens.add({ targets: [left, right], scaleX: left.scaleX * 1000, alpha: 0.25, duration: 240 });
    },
    destroy() { left.destroy(); right.destroy(); },
  };
}

/** 地面高亮（纵深带提示，可选） */
export function drawDepthGuide(scene, width) {
  const W = sceneW(scene, width);
  const g = scene.add.graphics().setDepth(-80);
  g.lineStyle(2, 0xffffff, 0.06);
  for (let y = DEPTH_MIN; y <= DEPTH_MAX; y += 26) {
    g.lineBetween(0, groundY(y), W, groundY(y));
  }
  return g;
}

/** 魔幻氛围层：漂浮光尘 + 地面符文 + 色调叠加（返回销毁函数） */
export function createAtmosphere(scene, palette = {}, width) {
  const W = sceneW(scene, width);
  const motes = [];
  const colors = palette.motes || [0xffe08a, 0xc9a2ff, 0x8fe6ff];
  const count = Math.round(18 * Math.max(1, W / DESIGN_W));
  for (let i = 0; i < count; i++) {
    const x = Math.random() * W;
    const y = 200 + Math.random() * 520;
    const tint = colors[(Math.random() * colors.length) | 0];
    const m = scene.add.image(x, y, 'glow').setDepth(-85)
      .setTint(tint).setAlpha(0.05 + Math.random() * 0.12)
      .setDisplaySize(10 + Math.random() * 26, 10 + Math.random() * 26)
      .setBlendMode(Phaser.BlendModes.ADD);
    scene.tweens.add({
      targets: m,
      y: y - 160 - Math.random() * 200,
      x: x + (Math.random() - 0.5) * 80,
      alpha: { from: m.alpha, to: 0.01 },
      duration: 6000 + Math.random() * 6000,
      repeat: -1,
      delay: Math.random() * 4000,
      onRepeat: () => { m.x = Math.random() * W; m.y = 700 + Math.random() * 120; },
    });
    motes.push(m);
  }
  // 地面魔法符文圈（很淡）
  const rune = scene.add.circle(W / 2, 560, 190)
    .setStrokeStyle(2, 0xd6b76c, 0.12)
    .setScale(1, 0.35).setDepth(-84);
  const rune2 = scene.add.circle(W / 2, 560, 150)
    .setStrokeStyle(1, 0xc9a2ff, 0.1)
    .setScale(1, 0.35).setDepth(-84);
  scene.tweens.add({ targets: [rune, rune2], alpha: { from: 0.35, to: 0.9 }, duration: 2200, yoyo: true, repeat: -1 });
  // 整体色调（紫金）
  const grade1 = scene.add.rectangle(W / 2, 0, W, 260, palette.top || 0x2a1a4a, 0.18)
    .setOrigin(0.5, 0).setDepth(-83);
  const grade2 = scene.add.rectangle(W / 2, DESIGN_H, W, 200, palette.bottom || 0x120c1e, 0.2)
    .setOrigin(0.5, 1).setDepth(5100);
  return () => {
    motes.forEach((m) => m.destroy());
    rune.destroy(); rune2.destroy(); grade1.destroy(); grade2.destroy();
  };
}
