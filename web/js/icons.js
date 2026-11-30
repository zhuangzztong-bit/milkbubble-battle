// 技能图标（内联 SVG，统一 24x24 描边风格）
const wrap = (inner) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;

export const ICONS = {
  jump: wrap('<path d="M12 17V5"/><path d="M7 10l5-5 5 5"/><path d="M6 20h12"/><path d="M3.5 14.5l1.5 1.5M20.5 14.5L19 16"/>'),
  milk: wrap('<path d="M9.2 3h5.6v1.7l1.3 2.1v12.4a1.8 1.8 0 0 1-1.8 1.8H9.7a1.8 1.8 0 0 1-1.8-1.8V6.8l1.3-2.1z"/><path d="M7.9 9.6h8.2"/><path d="M10 13.4c.5-1.2 1.3-1.8 2.2-1.8s1.7.6 2.2 1.8c-.5 1.2-1.3 1.8-2.2 1.8s-1.7-.6-2.2-1.8z"/><path d="M9.9 5.2h4.2"/>'),
  charge: wrap('<path d="M3 12h10"/><path d="M9.4 7.4L14 12l-4.6 4.6"/><path d="M16.4 5v14"/><path d="M2.4 7.4h4M2.4 16.6h4"/>'),
  shield: wrap('<path d="M12 3l7.5 3v5.6c0 4.5-3.1 7.8-7.5 9.4-4.4-1.6-7.5-4.9-7.5-9.4V6L12 3z"/><path d="M12 6.4l1.6 3.1 3.2.5-2.3 2.2.5 3.2-3-1.6-3 1.6.5-3.2L6.2 10l3.2-.5L12 6.4z"/>'),
  snap: wrap('<path d="M5.6 15.4c0-2.1 1.7-3.8 3.8-3.8h3.2"/><path d="M12.6 11.6l2.2-2.8 1.9 1.5-2.3 2.9"/><path d="M13.4 7.6l1.4-2.2 2.1 1.3-1.5 2.3"/><path d="M18 13.2h3.4M17.6 17h2.8"/><path d="M4.6 18.2c2-1 4-1.1 6 -.2"/><path d="M8 8.6L6.2 6.8"/>'),
  spark: wrap('<path d="M6.5 4.5l1.4 3.6 3.6 1.4-3.6 1.4L6.5 14.5 5.1 10.9 1.5 9.5l3.6-1.4z"/><path d="M17 9l1.2 3 3 1.2-3 1.2L17 17.4l-1.2-3-3-1.2 3-1.2z"/><path d="M12 19.5v2M4 19.5v2"/>'),
  brain: wrap('<path d="M10 4.6A2.6 2.6 0 0 0 7.6 8 2.7 2.7 0 0 0 6 10.5c0 1 .5 1.9 1.3 2.4A2.8 2.8 0 0 0 9.6 17H10"/><path d="M14 4.6A2.6 2.6 0 0 1 16.4 8 2.7 2.7 0 0 1 18 10.5c0 1-.5 1.9-1.3 2.4A2.8 2.8 0 0 1 14.4 17H14"/><path d="M12 4v13"/><path d="M10 8.4c.9.5 1.9.5 2.8 0M12 12.2c-.9.5-1.9.5-2.8 0"/><path d="M5.4 18.6l1.8-1.2M18.6 18.6l-1.8-1.2"/>'),
  ghost: wrap('<path d="M5.5 20V11a6.5 6.5 0 0 1 13 0v9l-2.6-1.7-2.6 1.7-2.6-1.7L8.1 20z"/><path d="M9.3 10.4h.01M14.7 10.4h.01"/><path d="M9.5 13.6c1.4 1 3.6 1 5 0"/>'),
  fist: wrap('<path d="M6 12.2V7.4a1.6 1.6 0 0 1 3.2 0v3.4"/><path d="M9.2 10.6V6.2a1.6 1.6 0 0 1 3.2 0v4.4"/><path d="M12.4 10.2V7a1.6 1.6 0 0 1 3.2 0v4.2"/><path d="M15.6 11.2V9.4a1.6 1.6 0 0 1 3.2 0v5.8a6.2 6.2 0 0 1-6.2 6.2h-1a6.2 6.2 0 0 1-5.2-2.8l-3.2-4.8a1.7 1.7 0 0 1 2.7-2l1.7 1.9"/><path d="M8 3.2l1.6-1.6M14 1.6l1.4 1.4"/>'),
  gem: wrap('<path d="M7 3.6h10l3.2 5.2L12 20.4 3.8 8.8 7 3.6z"/><path d="M3.8 8.8h16.4M9.6 3.6L12 8.8l2.4-5.2M12 8.8V20"/><path d="M19.4 4.2l1.6-1.4M4.6 4.2L3 2.8"/>'),
  snap: wrap('<path d="M5.6 15.4c0-2.1 1.7-3.8 3.8-3.8h3.2"/><path d="M12.6 11.6l2.2-2.8 1.9 1.5-2.3 2.9"/><path d="M13.4 7.6l1.4-2.2 2.1 1.3-1.5 2.3"/><path d="M18 13.2h3.4M17.6 17h2.8"/><path d="M4.6 18.2c2-1 4-1.1 6-.2"/><path d="M8 8.6L6.2 6.8"/>'),
  card: wrap('<rect x="5.6" y="3.6" width="12.8" height="16.8" rx="2.2"/><path d="M8.8 8h6.4M8.8 12h6.4M8.8 16h3.4"/><path d="M19.2 6.4l1.8-1.6M19.2 17.4l1.8 1.4"/>'),
  bag: wrap('<path d="M7 8.6L8.2 3.8h7.6L17 8.6z"/><path d="M7 8.6h10l1 10H6L7 8.6z"/><path d="M9.4 12.4c1.6 1 3.6 1 5.2 0"/><path d="M4 14.6c-1.1 1.3-1.1 2.4 0 3.5M20 14.6c1.1 1.3 1.1 2.4 0 3.5"/><path d="M10.8 16.6l1.2-1.2 1.2 1.2"/>'),
  roll: wrap('<path d="M4.2 15.6a8 8 0 0 1 15.6-1.2"/><path d="M4.2 15.6l-2.1-1.6M4.2 15.6l1.9-1.9"/><path d="M19.8 14.4l2.1 1.6M19.8 14.4l-1.9 1.9"/><path d="M9 9.4l3 3 3-3"/><path d="M12 12.4v3"/>'),
  laugh: wrap('<circle cx="12" cy="12" r="8.6"/><path d="M8.4 14.2c1.8 2.1 5.4 2.1 7.2 0M9.2 9.4h.01M14.8 9.4h.01"/>'),
  crown: wrap('<path d="M3.4 6.6l4.8 4 3.8-6.6 3.8 6.6 4.8-4-2 12.6H5.4z"/><path d="M5.4 19.2h13.2"/>'),
  sound: wrap('<path d="M4 9.5h3L12 6v12l-5-3.5H4z"/><path d="M16 9a4 4 0 0 1 0 6"/>'),
  pause: wrap('<path d="M9 6v12M15 6v12"/>'),
  target: wrap('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>'),
  wave: wrap('<path d="M3 12c2.5 0 2.5-5 5-5s2.5 10 5 10 2.5-10 5-10 1 5 3 5"/>'),
};

// 每个角色的技能：图标 / 名字 / 主色调（按钮描边和图标颜色）
export const CHAR_ICONS = {
  naowa: {
    atk: 'milk', s1: 'charge', s2: 'shield',
    atkName: '奶球', s1Name: '冲撞', s2Name: '护盾',
    atkTone: '#ffd84d', s1Tone: '#ffb35c', s2Tone: '#9fd8ff',
  },
  doubao: {
    atk: 'spark', s1: 'brain', s2: 'ghost',
    atkName: '弹幕', s1Name: '深思', s2Name: '干扰',
    atkTone: '#8fd0ff', s1Tone: '#b385ff', s2Tone: '#7fe6d2',
  },
  thanos: {
    atk: 'fist', s1: 'gem', s2: 'snap',
    atkName: '重击', s1Name: '光束', s2Name: '响指',
    atkTone: '#c58bff', s1Tone: '#9b6bff', s2Tone: '#ff8fd0',
  },
  raccoon: {
    atk: 'bag', s1: 'card', s2: 'roll',
    atkName: '干脆面', s1Name: '抽卡', s2Name: '翻滚',
    atkTone: '#ffd86b', s1Tone: '#ffc46b', s2Tone: '#9be36b',
  },
};

// 手绘技能图标（AI 生成后裁成圆形徽章）
const ART = 'assets/gen/skills/';
export const SKILL_ART = {
  naowa: { atk: ART + 'naowa-atk.webp', s1: ART + 'naowa-s1.webp', s2: ART + 'naowa-s2.webp' },
  doubao: { atk: ART + 'doubao-atk.webp', s1: ART + 'doubao-s1.webp', s2: ART + 'doubao-s2.webp' },
  thanos: { atk: ART + 'thanos-atk.webp', s1: ART + 'thanos-s1.webp', s2: ART + 'thanos-s2.webp' },
  raccoon: { atk: ART + 'raccoon-atk.webp', s1: ART + 'raccoon-s1.webp', s2: ART + 'raccoon-s2.webp' },
  jump: ART + 'naowa-jump.webp',
};
