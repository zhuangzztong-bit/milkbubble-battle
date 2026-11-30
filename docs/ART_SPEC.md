# 美术规格 & 出图流程（奶泡大冒险 v2）

目标：**画面无限接近《勇者奶蛙传》**。原作素材已全部下载到
`D:\creator\milkbubble-v2\assets\orig\assets\`（角色为 3D 渲染玩具感 + 透明底；
背景为 2D 手绘线稿平涂风）。**先在本地用 read_image 看原作参考图，再写 prompt。**

## 一、角色：3D 渲染玩具感（参考）

参考图（必看）：
- `assets/orig/assets/characters/hero-poster.webp` — 奶蛙，3D 渲染、圆润玩具感、白底
- `assets/orig/assets/characters/shooter.webp` — 紫帽法师，同风格
- `assets/orig/assets/characters/princess.webp` — 公主，同风格

风格关键词（写进 prompt）：
> 3D render, Pixar/Disney style, cute chibi proportion, big head, soft studio lighting,
> matte plastic material, thick rounded shapes, high quality, character sheet,
> full body, standing, facing right 3/4 view, plain light gray background, no text, no shadow

AI 出图（WorkBuddy，混元）：
```
python D:\creator\wb-imagegen\imagegen.py --prompt-file <prompt.txt> \
  --size 1024x1536 --out-dir D:\creator\milkbubble-v2\tools\art_raw --out <name>
```
- 每张约 10.57 积分；**每张先只出 1 张，视觉验收不过再改 prompt 重出**（可用 `--edit-image` 拿上一张做参考）。
- 角色必须在**纯白/浅灰干净背景**上，之后用 `tools/cutout.py` 去背、裁边、缩放到统一高度。

## 二、要出的角色（3 个新角色 + 1 个新 Boss）

| key | 设定 | 姿势 |
|---|---|---|
| `doubao` | 豆包：字节 AI 助理的吉祥物化，**白色圆润豆子状身体**、蓝色科技点缀、大圆眼、短手短脚、憨厚 | idle / run / attack |
| `thanos` | 灭霸：紫皮、金色无限手套、光头、Q 版大头小身、憨萌但不失威严 | idle / run / attack |
| `raccoon` | 小浣熊：灰白毛、抱着干脆面袋子、另一只手夹水浒卡、机灵可爱 | idle / run / attack |
| `zaoba` | 早八魔王：紫皮魔王、金冠、睡衣披风、手持闹钟权杖、起床气表情（Boss，两阶段） | normal / phase2 |

出图姿态要求：**面朝右 3/4 侧、全身、脚踩地平线、不裁切**，三个姿势同一角色同一套颜色。

## 三、背景：2D 手绘线稿平涂（参考）

参考图（必看）：
- `assets/orig/assets/backgrounds/village.webp`
- `assets/orig/assets/backgrounds/forest.webp`
- `assets/orig/assets/backgrounds/mountain.webp`
- `assets/orig/assets/backgrounds/throne.webp`

风格关键词：
> 2D hand-drawn cartoon game background, clean thick black outlines, flat cel shading,
> bright cheerful colors, anime game scene, side-view stage, ground/floor occupies bottom
> third with clear walkable stone path, no characters, no people, no text, no UI,
> 16:9 landscape, 1280x720

需要 4 张（扬州大学·荷花池校区）：

| key | 内容 |
|---|---|
| `yz-gate` | 校门 + 梧桐校道，两侧梧桐树、门柱、标语栏（**不要写字**），地面石砖路 |
| `yz-square` | 主楼广场，教学楼、台阶、旗杆、花坛、共享单车 |
| `yz-lotus` | 荷花池，水面 + 荷叶荷花 + 九曲桥/亭子，**水面在下半屏是不可走区域**，岸边石板路 |
| `yz-canteen` | 食堂内景，档口、餐桌椅、吊灯，暖光，适合 Boss 战 |
| `yz-dorm` (可选) | 宿舍楼道夜景，用于决战前过场 |

## 四、输出规范

目录：`D:\creator\milkbubble-v2\web\assets\gen\`

```
web/assets/gen/
  chars/<key>-<pose>.webp      # 透明底，高度统一 800px（角色），zaoba 高度 640px
  chars/<key>-avatar.png       # 256x256 头像（从 idle 截头部）
  bg/<key>.webp                # 1376x768（不足则放大裁切补边）
  manifest.json
```

`manifest.json` 格式（前端按它加载）：
```json
{
  "chars": {
    "doubao": {"idle":"chars/doubao-idle.webp","run":"chars/doubao-run.webp","attack":"chars/doubao-attack.webp","avatar":"chars/doubao-avatar.png","w":420,"h":800}
  },
  "bosses": {"zaoba": {"normal":"chars/zaoba.webp","phase2":"chars/zaoba-phase2.webp","w":520,"h":640}},
  "backgrounds": {"yz-gate":"bg/yz-gate.webp","yz-square":"bg/yz-square.webp","yz-lotus":"bg/yz-lotus.webp","yz-canteen":"bg/yz-canteen.webp"}
}
```

## 五、验收

- 每张图用 `read_image` 亲自看过：角色不能有背景残留、不能被裁切、表情/配色要"萌且干净"。
- 背景必须**底部有可行走地面**，且无人物文字。
- 风格对照原作参考图，偏差大就重出（优先用 `--edit-image` 参考原作同风格图，出图一致性更高）。
- 完成后把 manifest + 文件清单发给 Lead。

## 六、去背脚本（自写 tools/cutout.py 也行）

要求：白/浅灰背景 → alpha 通道（色差阈值 + 边缘羽化 + 去白边），保留柔和阴影可丢弃；
按 alpha 裁剪到内容框，等比缩放到目标高度，输出 webp（quality 92）。
