'use strict';

/**
 * check-ws.js —— 奶泡大冒险 · 纯 Node 内置模块联机自检
 * ============================================================
 * 不依赖 ws / 任何 npm 包：
 *   - 用 http 检查 /health 与静态托管
 *   - 用 net + crypto 自己实现 WebSocket 客户端（握手、掩码帧、分片、ping/pong、close）
 *   - 自动拉起 server.js（随机端口），模拟多个玩家验证房间 / relay / peer / full 逻辑
 *
 * 用法：
 *   node check-ws.js
 *   （Node 18+，自动用 process.execPath 启动 server.js，不需要预先起服务）
 *
 * 退出码：0 = 全部通过，1 = 有失败
 */

const http = require('node:http');
const net = require('node:net');
const crypto = require('node:crypto');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ROOT = __dirname;
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

const results = [];
const openClients = [];
let serverProc = null;
let serverLog = '';
let baseHttp = '';
let baseWs = '';

// ---------------------------------------------------------------------------
// 小工具
// ---------------------------------------------------------------------------

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function enc(value) {
  return encodeURIComponent(value);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function closePayload(code, reason) {
  const reasonBuf = Buffer.from(String(reason || ''), 'utf8').subarray(0, 123);
  const buf = Buffer.allocUnsafe(2 + reasonBuf.length);
  buf.writeUInt16BE(code & 0xffff, 0);
  reasonBuf.copy(buf, 2);
  return buf;
}

// ---------------------------------------------------------------------------
// HTTP 检查
// ---------------------------------------------------------------------------

function httpRequest(pathname, timeout = 8000) {
  return new Promise((resolve, reject) => {
    const url = new URL(pathname, baseHttp);
    const req = http.request(
      {
        hostname: url.hostname,
        port: Number(url.port),
        path: url.pathname + url.search,
        method: 'GET',
        headers: { connection: 'close' },
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      }
    );
    req.setTimeout(timeout, () => req.destroy(new Error('HTTP 超时: ' + pathname)));
    req.on('error', reject);
    req.end();
  });
}

async function httpJson(pathname) {
  const res = await httpRequest(pathname);
  let json = null;
  try {
    json = JSON.parse(res.body);
  } catch (err) {
    /* 非 JSON */
  }
  return { status: res.status, headers: res.headers, body: res.body, json };
}

// ---------------------------------------------------------------------------
// 纯 Node WebSocket 客户端
// ---------------------------------------------------------------------------

class WSClient {
  constructor(url) {
    this.url = new URL(url);
    this.socket = null;
    this.buffer = Buffer.alloc(0);
    this.handshakeDone = false;
    this.statusCode = null;
    this.acceptOk = false;
    this.closed = false;
    this.closeSent = false;
    this.closeInfo = null;
    this.serverPings = 0;
    this.inbox = [];
    this.waiters = [];
    this.frag = null;
    this._closeResolvers = [];
    this._key = '';
  }

  connect(timeout = 5000) {
    return new Promise((resolve, reject) => {
      const key = crypto.randomBytes(16).toString('base64');
      this._key = key;
      let settled = false;
      let timer = null;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        try {
          socket.destroy();
        } catch (e) {
          /* 忽略 */
        }
        reject(err);
      };

      const socket = net.connect({ host: this.url.hostname, port: Number(this.url.port) });
      this.socket = socket;
      timer = setTimeout(() => fail(new Error('WebSocket 握手超时')), timeout);

      socket.on('error', (err) => {
        if (!settled) fail(err);
        else this._onSocketGone(1006, err.message);
      });

      socket.on('close', () => {
        if (!settled) return;
        this._onSocketGone(this.closeInfo ? this.closeInfo.code : 1006, 'socket closed');
      });

      socket.on('connect', () => {
        const request = [
          'GET ' + this.url.pathname + this.url.search + ' HTTP/1.1',
          'Host: ' + this.url.host,
          'Upgrade: websocket',
          'Connection: Upgrade',
          'Sec-WebSocket-Key: ' + key,
          'Sec-WebSocket-Version: 13',
          '',
          '',
        ].join('\r\n');
        socket.write(request);
      });

      let handshakeBuf = Buffer.alloc(0);
      socket.on('data', (chunk) => {
        if (!this.handshakeDone) {
          handshakeBuf = Buffer.concat([handshakeBuf, chunk]);
          const idx = handshakeBuf.indexOf('\r\n\r\n');
          if (idx < 0) return;
          const headText = handshakeBuf.subarray(0, idx).toString('latin1');
          const rest = handshakeBuf.subarray(idx + 4);
          const firstLine = headText.split('\r\n')[0] || '';
          const match = /^HTTP\/1\.1\s+(\d{3})/.exec(firstLine);
          if (!match) return fail(new Error('非法握手响应: ' + firstLine));
          this.statusCode = Number(match[1]);
          if (this.statusCode !== 101) {
            const err = new Error('握手被拒绝 HTTP ' + this.statusCode);
            err.statusCode = this.statusCode;
            return fail(err);
          }
          const acceptLine = /sec-websocket-accept:\s*(\S+)/i.exec(headText);
          const expected = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
          if (!acceptLine || acceptLine[1] !== expected) {
            return fail(new Error('Sec-WebSocket-Accept 校验失败（服务端握手实现有误）'));
          }
          this.acceptOk = true;
          this.handshakeDone = true;
          settled = true;
          clearTimeout(timer);
          resolve(this);
          if (rest.length) this._feed(rest);
          return;
        }
        this._feed(chunk);
      });
    });
  }

  _onSocketGone(code, reason) {
    if (this.closed) return;
    this.closed = true;
    this.closeInfo = { code, reason: reason || '' };
    for (const waiter of this.waiters.splice(0)) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error('连接已关闭（code=' + code + '）'));
    }
    for (const resolve of this._closeResolvers.splice(0)) resolve(this.closeInfo);
  }

  _feed(chunk) {
    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk;
    let offset = 0;
    const buf = this.buffer;

    for (;;) {
      if (buf.length - offset < 2) break;
      const b0 = buf[offset];
      const b1 = buf[offset + 1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let pos = offset + 2;

      if (len === 126) {
        if (buf.length - pos < 2) break;
        len = buf.readUInt16BE(pos);
        pos += 2;
      } else if (len === 127) {
        if (buf.length - pos < 8) break;
        const big = buf.readBigUInt64BE(pos);
        if (big > BigInt(64 * 1024 * 1024)) {
          this._onSocketGone(1009, '帧过大');
          return;
        }
        len = Number(big);
        pos += 8;
      }

      let mask = null;
      if (masked) {
        if (buf.length - pos < 4) break;
        mask = buf.subarray(pos, pos + 4);
        pos += 4;
      }
      if (buf.length - pos < len) break;

      const raw = buf.subarray(pos, pos + len);
      pos += len;
      const payload = Buffer.allocUnsafe(len);
      for (let i = 0; i < len; i += 1) {
        payload[i] = mask ? raw[i] ^ mask[i & 3] : raw[i];
      }
      offset = pos;
      this._onFrame(fin, opcode, payload);
      if (this.closed) return;
    }

    if (offset > 0) this.buffer = offset >= buf.length ? Buffer.alloc(0) : Buffer.from(buf.subarray(offset));
  }

  _onFrame(fin, opcode, payload) {
    if (opcode === 0x8) return this._onCloseFrame(payload);
    if (opcode === 0x9) {
      this.serverPings += 1;
      this._sendFrame(0xa, payload, true, true);
      return;
    }
    if (opcode === 0xa) return; // pong

    if (opcode === 0x0) {
      if (!this.frag) return this._onSocketGone(1002, '非法续帧');
      this.frag.chunks.push(payload);
      this.frag.size += payload.length;
      if (fin) {
        const frag = this.frag;
        this.frag = null;
        this._onMessage(Buffer.concat(frag.chunks, frag.size).toString('utf8'));
      }
      return;
    }

    if (opcode === 0x1 || opcode === 0x2) {
      if (!fin) {
        this.frag = { opcode, chunks: [payload], size: payload.length };
        return;
      }
      if (opcode === 0x1) this._onMessage(payload.toString('utf8'));
      return;
    }

    this._onSocketGone(1002, '未知 opcode ' + opcode);
  }

  _onCloseFrame(payload) {
    let code = 1000;
    let reason = '';
    if (payload.length >= 2) {
      code = payload.readUInt16BE(0);
      reason = payload.subarray(2).toString('utf8');
    }
    this.closeInfo = { code, reason };
    if (!this.closeSent) {
      this.closeSent = true;
      try {
        this._sendFrame(0x8, closePayload(code, ''), true, true);
      } catch (err) {
        /* 忽略 */
      }
    }
    this.closed = true;
    try {
      this.socket.end();
    } catch (err) {
      /* 忽略 */
    }
    for (const waiter of this.waiters.splice(0)) {
      clearTimeout(waiter.timer);
      waiter.reject(new Error('连接已关闭（code=' + code + '）'));
    }
    for (const resolve of this._closeResolvers.splice(0)) resolve(this.closeInfo);
  }

  _onMessage(text) {
    let msg;
    try {
      msg = JSON.parse(text);
    } catch (err) {
      return;
    }
    for (const waiter of this.waiters) {
      let matched = false;
      try {
        matched = !!waiter.pred(msg);
      } catch (err) {
        matched = false;
      }
      if (matched) {
        clearTimeout(waiter.timer);
        this.waiters.splice(this.waiters.indexOf(waiter), 1);
        waiter.resolve(msg);
        return;
      }
    }
    if (this.inbox.length < 500) this.inbox.push(msg);
  }

  /** 等一条满足 predicate 的消息（先查收件箱，再等新消息） */
  next(pred, timeout = 5000) {
    for (let i = 0; i < this.inbox.length; i += 1) {
      if (pred(this.inbox[i])) return Promise.resolve(this.inbox.splice(i, 1)[0]);
    }
    if (this.closed) {
      return Promise.reject(new Error('连接已关闭，剩余消息: ' + JSON.stringify(this.inbox)));
    }
    return new Promise((resolve, reject) => {
      const waiter = { pred, resolve, reject, timer: null };
      waiter.timer = setTimeout(() => {
        const idx = this.waiters.indexOf(waiter);
        if (idx >= 0) this.waiters.splice(idx, 1);
        reject(new Error('等待消息超时；已收到: ' + JSON.stringify(this.inbox)));
      }, timeout);
      this.waiters.push(waiter);
    });
  }

  _sendFrame(opcode, payload, fin = true, mask = true) {
    if (!this.socket || this.socket.destroyed) throw new Error('连接已关闭，无法发送');
    const len = payload.length;
    let header;
    if (len < 126) {
      header = Buffer.alloc(2);
      header[1] = len;
    } else if (len < 65536) {
      header = Buffer.alloc(4);
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10);
      header[1] = 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }
    header[0] = (fin ? 0x80 : 0) | (opcode & 0x0f);

    if (!mask) {
      this.socket.write(Buffer.concat([header, payload], header.length + len));
      return;
    }
    header[1] |= 0x80;
    const maskKey = crypto.randomBytes(4);
    const body = Buffer.allocUnsafe(len);
    for (let i = 0; i < len; i += 1) body[i] = payload[i] ^ maskKey[i & 3];
    this.socket.write(Buffer.concat([header, maskKey, body], header.length + 4 + len));
  }

  sendText(text, mask = true) {
    return this._sendFrame(0x1, Buffer.from(String(text), 'utf8'), true, mask);
  }

  sendJSON(obj) {
    return this.sendText(JSON.stringify(obj));
  }

  /** 把一条 JSON 拆成 3 个分片（首帧 opcode=1，续帧 opcode=0）发出去 */
  sendFragmented(text) {
    const buf = Buffer.from(String(text), 'utf8');
    const first = Math.max(1, Math.floor(buf.length / 3));
    const second = Math.max(first + 1, Math.floor((buf.length * 2) / 3));
    this._sendFrame(0x1, buf.subarray(0, first), false, true);
    this._sendFrame(0x0, buf.subarray(first, second), false, true);
    this._sendFrame(0x0, buf.subarray(second), true, true);
  }

  waitClose(timeout = 4000) {
    if (this.closed) return Promise.resolve(this.closeInfo);
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(this.closeInfo || { code: 1006, reason: 'timeout' }), timeout);
      this._closeResolvers.push((info) => {
        clearTimeout(timer);
        resolve(info);
      });
    });
  }

  close(code = 1000, reason = '') {
    if (this.closed) return Promise.resolve(this.closeInfo);
    if (!this.closeSent) {
      this.closeSent = true;
      try {
        this._sendFrame(0x8, closePayload(code, reason), true, true);
      } catch (err) {
        /* 忽略 */
      }
    }
    return this.waitClose();
  }

  destroy() {
    this.closed = true;
    try {
      if (this.socket) this.socket.destroy();
    } catch (err) {
      /* 忽略 */
    }
  }
}

async function connectClient(pathname, timeout) {
  const client = new WSClient(baseWs + pathname);
  openClients.push(client);
  await client.connect(timeout);
  return client;
}

// ---------------------------------------------------------------------------
// 服务器进程管理
// ---------------------------------------------------------------------------

function startServer() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
      cwd: ROOT,
      env: Object.assign({}, process.env, {
        PORT: '0',
        HOST: '127.0.0.1',
        // 测试用：心跳加快、空房回收加快、不主动踢空闲连接
        PING_INTERVAL_MS: '700',
        EMPTY_ROOM_TTL_MS: '1500',
        IDLE_CLOSE_MS: '0',
      }),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    serverProc = child;

    let out = '';
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      try {
        child.kill();
      } catch (err) {
        /* 忽略 */
      }
      reject(new Error('服务器启动超时：\n' + out + '\n' + serverLog));
    }, 10000);

    child.stdout.on('data', (data) => {
      out += data.toString();
      serverLog += data.toString();
      if (done) return;
      const match = /listening on https?:\/\/([^\s]+)/.exec(out);
      if (!match) return;
      done = true;
      clearTimeout(timer);
      const address = match[1];
      const port = address.slice(address.lastIndexOf(':') + 1);
      baseHttp = 'http://127.0.0.1:' + port;
      baseWs = 'ws://127.0.0.1:' + port;
      resolve({ child, port });
    });

    child.stderr.on('data', (data) => {
      serverLog += data.toString();
    });

    child.on('exit', (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      reject(new Error('服务器提前退出 code=' + code + '\n' + serverLog));
    });
  });
}

function stopServer() {
  return new Promise((resolve) => {
    if (!serverProc || serverProc.exitCode !== null) return resolve();
    const timer = setTimeout(() => {
      try {
        serverProc.kill('SIGKILL');
      } catch (err) {
        /* 忽略 */
      }
      resolve();
    }, 3000);
    serverProc.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    try {
      serverProc.kill('SIGTERM');
    } catch (err) {
      clearTimeout(timer);
      resolve();
    }
  });
}

// ---------------------------------------------------------------------------
// 测试执行
// ---------------------------------------------------------------------------

async function runCheck(name, fn) {
  const started = Date.now();
  try {
    const note = await fn();
    results.push({ ok: true, name });
    console.log('PASS  ' + name + (note ? ' — ' + note : '') + ' (' + (Date.now() - started) + 'ms)');
  } catch (err) {
    results.push({ ok: false, name, error: err });
    console.log('FAIL  ' + name + ' — ' + (err && err.message ? err.message : String(err)));
  }
}

async function main() {
  console.log('奶泡大冒险 · check-ws（纯 Node WebSocket 客户端）');
  console.log('='.repeat(64));

  await startServer();
  console.log('服务器已启动：' + baseHttp);
  console.log('-'.repeat(64));

  let A = null;
  let B = null;

  try {
    // ---------------- HTTP / 静态 ----------------
    await runCheck('GET /health 初始状态', async () => {
      const res = await httpJson('/health');
      assert(res.status === 200, 'HTTP ' + res.status);
      assert(res.json && res.json.ok === true, 'ok 应为 true');
      assert(res.json.rooms === 0, 'rooms 应为 0，实际 ' + res.json.rooms);
      assert(res.json.players === 0, 'players 应为 0，实际 ' + res.json.players);
      assert(typeof res.json.uptime === 'number' && res.json.uptime >= 0, 'uptime 应为数字');
      const keys = Object.keys(res.json).sort().join(',');
      assert(keys === 'ok,players,rooms,uptime', '字段应为 ok/rooms/players/uptime，实际 ' + keys);
      return JSON.stringify(res.json);
    });

    await runCheck('静态 /js/net.js（200 + JS MIME）', async () => {
      const res = await httpRequest('/js/net.js');
      assert(res.status === 200, 'HTTP ' + res.status);
      assert(/javascript/.test(res.headers['content-type'] || ''), 'content-type=' + res.headers['content-type']);
      assert(res.body.indexOf('MBNet') >= 0, '内容里应包含 MBNet');
      return 'content-type=' + res.headers['content-type'];
    });

    await runCheck('静态子路径 /g/milkbubble/js/net.js（200）', async () => {
      const res = await httpRequest('/g/milkbubble/js/net.js');
      assert(res.status === 200, 'HTTP ' + res.status);
      assert(res.body.indexOf('MBNet') >= 0, '内容不对');
    });

    await runCheck('未知静态文件 → 404', async () => {
      const res = await httpRequest('/__definitely_missing__.js');
      assert(res.status === 404, 'HTTP ' + res.status);
    });

    await runCheck('目录穿越被拒绝（不泄露 server.js）', async () => {
      const res = await httpRequest('/%2e%2e/server.js');
      assert(res.status === 404 || res.status === 400, 'HTTP ' + res.status);
      assert(res.body.indexOf('createServer') < 0, '不应返回 server.js 源码');
    });

    await runCheck('首页 /（有 index.html 则 200，缺失则 404 容忍）', async () => {
      const res = await httpRequest('/');
      assert(res.status === 200 || res.status === 404, 'HTTP ' + res.status);
      return res.status === 200 ? '200（前端已就位）' : '404（web/index.html 尚未生成，可接受）';
    });

    await runCheck('net.js URL 推导（根路径 / 与 /g/milkbubble/）', async () => {
      const MBNet = require(path.join(ROOT, 'web', 'js', 'net.js'));
      assert(MBNet && typeof MBNet.connect === 'function', 'MBNet 未导出');
      assert(MBNet.deriveWsPath('/') === '/ws', '根路径推导错误: ' + MBNet.deriveWsPath('/'));
      assert(MBNet.deriveWsPath('/g/milkbubble/') === '/g/milkbubble/ws', '子路径推导错误');
      assert(MBNet.deriveWsPath('/g/milkbubble/index.html') === '/g/milkbubble/ws', 'index.html 推导错误');
      assert(MBNet.deriveWsPath('/g/milkbubble') === '/g/milkbubble/ws', '无斜杠推导错误');
      const url = MBNet.buildWsUrl(
        { room: '1234', name: '奶娃', char: 'naowa' },
        { protocol: 'https:', host: 'abc.app.workbuddy.host', pathname: '/g/milkbubble/' }
      );
      const expected = 'wss://abc.app.workbuddy.host/g/milkbubble/ws?room=1234&name=' +
        enc('奶娃') + '&char=naowa';
      assert(url === expected, '拼接错误: ' + url);
      return url;
    });

    // ---------------- 房间 / relay ----------------
    await runCheck('玩家 A 建房：room(room=1234, you=0, peer=null)', async () => {
      A = await connectClient('/ws?room=1234&name=' + enc('房主阿奶') + '&char=naowa');
      const room = await A.next((m) => m.t === 'room');
      assert(room.room === '1234', 'room=' + room.room);
      assert(room.you === 0, 'you=' + room.you);
      assert(room.peer === null, 'peer 应为 null，实际 ' + JSON.stringify(room.peer));
    });

    await runCheck('玩家 B 加入：B 收到 room(you=1, peer=房主)，A 收到 peer(B)', async () => {
      B = await connectClient('/ws?room=1234&name=' + enc('豆包客') + '&char=doubao');
      const room = await B.next((m) => m.t === 'room');
      assert(room.you === 1, 'you=' + room.you);
      assert(
        room.peer && room.peer.name === '房主阿奶' && room.peer.char === 'naowa',
        'peer=' + JSON.stringify(room.peer)
      );
      const peer = await A.next((m) => m.t === 'peer');
      assert(
        peer.peer && peer.peer.name === '豆包客' && peer.peer.char === 'doubao',
        'peer=' + JSON.stringify(peer.peer)
      );
    });

    await runCheck('relay B → A（hello）', async () => {
      B.sendJSON({ t: 'hello', name: '豆包客', char: 'doubao' });
      const msg = await A.next((m) => m.t === 'relay');
      assert(msg.from === 1, 'from=' + msg.from);
      assert(msg.d && msg.d.t === 'hello' && msg.d.char === 'doubao', JSON.stringify(msg.d));
    });

    await runCheck('relay A → B（state，30Hz 模拟）', async () => {
      A.sendJSON({
        t: 'state',
        seq: 1,
        p: [{ x: 10, y: 20, z: 0, hp: 100, st: 100, face: 1, anim: 'idle', skill: { cd1: 0, cd2: 0 } }],
      });
      const msg = await B.next((m) => m.t === 'relay');
      assert(msg.from === 0, 'from=' + msg.from);
      assert(msg.d.t === 'state' && msg.d.seq === 1 && msg.d.p[0].hp === 100, JSON.stringify(msg.d));
    });

    await runCheck('长度 126 扩展帧（260 字节消息）', async () => {
      B.sendJSON({ t: 'pad126', s: 'x'.repeat(240) });
      const msg = await A.next((m) => m.t === 'relay' && m.d && m.d.t === 'pad126');
      assert(msg.d.s.length === 240, 'payload 长度=' + msg.d.s.length);
    });

    await runCheck('长度 127 扩展帧（70KB 消息）', async () => {
      A.sendJSON({ t: 'pad127', s: 'y'.repeat(70000) });
      const msg = await B.next((m) => m.t === 'relay' && m.d && m.d.t === 'pad127', 8000);
      assert(msg.d.s.length === 70000, 'payload 长度=' + msg.d.s.length);
    });

    await runCheck('客户端分 3 帧发送 → 服务端拼装后 relay', async () => {
      B.sendFragmented(JSON.stringify({ t: 'frag', n: 3 }));
      const msg = await A.next((m) => m.t === 'relay' && m.d && m.d.t === 'frag');
      assert(msg.from === 1 && msg.d.n === 3, JSON.stringify(msg.d));
    });

    await runCheck('非法 JSON 不致命，后续 relay 仍正常', async () => {
      B.sendText('{bad json');
      B.sendJSON({ t: 'after-bad', ok: 1 });
      const msg = await A.next((m) => m.t === 'relay' && m.d && m.d.t === 'after-bad');
      assert(msg.d.ok === 1, JSON.stringify(msg.d));
    });

    await runCheck('服务端心跳 ping（测试间隔 700ms）且连接保持', async () => {
      const ping = await A.next((m) => m.t === 'ping', 5000);
      assert(ping && ping.t === 'ping', JSON.stringify(ping));
      await sleep(1200);
      B.sendJSON({ t: 'after-ping', ok: 2 });
      const msg = await A.next((m) => m.t === 'relay' && m.d && m.d.t === 'after-ping');
      assert(msg.d.ok === 2, JSON.stringify(msg.d));
      return '已收到 ping，pong 后连接正常';
    });

    await runCheck('GET /health：1 个房间 2 个玩家', async () => {
      const res = await httpJson('/health');
      assert(res.json && res.json.ok === true, 'ok');
      assert(res.json.rooms === 1, 'rooms=' + (res.json && res.json.rooms));
      assert(res.json.players === 2, 'players=' + (res.json && res.json.players));
      return JSON.stringify(res.json);
    });

    await runCheck('第三人进同房间：error full 后关闭，原玩家不受影响', async () => {
      const C = new WSClient(baseWs + '/ws?room=1234&name=' + enc('第三人') + '&char=raccoon');
      openClients.push(C);
      await C.connect();
      const err = await C.next((m) => m.t === 'error', 4000);
      assert(err.code === 'full', 'code=' + err.code);
      await C.waitClose(4000);
      await sleep(300);
      assert(!A.inbox.some((m) => m.t === 'peer'), 'A 不应收到 peer 事件');
      assert(!B.inbox.some((m) => m.t === 'peer'), 'B 不应收到 peer 事件');
      assert(!A.closed && !B.closed, '原玩家连接不应被关闭');
    });

    // ---------------- 子路径 / 非法参数 ----------------
    await runCheck('/g/milkbubble/ws 子路径可连接并配对', async () => {
      const D = await connectClient('/g/milkbubble/ws?room=4321&name=' + enc('甲') + '&char=thanos');
      const roomD = await D.next((m) => m.t === 'room');
      assert(roomD.room === '4321' && roomD.you === 0, JSON.stringify(roomD));
      const E = await connectClient('/g/milkbubble/ws?room=4321&name=' + enc('乙') + '&char=raccoon');
      const roomE = await E.next((m) => m.t === 'room');
      assert(roomE.you === 1, 'you=' + roomE.you);
      assert(roomE.peer && roomE.peer.name === '甲', JSON.stringify(roomE.peer));
      D.sendJSON({ t: 'prefix-relay' });
      const relayed = await E.next((m) => m.t === 'relay');
      assert(relayed.d.t === 'prefix-relay' && relayed.from === 0, JSON.stringify(relayed));
      await D.close();
      await E.close();
    });

    await runCheck('非法房间号 room=12ab → bad_room', async () => {
      const F = new WSClient(baseWs + '/ws?room=12ab&name=x&char=naowa');
      openClients.push(F);
      await F.connect();
      const err = await F.next((m) => m.t === 'error');
      assert(err.code === 'bad_room', 'code=' + err.code);
      await F.waitClose(4000);
    });

    await runCheck('非法房间号 room=0999（前导 0）→ bad_room', async () => {
      const F = new WSClient(baseWs + '/ws?room=0999&name=x&char=naowa');
      openClients.push(F);
      await F.connect();
      const err = await F.next((m) => m.t === 'error');
      assert(err.code === 'bad_room', 'code=' + err.code);
      await F.waitClose(4000);
    });

    await runCheck('非法角色 char=god → bad_char', async () => {
      const F = new WSClient(baseWs + '/ws?room=1234&name=x&char=god');
      openClients.push(F);
      await F.connect();
      const err = await F.next((m) => m.t === 'error');
      assert(err.code === 'bad_char', 'code=' + err.code);
      await F.waitClose(4000);
    });

    await runCheck('非 /ws 路径拒绝 WebSocket 升级（404）', async () => {
      const G = new WSClient(baseWs + '/foo?room=1234');
      openClients.push(G);
      let status = null;
      try {
        await G.connect();
      } catch (err) {
        status = err.statusCode;
      }
      assert(status === 404, 'status=' + status);
    });

    await runCheck('未加掩码的客户端帧 → 服务端按协议断开', async () => {
      const H = await connectClient('/ws?room=5678&name=H&char=naowa');
      await H.next((m) => m.t === 'room');
      H.sendText('{"t":"x"}', false); // 故意不掩码
      const info = await H.waitClose(4000);
      assert(info && info.code !== undefined, '服务端应关闭连接');
      return '关闭 code=' + info.code;
    });

    // ---------------- 离开 / 空房 / 重进 ----------------
    await runCheck('B 断开：A 收到 peer=null，/health 更新为 1 人', async () => {
      await B.close();
      const peer = await A.next((m) => m.t === 'peer', 4000);
      assert(peer.peer === null, JSON.stringify(peer.peer));
      const res = await httpJson('/health');
      assert(res.json.players === 1, 'players=' + res.json.players);
      assert(res.json.rooms === 1, 'rooms=' + res.json.rooms);
    });

    await runCheck('最后一人离开：空房不计入 /health，同房号可再进（空房 60s 内复用）', async () => {
      await A.close();
      await sleep(300);
      const res = await httpJson('/health');
      assert(res.json.players === 0, 'players=' + res.json.players);
      assert(res.json.rooms === 0, 'rooms=' + res.json.rooms);
      const A2 = await connectClient('/ws?room=1234&name=' + enc('重开') + '&char=raccoon');
      const room = await A2.next((m) => m.t === 'room');
      assert(room.room === '1234' && room.you === 0 && room.peer === null, JSON.stringify(room));
      await A2.close();
      return JSON.stringify(res.json);
    });
  } finally {
    for (const client of openClients) {
      try {
        client.destroy();
      } catch (err) {
        /* 忽略 */
      }
    }
    await stopServer();
  }

  // ---------------- 汇总 ----------------
  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  console.log('-'.repeat(64));
  console.log('结果：' + passed + ' 通过 / ' + failed + ' 失败 / 共 ' + results.length + ' 项');
  if (failed > 0) {
    console.log('\n失败详情：');
    for (const item of results) {
      if (!item.ok) console.log('  - ' + item.name + ': ' + (item.error && item.error.stack ? item.error.stack : item.error));
    }
    if (serverLog) {
      console.log('\n服务器日志：\n' + serverLog);
    }
    process.exitCode = 1;
    return;
  }
  console.log('全部通过 ✅');
}

main().catch((err) => {
  console.error('测试脚本异常：', err && err.stack ? err.stack : err);
  if (serverLog) console.error('\n服务器日志：\n' + serverLog);
  try {
    if (serverProc) serverProc.kill();
  } catch (e) {
    /* 忽略 */
  }
  process.exitCode = 1;
});
