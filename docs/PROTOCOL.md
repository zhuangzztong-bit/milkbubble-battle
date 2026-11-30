# 联机协议 v1（奶泡大冒险）

服务器：零依赖 Node，单端口。静态站点 + `/health` + `/ws`（WebSocket）。

## 连接

```
wss://<host>/ws?room=<4位数字>&name=<昵称>&char=<naowa|doubao|thanos|raccoon>
```

- 房间号 4 位数字，`1000`–`9999`，房主是房间里第一个连接的人（`you=0`），第二个人是客机（`you=1`）。
- 第三人进同房间：服务端立即返回 `{"t":"error","code":"full"}` 并关闭。
- 房间空 60 秒后回收；服务器每 30 秒对空闲连接发 `{"t":"ping"}`。

## 服务端 → 客户端

| 消息 | 说明 |
|---|---|
| `{"t":"room","room":"1234","you":0,"peer":null}` | 加入成功。`peer` 存在时表示房间已有对手 |
| `{"t":"peer","peer":{"name":"...","char":"..."} \| null}` | 有人加入/离开 |
| `{"t":"relay","from":0,"d":{...}}` | 转发对方的任意消息，`from` 是发送方编号 |
| `{"t":"error","code":"full\|bad_room\|bad_char"}` | 出错，随后关闭 |
| `{"t":"ping"}` | 心跳 |

## 客户端 → 客户端（经服务端 relay）

房主权威模式：房主跑物理模拟，客机只上报输入。

1. 客机 → 房主 `{"t":"hello","name":"...","char":"..."}`（也可只用 query 参数，二选一）
2. 房主 → 客机 `{"t":"begin","seed":<int>,"chars":["naowa","doubao"]}`
3. 客机 → 房主（30Hz）`{"t":"input","seq":N,"x":-1..1,"y":-1..1,"b":<bitmask>}`

   `b` 位：1=攻击，2=技能1，4=技能2，8=跳跃，16=交互
4. 房主 → 客机（30Hz）`{"t":"state","seq":N,"p":[{...},{...}]}`

   `p[i]` = `{x,y,z,hp,st,face,anim,skill:{cd1,cd2},...}`，客机用它对对手插值、对自己修正。
5. 任一方 `{"t":"end","winner":0|1}`；`{"t":"left"}` 表示对手掉线。
6. 延迟：任一方可发 `{"t":"pong","ts":...}` 回应 `ping`，前端显示 RTT。

> 服务端只做转发，不解析 `d` 的内容，不跑物理。

## 本机模式

同一台设备双人：P1 `WASD + 空格跳 + J/K/L`，P2 `方向键 + 回车跳 + , . /`，不走网络。

## 部署

- `PORT` 环境变量（默认 3000）；`server.js` 同时托管 `web/`。
- WorkBuddy 沙箱：`PORT=3000 ./start-sandbox.sh`，公网地址 `https://<沙箱id>.app.workbuddy.host`，WebSocket 自动升级为 `wss`。
- 游戏厅：目录放进 `server/games/<id>/`，`game.json` 里 `entry: "server.js"`、`port` 自定，所有前端资源用相对路径，WS 地址从 `location.pathname` 推导。
