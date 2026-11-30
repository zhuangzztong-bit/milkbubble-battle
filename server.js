'use strict';

/**
 * 奶娃大作战 · 联机服务器（零依赖，Node >= 18）
 * ============================================================
 * 单进程、单端口同时提供：
 *   1) web/ 静态站点（正确 MIME + 缓存头 + ETag/304 + Range）
 *   2) GET /health  → {"ok":true,"rooms":n,"players":n,"uptime":s}
 *   3) GET /ws     → 自己实现的 WebSocket（握手 / 帧解析 / 分片 / ping-pong / close）
 *   4) 房间中继：room 4 位数字，最多 2 人，房主 = 第一个连接（you=0）
 *
 * 子路径兼容：前端可能挂在 /g/milkbubble/ 下，静态与 ws 都能在这条前缀下工作，
 *            同时根路径 / 与 /ws 也照常工作（平台反代可能会剥掉前缀）。
 *
 * 环境变量：
 *   PORT               默认 3000（0 = 随机空闲端口，便于测试）
 *   HOST               默认 0.0.0.0（游戏厅平台会传 127.0.0.1）
 *   PING_INTERVAL_MS   空闲连接心跳间隔，默认 30000
 *   EMPTY_ROOM_TTL_MS  空房回收时间，默认 60000
 *   IDLE_CLOSE_MS      连接空闲多久后服务端主动断开，默认 150000（0 = 不主动断）
 *   MAX_MESSAGE_BYTES  单条消息上限，默认 256 KiB
 *   MAX_CONNS          最大同时连接数，默认 1000
 *   MAX_ROOMS          最大房间数，默认 5000
 *
 * 只用 Node 内置模块（http/fs/path/crypto/url），不依赖任何 npm 包。
 * 协议见 docs/PROTOCOL.md，字段名一个字都不能改。
 */

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { URL } = require('node:url');

// ---------------------------------------------------------------------------
// 配置
// ---------------------------------------------------------------------------

function intEnv(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

const STARTED_AT = Date.now();
const WEB_ROOT = path.join(__dirname, 'web');
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const CLOSE_GRACE_MS = 1000;

const CONFIG = {
  port: intEnv('PORT', 3000),
  host: process.env.HOST || '0.0.0.0',
  pingIntervalMs: Math.max(200, intEnv('PING_INTERVAL_MS', 30000)),
  emptyRoomTtlMs: Math.max(100, intEnv('EMPTY_ROOM_TTL_MS', 60000)),
  idleCloseMs: intEnv('IDLE_CLOSE_MS', 150000),
  maxMessageBytes: Math.max(1024, intEnv('MAX_MESSAGE_BYTES', 256 * 1024)),
  maxConns: Math.max(2, intEnv('MAX_CONNS', 1000)),
  maxRooms: Math.max(1, intEnv('MAX_ROOMS', 5000)),
};

const ROOM_RE = /^[1-9][0-9]{3}$/;
const CHARS = new Set(['naowa', 'doubao', 'thanos', 'raccoon']);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};
const DEFAULT_MIME = 'application/octet-stream';

// ---------------------------------------------------------------------------
// 日志
// ---------------------------------------------------------------------------

function stamp() {
  return new Date().toISOString();
}
function log(...args) {
  console.log(stamp(), '[milkbubble]', ...args);
}
function warn(...args) {
  console.warn(stamp(), '[milkbubble]', ...args);
}

// ---------------------------------------------------------------------------
// 全局状态
// ---------------------------------------------------------------------------

/** @type {Map<string, {id:string, seats:(Connection|null)[], createdAt:number, emptyAt:number|null}>} */
const rooms = new Map();
/** @type {Set<Connection>} */
const conns = new Set();

function stats() {
  let roomCount = 0;
  let players = 0;
  for (const room of rooms.values()) {
    const n = (room.seats[0] ? 1 : 0) + (room.seats[1] ? 1 : 0);
    if (n > 0) {
      roomCount += 1;
      players += n;
    }
  }
  return { rooms: roomCount, players };
}

// ---------------------------------------------------------------------------
// HTTP 工具
// ---------------------------------------------------------------------------

function sendJson(res, status, obj, extraHeaders) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  const headers = {
    'content-type': 'application/json; charset=utf-8',
    'content-length': body.length,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'access-control-allow-origin': '*',
  };
  if (extraHeaders) Object.assign(headers, extraHeaders);
  res.writeHead(status, headers);
  res.end(body);
}

function sendText(res, status, text, extraHeaders) {
  const body = Buffer.from(String(text), 'utf8');
  const headers = {
    'content-type': 'text/plain; charset=utf-8',
    'content-length': body.length,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  };
  if (extraHeaders) Object.assign(headers, extraHeaders);
  res.writeHead(status, headers);
  res.end(body);
}

function notFound(res, pathname) {
  // 前端资源可能还没到位：缺文件一律 404，但给一句人话方便部署排查
  const hint = pathname === '/' || pathname === '/index.html'
    ? '404 Not Found: web/index.html 不存在（前端资源尚未就绪）'
    : '404 Not Found: ' + pathname;
  sendText(res, 404, hint);
}

/**
 * 子路径兼容：/g/milkbubble/xxx → /xxx；同时兼容任意 /g/<id>/ 前缀。
 * 根路径原样返回。
 */
function stripBasePath(pathname) {
  const known = '/g/milkbubble';
  if (pathname === known) return '/';
  if (pathname.startsWith(known + '/')) {
    const rest = pathname.slice(known.length);
    return rest || '/';
  }
  const m = /^\/g\/([a-z0-9][a-z0-9_-]{0,31})(\/.*)?$/.exec(pathname);
  if (m) return m[2] || '/';
  return pathname;
}

function safeDecode(rawPathname) {
  try {
    return decodeURIComponent(rawPathname);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// 静态文件
// ---------------------------------------------------------------------------

function mimeFor(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] || DEFAULT_MIME;
}

function cacheControlFor(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.html' || ext === '.htm' || ext === '.json' || ext === '.js' ||
      ext === '.mjs' || ext === '.css' || ext === '.webmanifest') {
    // 页面与代码：总是回源校验（用 ETag 304 省流量），方便前端迭代
    return 'public, max-age=0, must-revalidate';
  }
  // 图片 / 音频 / 字体：缓存 1 小时
  return 'public, max-age=3600';
}

/**
 * 把 URL pathname（已 decode）映射为 web/ 下的绝对文件路径。
 * 返回 null 表示非法路径（目录穿越等）。
 */
function resolveStaticPath(pathname) {
  if (pathname.indexOf('\0') >= 0) return null;
  if (pathname.indexOf('\\') >= 0) return null; // Windows 分隔符一律拒绝

  let rel;
  if (pathname === '/' || pathname === '') {
    rel = 'index.html';
  } else {
    const segments = pathname.split('/').filter(Boolean);
    for (const seg of segments) {
      if (seg === '.' || seg === '..') return null;
    }
    rel = segments.join('/');
    if (pathname.endsWith('/')) rel = (rel ? rel + '/' : '') + 'index.html';
  }

  const filePath = path.resolve(WEB_ROOT, rel);
  const rootWithSep = path.resolve(WEB_ROOT) + path.sep;
  if (filePath !== path.resolve(WEB_ROOT) && !filePath.startsWith(rootWithSep)) return null;
  return filePath;
}

function parseRange(rangeHeader, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(rangeHeader).trim());
  if (!m) return null;
  if (m[1] === '' && m[2] === '') return null;
  let start;
  let end;
  if (m[1] === '') {
    // bytes=-N 最后 N 字节
    const n = Number(m[2]);
    if (!Number.isFinite(n) || n <= 0) return { invalid: true };
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Number(m[2]);
  }
  if (!Number.isFinite(start) || !Number.isFinite(end)) return { invalid: true };
  if (start > end || start >= size) return { invalid: true };
  end = Math.min(end, size - 1);
  return { start, end };
}

function serveStatic(req, res, pathname) {
  const filePath = resolveStaticPath(pathname);
  if (!filePath) return notFound(res, pathname);

  fs.stat(filePath, (err, st) => {
    if (err) return notFound(res, pathname);
    if (st.isDirectory()) {
      // 目录请求补斜杠，保证相对路径正确
      const location = pathname.endsWith('/') ? pathname : pathname + '/';
      res.writeHead(301, { location, 'content-length': 0, 'cache-control': 'no-store' });
      res.end();
      return;
    }
    if (!st.isFile()) return notFound(res, pathname);

    const etag = 'W/"' + st.size.toString(16) + '-' + Math.floor(st.mtimeMs).toString(16) + '"';
    const headers = {
      'content-type': mimeFor(filePath),
      'cache-control': cacheControlFor(filePath),
      'last-modified': st.mtime.toUTCString(),
      etag,
      'accept-ranges': 'bytes',
      'x-content-type-options': 'nosniff',
    };

    // 条件请求 → 304
    const inm = req.headers['if-none-match'];
    if (inm) {
      const tags = String(inm).split(',').map((s) => s.trim());
      if (tags.includes('*') || tags.includes(etag) || tags.includes(etag.replace(/^W\//, ''))) {
        res.writeHead(304, headers);
        res.end();
        return;
      }
    }

    let range = null;
    let status = 200;
    if (req.headers.range) {
      const parsed = parseRange(req.headers.range, st.size);
      if (parsed && parsed.invalid) {
        res.writeHead(416, {
          'content-range': 'bytes */' + st.size,
          'content-length': 0,
          'cache-control': 'no-store',
        });
        res.end();
        return;
      }
      if (parsed) {
        range = parsed;
        status = 206;
        headers['content-range'] = 'bytes ' + range.start + '-' + range.end + '/' + st.size;
        headers['content-length'] = range.end - range.start + 1;
      }
    }
    if (!range) headers['content-length'] = st.size;

    res.writeHead(status, headers);
    if (req.method === 'HEAD' || st.size === 0) {
      res.end();
      return;
    }

    const stream = fs.createReadStream(filePath, range ? { start: range.start, end: range.end } : undefined);
    stream.on('error', (streamErr) => {
      warn('静态文件读取失败:', pathname, streamErr.message);
      if (!res.headersSent) sendText(res, 500, '500 Internal Server Error');
      else res.destroy();
    });
    res.on('close', () => {
      if (!stream.destroyed) stream.destroy();
    });
    stream.pipe(res);
  });
}

function serveHealth(req, res) {
  const s = stats();
  const body = {
    ok: true,
    rooms: s.rooms,
    players: s.players,
    uptime: Math.floor((Date.now() - STARTED_AT) / 1000),
  };
  if (req.method === 'HEAD') {
    sendJson(res, 200, body);
    return;
  }
  sendJson(res, 200, body);
}

// ---------------------------------------------------------------------------
// HTTP 路由
// ---------------------------------------------------------------------------

function handleRequest(req, res) {
  try {
    const rawUrl = req.url || '/';
    let url;
    try {
      url = new URL(rawUrl, 'http://localhost');
    } catch {
      return sendText(res, 400, '400 Bad Request');
    }

    const decoded = safeDecode(url.pathname);
    if (decoded === null) return sendText(res, 400, '400 Bad Request');
    const pathname = stripBasePath(decoded);

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'GET, HEAD, OPTIONS',
        'access-control-allow-headers': '*',
        'access-control-max-age': '86400',
        'content-length': 0,
      });
      res.end();
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { allow: 'GET, HEAD, OPTIONS', 'content-length': 0 });
      res.end();
      return;
    }

    if (pathname === '/health' || pathname === '/health/') {
      return serveHealth(req, res);
    }

    if (pathname === '/ws' || pathname === '/ws/') {
      // 不是 Upgrade 请求：明确告诉对方这里要升级
      return sendText(res, 426, '426 Upgrade Required: 请用 WebSocket 连接 /ws', {
        upgrade: 'websocket',
        connection: 'Upgrade',
      });
    }

    return serveStatic(req, res, pathname);
  } catch (err) {
    warn('请求处理异常:', err && err.stack ? err.stack : err);
    try {
      if (!res.headersSent) sendText(res, 500, '500 Internal Server Error');
      else res.destroy();
    } catch {
      /* 忽略 */
    }
  }
}

// ---------------------------------------------------------------------------
// WebSocket 握手
// ---------------------------------------------------------------------------

function isValidWsKey(key) {
  if (typeof key !== 'string' || key.length !== 24) return false;
  try {
    return Buffer.from(key, 'base64').length === 16;
  } catch {
    return false;
  }
}

function rejectUpgrade(socket, status, statusText) {
  socket.on('error', () => {});
  try {
    socket.write(
      'HTTP/1.1 ' + status + ' ' + statusText + '\r\n' +
      'Connection: close\r\n' +
      'Content-Length: 0\r\n\r\n'
    );
  } catch {
    /* 忽略 */
  }
  try {
    socket.end();
  } catch {
    /* 忽略 */
  }
  const timer = setTimeout(() => {
    try { socket.destroy(); } catch { /* 忽略 */ }
  }, 300);
  if (timer.unref) timer.unref();
}

function handleUpgrade(req, socket, head) {
  socket.on('error', () => {});
  try {
    const rawUrl = req.url || '/';
    let url;
    try {
      url = new URL(rawUrl, 'http://localhost');
    } catch {
      return rejectUpgrade(socket, 400, 'Bad Request');
    }

    const decoded = safeDecode(url.pathname);
    if (decoded === null) return rejectUpgrade(socket, 400, 'Bad Request');
    const pathname = stripBasePath(decoded);
    if (pathname !== '/ws' && pathname !== '/ws/') {
      return rejectUpgrade(socket, 404, 'Not Found');
    }

    const upgradeHeader = String(req.headers.upgrade || '').toLowerCase();
    const key = req.headers['sec-websocket-key'];
    if (upgradeHeader !== 'websocket' || !isValidWsKey(key)) {
      return rejectUpgrade(socket, 400, 'Bad Request');
    }

    const version = req.headers['sec-websocket-version'];
    if (version !== undefined && String(version) !== '13') {
      socket.on('error', () => {});
      try {
        socket.write(
          'HTTP/1.1 426 Upgrade Required\r\n' +
          'Sec-WebSocket-Version: 13\r\n' +
          'Connection: close\r\nContent-Length: 0\r\n\r\n'
        );
        socket.end();
      } catch { /* 忽略 */ }
      const t = setTimeout(() => {
        try { socket.destroy(); } catch { /* 忽略 */ }
      }, 300);
      if (t.unref) t.unref();
      return;
    }

    if (conns.size >= CONFIG.maxConns) {
      return rejectUpgrade(socket, 503, 'Service Unavailable');
    }

    const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n'
    );

    const conn = new Connection(socket, url);
    if (head && head.length) conn.feed(head);
  } catch (err) {
    warn('WebSocket 握手异常:', err && err.stack ? err.stack : err);
    try { socket.destroy(); } catch { /* 忽略 */ }
  }
}

// ---------------------------------------------------------------------------
// 房间
// ---------------------------------------------------------------------------

function playerInfo(conn) {
  return conn ? { name: conn.name, char: conn.char } : null;
}

function failConn(conn, code) {
  try {
    conn.sendJSON({ t: 'error', code });
  } catch {
    /* 忽略 */
  }
  conn.close(1000, 'error:' + code);
}

function joinRoom(conn) {
  let room = rooms.get(conn.roomId);
  const now = Date.now();

  if (!room) {
    if (rooms.size >= CONFIG.maxRooms) {
      conn.fail('full');
      return;
    }
    room = { id: conn.roomId, seats: [null, null], createdAt: now, emptyAt: null };
    rooms.set(room.id, room);
  }
  if (room.emptyAt) room.emptyAt = null;

  if (room.seats[0] && room.seats[1]) {
    conn.fail('full');
    return;
  }

  const seat = room.seats[0] ? 1 : 0;
  room.seats[seat] = conn;
  conn.room = room;
  conn.seat = seat;

  const other = room.seats[1 - seat];

  // 1) 加入成功：room 消息里的 peer = 已在房间里的对手（没有则 null）
  conn.sendJSON({
    t: 'room',
    room: room.id,
    you: seat,
    peer: playerInfo(other),
  });

  // 2) 老玩家的“对手”变成了新房客：推一条 peer（新房客已从 room.peer 得知对手）
  if (other) {
    other.sendJSON({ t: 'peer', peer: playerInfo(conn) });
  }

  log('join', 'room=' + room.id, 'seat=' + seat, 'name=' + conn.name, 'char=' + conn.char);
}

function leaveRoom(conn) {
  const room = conn.room;
  if (!room) return;
  const seat = conn.seat;
  conn.room = null;
  conn.seat = -1;
  if (seat < 0 || room.seats[seat] !== conn) return;

  room.seats[seat] = null;
  const others = room.seats.filter(Boolean);

  if (others.length === 0) {
    // 空房保留 EMPTY_ROOM_TTL_MS，方便同房间号重连 / 再来一局
    room.emptyAt = Date.now();
    log('empty room', room.id);
    return;
  }
  // 剩下的人对手消失了
  for (const other of others) {
    other.sendJSON({ t: 'peer', peer: null });
  }
  log('leave', 'room=' + room.id, 'seat=' + seat, 'players_left=' + others.length);
}

function relay(conn, d) {
  const room = conn.room;
  if (!room) return;
  const other = room.seats[1 - conn.seat];
  if (!other || other.closed) return;
  other.sendJSON({ t: 'relay', from: conn.seat, d });
}

// ---------------------------------------------------------------------------
// WebSocket 连接（帧解析 / 发送 / 心跳）
// ---------------------------------------------------------------------------

function closePayload(code, reason) {
  const reasonBuf = Buffer.from(String(reason || ''), 'utf8').subarray(0, 123);
  const buf = Buffer.allocUnsafe(2 + reasonBuf.length);
  buf.writeUInt16BE(code & 0xffff, 0);
  reasonBuf.copy(buf, 2);
  return buf;
}

class Connection {
  /**
   * @param {import('node:net').Socket} socket
   * @param {URL} url
   */
  constructor(socket, url) {
    this.socket = socket;
    this.remote = socket.remoteAddress || '';
    this.room = null;
    this.seat = -1;
    this.roomId = '';
    this.name = '';
    this.char = 'naowa';

    this.closed = false;
    this.closeSent = false;
    this.cleaned = false;
    this.buffer = Buffer.alloc(0);
    this.frag = null; // { opcode, chunks: Buffer[], size: number }
    this.lastActive = Date.now();
    this.lastPingSentAt = 0;
    this.stats = { rx: 0, tx: 0 };
    this.closeTimer = null;

    socket.setNoDelay(true);
    socket.on('data', (chunk) => this.onData(chunk));
    socket.on('error', () => this.destroy());
    socket.on('close', () => this.destroy());
    socket.on('end', () => this.destroy());

    conns.add(this);
    try {
      this.handleJoin(url);
    } catch (err) {
      warn('加入房间异常:', err && err.stack ? err.stack : err);
      this.fail('bad_room');
    }
  }

  // ----- 加入 -----

  handleJoin(url) {
    const params = url.searchParams;
    this.roomId = String(params.get('room') || '').trim();
    this.name = sanitizeName(params.get('name')) || defaultName();
    const rawChar = String(params.get('char') || '').trim().toLowerCase();

    if (!ROOM_RE.test(this.roomId)) return this.fail('bad_room');
    if (rawChar && !CHARS.has(rawChar)) return this.fail('bad_char');
    this.char = rawChar || 'naowa';
    joinRoom(this);
  }

  // ----- 发送 -----

  /** @returns {boolean} */
  sendRaw(opcode, payload) {
    if (this.closed || this.closeSent || this.socket.destroyed) return false;
    try {
      const len = payload ? payload.length : 0;
      let header;
      if (len < 126) {
        header = Buffer.allocUnsafe(2);
        header[1] = len;
      } else if (len < 65536) {
        header = Buffer.allocUnsafe(4);
        header[1] = 126;
        header.writeUInt16BE(len, 2);
      } else {
        header = Buffer.allocUnsafe(10);
        header[1] = 127;
        header.writeBigUInt64BE(BigInt(len), 2);
      }
      header[0] = 0x80 | (opcode & 0x0f); // FIN + opcode，服务端帧不加掩码
      const frame = len ? Buffer.concat([header, payload], header.length + len) : header;
      this.socket.write(frame);
      this.stats.tx += 1;
      return true;
    } catch (err) {
      warn('发送帧失败:', err.message);
      this.destroy();
      return false;
    }
  }

  sendText(text) {
    return this.sendRaw(0x1, Buffer.from(String(text), 'utf8'));
  }

  sendJSON(obj) {
    let text;
    try {
      text = JSON.stringify(obj);
    } catch {
      return false;
    }
    if (text === undefined) return false;
    return this.sendText(text);
  }

  /** 发送 close 帧并优雅关闭 */
  close(code, reason) {
    if (this.closed) return;
    if (this.closeSent) {
      this.destroy();
      return;
    }
    // 先发包再置位（sendRaw 会检查 closeSent）
    try {
      this.sendRaw(0x8, closePayload(code || 1000, reason || ''));
    } catch {
      /* 忽略 */
    }
    this.closeSent = true;
    try {
      this.socket.end();
    } catch {
      /* 忽略 */
    }
    this.closeTimer = setTimeout(() => this.destroy(), CLOSE_GRACE_MS);
    if (this.closeTimer.unref) this.closeTimer.unref();
  }

  fail(code) {
    failConn(this, code);
  }

  protocolError(code) {
    warn('协议错误:', code, this.remote);
    this.close(code || 1002, 'protocol error');
  }

  // ----- 接收 -----

  onData(chunk) {
    if (this.closed || this.closeSent) return;
    this.lastActive = Date.now();
    try {
      this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk;
      this.parseFrames();
    } catch (err) {
      warn('帧解析异常:', err && err.stack ? err.stack : err);
      this.protocolError(1002);
    }
  }

  feed(chunk) {
    if (!chunk || !chunk.length) return;
    this.onData(chunk);
  }

  parseFrames() {
    const buf = this.buffer;
    let offset = 0;

    for (;;) {
      if (buf.length - offset < 2) break;
      const b0 = buf[offset];
      const b1 = buf[offset + 1];
      const fin = (b0 & 0x80) !== 0;
      const rsv = b0 & 0x70;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let p = offset + 2;

      if (rsv !== 0) return this.protocolError(1002);

      if (len === 126) {
        if (buf.length - p < 2) break;
        len = buf.readUInt16BE(p);
        p += 2;
      } else if (len === 127) {
        if (buf.length - p < 8) break;
        const big = buf.readBigUInt64BE(p);
        p += 8;
        if (big > BigInt(CONFIG.maxMessageBytes)) return this.protocolError(1009);
        len = Number(big);
      }

      if (len > CONFIG.maxMessageBytes) return this.protocolError(1009);
      if (!masked) return this.protocolError(1002); // 客户端帧必须带掩码

      if (buf.length - p < 4) break;
      const mask = buf.subarray(p, p + 4);
      p += 4;

      if (buf.length - p < len) break;
      const rawPayload = buf.subarray(p, p + len);
      p += len;

      const payload = Buffer.allocUnsafe(len);
      for (let i = 0; i < len; i += 1) {
        payload[i] = rawPayload[i] ^ mask[i & 3];
      }

      offset = p;
      this.stats.rx += 1;
      this.onFrame(fin, opcode, payload);
      if (this.closed || this.closeSent) return;
    }

    if (offset > 0) {
      this.buffer = offset >= buf.length ? Buffer.alloc(0) : Buffer.from(buf.subarray(offset));
    }
  }

  onFrame(fin, opcode, payload) {
    // 控制帧
    if (opcode >= 0x8) {
      if (!fin || payload.length > 125) return this.protocolError(1002);
      if (opcode === 0x8) return this.onCloseFrame(payload);
      if (opcode === 0x9) {
        // ping → pong（原样回 payload）
        this.sendRaw(0xa, payload);
        return;
      }
      if (opcode === 0xa) return; // pong：活动时间已在 onData 更新
      return this.protocolError(1002); // 0xB–0xF 保留
    }

    // 续帧
    if (opcode === 0x0) {
      if (!this.frag) return this.protocolError(1002);
      this.frag.chunks.push(payload);
      this.frag.size += payload.length;
      if (this.frag.size > CONFIG.maxMessageBytes) return this.protocolError(1009);
      if (fin) {
        const frag = this.frag;
        this.frag = null;
        return this.onMessage(frag.opcode, Buffer.concat(frag.chunks, frag.size));
      }
      return;
    }

    // 文本 / 二进制
    if (opcode === 0x1 || opcode === 0x2) {
      if (this.frag) return this.protocolError(1002);
      if (!fin) {
        this.frag = { opcode, chunks: [payload], size: payload.length };
        return;
      }
      return this.onMessage(opcode, payload);
    }

    return this.protocolError(1002);
  }

  onCloseFrame(payload) {
    let code = 1000;
    let reason = '';
    if (payload.length >= 2) {
      code = payload.readUInt16BE(0);
      try {
        reason = payload.subarray(2).toString('utf8');
      } catch {
        reason = '';
      }
    }
    if (!this.closeSent) {
      try { this.sendRaw(0x8, closePayload(code, '')); } catch { /* 忽略 */ }
      this.closeSent = true;
    }
    this.destroy();
    log('close', this.remote, code, reason);
  }

  onMessage(opcode, payload) {
    this.lastActive = Date.now();
    if (opcode === 0x2) return; // 协议只走文本 JSON，二进制帧忽略

    const text = payload.toString('utf8');
    if (!text) return;

    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      // 非法 JSON：忽略，不让进程出错
      return;
    }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return;

    // 严格按协议：服务端不解析消息内容，一律 relay 给对方。
    // （客户端之间的 RTT 也是经 relay 互发 ping/pong 统计的；
    //   服务端自己的空闲心跳 ping 由客户端直接回 pong，对面收到忽略即可。）
    relay(this, msg);
  }

  // ----- 清理 -----

  destroy() {
    if (this.cleaned) return;
    this.cleaned = true;
    this.closed = true;
    if (this.closeTimer) {
      clearTimeout(this.closeTimer);
      this.closeTimer = null;
    }
    try {
      leaveRoom(this);
    } catch (err) {
      warn('离开房间异常:', err && err.stack ? err.stack : err);
    }
    conns.delete(this);
    this.buffer = Buffer.alloc(0);
    this.frag = null;
    try {
      this.socket.destroy();
    } catch {
      /* 忽略 */
    }
  }
}

// ---------------------------------------------------------------------------
// 名字 / 默认值
// ---------------------------------------------------------------------------

function sanitizeName(input) {
  if (input === null || input === undefined) return '';
  let s = String(input);
  // 去掉控制字符
  s = s.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!s) return '';
  const chars = Array.from(s);
  if (chars.length > 20) s = chars.slice(0, 20).join('');
  return s;
}

function defaultName() {
  return '玩家' + Math.floor(1000 + Math.random() * 9000);
}

// ---------------------------------------------------------------------------
// 定时任务：心跳 / 空房回收
// ---------------------------------------------------------------------------

const pingTickMs = Math.max(200, Math.min(2000, Math.floor(CONFIG.pingIntervalMs / 4)));
const pingTimer = setInterval(() => {
  try {
    const now = Date.now();
    for (const conn of conns) {
      if (conn.closed || conn.closeSent) continue;
      const idle = now - conn.lastActive;
      if (idle >= CONFIG.pingIntervalMs && now - conn.lastPingSentAt >= CONFIG.pingIntervalMs) {
        conn.lastPingSentAt = now;
        conn.sendJSON({ t: 'ping' });
      }
      if (CONFIG.idleCloseMs > 0 && idle >= CONFIG.idleCloseMs) {
        log('idle timeout', conn.remote, 'idle=' + idle + 'ms');
        conn.close(1001, 'idle timeout');
      }
    }
  } catch (err) {
    warn('心跳任务异常:', err && err.stack ? err.stack : err);
  }
}, pingTickMs);

const roomSweepTimer = setInterval(() => {
  try {
    const now = Date.now();
    for (const [id, room] of rooms) {
      if (room.seats[0] || room.seats[1]) continue;
      if (!room.emptyAt) {
        room.emptyAt = now;
        continue;
      }
      if (now - room.emptyAt >= CONFIG.emptyRoomTtlMs) {
        rooms.delete(id);
        log('room recycled', id);
      }
    }
  } catch (err) {
    warn('空房回收任务异常:', err && err.stack ? err.stack : err);
  }
}, 5000);

// ---------------------------------------------------------------------------
// 启动
// ---------------------------------------------------------------------------

const server = http.createServer(handleRequest);
server.on('upgrade', handleUpgrade);

server.on('clientError', (err, socket) => {
  // 客户端发来半截/非法 HTTP：回 400 后关闭，不要抛异常
  try {
    socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
  } catch {
    /* 忽略 */
  }
});

server.on('error', (err) => {
  warn('HTTP 服务器错误:', err && err.message ? err.message : err);
  if (err && (err.code === 'EADDRINUSE' || err.code === 'EACCES')) {
    // 端口被占用属于配置错误：明确退出，避免平台一直重启一个假活进程
    process.exit(1);
  }
});

server.listen(CONFIG.port, CONFIG.host, () => {
  const address = server.address();
  const actualPort = address && typeof address === 'object' ? address.port : CONFIG.port;
  log('config', JSON.stringify({
    host: CONFIG.host,
    port: actualPort,
    pingIntervalMs: CONFIG.pingIntervalMs,
    emptyRoomTtlMs: CONFIG.emptyRoomTtlMs,
    idleCloseMs: CONFIG.idleCloseMs,
    maxMessageBytes: CONFIG.maxMessageBytes,
    webRoot: WEB_ROOT,
  }));
  log('listening on http://' + CONFIG.host + ':' + actualPort);
});

// ---------------------------------------------------------------------------
// 优雅退出 / 兜底
// ---------------------------------------------------------------------------

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  log('收到 ' + signal + '，开始关闭');
  clearInterval(pingTimer);
  clearInterval(roomSweepTimer);
  for (const conn of conns) {
    try {
      conn.close(1001, 'server shutdown');
    } catch {
      /* 忽略 */
    }
  }
  const exitTimer = setTimeout(() => process.exit(0), 1200);
  if (exitTimer.unref) exitTimer.unref();
  server.close(() => process.exit(0));
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

// “任何异常不能让进程崩”：记录后继续跑（房间/连接都是内存态，单次异常不应拖垮服务）
process.on('uncaughtException', (err) => {
  warn('uncaughtException:', err && err.stack ? err.stack : err);
});
process.on('unhandledRejection', (reason) => {
  warn('unhandledRejection:', reason && reason.stack ? reason.stack : reason);
});

module.exports = {
  server,
  rooms,
  conns,
  config: CONFIG,
  stats,
};
