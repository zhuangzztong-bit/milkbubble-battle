# 工程架构 & 文件所有权

根目录：`D:\creator\milkbubble-v2`

```
web/index.html          HUD/界面 DOM + canvas 容器
web/style.css           全部界面样式（深紫金配色，仿原作）
web/vendor/phaser.min.js
web/js/config.js        常量、角色数值、关卡数值、敌人数值
web/js/assets.js        资源清单 + 预加载
web/js/input.js         键盘/触屏输入（含边沿检测、缓冲、摇杆）
web/js/audio.js         BGM/SFX（复用原作 mp3 + WebAudio 合成音）
web/js/effects.js       顿帧/震屏/闪白/飘字/粒子/连击
web/js/chars.js         四角色数据与技能定义
web/js/entities.js      Player / Enemy / Boss / Projectile / Pickup
web/js/world.js         关卡关卡段、波次、门、Boss 编排
web/js/game.js          单机场景（Phaser.Scene）
web/js/duel.js          决斗场场景（本地双人 + 联机）
web/js/net.js           联机客户端（net-dev 负责）
web/js/ui.js            DOM 界面控制（标题/选人/选关/HUD/商店/结算/设置）
web/js/main.js          启动与流程编排
web/assets/orig/**      原作素材（已下载，直接复用）
web/assets/gen/**       新增素材（art-gen 负责）
server.js / game.json / start-sandbox.sh / deploy/**   （net-dev 负责）
```

## 坐标与渲染

- 设计分辨率 1280×720，`#stage` 固定 1280×720 整体缩放适配手机横屏。
- 2.5D：`x` 横向，`y` 纵深（0=远，260=近），`z` 跳跃高度。
- 投影：`screenX = x`，`screenY = groundY(y) - z*scale(y)`，
  `groundY(y) = 470 + y/260*215`，`scale(y) = 0.86 + y/260*0.28`。
- 绘制顺序按 `y` 排序（远→近），同一角色影子先画。
- 命中判定：`|dy| <= 34 && dx 在射程内`。

## 实体 API（entities.js 导出）

```js
class Entity { x,y,z, vx,vy,vz, hp,maxHp, dead, face, sprite, shadow,
  update(dt, world), draw(), hurt(dmg, src), destroy() }
new Player(scene, charId, {x,y,isP2})   // .input = {mx,my,jump,atk,s1,s2}
new Enemy(scene, type, {x,y})           // type 见 config.ENEMIES
new Boss(scene, key, {x,y})             // key: penguin|captain|general|zaoba
new Projectile(scene, {x,y,z,vx,vy,owner,dmg,kind})
```

## 场景接口

`PlayScene` 提供：`world`（关卡实例）、`player`、`fx`、`addProjectile()`、`onRoomClear()`、`onPlayerDead()`。
`DuelScene` 提供：两个 Player、`matchState`、网络回调。

## 事件（window 上的 EventTarget `MB.bus`）

`mb:room-clear`、`mb:player-dead`、`mb:boss-start`、`mb:boss-dead`、`mb:hud`（每帧 HUD 数据）、`mb:combo`、`mb:coins`、`mb:end`（结算）。

## 存档

`localStorage['milkbubble2.save.v1']` =
`{levelUnlocked, coins, upgrades:{atk,hp,cd}, bestTimes:{}, settings:{mute,music,sfx,shake,quality}, lastChar}`
