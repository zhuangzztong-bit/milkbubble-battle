// ===== 全局常量与数值 =====
export const DESIGN_W = 1280;
export const DESIGN_H = 720;

// 按视口比例算"逻辑宽度"：高度恒为 720，宽度随手机/宽屏等比延展，
// 这样画面可以真正铺满屏幕（不再出现左右黑边），世界也顺势变宽。
export const W_MIN = 900;
export const W_MAX = 2000;
export function computeDesignWidth() {
  const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
  const vh = (typeof window !== 'undefined' && window.innerHeight) || 720;
  if (!vw || !vh) return DESIGN_W;
  if (vh >= vw) return DESIGN_W; // 竖屏由横屏提示遮住，不参与布局
  const w = Math.round((DESIGN_H * vw) / vh);
  return Math.max(W_MIN, Math.min(W_MAX, w));
}

// 纵深：0 = 最远，260 = 最近
export const DEPTH_MIN = 24;
export const DEPTH_MAX = 236;
export const HIT_DY = 36;            // 纵深命中容差

// 地面投影
export const GROUND_FAR = 474;
export const GROUND_NEAR = 686;
export const groundY = (y) =>
  GROUND_FAR + ((y - DEPTH_MIN) / (DEPTH_MAX - DEPTH_MIN)) * (GROUND_NEAR - GROUND_FAR);
export const scaleAt = (y) =>
  0.86 + ((y - DEPTH_MIN) / (DEPTH_MAX - DEPTH_MIN)) * 0.28;

export const WORLD = {
  minX: 70,
  maxX: 1210,
  minY: DEPTH_MIN,
  maxY: DEPTH_MAX,
};

export const PHYS = {
  gravity: 2500,
  jumpV: 790,
  coyote: 0.11,
  jumpBuffer: 0.13,
  hitstopScale: 0.06,
  iframeHurt: 0.55,
};

// 帧率无关的固定步长
export const FIXED_DT = 1 / 60;

export const COLORS = {
  cream: 0xfff3d6,
  gold: 0xd6b76c,
  goldBright: 0xffda6a,
  purple: 0x2a1f3a,
  red: 0xff5a5a,
  green: 0x7ee0c0,
  white: 0xffffff,
};

// ===== 敌人图鉴 =====
// art: web/assets/orig/assets/characters/<art>.webp
// behavior 由 entities.js 实现
export const ENEMIES = {
  chaser:  { art: 'chaser',  h: 150, hp: 26,  speed: 158, dmg: 8,  atkCd: 1.25, range: 66,  behavior: 'chase',  name: '憋笑小兵' },
  shooter: { art: 'shooter', h: 148, hp: 22,  speed: 76,  dmg: 7,  atkCd: 2.0,  range: 360, behavior: 'ranged', name: '紫帽法师', projSpeed: 340 },
  bomber:  { art: 'bomber',  h: 150, hp: 30,  speed: 66,  dmg: 11, atkCd: 2.4,  range: 330, behavior: 'lob',    name: '发条炸弹' },
  shield:  { art: 'shield',  h: 152, hp: 48,  speed: 84,  dmg: 9,  atkCd: 1.6,  range: 74,  behavior: 'shield', name: '盾卫', block: 0.85 },
  dog:     { art: 'dog',     h: 92,  hp: 18,  speed: 250, dmg: 7,  atkCd: 2.3,  range: 70,  behavior: 'dash',   name: '刀盾狗' },
  scribe:  { art: 'scribe',  h: 150, hp: 24,  speed: 72,  dmg: 6,  atkCd: 2.6,  range: 340, behavior: 'ranged', name: '冰霜书吏', projSpeed: 300, slow: 0.45 },
  hammer:  { art: 'hammer',  h: 168, hp: 62,  speed: 58,  dmg: 15, atkCd: 2.8,  range: 96,  behavior: 'slam',   name: '重锤怪' },
  mimic:   { art: 'mimic',   h: 128, hp: 34,  speed: 0,   dmg: 12, atkCd: 1.9,  range: 84,  behavior: 'ambush', name: '宝箱怪' },
  bell:    { art: 'bell',    h: 150, hp: 30,  speed: 92,  dmg: 5,  atkCd: 3.0,  range: 300, behavior: 'buffer', name: '摇铃怪' },
  jester:  { art: 'jester',  h: 152, hp: 26,  speed: 120, dmg: 8,  atkCd: 2.2,  range: 300, behavior: 'jump',   name: '弹簧小丑' },
  penguin: { art: 'penguin', h: 152, hp: 26,  speed: 120, dmg: 8,  atkCd: 2.0,  range: 300, behavior: 'chase',  name: '凑企鹅' },
};

// ===== Boss 图鉴 =====
export const BOSSES = {
  penguin: {
    name: '凑企鹅', art: 'penguin', art2: 'penguin-rage', h: 250, hp: 460, hp2: 420,
    intro: '咕咕嘎嘎！锁血！',
    patterns: ['charge', 'slam', 'minions'],
  },
  captain: {
    name: '铁桶队长', art: 'captain', art2: 'captain-phase2', h: 300, hp: 640, hp2: 560,
    intro: '铁桶防线，休想通过！',
    patterns: ['advance', 'volley', 'quake'],
  },
  general: {
    name: '裂甲将军', art: 'general', art2: 'general-phase2', h: 320, hp: 820, hp2: 700,
    intro: '断桥之仇，今日清算！',
    patterns: ['axe', 'slam', 'dash'],
  },
  zaoba: {
    name: '早八魔王', art: 'zaoba', art2: 'zaoba-phase2', h: 340, hp: 1050, hp2: 900,
    intro: '再睡五分钟……谁敢叫我起床！',
    patterns: ['alarm', 'dash', 'summon', 'finale'],
  },
};

// ===== 关卡 =====
// 每个房间最多 3 波；boss 房单独
export const LEVELS = [
  {
    id: 0, key: 'meadow', name: '奶泡草原', sub: 'CHAPTER 01',
    bg: 'bg_village', boss: 'penguin', reward: 60,
    rooms: [
      { waves: [['chaser', 'chaser', 'chaser']], hint: '豆公主：小心！前面有魔王的守卫。' },
      { waves: [['chaser', 'shooter'], ['chaser', 'chaser', 'bomber']], hint: '豆公主：法师会远程放暗箭，贴近它！' },
      { waves: [['shooter', 'chaser', 'chaser'], ['bomber', 'bomber', 'chaser']], hint: '豆公主：炸弹落地会爆，注意脚下的红光！' },
      { boss: true, hint: '豆公主：前面就是守卫头目——凑企鹅！' },
    ],
  },
  {
    id: 1, key: 'cavern', name: '山道岩窟', sub: 'CHAPTER 02',
    bg: 'bg_mountain', boss: 'captain', reward: 90,
    rooms: [
      { waves: [['dog', 'dog', 'chaser']], hint: '豆公主：刀盾狗冲得很快，侧身躲开再反击。' },
      { waves: [['shield', 'shooter'], ['shield', 'dog']], hint: '豆公主：盾卫正面免伤，绕到它背后打。' },
      { waves: [['hammer', 'shooter', 'dog'], ['hammer', 'hammer']], hint: '豆公主：重锤砸地前会有预警圈，跳起来躲。' },
      { bg: 'bg_bridge', boss: true, hint: '豆公主：断桥那头是铁桶队长，小心它的盾阵！' },
    ],
  },
  {
    id: 2, key: 'castle', name: '糖果城堡', sub: 'CHAPTER 03',
    bg: 'bg_courtyard', boss: 'general', reward: 120,
    rooms: [
      { waves: [['jester', 'scribe', 'chaser']], hint: '豆公主：书吏的冰弹会减速，别被冻住。' },
      { waves: [['mimic', 'mimic', 'shooter'], ['jester', 'bell']], hint: '豆公主：宝箱怪装成宝箱，靠近就会咬人。' },
      { waves: [['bell', 'shield', 'scribe'], ['hammer', 'jester', 'chaser']], hint: '豆公主：先打摇铃怪，它会给同伴加护盾。' },
      { bg: 'bg_hall', boss: true, hint: '豆公主：大殿尽头就是裂甲将军……' },
    ],
  },
  {
    id: 3, key: 'yzu', name: '扬州大学·荷花池', sub: 'CHAPTER 04',
    bg: 'bg_yz_gate', boss: 'zaoba', reward: 200,
    rooms: [
      { bg: 'bg_yz_gate', waves: [['chaser', 'chaser', 'shooter']], hint: '豆公主：到了！这就是传说中的扬州大学。' },
      { bg: 'bg_yz_square', waves: [['dog', 'dog', 'bomber'], ['shield', 'scribe']], hint: '豆公主：主楼广场的占座怪会推你，稳住身形！' },
      { bg: 'bg_yz_lotus', waves: [['jester', 'scribe', 'shooter'], ['chaser', 'chaser', 'hammer']], hint: '豆公主：荷花池水太深了，别掉下去……应该掉不下去。' },
      { bg: 'bg_yz_canteen', boss: true, hint: '豆公主：食堂里就是早八魔王的老巢，小心闹钟！' },
    ],
  },
];

// ===== 商店升级 =====
export const SHOP_UPGRADES = [
  { key: 'atk', name: '奶泡强化', desc: '所有技能伤害 +15%', icon: '⚔', costs: [18, 28, 38], max: 3 },
  { key: 'hp', name: '肚皮加厚', desc: '生命上限 +25 并回满', icon: '❤', costs: [16, 26, 36], max: 3 },
  { key: 'cd', name: '手速训练', desc: '技能冷却 -12%', icon: '⚡', costs: [20, 30, 40], max: 3 },
];

// ===== 通用小工具 =====
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const rand = (a, b) => a + Math.random() * (b - a);
export const pick = (arr) => arr[(Math.random() * arr.length) | 0];
export const fmtTime = (s) => {
  const m = Math.floor(s / 60);
  const ss = Math.floor(s % 60);
  const cs = Math.floor((s * 100) % 100);
  return `${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
};


