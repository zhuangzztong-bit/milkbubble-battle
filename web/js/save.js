// ===== 存档 =====
const KEY = 'milkbubble2.save.v1';
const DEF = () => ({
  levelUnlocked: 1,
  coins: 0,
  upgrades: { atk: 0, hp: 0, cd: 0 },
  bestTimes: {},
  cleared: [],
  settings: { mute: false, music: true, sfx: true, shake: true },
  lastChar: 'naowa',
  run: null,
});

export function loadSave() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEF();
    const s = JSON.parse(raw);
    return Object.assign(DEF(), s, { settings: Object.assign(DEF().settings, s.settings || {}) });
  } catch (e) {
    return DEF();
  }
}

export function writeSave(data) {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
    return true;
  } catch (e) {
    return false;
  }
}

let cached = null;
export function getSave() {
  if (!cached) cached = loadSave();
  return cached;
}
export function patchSave(patch) {
  const s = getSave();
  Object.assign(s, patch);
  writeSave(s);
  return s;
}
