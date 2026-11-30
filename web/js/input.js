// ===== 输入：键盘双人 + 触屏单角色 =====
const P1 = {
  left: ['KeyA'], right: ['KeyD'], up: ['KeyW'], down: ['KeyS'],
  jump: ['Space'], atk: ['KeyJ'], s1: ['KeyK'], s2: ['KeyL'],
};
const P2 = {
  left: ['ArrowLeft'], right: ['ArrowRight'], up: ['ArrowUp'], down: ['ArrowDown'],
  jump: ['Enter'], atk: ['Comma'], s1: ['Period'], s2: ['Slash'],
};

const now = () => performance.now() / 1000;

export class Input {
  constructor() {
    this.down = new Set();
    this.pressed = new Set();
    this.touch = { mx: 0, my: 0, down: new Set(), pressed: new Set() };
    this.enabled = true;
    this.pausePressed = false;
    this._bind();
  }

  _bind() {
    window.addEventListener('keydown', (e) => {
      if (!this.enabled) return;
      const c = e.code;
      if (c === 'Escape' || c === 'KeyP') {
        if (!e.repeat) this.pausePressed = true;
        return;
      }
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter'].includes(c)) e.preventDefault();
      if (!e.repeat) this.pressed.add(c);
      this.down.add(c);
    });
    window.addEventListener('keyup', (e) => {
      this.down.delete(e.code);
    });
    window.addEventListener('blur', () => {
      this.down.clear();
      this.touch.down.clear();
      this.touch.mx = this.touch.my = 0;
    });
  }

  // ---- 触屏接口（ui.js 调用）----
  setJoystick(mx, my) {
    this.touch.mx = mx;
    this.touch.my = my;
  }
  touchPress(btn) {
    this.touch.down.add(btn);
    this.touch.pressed.add(btn);
  }
  touchRelease(btn) {
    this.touch.down.delete(btn);
  }
  clearTouch() {
    this.touch.down.clear();
    this.touch.pressed.clear();
    this.touch.mx = this.touch.my = 0;
  }

  _axis(keys) {
    let v = 0;
    if (keys.left.some((k) => this.down.has(k))) v -= 1;
    if (keys.right.some((k) => this.down.has(k))) v += 1;
    return v;
  }
  _axisY(keys) {
    let v = 0;
    if (keys.up.some((k) => this.down.has(k))) v -= 1;
    if (keys.down.some((k) => this.down.has(k))) v += 1;
    return v;
  }

  /** pid: 1 或 2；touch 只作用在 1 号玩家（手机单人） */
  get(pid = 1) {
    const k = pid === 2 ? P2 : P1;
    const touchActive = pid === 1;
    let mx = this._axis(k);
    let my = this._axisY(k);
    if (touchActive) {
      if (Math.abs(this.touch.mx) > 0.08) mx = this.touch.mx;
      if (Math.abs(this.touch.my) > 0.08) my = this.touch.my;
    }
    const isDown = (keys, tname) =>
      keys.some((c) => this.down.has(c)) || (touchActive && this.touch.down.has(tname));
    const isPressed = (keys, tname) =>
      keys.some((c) => this.pressed.has(c)) || (touchActive && this.touch.pressed.has(tname));

    return {
      mx: Math.max(-1, Math.min(1, mx)),
      my: Math.max(-1, Math.min(1, my)),
      jumpDown: isDown(k.jump, 'jump'),
      jumpPressed: isPressed(k.jump, 'jump'),
      atkDown: isDown(k.atk, 'atk'),
      atkPressed: isPressed(k.atk, 'atk'),
      s1Down: isDown(k.s1, 's1'),
      s1Pressed: isPressed(k.s1, 's1'),
      s2Down: isDown(k.s2, 's2'),
      s2Pressed: isPressed(k.s2, 's2'),
    };
  }

  /** 每帧末尾清边沿 */
  endFrame() {
    this.pressed.clear();
    this.touch.pressed.clear();
    this.pausePressed = false;
  }
}

export const input = new Input();
