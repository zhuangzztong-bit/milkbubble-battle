# -*- coding: utf-8 -*-
"""把 AI 出的技能图标原图裁成圆形徽章，输出 256x256 webp 到 web/assets/gen/skills。"""
import os, sys
from PIL import Image, ImageDraw

RAW = r'D:\creator\milkbubble-v2\tools\art_raw\skills'
OUT = r'D:\creator\milkbubble-v2\web\assets\gen\skills'
os.makedirs(OUT, exist_ok=True)


def is_gold(r, g, b, a=255):
    return (a > 180 and r > 95 and b < 130 and (r - b) > 38 and (g - b) > 12 and (r - g) > 15)


def find_badge(im):
    w, h = im.size
    px = im.load()
    y0 = int(h * 0.5)
    xs = [x for x in range(0, w, 2) if is_gold(*px[x, y0])]
    if len(xs) > 8:
        cx = (min(xs) + max(xs)) / 2.0
        r = (max(xs) - min(xs)) / 2.0
        if r > 120:
            return cx, h / 2.0, r
    x0 = int(w * 0.5)
    ys = [y for y in range(0, h, 2) if is_gold(*px[x0, y])]
    if len(ys) > 8:
        return w / 2.0, (min(ys) + max(ys)) / 2.0, (max(ys) - min(ys)) / 2.0
    return w / 2.0, h / 2.0, min(w, h) * 0.37


def process(path, size=256, preview=False):
    im = Image.open(path).convert('RGBA')
    cx, cy, r = find_badge(im)
    side = (r + 2) * 2
    box = (int(round(cx - side / 2)), int(round(cy - side / 2)),
           int(round(cx + side / 2)), int(round(cy + side / 2)))
    sq = Image.new('RGBA', (box[2] - box[0], box[3] - box[1]), (0, 0, 0, 0))
    sq.paste(im.crop(box), (0, 0))
    big = sq.resize((1024, 1024), Image.LANCZOS)
    mask = Image.new('L', (2048, 2048), 0)
    d = ImageDraw.Draw(mask)
    d.ellipse((7, 7, 2040, 2040), fill=255)
    mask = mask.resize((1024, 1024), Image.LANCZOS)
    big.putalpha(mask)
    out = big.resize((size, size), Image.LANCZOS)
    name = os.path.splitext(os.path.basename(path))[0]
    fp = os.path.join(OUT, name + '.webp')
    out.save(fp, 'WEBP', quality=93, method=6)
    if preview:
        sheet = Image.new('RGB', (size, size), (28, 22, 38))
        sheet.paste(out, (0, 0), out)
        sheet.save(r'D:\creator\_tmp\prev_' + name + '.png')
    return fp, (cx, cy, r)


if __name__ == '__main__':
    only = sys.argv[1:] or None
    for f in sorted(os.listdir(RAW)):
        if not f.lower().endswith(('.png', '.jpg', '.webp')):
            continue
        name = os.path.splitext(f)[0]
        if name.startswith('test'):
            continue
        if only and name not in only:
            continue
        fp, info = process(os.path.join(RAW, f), preview=True)
        print(name, ['%.1f' % v for v in info], '->', fp, os.path.getsize(fp))
