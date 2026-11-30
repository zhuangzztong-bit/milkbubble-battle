/**
 * 奶娃大作战 · 联机协议封装（浏览器端）
 * ============================================================
 * 经典脚本，挂载到全局：window.MBNet（也兼容作为 ES module 被 import，因为没有 export）。
 *
 * 协议见 docs/PROTOCOL.md：
 *   服务器 → 客户端： room / peer / relay / error / ping
 *   客户端 → 客户端： hello / begin / input / state / end / left（服务端只转发）
 *
 * 用法：
 *   const net = MBNet.connect({
 *     room: '1234', name: '奶娃', char: 'naowa',
 *     onRoom(info) { info = { room:'1234', you:0, peer:null|{name,char} } },
 *     onPeer(peer) { peer === null 表示对手离开了 },
 *     onRelay(d, from) { d = 对方消息对象，from = 0|1 },
 *     onError(code, info) { code = 'full'|'bad_room'|'bad_char'|'network'，info = { code, message } },
 *     onClose(info) { info = { code, reason, willReconnect } },
 *   });
 *   net.send({ t:'hello', name:'奶娃', char:'naowa' });
 *   net.close();
 *   net.rtt; // { last, avg, min, max, count }，单位 ms
 *
 * 自动重连：意外断线最多重连 3 次（指数退避 0.4s/0.8s/1.6s + 抖动）；
 * 主动 close()、或服务端回了 full/bad_room/bad_char 这类致命错误时不重连。
 *
 * RTT：本封装会通过 relay 通道发内部探针（消息里带 `mbn:1` 标记）互 ping/pong，
 * 这类探针不会传给 onRelay，也不会影响游戏消息；30Hz 的 input/state 不受干扰。
 */

(function (root) {
  'use strict';

  var VERSION = '1.0.0';
  var CHARS = ['naowa', 'doubao', 'thanos', 'raccoon'];
  var DEFAULT_MAX_RECONNECT = 3;
  var PROBE_INTERVAL_MS = 8000;   // 内部 RTT 探针间隔
  var WATCHDOG_MS = 15000;        // 假死检测轮询
  var STALE_TIMEOUT_MS = 75000;   // 75s 收不到任何消息 = 连接假死
  var STABLE_RESET_MS = 5000;     // 连上稳定 5s 才重置重连计数
  var QUEUE_LIMIT = 32;           // 连接建立前最多缓存这么多条要发的消息

  var ERROR_TEXT = {
    full: '房间已满',
    bad_room: '房间号不合法（需要 4 位数字，1000–9999）',
    bad_char: '角色不合法',
    network: '网络连接失败',
  };

  // -------------------------------------------------------------------------
  // URL 推导
  // -------------------------------------------------------------------------

  /**
   * 从页面 pathname 推导 WebSocket 路径。
   *   /                        → /ws
   *   /g/milkbubble/           → /g/milkbubble/ws
   *   /g/milkbubble/index.html → /g/milkbubble/ws
   *   /g/milkbubble            → /g/milkbubble/ws
   * 做法：去掉末尾的 index.html / 带点号的文件名，保留目录，补 ws。
   */
  function deriveWsPath(pathname) {
    var p = pathname || '/';
    if (typeof p !== 'string') p = String(p);
    p = p.split('?')[0].split('#')[0];
    if (p.indexOf('index.html') !== -1 && p.slice(-'index.html'.length) === 'index.html') {
      p = p.slice(0, -'index.html'.length);
    } else {
      var lastSlash = p.lastIndexOf('/');
      if (lastSlash >= 0) {
        var lastSeg = p.slice(lastSlash + 1);
        if (lastSeg && lastSeg.indexOf('.') !== -1) p = p.slice(0, lastSlash + 1);
      }
    }
    if (p.charAt(0) !== '/') p = '/' + p;
    if (p.charAt(p.length - 1) !== '/') p += '/';
    if (p === '//') p = '/';
    return p + 'ws';
  }

  /**
   * 拼接 ws(s):// 地址。loc 可传入 location 的替身（便于 Node 下单测）。
   * options: { room, name, char, url?, path? }
   */
  function buildWsUrl(options, loc) {
    options = options || {};
    if (options.url) return String(options.url);

    var locationObj = loc;
    if (!locationObj) {
      if (typeof window !== 'undefined' && window.location) locationObj = window.location;
      else if (typeof location !== 'undefined') locationObj = location;
      else locationObj = null;
    }

    var secure = !!(locationObj && locationObj.protocol === 'https:');
    var proto = secure ? 'wss://' : 'ws://';
    var host = (locationObj && locationObj.host) || '127.0.0.1:3000';
    var path = options.path || deriveWsPath(locationObj && locationObj.pathname);

    var qs = 'room=' + encodeURIComponent(options.room == null ? '' : String(options.room)) +
      '&name=' + encodeURIComponent(options.name == null ? '' : String(options.name)) +
      '&char=' + encodeURIComponent(options.char == null ? '' : String(options.char));

    var sep = path.indexOf('?') >= 0 ? '&' : '?';
    return proto + host + path + sep + qs;
  }

  function normalizePeer(peer) {
    if (!peer || typeof peer !== 'object') return null;
    return {
      name: peer.name == null ? '' : String(peer.name),
      char: peer.char == null ? '' : String(peer.char),
    };
  }

  // -------------------------------------------------------------------------
  // 会话
  // -------------------------------------------------------------------------

  function Session(options) {
    options = options || {};
    this.options = options;
    this.callbacks = {
      onOpen: options.onOpen,
      onRoom: options.onRoom,
      onPeer: options.onPeer,
      onRelay: options.onRelay,
      onError: options.onError,
      onClose: options.onClose,
      onReconnect: options.onReconnect,
      onRtt: options.onRtt,
      onMessage: options.onMessage,
    };
    this.maxReconnect = typeof options.maxReconnect === 'number'
      ? Math.max(0, Math.floor(options.maxReconnect))
      : DEFAULT_MAX_RECONNECT;

    this.ws = null;
    this.status = 'idle';        // idle | connecting | open | reconnecting | closed
    this.attempts = 0;
    this.userClosed = false;
    this.fatalError = null;
    this.roomInfo = null;        // { room, you, peer }
    this.peer = null;            // { name, char } | null
    this.outbox = [];            // 连接就绪前缓存的消息
    this.rttStats = { last: 0, avg: 0, min: 0, max: 0, count: 0, _sum: 0 };
    this._pendingProbes = {};     // ts → 发送时刻（只认自己发出去的探针）
    this.lastRecvAt = 0;
    this.lastServerPingAt = 0;

    this._reconnectTimer = null;
    this._probeTimer = null;
    this._watchdogTimer = null;
    this._stableTimer = null;
    this._closeNotified = false;
  }

  Session.prototype._emit = function (name) {
    var fn = this.callbacks[name];
    if (typeof fn !== 'function') return;
    var args = Array.prototype.slice.call(arguments, 1);
    try {
      fn.apply(this, args);
    } catch (err) {
      // 回调抛错不能拖垮网络层
      if (typeof console !== 'undefined' && console.error) {
        console.error('[MBNet] 回调 ' + name + ' 抛错:', err);
      }
    }
  };

  Session.prototype._url = function () {
    return buildWsUrl(this.options);
  };

  /** 建立（或重建）WebSocket 连接 */
  Session.prototype.open = function () {
    if (this.userClosed) return;
    if (typeof WebSocket === 'undefined') {
      this.fatalError = 'network';
      this._emit('onError', 'network', { code: 'network', message: '当前环境不支持 WebSocket' });
      return;
    }
    var self = this;
    this.status = 'connecting';

    var ws;
    try {
      ws = new WebSocket(this._url());
    } catch (err) {
      this._emit('onError', 'network', { code: 'network', message: '无法创建 WebSocket：' + (err && err.message) });
      this._scheduleReconnect();
      return;
    }
    this.ws = ws;

    ws.onopen = function () {
      if (self.ws !== ws) return;
      self.status = 'open';
      self.lastRecvAt = Date.now();
      self._flushOutbox();
      self._startTimers();
      self._emit('onOpen', self);
      // 稳定一段时间后才重置重连计数（避免“连上就断”无限重试）
      self._stableTimer = setTimeout(function () {
        self.attempts = 0;
      }, STABLE_RESET_MS);
      if (self._stableTimer.unref) self._stableTimer.unref();
    };

    ws.onmessage = function (event) {
      if (self.ws !== ws) return;
      self._handleData(event && event.data);
    };

    ws.onerror = function () {
      // 浏览器出于安全不给错误细节；随后一定会触发 onclose
    };

    ws.onclose = function (event) {
      if (self.ws !== ws) return;
      self.ws = null;
      self._handleClose(event || {});
    };
  };

  Session.prototype._handleData = function (data) {
    this.lastRecvAt = Date.now();
    var msg;
    try {
      msg = typeof data === 'string' ? JSON.parse(data) : JSON.parse(String(data));
    } catch (err) {
      return; // 非法消息忽略
    }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return;

    if (typeof this.callbacks.onMessage === 'function') this._emit('onMessage', msg);

    if (msg.t === 'room') {
      this.roomInfo = {
        room: msg.room == null ? '' : String(msg.room),
        you: msg.you === 1 ? 1 : 0,
        peer: normalizePeer(msg.peer),
      };
      this.peer = this.roomInfo.peer;
      this._emit('onRoom', this.roomInfo);
      return;
    }

    if (msg.t === 'peer') {
      this.peer = normalizePeer(msg.peer);
      this._emit('onPeer', this.peer);
      return;
    }

    if (msg.t === 'relay') {
      var from = msg.from === 1 ? 1 : 0;
      var d = msg.d;
      if (this._handleInternalRelay(d)) return;
      this._emit('onRelay', d, from);
      return;
    }

    if (msg.t === 'error') {
      var code = msg.code == null ? 'unknown' : String(msg.code);
      // full / bad_room / bad_char 属于致命错误：服务端随后会关闭，不要重连
      if (code === 'full' || code === 'bad_room' || code === 'bad_char') {
        this.fatalError = code;
      }
      this._emit('onError', code, { code: code, message: ERROR_TEXT[code] || ('服务器错误：' + code) });
      return;
    }

    if (msg.t === 'ping') {
      // 服务端心跳（直连消息）：立刻回 pong 判活。服务端会把所有消息转发给对方，
      // 对面收到未带 mbn 标记的 pong 会忽略，不影响游戏。
      this.lastServerPingAt = Date.now();
      this.send({ t: 'pong', ts: Date.now() });
      return;
    }

    // 其它未知消息忽略
  };

  // --- 内部 RTT 探针（带 mbn:1 标记，不透传给业务回调） ---

  Session.prototype._handleInternalRelay = function (d) {
    if (!d || typeof d !== 'object' || d.mbn !== 1) return false;
    if (d.t === 'ping') {
      this.send({ t: 'pong', ts: d.ts, mbn: 1 });
      return true;
    }
    if (d.t === 'pong') {
      var sentAt = this._pendingProbes[d.ts];
      if (sentAt) {
        delete this._pendingProbes[d.ts];
        var ms = Date.now() - sentAt;
        if (ms >= 0 && ms < 60000) this._recordRtt(ms);
      }
      return true;
    }
    return false;
  };

  Session.prototype._recordRtt = function (ms) {
    var s = this.rttStats;
    s.last = Math.round(ms);
    s.count += 1;
    s._sum += ms;
    if (s.count === 1) {
      s.min = Math.round(ms);
      s.max = Math.round(ms);
    } else {
      s.min = Math.min(s.min, Math.round(ms));
      s.max = Math.max(s.max, Math.round(ms));
    }
    s.avg = Math.round(s._sum / s.count);
    this._emit('onRtt', s.last, this.rttStats);
  };

  Session.prototype._probe = function () {
    if (this.status !== 'open' || !this.peer) return;
    var ts = Date.now();
    this._pendingProbes[ts] = ts;
    // 防止长期不通时越积越多
    var keys = Object.keys(this._pendingProbes);
    if (keys.length > 8) {
      for (var i = 0; i < keys.length - 8; i += 1) delete this._pendingProbes[keys[i]];
    }
    this.send({ t: 'ping', ts: ts, mbn: 1 });
  };

  // --- 定时器 ---

  Session.prototype._startTimers = function () {
    var self = this;
    this._stopTimers();

    this._probeTimer = setInterval(function () {
      try {
        self._probe();
      } catch (err) {
        /* 忽略 */
      }
    }, PROBE_INTERVAL_MS);

    this._watchdogTimer = setInterval(function () {
      try {
        if (self.status !== 'open') return;
        if (Date.now() - self.lastRecvAt > STALE_TIMEOUT_MS) {
          // 连接假死（手机切网/后台挂起常见）：主动断开触发重连
          self.lastRecvAt = Date.now();
          if (self.ws) {
            try {
              self.ws.close(4000, 'stale');
            } catch (err) {
              /* 忽略 */
            }
          }
        }
      } catch (err) {
        /* 忽略 */
      }
    }, WATCHDOG_MS);

    if (typeof this._probeTimer.unref === 'function') this._probeTimer.unref();
    if (typeof this._watchdogTimer.unref === 'function') this._watchdogTimer.unref();
  };

  Session.prototype._stopTimers = function () {
    if (this._probeTimer) {
      clearInterval(this._probeTimer);
      this._probeTimer = null;
    }
    if (this._watchdogTimer) {
      clearInterval(this._watchdogTimer);
      this._watchdogTimer = null;
    }
    if (this._stableTimer) {
      clearTimeout(this._stableTimer);
      this._stableTimer = null;
    }
  };

  Session.prototype._clearReconnect = function () {
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
  };

  // --- 断线 / 重连 ---

  Session.prototype._handleClose = function (event) {
    this._stopTimers();
    var info = {
      code: typeof event.code === 'number' ? event.code : 1006,
      reason: event.reason == null ? '' : String(event.reason),
      willReconnect: false,
    };

    if (this.userClosed || this.fatalError) {
      this.status = 'closed';
      this._notifyClose(info);
      return;
    }

    if (this.attempts < this.maxReconnect) {
      info.willReconnect = true;
      this._notifyClose(info); // 通知一次“断了，正在重连”，最终失败还会再通知一次
      this._scheduleReconnect();
      return;
    }

    this.status = 'closed';
    this._notifyClose(info);
  };

  Session.prototype._notifyClose = function (info) {
    if (this._closeNotified && !info.willReconnect) return;
    if (!info.willReconnect) this._closeNotified = true;
    this._emit('onClose', info);
  };

  Session.prototype._scheduleReconnect = function () {
    var self = this;
    this.attempts += 1;
    var attempt = this.attempts;
    var delay = Math.min(8000, 400 * Math.pow(2, attempt - 1)) + Math.floor(Math.random() * 200);
    this.status = 'reconnecting';
    this._emit('onReconnect', attempt, delay);
    this._clearReconnect();
    this._reconnectTimer = setTimeout(function () {
      self._reconnectTimer = null;
      if (self.userClosed || self.fatalError) return;
      self.open();
    }, delay);
  };

  // --- 对外 API ---

  /** 发送一条 JSON 消息；返回是否立即发出（未连上时会排队，最长 QUEUE_LIMIT 条） */
  Session.prototype.send = function (obj) {
    if (this.ws && this.ws.readyState === 1) {
      try {
        this.ws.send(JSON.stringify(obj));
        return true;
      } catch (err) {
        return false;
      }
    }
    if (!this.userClosed && this.outbox.length < QUEUE_LIMIT) this.outbox.push(obj);
    return false;
  };

  Session.prototype._flushOutbox = function () {
    if (!this.outbox.length) return;
    var pending = this.outbox;
    this.outbox = [];
    for (var i = 0; i < pending.length; i += 1) {
      if (!this.send(pending[i])) {
        // 还没发出去的放回队首（保持顺序）
        this.outbox = pending.slice(i).concat(this.outbox);
        break;
      }
    }
  };

  /** 主动关闭（不会自动重连） */
  Session.prototype.close = function (code, reason) {
    this.userClosed = true;
    this.status = 'closed';
    this._clearReconnect();
    this._stopTimers();
    var ws = this.ws;
    this.ws = null;
    if (ws) {
      try {
        if (ws.readyState === 1) ws.close(code || 1000, reason || '');
        else if (ws.readyState === 0) ws.close();
      } catch (err) {
        /* 忽略 */
      }
    }
    this._notifyClose({ code: code || 1000, reason: reason || '', willReconnect: false });
  };

  /** 当前连接的对手信息 */
  Session.prototype.getPeer = function () {
    return this.peer;
  };

  /** RTT 统计（ms） */
  Object.defineProperty(Session.prototype, 'rtt', {
    get: function () {
      return {
        last: this.rttStats.last,
        avg: this.rttStats.avg,
        min: this.rttStats.min,
        max: this.rttStats.max,
        count: this.rttStats.count,
      };
    },
  });

  // -------------------------------------------------------------------------
  // 导出
  // -------------------------------------------------------------------------

  var MBNet = {
    version: VERSION,
    CHARS: CHARS.slice(),
    connect: function (options) {
      var session = new Session(options);
      session.open();
      return session;
    },
    buildWsUrl: buildWsUrl,
    deriveWsPath: deriveWsPath,
    Session: Session,
  };

  root.MBNet = MBNet;
  if (typeof module === 'object' && module && module.exports) module.exports = MBNet;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
