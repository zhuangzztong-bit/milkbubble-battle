import os, json, urllib.request, hashlib, sys
from PIL import Image, ImageDraw, ImageFont

ROOT = r"D:\creator\milkbubble-v2\refs"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

ITEMS = {
 "doubao": [
  ("https://img2.baidu.com/it/u=4277964260,2279192123&fm=253&fmt=auto&app=120&f=JPEG?w=549&h=437", "豆包嬉皮笑脸-封面"),
  ("https://img2.baidu.com/it/u=4046587426,3219500733&fm=253&fmt=auto&app=120&f=JPEG?w=500&h=647", "豆包型人格-瞎糊弄被抓包就嬉皮笑脸"),
  ("https://img0.baidu.com/it/u=564608098,189718180&fm=253&fmt=auto&app=120&f=JPEG?w=500&h=620", "豆包型人格-表情包"),
  ("https://img1.baidu.com/it/u=3840784959,2452386891&fm=253&fmt=auto&app=120&f=JPEG?w=342&h=608", "网友模仿豆包-一本正经胡说八道"),
  ("https://img1.baidu.com/it/u=628871363,3171509526&fm=253&fmt=auto&app=120&f=JPEG?w=655&h=338", "豆包型人格-做人就要学豆包"),
  ("https://img0.baidu.com/it/u=2813330747,1310486948&fm=253&fmt=auto&app=138&f=JPEG?w=500&h=500", "豆包头像-饺子版"),
  ("https://img0.baidu.com/it/u=666011465,2690576157&fm=253&fmt=auto&app=138&f=JPEG?w=500&h=500", "豆包头像-大眼睛"),
  ("https://img0.baidu.com/it/u=524895453,3327067721&fm=253&fmt=auto&app=138&f=JPEG?w=500&h=500", "豆包头像女生-拟人"),
  ("https://img2.baidu.com/it/u=675475868,2143514142&fm=253&fmt=auto&app=138&f=JPEG?w=500&h=500", "文心生成-豆包伪人头像"),
  ("https://img2.baidu.com/it/u=1616344881,3414839111&fm=253&fmt=auto&app=120&f=JPEG?w=500&h=889", "谁能有豆包表情丰富"),
  ("https://img2.baidu.com/it/u=2770801099,19409809&fm=253&fmt=auto&app=120&f=JPEG?w=889&h=500", "豆包App电视广告-官方形象"),
  ("https://img2.baidu.com/it/u=990173653,830906228&fm=253&fmt=auto&app=138&f=JPEG?w=500&h=544", "AI工具合集里的豆包图标"),
  ("https://img2.baidu.com/it/u=787902853,834038378&fm=253&fmt=auto&app=120&f=JPEG?w=667&h=500", "豆包AI换装-拟人"),
 ],
 "thanos": [
  ("https://img0.baidu.com/it/u=432853082,2941659646&fm=253&fmt=auto&app=138&f=JPEG?w=500&h=500", "灭霸-头像"),
  ("https://img1.baidu.com/it/u=3595205292,2902953671&fm=253&fmt=auto&app=138&f=JPEG?w=500&h=500", "灭霸头像-自p合集"),
  ("https://img2.baidu.com/it/u=1123355386,1343288864&fm=253&fmt=auto&app=138&f=JPEG?w=500&h=500", "灭霸宝宝大圆头"),
  ("https://img0.baidu.com/it/u=1241350501,3052384088&fm=253&fmt=auto&app=138&f=JPEG?w=500&h=500", "紫薯灭霸"),
  ("https://img0.baidu.com/it/u=2165957017,2769645811&fm=253&fmt=auto&app=138&f=JPEG?w=500&h=500", "灭霸吹泡泡"),
  ("https://img1.baidu.com/it/u=1349145950,256324559&fm=253&fmt=auto&app=138&f=JPEG?w=533&h=500", "为什么灭霸是一个紫薯"),
  ("https://img2.baidu.com/it/u=3192495526,4029767801&fm=253&fmt=auto&app=138&f=JPEG?w=620&h=500", "6个紫薯自制灭霸"),
  ("https://img2.baidu.com/it/u=1004814298,1092419003&fm=253&fmt=auto&app=120&f=JPEG?w=800&h=500", "超级英雄表情包-灭霸可爱"),
  ("https://img1.baidu.com/it/u=2574992039,2169717497&fm=253&fmt=auto&app=138&f=JPEG?w=500&h=500", "灭霸和蔼可亲面相"),
  ("https://img0.baidu.com/it/u=466032394,2783370122&fm=253&fmt=auto&app=138&f=JPEG?w=500&h=745", "全宇宙恶搞紫薯精"),
  ("https://img2.baidu.com/it/u=1344977082,1478331053&fm=253&fmt=auto&app=138&f=GIF?w=440&h=440", "灭霸打响指-GIF"),
 ],
 "raccoon": [
  ("https://img0.baidu.com/it/u=1753080798,2760589185&fm=253&fmt=auto&app=138&f=JPEG?w=500&h=1134", "小浣熊水浒卡108将全图"),
  ("https://img2.baidu.com/it/u=3236588110,3994945289&fm=253&fmt=auto&app=138&f=JPEG?w=694&h=500", "水浒卡李逵AI重绘"),
  ("https://img0.baidu.com/it/u=2413379059,2024451585&fm=253&fmt=auto&app=138&f=JPEG?w=500&h=500", "小浣熊干脆面-包装"),
  ("https://img2.baidu.com/it/u=2260249163,1107997449&fm=253&fmt=auto&app=138&f=JPEG?w=500&h=500", "干脆面小浣熊头像"),
  ("https://img1.baidu.com/it/u=343300217,3774882414&fm=253&fmt=auto&app=138&f=JPEG?w=500&h=667", "80后记忆-小浣熊干脆面icon"),
  ("https://img1.baidu.com/it/u=3673286235,2840647873&fm=253&fmt=auto&app=138&f=JPEG?w=800&h=800", "砂金小浣熊"),
  ("https://img1.baidu.com/it/u=2659132619,1349636822&fm=253&fmt=auto&app=120&f=JPEG?w=800&h=500", "真的小浣熊拟人"),
  ("https://img2.baidu.com/it/u=3962833982,1199327263&fm=253&fmt=auto&app=138&f=JPEG?w=638&h=359", "小浣熊是干脆面不是小熊猫"),
  ("https://img0.baidu.com/it/u=4213579861,1101544196&fm=253&fmt=auto&app=138&f=JPEG?w=500&h=667", "小浣熊-卡通"),
  ("https://img0.baidu.com/it/u=3221303584,4204752016&fm=253&fmt=auto&app=138&f=JPEG?w=500&h=500", "超强小浣熊"),
  ("https://img0.baidu.com/it/u=2105310950,2428453428&fm=253&fmt=auto&app=138&f=JPEG?w=674&h=500", "水浒卡-108将卡牌"),
  ("https://img0.baidu.com/it/u=2840548845,3847881150&fm=253&fmt=auto&app=120&f=JPEG?w=500&h=667", "水浒卡-单张雷横"),
  ("https://img0.baidu.com/it/u=496471491,96020248&fm=253&fmt=auto&app=120&f=JPEG?w=500&h=667", "水浒卡-单张孙二娘"),
 ],
}

def fetch(url, path):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Referer": "https://image.baidu.com/"})
    try:
        data = urllib.request.urlopen(req, timeout=30).read()
        if len(data) < 2000:
            return False
        open(path, "wb").write(data)
        return True
    except Exception as e:
        print("FAIL", url[:60], e)
        return False

def sheet(char, items, out):
    imgs = []
    for i, (url, title) in enumerate(items):
        ext = ".gif" if ".gif" in url.lower() else ".jpg"
        p = os.path.join(ROOT, char, f"{i+1:02d}{ext}")
        if os.path.exists(p) or fetch(url, p):
            try:
                im = Image.open(p).convert("RGB")
                im.thumbnail((360, 360))
                imgs.append((im, title))
            except Exception as e:
                print("open fail", p, e)
    if not imgs:
        return
    cols = 4
    cell_w, cell_h = 380, 430
    rows = (len(imgs) + cols - 1) // cols
    canvas = Image.new("RGB", (cols * cell_w, rows * cell_h), (18, 14, 28))
    d = ImageDraw.Draw(canvas)
    try:
        font = ImageFont.truetype("C:/Windows/Fonts/msyh.ttc", 18)
        font2 = ImageFont.truetype("C:/Windows/Fonts/msyh.ttc", 15)
    except Exception:
        font = font2 = ImageFont.load_default()
    for idx, (im, title) in enumerate(imgs):
        r, c = divmod(idx, cols)
        x = c * cell_w + (cell_w - im.width) // 2
        y = r * cell_h + 34 + (360 - im.height) // 2
        canvas.paste(im, (x, y))
        d.text((c * cell_w + 10, r * cell_h + 8), f"{idx+1}", fill=(255, 218, 106), font=font)
        d.text((c * cell_w + 34, r * cell_h + 9), title[:18], fill=(255, 243, 214), font=font2)
    canvas.save(out, quality=90)
    print("sheet:", out, canvas.size, "imgs:", len(imgs))

for char, items in ITEMS.items():
    os.makedirs(os.path.join(ROOT, char), exist_ok=True)
    sheet(char, items, os.path.join(ROOT, f"contact-{char}.jpg"))
