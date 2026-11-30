// WorkBuddy 部署自动化：上传 zip + 填提示词 + 发送 + 轮询结果
// 用法: node tools/wb_deploy.js [--stage upload|send|watch|all] [--file <zip>] [--prompt <txt>]
import fs from 'node:fs';
import http from 'node:http';

const CDP_PORT = 9222;
const args = process.argv.slice(2);
const opt = (name, def = null) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : def;
};
const stage = opt('stage', 'all');
const FILE = opt('file', 'D:\\creator\\milkbubble-v2\\milkbubble-v2-deploy.zip');
const PROMPT = opt('prompt', 'D:\\creator\\milkbubble-v2\\deploy\\WorkBuddy-prompt.txt');

function getTargets() {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: CDP_PORT, path: '/json' }, (res) => {
      let b = '';
      res.on('data', (d) => (b += d));
      res.on('end', () => {
        try {
          const list = JSON.parse(b);
          resolve(list.filter((t) => t.type === 'page' && /renderer\/index\.html/.test(t.url)));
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
    this.events = [];
    this.ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else {
        this.events.push(msg);
      }
    };
  }
  open() {
    return new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = (e) => reject(new Error('ws error'));
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (this.pending.has(id)) { this.pending.delete(id); reject(new Error('timeout ' + method)); }
      }, 30000);
    });
  }
  async eval(expr, awaitPromise = false) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise });
    if (r.exceptionDetails) throw new Error('JS: ' + JSON.stringify(r.exceptionDetails).slice(0, 300));
    return r.result && r.result.value;
  }
  close() { try { this.ws.close(); } catch {} }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const targets = await getTargets();
  if (!targets.length) throw new Error('找不到 WorkBuddy 页面目标（9222）');
  const cdp = new CDP(targets[0].webSocketDebuggerUrl);
  await cdp.open();
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('DOM.enable');

  console.log('已连接 WorkBuddy:', targets[0].title, targets[0].url.slice(0, 60));

  if (stage === 'upload' || stage === 'all') {
    // 打开「更多操作」菜单并点「添加文件」
    const clicked = await cdp.eval(`(function(){
      const bs=[...document.querySelectorAll('button')];
      const more=bs.find(b=>b.getAttribute('aria-label')==='更多操作');
      if(!more) return 'no-more';
      more.click();
      return 'menu-opened';
    })()`);
    console.log('菜单:', clicked);
    await sleep(600);
    // 启用文件选择拦截
    await cdp.send('Page.setInterceptFileChooserDialog', { enabled: true }).catch(() => {});
    const add = await cdp.eval(`(function(){
      const els=[...document.querySelectorAll('*')].filter(e=>e.children.length===0 && (e.innerText||'').trim()==='添加文件');
      if(!els.length) return 'no-item';
      const el=els[0];
      (el.closest('button,[role=menuitem],li,div')||el).click();
      return 'clicked-add';
    })()`);
    console.log('添加文件:', add);

    // 等待文件选择事件
    let backendNodeId = null;
    for (let i = 0; i < 30 && !backendNodeId; i++) {
      await sleep(200);
      const ev = cdp.events.find((e) => e.method === 'Page.fileChooserOpened');
      if (ev) backendNodeId = ev.params.backendNodeId;
    }
    if (backendNodeId) {
      await cdp.send('DOM.setFileInputFiles', { files: [FILE], backendNodeId });
      console.log('已通过 fileChooser 设置文件:', FILE);
    } else {
      // 兜底：直接找 input[type=file]
      const doc = await cdp.send('DOM.getDocument', { depth: -1 });
      const q = await cdp.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: 'input[type=file]' }).catch(() => null);
      if (q && q.nodeId) {
        await cdp.send('DOM.setFileInputFiles', { files: [FILE], nodeId: q.nodeId });
        console.log('已通过 input[type=file] 设置文件');
      } else {
        console.log('未找到文件选择框，可能需要手动选择');
      }
    }
    await sleep(3000);
    const st = await cdp.eval(`(function(){
      const t=document.body.innerText.slice(0,600);
      return JSON.stringify({hasFile:/milkbubble|zip|上传|附件/i.test(t), text:t.slice(0,300)});
    })()`);
    console.log('上传后页面状态:', st);
  }

  if (stage === 'send' || stage === 'all') {
    const prompt = fs.readFileSync(PROMPT, 'utf8');
    const ok = await cdp.eval(`(function(){
      const ed=[...document.querySelectorAll('[contenteditable=true],textarea')].find(e=>e.offsetParent!==null);
      if(!ed) return 'no-editor';
      ed.focus();
      return 'focused';
    })()`);
    console.log('输入框:', ok);
    await cdp.send('Input.insertText', { text: prompt });
    await sleep(800);
    const typed = await cdp.eval(`(function(){
      const ed=[...document.querySelectorAll('[contenteditable=true],textarea')].find(e=>e.offsetParent!==null);
      return ed ? (ed.innerText||ed.value||'').length : -1;
    })()`);
    console.log('已输入字符数:', typed);
    const sent = await cdp.eval(`(function(){
      const b=[...document.querySelectorAll('button')].find(x=>x.getAttribute('aria-label')==='发送');
      if(!b) return 'no-send';
      b.click();
      return 'sent';
    })()`);
    console.log('发送:', sent);
  }

  if (stage === 'watch' || stage === 'all') {
    for (let i = 0; i < 40; i++) {
      await sleep(15000);
      const st = await cdp.eval(`(function(){
        const t=document.body.innerText;
        const m=t.match(/https?:\\/\\/[a-z0-9.-]+\\.app\\.workbuddy\\.host[^\\s)）]*/i);
        return JSON.stringify({url:m?m[0]:null, tail:t.slice(-400)});
      })()`);
      console.log(`[${i}]`, st.slice(0, 600));
      if (st && st.includes('app.workbuddy.host')) break;
    }
  }
  cdp.close();
  process.exit(0);
}

main().catch((e) => { console.error('ERR', e.message); process.exit(1); });
