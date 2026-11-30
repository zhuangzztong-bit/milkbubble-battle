// ===== 四角色数据 =====
// atk：普攻；s1/s2：技能。kind 由 entities.js 的 Player 实现
export const CHARS = {
  naowa: {
    id: 'naowa', name: '奶娃', title: '均衡勇者', icon: '🐸', color: 0xffd84d,
    art: 'hero',              // 使用原作动画帧
    hp: 130, speed: 300, speedY: 172, displayH: 198, artFaces: 'right',
    atk: { kind: 'milkball', name: '奶泡弹', dmg: 8, cd: 0.42, speed: 900, r: 16 },
    s1: { kind: 'dash', name: '肚皮冲撞', dmg: 17, cd: 4.0, dist: 240, dur: 0.2, iframes: 0.36, knock: 260 },
    s2: { kind: 'shield', name: '奶油护盾', cd: 8.0, dur: 1.6, reduce: 0.72 },
    desc: '奶球连发、冲撞破阵，攻守均衡，新手首选。',
    tips: ['J 发射奶球', 'K 肚皮冲撞（无敌帧）', 'L 奶油护盾减伤'],
  },
  doubao: {
    id: 'doubao', name: '豆包', title: '生成式法师', icon: '🫘', color: 0x6fb8ff,
    art: 'doubao',
    hp: 130, speed: 288, speedY: 186, displayH: 192, artFaces: 'right',
    atk: { kind: 'homing3', name: '生成式弹幕', dmg: 6, cd: 0.8, speed: 620, r: 14, count: 3 },
    s1: { kind: 'chargeAoe', name: '深度思考', dmg: 26, cd: 7.0, radius: 140, charge: 0.55 },
    s2: { kind: 'decoy', name: '幻觉干扰', cd: 9.0, dur: 2.6, slow: 0.55, invuln: 0.5 },
    desc: '追踪弹幕 + 范围爆发，输出爆炸但身板脆。',
    tips: ['J 三连追踪弹', 'K 深度思考（蓄力范围爆）', 'L 幻觉干扰（残影+减速）'],
  },
  thanos: {
    id: 'thanos', name: '灭霸', title: '重装征服者', icon: '🟣', color: 0xb07cff,
    art: 'thanos',
    hp: 168, speed: 252, speedY: 158, displayH: 205, artFaces: 'right',
    atk: { kind: 'melee', name: '手套重击', dmg: 13, cd: 0.6, range: 104, r: 70 },
    s1: { kind: 'beam', name: '力量宝石光束', dmg: 27, cd: 6.0, len: 470, width: 74 },
    s2: { kind: 'snap', name: '响指', dmg: 36, cd: 14.0, radius: 168, knock: 420 },
    desc: '血厚近战，一发响指清半个屏幕。',
    tips: ['J 近身重击', 'K 宝石光束（穿透）', 'L 响指（大范围击退）'],
  },
  raccoon: {
    id: 'raccoon', name: '小浣熊', title: '干脆面游侠', icon: '🦝', color: 0x9be36b,
    art: 'raccoon',
    hp: 126, speed: 335, speedY: 205, displayH: 178, artFaces: 'right',
    atk: { kind: 'milkball', name: '投干脆面', dmg: 7, cd: 0.34, speed: 980, r: 13 },
    s1: { kind: 'randomBuff', name: '抽水浒卡', cd: 5.0, dur: 8.0 },
    s2: { kind: 'roll', name: '翻滚突袭', dmg: 11, cd: 3.4, dist: 220, dur: 0.3, iframes: 0.42 },
    desc: '最快的身法 + 抽卡随机强化，欧皇必备。',
    tips: ['J 快射干脆面', 'K 抽水浒卡（随机增益）', 'L 翻滚突袭（无敌穿越）'],
  },
};

export const CHAR_ORDER = ['naowa', 'doubao', 'thanos', 'raccoon'];

// 决斗场固定数值（与原作一致：100 血）
export const DUEL = {
  HP: 100,
  round: 1,          // 单局定胜负
  arena: 'throne',
};



