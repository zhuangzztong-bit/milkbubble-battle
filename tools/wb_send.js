// 发送提示词并等待 WorkBuddy 部署完成
import http from 'node:http';
import fs from 'node:fs';

const CDP_PORT = 9222;
const PROMPT_FILE = process.argv[2] || 'D:\\creator\\milkbubble-v2\\deploy\\WorkBuddy-prompt.txt';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function getTargets() {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: CDP_PORT, path: '/json' }, (res) => {
      let b = '';
      res.on('data', (d) => (b += d));
      res.on('end', () => { try { resolve(JSON.parse(b).filter((t) => t.type === 'page' && /renderer\/index\.html/.test(t.url))); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl); this.id = 0; this.pending = new Map();
    this.ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) { const p = this.pending.get(m.id); this.pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); }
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

const prompt = fs.readFileSync(PROMPT_FILE, 'utf8');
const focus = await cdp.eval(`(function(){
  const ed=[...document.querySelectorAll('[contenteditable=true]')].find(e=>e.offsetParent!==null);
  if(!ed) return 'no';
  ed.focus(); const r=ed.getBoundingClientRect();
  return JSON.stringify({x:r.x+r.width/2,y:r.y+r.height/2});
})()`);
console.log('focus:', focus);
const info = JSON.parse(focus);
await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: info.x, y: info.y, button: 'left', clickCount: 1 });
await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: info.x, y: info.y, button: 'left', clickCount: 1 });
await sleep(200);
await cdp.send('Input.insertText', { text: prompt });
await sleep(800);
const len = await cdp.eval(`(function(){const ed=[...document.querySelectorAll('[contenteditable=true]')].find(e=>e.offsetParent!==null);return ed?(ed.innerText||'').length:-1})()`);
console.log('prompt chars:', len);
const sendRes = await cdp.eval(`(function(){
  const b=[...document.querySelectorAll('button')].find(x=>x.getAttribute('aria-label')==='发送');
  if(!b) return 'no-send';
  if(b.disabled) return 'disabled';
  b.click(); return 'clicked';
})()`);
console.log('send:', sendRes);

let last = '';
for (let i = 0; i < 36; i++) {
  await sleep(15000);
  const st = await cdp.eval(`(function(){
    const t=document.body.innerText||'';
    const m=t.match(/https?:\\/\\/[a-z0-9.-]+\\.app\\.workbuddy\\.host[^\\s)）"']*/i);
    return JSON.stringify({url:m?m[0]:null, len:t.length, tail:t.slice(-300)});
  })()`);
  const o = JSON.parse(st);
  if (o.tail !== last) { console.log(`[${i}] url=${o.url} tail=${o.tail.slice(-180).replace(/\n/g, ' | ')}`); last = o.tail; }
  if (o.url) { console.log('FOUND URL:', o.url); break; }
}
process.exit(0);
