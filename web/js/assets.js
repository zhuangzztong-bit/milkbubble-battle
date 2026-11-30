// ===== 资源清单与预加载 =====
const ORIG = 'assets/orig/assets/';
const GEN_VER = '?v=5';

export const BG_ORIG = {
  bg_village: 'backgrounds/village.webp',
  bg_forest: 'backgrounds/forest.webp',
  bg_mountain: 'backgrounds/mountain.webp',
  bg_bridge: 'backgrounds/bridge.webp',
  bg_courtyard: 'backgrounds/courtyard.webp',
  bg_hall: 'backgrounds/hall.webp',
  bg_throne: 'backgrounds/throne.webp',
  bg_cage: 'backgrounds/cage-overlay.webp',
};

export const ENEMY_ART = {
  chaser: 'characters/chaser.webp',
  shooter: 'characters/shooter.webp',
  bomber: 'characters/bomber.webp',
  shield: 'characters/shield.webp',
  dog: 'characters/dog.webp',
  scribe: 'characters/scribe.webp',
  hammer: 'characters/hammer.webp',
  mimic: 'characters/mimic.webp',
  bell: 'characters/bell.webp',
  jester: 'characters/jester.webp',
  penguin: 'characters/penguin.webp',
  penguin_rage: 'characters/penguin-rage.webp',
  crate: 'characters/crate.webp',
};

export const BOSS_ART = {
  penguin: 'characters/penguin.webp',
  penguin_rage: 'characters/penguin-rage.webp',
  captain: 'characters/captain.webp',
  captain_phase2: 'characters/boss-variants/captain-phase2.webp',
  general: 'characters/general.webp',
  general_phase2: 'characters/boss-variants/general-phase2.webp',
  boss: 'characters/boss.webp',
  boss_phase2: 'characters/boss-variants/boss-phase2.webp',
  boss_attack: 'characters/boss-variants/boss-attack.webp',
};

// 主角动画表（原作帧序列）
export const HERO_SHEETS = {
  hero_idle: { file: 'characters/hero-idle.webp', fw: 192, fh: 208, frames: 6 },
  hero_run: { file: 'characters/hero-run.webp', fw: 192, fh: 208, frames: 8 },
  hero_laugh: { file: 'characters/hero-laugh.webp', fw: 192, fh: 208, frames: 8 },
  hero_guard: { file: 'characters/hero-guard.webp', fw: 192, fh: 208, frames: 3 },
};

export const SINGLE_ART = {
  hero_poster: 'characters/hero-poster.webp',
  hero_guard_start: 'characters/hero-guard-start.webp',
  hero_guard_hold: 'characters/hero-guard-hold.webp',
  hero_guard_hit: 'characters/hero-guard-hit.webp',
  naidan_idle: 'characters/naidan-idle.webp',
  naidan_call: 'characters/naidan-call.webp',
  naidan_laugh: 'characters/naidan-laugh.webp',
  princess: 'characters/princess.webp',
  princess_laugh: 'characters/princess-laugh.webp',
  item_can: 'items/peach-can.svg',
};

export const AUDIO = {
  bgm_normal: 'audio/normal-theme.mp3',
  bgm_death: 'audio/death-theme.mp3',
  sfx_laugh: 'audio/laugh.mp3',
  sfx_superlaugh: 'audio/super-laugh.mp3',
  sfx_naidan: 'audio/naidan-sequence-v241.mp3',
  sfx_penguin_rage: 'audio/penguin-rage.mp3',
  sfx_penguin_death: 'audio/penguin-death.mp3',
  sfx_dog: 'audio/dog-call.mp3',
};

// 新增素材（art-gen 产出，manifest.json）：键名 → 路径前缀 gen/
export const GEN_KEYS = {
  chars: ['doubao', 'thanos', 'raccoon'],
  poses: ['idle', 'run', 'attack'],
  bosses: ['zaoba'],
  backgrounds: ['yz-gate', 'yz-square', 'yz-lotus', 'yz-canteen'],
};

// 三个新角色的 id/run/cast 逐帧动画表（tools/build_char_anim_sheets.py 生成）
export const GEN_ANIM = {
  doubao: { file: 'anims/doubao-anim.webp', fw: 220, fh: 420, frames: 11 },
  thanos: { file: 'anims/thanos-anim.webp', fw: 220, fh: 420, frames: 11 },
  raccoon: { file: 'anims/raccoon-anim.webp', fw: 220, fh: 420, frames: 11 },
};

/** 把 gen/manifest.json 转成加载项；缺失时不报错（开发期老图未生成也能跑） */
export function genAssetList(gen) {
  const out = [];
  if (!gen) return out;
  const g = 'assets/gen/';
  for (const [cid, spec] of Object.entries(gen.chars || {})) {
    for (const pose of GEN_KEYS.poses) {
      if (spec[pose]) out.push({ key: `char_${cid}_${pose}`, url: g + spec[pose] + GEN_VER, kind: 'image' });
    }
    if (spec.avatar) out.push({ key: `avatar_${cid}`, url: g + spec.avatar + GEN_VER, kind: 'image' });
  }
  for (const [bid, spec] of Object.entries(gen.bosses || {})) {
    if (spec.normal) out.push({ key: `boss_${bid}`, url: g + spec.normal + GEN_VER, kind: 'image' });
    if (spec.phase2) out.push({ key: `boss_${bid}_p2`, url: g + spec.phase2 + GEN_VER, kind: 'image' });
  }
  for (const [bkey, rel] of Object.entries(gen.backgrounds || {})) {
    out.push({ key: 'bg_' + bkey.replace(/-/g, '_'), url: g + rel + GEN_VER, kind: 'image' });
  }
  for (const [cid, spec] of Object.entries(GEN_ANIM)) {
    out.push({ key: `char_${cid}_anim`, url: 'assets/gen/' + spec.file + '?v=11', kind: 'sheet', fw: spec.fw, fh: spec.fh });
  }
  return out;
}

/** 构建完整加载列表 */
export function buildAssetList(gen) {
  const list = [];
  for (const [k, rel] of Object.entries(BG_ORIG)) list.push({ key: k, url: ORIG + rel, kind: 'image' });
  for (const [k, rel] of Object.entries(ENEMY_ART)) list.push({ key: 'e_' + k, url: ORIG + rel, kind: 'image' });
  for (const [k, rel] of Object.entries(BOSS_ART)) list.push({ key: 'b_' + k, url: ORIG + rel, kind: 'image' });
  for (const [k, rel] of Object.entries(SINGLE_ART)) list.push({ key: k, url: ORIG + rel, kind: 'image' });
  for (const [k, s] of Object.entries(HERO_SHEETS)) {
    list.push({ key: k, url: ORIG + s.file, kind: 'sheet', fw: s.fw, fh: s.fh, frames: s.frames });
  }
  for (const [k, rel] of Object.entries(AUDIO)) list.push({ key: k, url: ORIG + rel, kind: 'audio' });
  return list.concat(genAssetList(gen));
}

/** 在 Phaser 场景 preload 中调用 */
export function preloadAll(scene, gen) {
  const list = buildAssetList(gen);
  scene.__assetTotal = list.length;
  for (const it of list) {
    if (scene.textures.exists(it.key) || scene.cache.audio.exists(it.key)) continue;
    if (it.kind === 'image') {
      scene.load.image(it.key, it.url);
    } else if (it.kind === 'sheet') {
      scene.load.spritesheet(it.key, it.url, { frameWidth: it.fw, frameHeight: it.fh });
    } else if (it.kind === 'audio') {
      scene.load.audio(it.key, it.url);
    }
  }
  scene.load.on('progress', (v) => {
    if (scene.onLoadProgress) scene.onLoadProgress(v);
  });
  scene.load.once('loaderror', (f) => console.warn('[asset missing]', f && f.src));
  if (scene.onLoadProgress) scene.onLoadProgress(0);
}



