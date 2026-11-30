// 尝试把剪贴板里的文件粘贴进 WorkBuddy 输入框
import http from 'node:http';

const CDP_PORT = 9222;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function getTargets() {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: CDP_PORT, path: '/json' }, (res) => {
      let b = '';
      res.on('data', (d) => (b += d));
      res.on('end', () => {
        try {
          resolve(JSON.parse(b).filter((t) => t.type === 'page' && /renderer\/index\.html/.test(t.url)));
        } catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
}

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) {
        const p = this.pending.get(m.id); this.pending.delete(m.id);
        m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result);
      }
    };
  }
  open() { return new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = () => rej(new Error('ws err')); }); }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { resolve: res, reject: rej });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); rej(new Error('timeout ' + method)); } }, 20000);
    });
  }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true });
    if (r.exceptionDetails) throw new Error('JS ' + JSON.stringify(r.exceptionDetails).slice(0, 200));
    return r.result && r.result.value;
  }
}

const targets = await getTargets();
const cdp = new CDP(targets[0].webSocketDebuggerUrl);
await cdp.open();
await cdp.send('Runtime.enable');
await cdp.send('Input.setIgnoreInputEvents', { ignore: false });

// 聚焦输入框
const focus = await cdp.eval(`(function(){
  const ed=[...document.querySelectorAll('[contenteditable=true],textarea')].find(e=>e.offsetParent!==null);
  if(!ed) return 'no-editor';
  ed.focus();
  const r=ed.getBoundingClientRect();
  return JSON.stringify({ok:true,x:r.x+r.width/2,y:r.y+r.height/2, tag:ed.tagName});
})()`);
console.log('focus:', focus);
const info = JSON.parse(focus);
if (info.ok) {
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: info.x, y: info.y, button: 'left', clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: info.x, y: info.y, button: 'left', clickCount: 1 });
  await sleep(300);
  // Ctrl+V
  await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', modifiers: 2, windowsVirtualKeyCode: 86, code: 'KeyV', key: 'v' });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', modifiers: 2, windowsVirtualKeyCode: 86, code: 'KeyV', key: 'v' });
  await sleep(2500);
}
const st = await cdp.eval(`(function(){
  const body=document.body.innerText;
  return JSON.stringify({
    body: body.slice(0,500),
    hasZip: /milkbubble|zip|MB/i.test(body),
    chips: [...document.querySelectorAll('[class*=attach],[class*=file],[class*=upload]')].map(e=>(e.className||'').toString().slice(0,40)).slice(0,10)
  });
})()`);
console.log('after paste:', st);
process.exit(0);
