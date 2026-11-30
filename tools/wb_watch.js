// 轮询 WorkBuddy 页面文本，观察部署/更新进度
import http from 'node:http';
const CDP_PORT = 9222;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KW = process.argv[2] || '更新完成';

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
  constructor(wsUrl) { this.ws = new WebSocket(wsUrl); this.id = 0; this.pending = new Map();
    this.ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && this.pending.has(m.id)) { const p = this.pending.get(m.id); this.pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); } }; }
  open() { return new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = () => rej(new Error('ws')); }); }
  send(method, params = {}) { const id = ++this.id; return new Promise((res, rej) => { this.pending.set(id, { resolve: res, reject: rej }); this.ws.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); rej(new Error('timeout')); } }, 20000); }); }
  async eval(expr) { const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true }); return r.result && r.result.value; }
}
const targets = await getTargets();
const cdp = new CDP(targets[0].webSocketDebuggerUrl);
await cdp.open();
await cdp.send('Runtime.enable');
let last = '';
for (let i = 0; i < 40; i++) {
  const t = await cdp.eval(`(function(){const t=document.body.innerText||'';return t.slice(-700)})()`);
  if (t !== last) { console.log(`\n--- [${i}] ---\n` + t.slice(-420).replace(/\n+/g, ' | ')); last = t; }
  if (t.includes(KW) || (t.includes('/health') && t.includes('ok'))) { console.log('\nHIT', KW); }
  await sleep(15000);
}
process.exit(0);
