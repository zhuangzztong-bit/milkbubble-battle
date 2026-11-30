# 奶娃大作战 · 联机与部署说明

零 npm 依赖的 Node.js 联机服务器（Node >= 18），单进程同一端口提供：

- `web/` 静态站点（正确 MIME、缓存头、ETag/304、Range）
- `GET /health` → `{"ok":true,"rooms":n,"players":n,"uptime":s}`
- `GET /ws` → 自实现的 WebSocket（握手、掩码帧、分片、ping/pong、close）
- 双人房间中继（房间号 4 位数字、房主 = 第一个连接、第三人返回 `full`）

协议以 `docs/PROTOCOL.md` 为准，字段名不增不改。

---

## 1. 文件清单

| 文件 | 作用 |
|---|---|
| `server.js` | 联机服务器 + 静态托管（零依赖，只用 Node 内置模块） |
| `web/js/net.js` | 浏览器端协议封装，挂 `window.MBNet`（经典脚本，也可被 ES module import） |
| `game.json` | 游戏厅清单（`port` 8794，`entry` server.js） |
| `start-sandbox.sh` | WorkBuddy 沙箱启动脚本（`PORT=3000 HOST=0.0.0.0`） |
| `check.sh` | 自检：起服务 → curl health/静态 → 跑联机测试 |
| `check-ws.js` | 纯 Node WebSocket 客户端联机测试（自己起临时端口服务） |
| `deploy/WorkBuddy-prompt.txt` | 给部署 agent 的中文提示词 |

---

## 2. 本地启动

系统 PATH 里可能没有 node，游戏厅约定用这个：

```powershell
$node = 'C:\Users\13025\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe'
cd D:\creator\milkbubble-v2
$env:PORT='3000'; $env:HOST='0.0.0.0'; & $node server.js
```

浏览器打开 <http://127.0.0.1:3000/>，`curl http://127.0.0.1:3000/health`。

Windows 本机调试也可以直接用 Git Bash 跑 `check.sh`（`NODE=` 指定 node 路径即可，见下）。

## 3. 自检

```bash
cd /path/to/milkbubble-v2
NODE=/path/to/node bash check.sh     # NODE 省略时用 PATH 里的 node
```

- 端口上已经有本服务在跑时，`check.sh` 会直接复用，不会重复启动。
- 想换端口：`PORT=3001 bash check.sh`。
- `check-ws.js` 会自己用随机端口拉起一个 `server.js`，模拟玩家 A/B/C，验证：
  health、静态 MIME/404/目录穿越、建房、peer、relay（含 126/127 长度扩展帧、分片）、
  服务端心跳、第三人 `full`、`bad_room`/`bad_char`、子路径 `/g/milkbubble/ws`、
  未掩码帧拒绝、离开/空房/同房号重进。

单独跑联机测试：`node check-ws.js`（退出码 0 = 全部通过）。

## 4. 部署到 WorkBuddy 沙箱

把整个目录打成 zip（或直接把目录内容上传），给部署 agent 用 `deploy/WorkBuddy-prompt.txt`，
核心命令：

```bash
cd /workspace/milkbubble-v2
chmod +x start-sandbox.sh check.sh
nohup ./start-sandbox.sh > /workspace/app.log 2>&1 &
# 等价：PORT=3000 HOST=0.0.0.0 nohup node server.js > /workspace/app.log 2>&1 &
curl -s http://127.0.0.1:3000/health
```

公网地址形如 `https://<沙箱id>.app.workbuddy.host`：平台把端口映射成 HTTPS 后，
浏览器页面里的 `net.js` 会自动从 `location.protocol` 得到 `wss://`，无需改代码。
**单实例**运行（房间在内存里），并做好进程退出自动重启。

## 5. 游戏厅接入（可选）

把本目录放进 `D:\creator\gamehub\server\games\milkbubble\`（`game.json` + `server.js` + `web/` 同级），
平台会：

- 用 `game.json` 的 `port`（8794）和 `HOST=127.0.0.1` 启动 `node server.js`
- 把页面挂在 `/g/milkbubble/`，并把 `/g/milkbubble/ws` 反代到本服务的 `/ws`
- 前端资源必须用相对路径（`js/net.js`、`assets/...`），不要写 `/js/net.js`

服务端同时兼容两种路径：

- 根路径：`/`、`/ws`、`/health`
- 子路径：`/g/milkbubble/...`、`/g/milkbubble/ws`、`/g/milkbubble/health`
  （也兼容任意 `/g/<id>/` 前缀，方便游戏厅换 id 时不炸）

## 6. 环境变量

| 变量 | 默认 | 说明 |
|---|---|---|
| `PORT` | `3000` | 监听端口；`0` = 随机空闲端口（测试用） |
| `HOST` | `0.0.0.0` | 监听地址；游戏厅平台会传 `127.0.0.1` |
| `PING_INTERVAL_MS` | `30000` | 空闲连接心跳 `{"t":"ping"}` 间隔 |
| `EMPTY_ROOM_TTL_MS` | `60000` | 空房保留多久后回收 |
| `IDLE_CLOSE_MS` | `150000` | 连接空闲多久后服务端断开（`0` = 不断开） |
| `MAX_MESSAGE_BYTES` | `262144` | 单条消息上限（超了 close 1009） |
| `MAX_CONNS` / `MAX_ROOMS` | `1000` / `5000` | 上限兜底 |

## 7. 服务端行为要点（与协议对应）

- 房间号必须是 `1000`–`9999` 的四位数字；非法 → `{"t":"error","code":"bad_room"}` 后关闭。
- `char` 必须是 `naowa|doubao|thanos|raccoon`；非法 → `bad_char`。（缺省按 `naowa` 处理，名字缺省“玩家XXXX”。）
- 加入成功：新房客收到 `room`（`peer` = 已有对手信息或 `null`）；房间里的老玩家收到 `peer`（新房客信息）。
- 有人离开：剩下的人收到 `{"t":"peer","peer":null}`。**座位号不会移交**：`you` 在整条连接期间固定，
  房主离开后剩下的人仍是 `you=1`（协议没有房主迁移消息，前端据此结束对局回大厅即可）。
- 第三人：`{"t":"error","code":"full"}` 后关闭，原两人完全不受影响。
- 客户端发来的任意 JSON 对象都会转发成 `{"t":"relay","from":0|1,"d":<原对象>}`（包括 `pong`）；
  服务端不解析 `d`、不跑物理。非法 JSON / 二进制帧只忽略，不会让进程崩。
- 心跳：服务端每 30 秒给空闲连接发直连的 `{"t":"ping"}`；客户端回 `{"t":"pong","ts":...}` 判活。
  服务端对所有消息只做转发（`pong` 也照转，协议里的 RTT 就是客户端经 relay 互 ping/pong 统计的）。
- 空房保留 60 秒（同房号可立即再进），超时回收。
- 任何未捕获异常只记日志不退出；连接断开/出错都会清理房间座位和定时器。

## 8. 前端接入 `net.js`

> ⚠️ `index.html` 里必须在 `type="module"` 的 `js/main.js` **之前**加一行：
> `<script src="js/net.js"></script>`（经典脚本，不是 module）。
> 否则页面里没有 `window.MBNet`，联机大厅会提示“联机模块尚未就绪”。

```html
<script src="js/net.js"></script>
<script type="module">
  const net = MBNet.connect({
    room: '1234', name: '奶娃', char: 'naowa',
    onRoom(info)  { /* info = { room:'1234', you:0, peer:null|{name,char} } */ },
    onPeer(peer)  { /* peer = {name,char} 或 null（对手掉线） */ },
    onRelay(d, from) { /* d = 对方原始消息，from = 0|1 */ },
    onError(code, info) { /* code = 'full'|'bad_room'|'bad_char'|'network'，info = {code, message} */ },
    onClose(info) { /* info = { code, reason, willReconnect } */ },
  });

  net.send({ t: 'hello', name: '奶娃', char: 'naowa' });
  console.log(net.rtt); // { last, avg, min, max, count }（ms，net.js 内部探针统计）
  net.close();
</script>
```

- WS 地址自动推导：`location.protocol` → `ws/wss`，`location.pathname` → 根 `/ws` 或 `/g/milkbubble/ws`；
  需要覆盖时可传 `url: 'wss://...'` 或 `path`。
- 自动重连：意外断线最多 3 次（0.4s / 0.8s / 1.6s 指数退避 + 抖动）；主动 `close()` 或
  `full/bad_room/bad_char` 不重连。重连成功后服务端会重新发 `room`，业务层需按 `onRoom` 重建对局。
- 内部 RTT 探针消息带 `mbn:1` 标记，不会传给 `onRelay`，游戏消息不受影响。

## 9. 已知限制

- 房间与对局都在进程内存：重启即清空，只适合单实例部署。
- 公网必须 HTTPS 页面 → 自动走 `wss`；HTTP 页面下用 `ws`。混合内容会被浏览器拦截。
- 手机切后台可能导致连接被系统挂起：`net.js` 75 秒收不到消息会主动断开并重连。
