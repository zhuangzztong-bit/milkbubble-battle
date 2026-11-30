// ===== 音频：BGM（原作 mp3）+ 音效 + WebAudio 合成 =====
export class AudioMan {
  constructor() {
    this.scene = null;
    this.ctx = null;
    this.bgm = null;
    this.bgmKey = null;
    this.settings = { mute: false, music: true, sfx: true };
    this.volume = { music: 0.5, sfx: 0.7 };
    this._lastSfx = new Map();
  }

  init(scene) {
    this.scene = scene;
  }

  applySettings(s) {
    this.settings = Object.assign(this.settings, s || {});
    if (this.settings.mute || !this.settings.music) this.stopBgm();
    else if (this.bgmKey) this.playBgm(this.bgmKey, this.bgm && this.bgm.loop);
  }

  _ensureCtx() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  playBgm(key, loop = true, fade = 0.6) {
    if (!this.scene || this.settings.mute || !this.settings.music) return;
    if (this.bgmKey === key && this.bgm && this.bgm.isPlaying) return;
    this.stopBgm(0.25);
    try {
      const s = this.scene.sound.add(key, { loop, volume: 0 });
      s.play();
      this.scene.tweens.add({ targets: s, volume: this.volume.music, duration: fade * 1000 });
      this.bgm = s;
      this.bgmKey = key;
    } catch (e) {
      console.warn('bgm fail', key, e);
    }
  }

  stopBgm(fade = 0.4) {
    if (!this.bgm || !this.scene) return;
    const s = this.bgm;
    if (fade > 0) {
      this.scene.tweens.add({
        targets: s, volume: 0, duration: fade * 1000,
        onComplete: () => { try { s.stop(); s.destroy(); } catch (e) {} },
      });
    } else {
      try { s.stop(); s.destroy(); } catch (e) {}
    }
    this.bgm = null;
    this.bgmKey = null;
  }

  /** 播放音频文件音效（带节流） */
  sfx(key, { volume = this.volume.sfx, minGap = 0.04 } = {}) {
    if (!this.scene || this.settings.mute || !this.settings.sfx) return;
    const t = performance.now() / 1000;
    const last = this._lastSfx.get(key) || 0;
    if (t - last < minGap) return;
    this._lastSfx.set(key, t);
    try {
      this.scene.sound.play(key, { volume });
    } catch (e) {}
  }

  /** WebAudio 合成短音：hit / shoot / jump / dash / shield / pickup / hurt / ui / crit / beam / snap / card / roll */
  synth(kind) {
    if (this.settings.mute || !this.settings.sfx) return;
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const t0 = ctx.currentTime;
    const g = ctx.createGain();
    g.connect(ctx.destination);
    const dur = { hit: 0.09, crit: 0.16, shoot: 0.07, jump: 0.12, dash: 0.16, shield: 0.2, pickup: 0.18, hurt: 0.14, ui: 0.06, boom: 0.35, beam: 0.3, snap: 0.42, card: 0.35, roll: 0.18 }[kind] || 0.1;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime({ hit: 0.16, crit: 0.24, shoot: 0.07, jump: 0.08, dash: 0.12, shield: 0.1, pickup: 0.1, hurt: 0.18, ui: 0.05, boom: 0.3, beam: 0.2, snap: 0.34, card: 0.14, roll: 0.1 }[kind] || 0.1, t0 + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    if (kind === 'hit' || kind === 'crit' || kind === 'boom') {
      const o = ctx.createOscillator();
      o.type = 'square';
      const f = { hit: 190, crit: 260, boom: 80 }[kind] || 200;
      const det = 0.94 + Math.random() * 0.14;
      o.frequency.setValueAtTime(f * det, t0);
      o.frequency.exponentialRampToValueAtTime(f * 0.45, t0 + dur);
      o.connect(g); o.start(t0); o.stop(t0 + dur + 0.02);
      if (kind === 'boom') {
        const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.setValueAtTime(120, t0);
        o2.frequency.exponentialRampToValueAtTime(40, t0 + dur); o2.connect(g); o2.start(t0); o2.stop(t0 + dur);
      }
    } else if (kind === 'beam') {
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(1400, t0);
      o.frequency.exponentialRampToValueAtTime(220, t0 + dur);
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 1.4;
      o.connect(f); f.connect(g); o.start(t0); o.stop(t0 + dur + 0.02);
      const n = this._noise(ctx, dur, 0.9); const nb = ctx.createBufferSource(); nb.buffer = n;
      const ng = ctx.createGain(); ng.gain.value = 0.18; nb.connect(ng); ng.connect(ctx.destination); nb.start(t0);
    } else if (kind === 'snap') {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(90, t0); o.frequency.exponentialRampToValueAtTime(28, t0 + dur);
      o.connect(g); o.start(t0); o.stop(t0 + dur);
      const o2 = ctx.createOscillator(); o2.type = 'triangle';
      o2.frequency.setValueAtTime(2100, t0); o2.frequency.exponentialRampToValueAtTime(600, t0 + 0.09);
      const g2 = ctx.createGain(); g2.gain.setValueAtTime(0.09, t0); g2.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.12);
      o2.connect(g2); g2.connect(ctx.destination); o2.start(t0); o2.stop(t0 + 0.13);
    } else if (kind === 'card') {
      [660, 880, 1180].forEach((f, i) => {
        const o = ctx.createOscillator(); o.type = 'triangle';
        const gg = ctx.createGain();
        gg.gain.setValueAtTime(0.0001, t0 + i * 0.06);
        gg.gain.exponentialRampToValueAtTime(0.08, t0 + i * 0.06 + 0.01);
        gg.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.06 + 0.16);
        o.frequency.value = f; o.connect(gg); gg.connect(ctx.destination);
        o.start(t0 + i * 0.06); o.stop(t0 + i * 0.06 + 0.17);
      });
    } else if (kind === 'roll') {
      const b = ctx.createBufferSource(); b.buffer = this._noise(ctx, dur, 1.6);
      b.connect(g); b.start(t0);
    } else if (kind === 'shoot') {
      const o = ctx.createOscillator(); o.type = 'triangle';
      o.frequency.setValueAtTime(880, t0); o.frequency.exponentialRampToValueAtTime(1600, t0 + dur);
      o.connect(g); o.start(t0); o.stop(t0 + dur + 0.02);
    } else if (kind === 'jump') {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(320, t0); o.frequency.exponentialRampToValueAtTime(760, t0 + dur);
      o.connect(g); o.start(t0); o.stop(t0 + dur + 0.02);
    } else if (kind === 'dash') {
      const b = ctx.createBufferSource();
      b.buffer = this._noise(ctx, dur, 2.2);
      b.connect(g); b.start(t0);
    } else if (kind === 'shield') {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(520, t0); o.frequency.exponentialRampToValueAtTime(1040, t0 + dur);
      o.connect(g); o.start(t0); o.stop(t0 + dur + 0.02);
    } else if (kind === 'pickup') {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(660, t0); o.frequency.setValueAtTime(990, t0 + dur * 0.5);
      o.connect(g); o.start(t0); o.stop(t0 + dur + 0.02);
    } else if (kind === 'hurt') {
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(220, t0); o.frequency.exponentialRampToValueAtTime(90, t0 + dur);
      o.connect(g); o.start(t0); o.stop(t0 + dur + 0.02);
    } else {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(520, t0); o.frequency.exponentialRampToValueAtTime(780, t0 + dur);
      o.connect(g); o.start(t0); o.stop(t0 + dur + 0.02);
    }
  }

  _noise(ctx, dur, power = 1) {
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, power);
    return buf;
  }
}

export const audio = new AudioMan();
