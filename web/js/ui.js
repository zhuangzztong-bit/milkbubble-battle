// ===== DOM 界面控制 =====
import { CHARS, CHAR_ORDER } from './chars.js';
import { LEVELS, SHOP_UPGRADES, fmtTime, computeDesignWidth, DESIGN_H } from './config.js';
import { input } from './input.js';
import { audio } from './audio.js';
import { getSave, patchSave } from './save.js';
import { ICONS, CHAR_ICONS, SKILL_ART } from './icons.js';

const $ = (id) => document.getElementById(id);
const SCREENS = ['screen-loading', 'screen-title', 'screen-chars', 'screen-levels'];

export class UI {
  constructor() {
    this.bus = null;
    this.charId = 'naowa';
    this.mode = 'sp';
    this.duelMode = 'online';
    this.p1char = 'naowa';
    this.p2char = 'thanos';
    this.room = null;
    this.playing = false;
    this.touch = false;
    this.lastHud = null;
    this.joystick = { id: null, cx: 0, cy: 0 };
    this._cdPrev = { atk: 0, s1: 0, s2: 0 };
    this._readyT = {};
  }

  init(bus) {
    this.bus = bus;
    const q = new URLSearchParams(location.search);
    const narrow = Math.min(window.innerWidth, window.innerHeight) < 620;
    this.touch = q.get('touch') === '1' ||
      window.matchMedia('(pointer: coarse)').matches ||
      'ontouchstart' in window || navigator.maxTouchPoints > 0 ||
      /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || narrow;
    if (this.touch) $('stage').classList.add('touch');
    this.resize();
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('orientationchange', () => setTimeout(() => this.resize(), 120));
    this.bindTitle();
    this.bindScreens();
    this.bindHud();
    this.bindTouch();
    this.bindSettings();
    this.bindDuel();
    this.bindBus();
    this.applySettingsToInputs();
    this.refreshTouchIcons(this.charId);
    $('btn-fullscreen').addEventListener('click', () => this.toggleFullscreen());
  }

  // ---------- 缩放：铺满整个视口 ----------
  resize() {
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const W = computeDesignWidth();
    const scale = vh / DESIGN_H;
    const stage = $('stage');
    stage.style.width = W + 'px';
    stage.style.height = DESIGN_H + 'px';
    stage.style.transform = 'scale(' + scale + ')';
    const root = document.documentElement;
    root.style.setProperty('--scale', String(scale));
    // 把刘海/圆角安全区换算成设计像素（舞台坐标）
    const ins = this.safeInsets();
    root.style.setProperty('--safe-l', (ins.l / scale) + 'px');
    root.style.setProperty('--safe-r', (ins.r / scale) + 'px');
    root.style.setProperty('--safe-t', (ins.t / scale) + 'px');
    root.style.setProperty('--safe-b', (ins.b / scale) + 'px');
    // 游戏逻辑宽度跟着变
    if (window.__MB_W !== W) {
      const old = window.__MB_W;
      window.__MB_W = W;
      const g = window.MB && window.MB.game;
      if (g && old) {
        if (Math.abs(g.scale.width - W) > 2) {
          g.scale.resize(W, DESIGN_H);
          window.MB.onResize && window.MB.onResize(W);
        }
      }
    }
  }

  safeInsets() {
    if (!this._insetEl) {
      const el = document.createElement('div');
      el.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;' +
        'padding-top:env(safe-area-inset-top);padding-right:env(safe-area-inset-right);' +
        'padding-bottom:env(safe-area-inset-bottom);padding-left:env(safe-area-inset-left)';
      document.body.appendChild(el);
      this._insetEl = el;
    }
    const cs = getComputedStyle(this._insetEl);
    return {
      t: parseFloat(cs.paddingTop) || 0,
      r: parseFloat(cs.paddingRight) || 0,
      b: parseFloat(cs.paddingBottom) || 0,
      l: parseFloat(cs.paddingLeft) || 0,
    };
  }

  toggleFullscreen() {
    const el = $('stage');
    if (!document.fullscreenElement) {
      (document.documentElement.requestFullscreen || el.requestFullscreen || (() => {})).call(document.documentElement).catch(() => {});
    } else {
      document.exitFullscreen && document.exitFullscreen().catch(() => {});
    }
  }

  // ---------- 屏幕切换 ----------
  hideScreens() {
    for (const id of SCREENS) $(id) && $(id).classList.remove('active');
    document.querySelectorAll('.modal-screen').forEach((m) => m.classList.remove('active'));
  }
  showScreen(id) {
    this.hideScreens();
    if ($(id)) $(id).classList.add('active');
    this.setHud(false);
  }
  showModal(id) {
    if ($(id)) $(id).classList.add('active');
  }
  hideModal(id) {
    if ($(id)) $(id).classList.remove('active');
  }
  setLoading(p, note) {
    $('loading-fill').style.width = Math.round(p * 100) + '%';
    $('loading-count').textContent = Math.round(p * 100) + '%';
    if (note) $('loading-note').textContent = note;
  }

  setHud(on) {
    this.playing = on;
    if (on && this.mode !== 'duel') $('hud').classList.remove('duel');
    $('hud').classList.toggle('hidden', !on);
    const tc = $('touch-controls');
    if (tc) tc.classList.toggle('hidden', !(on && this.touch));
  }

  // ---------- 标题 ----------
  bindTitle() {
    const save = getSave();
    $('btn-continue').classList.toggle('hidden', !(save.levelUnlocked > 1 || save.run));
    $('btn-continue').addEventListener('click', () => {
      audio.synth('ui');
      this.showCharSelect();
    });
    $('btn-start').addEventListener('click', () => {
      audio.synth('ui');
      patchSave({ levelUnlocked: 1, coins: 0, upgrades: { atk: 0, hp: 0, cd: 0 } });
      this.showCharSelect();
    });
    $('btn-duel').addEventListener('click', () => {
      audio.synth('ui');
      this.openDuel();
    });
    $('btn-settings').addEventListener('click', () => {
      audio.synth('ui');
      this.showModal('screen-settings');
    });
  }

  // ---------- 选角色 ----------
  showCharSelect() {
    this.buildChars();
    this.showScreen('screen-chars');
  }

  portraitFor(cid) {
    const V = '?v=5';
    if (cid === 'naowa') return 'assets/gen/chars/naowa-avatar.png' + V;
    const gen = window.__MB_GEN;
    const spec = gen && gen.chars && gen.chars[cid];
    if (spec && spec.avatar) return 'assets/gen/' + spec.avatar + V;
    if (spec && spec.idle) return 'assets/gen/' + spec.idle + V;
    return '';
  }

  /** 选人卡用的侧身立绘（奶娃用原作海报，其余用游戏内 idle 立绘） */
  charArtFor(cid) {
    if (cid === 'naowa') return 'assets/orig/assets/characters/hero-poster.webp';
    const spec = window.__MB_GEN && window.__MB_GEN.chars && window.__MB_GEN.chars[cid];
    return spec && spec.idle ? 'assets/gen/' + spec.idle + '?v=5' : '';
  }

  buildChars() {
    const grid = $('char-grid');
    grid.innerHTML = '';
    for (const cid of CHAR_ORDER) {
      const c = CHARS[cid];
      const card = document.createElement('button');
      card.className = 'char-card' + (this.charId === cid ? ' selected' : '');
      card.dataset.cid = cid;
      const img = this.charArtFor(cid);
      card.innerHTML = `
        <span class="tag">${c.icon} ${c.title}</span>
        <div class="char-portrait">
          ${img ? `<img src="${img}" alt="${c.name}" />` : `<span style="font-size:76px">${c.icon}</span>`}
        </div>
        <h3>${c.name}<span class="role" style="font-size:11px">${c.title}</span></h3>
        <p class="desc">${c.desc}</p>`;
      card.addEventListener('click', () => {
        this.charId = cid;
        this.refreshTouchIcons(cid);
        patchSave({ lastChar: cid });
        audio.synth('ui');
        grid.querySelectorAll('.char-card').forEach((el) => el.classList.toggle('selected', el.dataset.cid === cid));
      });
      grid.appendChild(card);
    }
    $('btn-char-confirm').onclick = () => {
      audio.synth('ui');
      this.showLevelSelect();
    };
  }

  // ---------- 选关 ----------
  showLevelSelect() {
    this.buildLevels();
    this.showScreen('screen-levels');
  }

  bgThumb(level) {
    const map = {
      0: 'assets/orig/assets/backgrounds/village.webp',
      1: 'assets/orig/assets/backgrounds/mountain.webp',
      2: 'assets/orig/assets/backgrounds/courtyard.webp',
      3: 'assets/gen/bg/yz-gate.webp?v=5',
    };
    return map[level.id] || map[0];
  }

  buildLevels() {
    const save = getSave();
    const grid = $('level-grid');
    grid.innerHTML = '';
    for (const lv of LEVELS) {
      const locked = lv.id >= save.levelUnlocked;
      const el = document.createElement('button');
      el.className = 'level-card' + (locked ? ' locked' : '');
      el.innerHTML = `
        <div class="thumb" style="background-image:url('${this.bgThumb(lv)}')"></div>
        <div class="meta"><div><small>${lv.sub}</small><h3>${lv.name}</h3></div><span class="go">${locked ? '' : '进入 →'}</span></div>`;
      if (!locked) {
        el.addEventListener('click', () => {
          audio.synth('ui');
          this.startPlay({ levelIndex: lv.id, charId: this.charId, startRoom: 0 });
        });
      }
      grid.appendChild(el);
    }
    const cleared = (save.cleared || []).length;
    $('level-foot').textContent = cleared ? `已通关 ${cleared} 关 · 进度自动保存` : '通关解锁下一关 · 进度自动保存';
  }

  startPlay(cfg) {
    this.hideScreens();
    this.setHud(true);
    this.mode = 'sp';
    window.MB.startPlay(cfg);
  }

  // ---------- HUD ----------
  bindHud() {
    $('btn-pause').addEventListener('click', () => window.MB.pause());
    $('btn-sound').addEventListener('click', () => {
      const s = getSave().settings;
      s.mute = !s.mute;
      patchSave({ settings: s });
      audio.applySettings(s);
      $('btn-sound').textContent = s.mute ? '🔇' : '🔊';
    });
  }

  updateHud(d) {
    this.lastHud = d;
    const c = CHARS[this.mode === 'duel' ? this.charId : this.charId];
    const av = $('hud-avatar');
    const img = this.portraitFor(this.charId);
    if (img) { av.src = img; av.style.display = 'block'; $('hud-char-icon').style.display = 'none'; }
    else { av.style.display = 'none'; $('hud-char-icon').style.display = 'flex'; $('hud-char-icon').textContent = c.icon; }
    $('hud-name').textContent = c.name;
    $('hud-title').textContent = c.title;
    const hpPct = Math.max(0, Math.min(1, d.hp / d.maxHp));
    $('hud-hp-fill').style.width = (hpPct * 100).toFixed(1) + '%';
    $('hud-hp-text').textContent = `${Math.round(d.hp)} / ${d.maxHp}`;
    $('hud-coins').textContent = d.coins;
    $('hud-clock').textContent = fmtTime(d.time || 0);
    $('hud-buff').classList.toggle('hidden', !d.buff);
    if (d.buff) $('hud-buff').textContent = d.buff === 'atk' ? '攻击强化' : '身法强化';
    // boss
    const panel = $('boss-panel');
    if (d.boss) {
      panel.classList.remove('hidden');
      $('boss-name').textContent = d.boss.name;
      $('boss-phase').textContent = d.boss.phase === 2 ? '第二形态' : '第一阶段';
      $('boss-fill').style.width = Math.max(0, (d.boss.hp / d.boss.maxHp) * 100).toFixed(1) + '%';
    } else panel.classList.add('hidden');
    // 技能冷却
    if (d.skills) {
      const ch = CHARS[this.charId] || CHARS.naowa;
      const base = { atk: ch.atk.cd, s1: ch.s1.cd, s2: ch.s2.cd };
      for (const k of ['atk', 's1', 's2']) {
        const btn = document.querySelector('#touch-controls .tbtn[data-btn="' + k + '"]');
        if (!btn) continue;
        const frac = Math.max(0, Math.min(1, d.skills[k] || 0));
        const cooling = frac > 0.02;
        btn.style.setProperty('--cd', String(frac));
        btn.classList.toggle('cooling', cooling);
        const num = btn.querySelector('.cd-num');
        if (num) {
          const rem = frac * base[k];
          num.textContent = rem >= 0.05 ? (rem >= 3 ? String(Math.ceil(rem)) : rem.toFixed(1)) : '';
        }
        const was = this._cdPrev[k] || 0;
        if (was > 0.02 && !cooling) {
          btn.classList.remove('ready');
          void btn.offsetWidth;
          btn.classList.add('ready');
          clearTimeout(this._readyT && this._readyT[k]);
          this._readyT = this._readyT || {};
          this._readyT[k] = setTimeout(() => btn.classList.remove('ready'), 700);
        }
        this._cdPrev[k] = frac;
      }
    }
  }

  // ---------- 触屏 ----------
  bindTouch() {
    const zone = $('joystick-zone');
    const base = $('joystick-base');
    const knob = $('joystick-knob');
    let maxR = 46;
    const setKnob = (dx, dy) => { knob.style.transform = `translate(${dx}px, ${dy}px)`; };
    const onDown = (e) => {
      const r = base.getBoundingClientRect();
      this.joystick.id = e.pointerId;
      this.joystick.cx = r.left + r.width / 2;
      this.joystick.cy = r.top + r.height / 2;
      maxR = Math.max(30, r.width * 0.3);
      base.setPointerCapture && base.setPointerCapture(e.pointerId);
      onMove(e);
    };
    const onMove = (e) => {
      if (this.joystick.id !== e.pointerId) return;
      let dx = e.clientX - this.joystick.cx;
      let dy = e.clientY - this.joystick.cy;
      const len = Math.hypot(dx, dy) || 1;
      const cl = Math.min(1, len / maxR);
      const nx = (dx / len) * cl, ny = (dy / len) * cl;
      setKnob(nx * maxR, ny * maxR);
      input.setJoystick(nx, ny);
    };
    const onUp = (e) => {
      if (this.joystick.id !== e.pointerId) return;
      this.joystick.id = null;
      setKnob(0, 0);
      input.setJoystick(0, 0);
    };
    zone.addEventListener('pointerdown', onDown);
    zone.addEventListener('pointermove', onMove);
    zone.addEventListener('pointerup', onUp);
    zone.addEventListener('pointercancel', onUp);

    document.querySelectorAll('#touch-controls .tbtn').forEach((btn) => {
      const name = btn.dataset.btn;
      const buzz = () => { try { navigator.vibrate && navigator.vibrate(8); } catch (e) {} };
      const down = (e) => {
        e.preventDefault();
        if (e.pointerId !== undefined) { try { btn.setPointerCapture(e.pointerId); } catch (err) {} }
        input.touchPress(name); btn.classList.add('pressed'); buzz();
      };
      const up = (e) => { e.preventDefault(); input.touchRelease(name); btn.classList.remove('pressed'); };
      btn.addEventListener('pointerdown', down);
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
      btn.addEventListener('pointerleave', up);
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
    });
  }

  // ---------- 触屏技能图标 ----------
  refreshTouchIcons(charId) {
    const map = CHAR_ICONS[charId] || CHAR_ICONS.naowa;
    const art = SKILL_ART[charId] || SKILL_ART.naowa;
    const set = (sel, icon, label, tone, artUrl) => {
      const btn = document.querySelector('#touch-controls .tbtn[data-btn="' + sel + '"]');
      if (!btn) return;
      const ic = btn.querySelector('.tbtn-icon');
      if (ic) ic.innerHTML = ICONS[icon] || '';
      if (tone) btn.style.setProperty('--tone', tone);
      const lb = btn.querySelector('.tbtn-lbl');
      if (lb) lb.textContent = label || '';
      // 手绘技能图标
      let img = btn.querySelector('.tbtn-art');
      if (artUrl) {
        if (!img) {
          img = document.createElement('img');
          img.className = 'tbtn-art';
          img.alt = '';
          btn.insertBefore(img, btn.firstChild);
        }
        img.onerror = () => { btn.classList.remove('has-art'); };
        img.onload = () => btn.classList.add('has-art');
        img.src = artUrl + '?v=3';
        btn.classList.add('has-art');
      } else {
        if (img && img.parentNode) img.parentNode.removeChild(img);
        btn.classList.remove('has-art');
      }
    };
    set('atk', map.atk, map.atkName, map.atkTone, art.atk);
    set('s1', map.s1, map.s1Name, map.s1Tone, art.s1);
    set('s2', map.s2, map.s2Name, map.s2Tone, art.s2);
    set('jump', 'jump', '跳', '#8ecbff', SKILL_ART.jump);
  }

  // ---------- 返回按钮 ----------
  bindScreens() {
    document.querySelectorAll('[data-back]').forEach((b) => b.addEventListener('click', () => {
      audio.synth('ui');
      this.showScreen('screen-' + b.dataset.back);
    }));
  }

  // ---------- 设置 ----------
  applySettingsToInputs() {
    const s = getSave().settings;
    $('set-mute').checked = !!s.mute;
    $('set-music').checked = !!s.music;
    $('set-sfx').checked = !!s.sfx;
    $('set-shake').checked = !!s.shake;
    $('btn-sound').textContent = s.mute ? '🔇' : '🔊';
    audio.applySettings(s);
  }
  bindSettings() {
    const change = () => {
      const s = {
        mute: $('set-mute').checked, music: $('set-music').checked,
        sfx: $('set-sfx').checked, shake: $('set-shake').checked,
      };
      patchSave({ settings: s });
      audio.applySettings(s);
      $('btn-sound').textContent = s.mute ? '🔇' : '🔊';
      window.MB.setShake && window.MB.setShake(s.shake);
    };
    ['set-mute', 'set-music', 'set-sfx', 'set-shake'].forEach((id) => $(id).addEventListener('change', change));
    $('btn-settings-close').addEventListener('click', () => this.hideModal('screen-settings'));
    $('btn-resume').addEventListener('click', () => { this.hideModal('screen-pause'); window.MB.resume(); });
    $('btn-restart-room').addEventListener('click', () => { this.hideModal('screen-pause'); this.setHud(true); window.MB.restartRoom(); });
    $('btn-to-title').addEventListener('click', () => { this.hideModal('screen-pause'); window.MB.toTitle(); });
    $('btn-retry').addEventListener('click', () => { this.hideModal('screen-death'); this.setHud(true); window.MB.retryRoom(); });
    $('btn-death-title').addEventListener('click', () => { this.hideModal('screen-death'); window.MB.toTitle(); });
    $('btn-shop-skip').addEventListener('click', () => {
      this.hideModal('screen-shop');
      this.setHud(true);
      window.MB.shopClose();
    });
    $('btn-shop-close').addEventListener('click', () => {
      this.hideModal('screen-shop');
      this.setHud(true);
      window.MB.shopClose();
    });
    $('btn-next-level').addEventListener('click', () => { this.hideModal('screen-result'); window.MB.nextLevel(); });
    $('btn-replay').addEventListener('click', () => { this.hideModal('screen-result'); this.setHud(true); window.MB.replayLevel(); });
    $('btn-result-title').addEventListener('click', () => { this.hideModal('screen-result'); window.MB.toTitle(); });
  }

  // ---------- 商店 ----------
  showShop(d) {
    this.setHud(false);
    $('shop-coins').textContent = d.coins;
    const isEnd = !!d.levelEnd;
    $('shop-eyebrow').textContent = isEnd ? '通关奖励已到账' : '补给站';
    $('shop-title').textContent = isEnd ? '花掉补给币，再上路' : '有点上头了，选一招';
    $('shop-sub').innerHTML = isEnd
      ? '本关奖励 +' + (d.bonus || 0) + ' 补给币，买完进入结算 <span class="coin">🪙 <b id="shop-coins"></b></span>'
      : '花掉手里的补给币，变强再上路 <span class="coin">🪙 <b id="shop-coins"></b></span>';
    $('shop-coins').textContent = d.coins;
    $('btn-shop-skip').textContent = isEnd ? '买完了，看结算' : '继续冒险';
    const list = $('shop-list');
    list.innerHTML = '';
    for (const opt of d.options) {
      const lv = d.upgrades[opt.key] || 0;
      const maxed = lv >= opt.max;
      const cost = maxed ? '—' : opt.costs[lv];
      const card = document.createElement('div');
      card.className = 'shop-card';
      card.innerHTML = `
        <div class="ico">${opt.icon}</div>
        <h4>${opt.name}</h4>
        <p>${opt.desc}</p>
        <div class="lvl">Lv.${lv} / ${opt.max}</div>
        <button class="buy" ${maxed || d.coins < cost ? 'disabled' : ''}>${maxed ? '已满级' : '🪙 ' + cost}</button>`;
      card.querySelector('.buy').addEventListener('click', () => {
        if (window.MB.shopBuy(opt.key)) {
          const skip = $('btn-shop-skip');
          skip.classList.add('primary');
          skip.textContent = isEnd ? '买完了，看结算' : '继续冒险';
        }
      });
      list.appendChild(card);
    }
    this.showModal('screen-shop');
  }

  // ---------- 结算 ----------
  showResult(d) {
    this.setHud(false);
    $('result-title').textContent = `${d.name} · 通关！`;
    $('res-time').textContent = d.timeText;
    $('res-kills').textContent = d.kills;
    $('res-combo').textContent = d.maxCombo;
    $('res-coins').textContent = d.coins;
    const hasNext = d.levelIndex + 1 < LEVELS.length;
    $('btn-next-level').classList.toggle('hidden', !hasNext);
    this.showModal('screen-result');
  }

  // ---------- 双人 ----------
  openDuel() {
    this.renderDuelChars();
    this.showModal('screen-duel');
    $('duel-room-info').classList.add('hidden');
    $('duel-status').textContent = '创建房间后把 4 位房号发给同学';
  }
  bindDuel() {
    document.querySelectorAll('.duel-tabs .tab').forEach((t) => {
      t.addEventListener('click', () => {
        document.querySelectorAll('.duel-tabs .tab').forEach((x) => x.classList.remove('active'));
        t.classList.add('active');
        this.duelMode = t.dataset.mode;
        $('duel-online').classList.toggle('hidden', this.duelMode !== 'online');
        $('duel-local').classList.toggle('hidden', this.duelMode !== 'local');
        this.renderDuelChars();
      });
    });
    $('btn-create-room').addEventListener('click', () => {
      const name = ($('duel-name').value || '房主').slice(0, 8);
      let room = ($('duel-room').value || '').replace(/\D/g, '');
      if (room.length !== 4) room = String(1000 + Math.floor(Math.random() * 9000));
      $('duel-room').value = room;
      window.MB.createRoom({ room, name, charId: this.p1char });
    });
    $('btn-join-room').addEventListener('click', () => {
      const name = ($('duel-name').value || '挑战者').slice(0, 8);
      const room = ($('duel-room').value || '').replace(/\D/g, '');
      if (room.length !== 4) { $('duel-status').textContent = '请输入 4 位房号'; return; }
      window.MB.joinRoom({ room, name, charId: this.p1char });
    });
    $('btn-local-duel').addEventListener('click', () => {
      window.MB.startLocalDuel({ p1: this.p1char, p2: this.p2char });
      this.hideModal('screen-duel');
    });
    $('btn-duel-back').addEventListener('click', () => { window.MB.leaveRoom(); this.hideModal('screen-duel'); });
  }

  renderDuelChars() {
    const wrap = $('duel-chars');
    wrap.innerHTML = '';
    const slots = this.duelMode === 'local' ? 2 : 1;
    for (let i = 0; i < slots; i++) {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;gap:10px;justify-content:center;width:100%;margin-bottom:8px;align-items:center';
      const label = document.createElement('span');
      label.textContent = i === 0 ? 'P1' : 'P2';
      label.style.cssText = 'color:' + (i === 0 ? 'var(--gold-bright)' : 'var(--blue)') + ';font-weight:800;width:36px';
      row.appendChild(label);
      for (const cid of CHAR_ORDER) {
        const c = CHARS[cid];
        const el = document.createElement('button');
        const cur = i === 0 ? this.p1char : this.p2char;
        el.className = 'mini-char ' + (i === 0 ? 'p1' : 'p2');
        if (cid !== cur) el.style.opacity = '.6';
        const img = this.portraitFor(cid);
        el.innerHTML = `${img ? `<img src="${img}" />` : `<div style="font-size:40px">${c.icon}</div>`}<b>${c.name}</b>`;
        el.addEventListener('click', () => {
          if (i === 0) { this.p1char = cid; this.charId = cid; this.refreshTouchIcons(cid); } else this.p2char = cid;
          this.renderDuelChars();
        });
        row.appendChild(el);
      }
      wrap.appendChild(row);
    }
  }

  setDuelStatus(text) { $('duel-status').textContent = text; }
  setRoomInfo(code, role, peer) {
    $('duel-room-info').classList.remove('hidden');
    $('room-code').textContent = code;
    $('room-role').textContent = role === 'host' ? '你是房主' : '你是客机';
    if (peer) this.setDuelStatus(`对手已加入：${peer.name || '勇者'} · ${CHARS[peer.char] ? CHARS[peer.char].name : ''}`);
    else this.setDuelStatus('等待对手加入…把房号发给同学');
  }

  // ---------- 事件总线 ----------
  bindBus() {
    const b = this.bus;
    b.addEventListener('mb:hud', (e) => { if (this.playing) this.updateHud(e.detail); });
    b.addEventListener('mb:combo', (e) => {
      const d = e.detail;
      const el = $('combo');
      if (d.combo >= 3) {
        el.classList.remove('hidden');
        $('combo-num').textContent = d.combo;
        el.classList.remove('pop');
        void el.offsetWidth;
        el.classList.add('pop');
      } else el.classList.add('hidden');
    });
    b.addEventListener('mb:hint', (e) => {
      const { text, dur = 3 } = e.detail;
      $('hint-text').textContent = text;
      $('hint').classList.remove('hidden');
      clearTimeout(this._hintTimer);
      this._hintTimer = setTimeout(() => $('hint').classList.add('hidden'), dur * 1000);
    });
    b.addEventListener('mb:controls-fade', (e) => {
      const tc = $('touch-controls');
      if (tc) tc.classList.toggle('faded', !!e.detail.fade);
    });
    b.addEventListener('mb:chapter', (e) => {
      $('hud-chapter-sub').textContent = e.detail.sub;
      $('hud-chapter-name').textContent = e.detail.name;
    });
    b.addEventListener('mb:boss', (e) => {
      $('boss-name').textContent = e.detail.name;
      $('boss-fill').style.width = '100%';
    });
    b.addEventListener('mb:pause', (e) => {
      if (e.detail) this.showModal('screen-pause'); else this.hideModal('screen-pause');
    });
    b.addEventListener('mb:player-dead', () => { this.setHud(false); this.showModal('screen-death'); });
    b.addEventListener('mb:shop', (e) => this.showShop(e.detail));
    b.addEventListener('mb:level-clear', (e) => this.showResult(e.detail));
    b.addEventListener('mb:duel-room', (e) => this.setRoomInfo(e.detail.code, e.detail.role, e.detail.peer));
    b.addEventListener('mb:duel-status', (e) => this.setDuelStatus(e.detail.text));
    b.addEventListener('mb:duel-start', () => {
      this.hideModal('screen-duel');
      this.setHud(true);
      $('hud').classList.add('duel');
      this.mode = 'duel';
      this.refreshTouchIcons(this.charId);
    });
    b.addEventListener('mb:duel-end', () => {
      $('hud').classList.remove('duel');
      this.setHud(false);
    });
  }
}










