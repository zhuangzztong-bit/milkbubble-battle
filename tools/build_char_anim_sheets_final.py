# -*- coding: utf-8 -*-
"""最终动画表：idle 立绘 + AI 跑步 6 帧 + 攻击立绘做 3 帧施法动作。帧 220x420。"""
import os
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, gaussian_filter1d, label, find_objects
from scipy.signal import find_peaks

RAW = r'D:\creator\milkbubble-v2\tools\art_raw\anim'
IDLE = r'D:\creator\milkbubble-v2\web\assets\gen\chars'
OUT = r'D:\creator\milkbubble-v2\web\assets\gen\anims'
FW, FH, CH, BASE_Y = 220, 420, 338, 412
CHARS = ['doubao', 'thanos', 'raccoon']


def bg_alpha(im):
    rgb = np.asarray(im.convert('RGB')).astype(np.float32)
    h, w, _ = rgb.shape
    edge = max(10, w // 50)
    left = np.median(rgb[:, :edge], axis=1)
    right = np.median(rgb[:, -edge:], axis=1)
    bg = (left + right) / 2.0
    diff = np.sqrt(((rgb - bg[:, None, :]) ** 2).sum(axis=2))
    a = np.clip((diff - 18) / 26.0, 0, 1)
    return rgb.astype(np.uint8), gaussian_filter(a, 0.8)


def centers(a, want):
    col = gaussian_filter1d(a.sum(axis=0).astype(np.float32), 12)
    pk, pr = find_peaks(col, distance=100, height=max(5.0, col.max() * 0.12))
    if len(pk) > want:
        pk = np.sort(pk[np.argsort(pr['peak_heights'])[::-1][:want]])
    if len(pk) < want:
        w = a.shape[1]
        pk = np.array([int((i + 0.5) * w / want) for i in range(want)])
    return list(map(int, pk))


def run_frames(path, want=6):
    im = Image.open(path).convert('RGB')
    rgb, a = bg_alpha(im)
    cs = centers(a, want)
    src = Image.fromarray(np.dstack([rgb, (a * 255).astype(np.uint8)]), 'RGBA')
    out = []
    for cx in cs:
        half = 104
        x0, x1 = max(0, cx - half), min(im.width, cx + half)
        win = a[:, x0:x1]
        ww = win.shape[1]
        c = cx - x0
        keep0, keep1 = max(0, int(c - ww * 0.38)), min(ww, int(c + ww * 0.38))
        rows = np.where((win[:, keep0:keep1] > 0.5).sum(axis=1) > 3)[0]
        if len(rows) == 0:
            continue
        y0, y1 = int(rows.min()), int(rows.max()) + 1
        crop = np.array(src.crop((x0, max(0, y0 - 2), x1, min(im.height, y1 + 2))))
        alpha = crop[:, :, 3].astype(np.float32) / 255.0
        alpha[:, :keep0] = 0
        alpha[:, keep1:] = 0
        # 只保留最大的几个连通块，去掉邻居碎片
        lab, n = label(alpha > 0.4)
        comps = []
        for i, sl in enumerate(find_objects(lab), start=1):
            if sl is None:
                continue
            area = int((lab[sl] == i).sum())
            comps.append((area, sl))
        comps.sort(key=lambda t: -t[0])
        keep = np.zeros_like(alpha)
        if comps:
            amax = comps[0][0]
            for area, sl in comps:
                if area >= amax * 0.08:
                    keep[sl] = np.maximum(keep[sl], alpha[sl])
        crop[:, :, 3] = np.clip(keep * 255, 0, 255).astype(np.uint8)
        out.append(Image.fromarray(crop, 'RGBA'))
    if not out:
        return []
    scale = CH / float(np.median([f.height for f in out]))
    return [f.resize((max(1, round(f.width * scale)), max(1, round(f.height * scale))), Image.LANCZOS) for f in out]


def stand(path):
    im = Image.open(path).convert('RGBA')
    im = im.crop(im.getbbox())
    s = CH / im.height
    return im.resize((max(1, round(im.width * s)), CH), Image.LANCZOS)


def cast_frames(attack_img):
    base = stand(attack_img)
    out = []
    for dx, ang, sy in ((-8, -0.05, 0.98), (2, 0.0, 1.02), (12, 0.07, 0.96)):
        fr = Image.new('RGBA', base.size, (0, 0, 0, 0))
        fr.alpha_composite(base, (0, 0))
        fr = fr.resize((base.width, max(1, round(base.height * sy))), Image.LANCZOS)
        fr = fr.rotate(ang * 180 / 3.14159, resample=Image.BICUBIC, expand=True)
        canvas = Image.new('RGBA', (FW, FH), (0, 0, 0, 0))
        canvas.alpha_composite(fr, (FW // 2 - fr.width // 2 + dx, BASE_Y - fr.height))
        out.append(canvas)
    return out


def head_center(fr):
    a = np.array(fr)[:, :, 3]
    band = a[:max(10, int(fr.height * 0.34))]
    ys, xs = np.where(band > 120)
    if len(xs) == 0:
        return fr.width // 2
    return int(xs.mean())


def compose(cid):
    run = run_frames(os.path.join(RAW, cid + '-run-sheet.png'), 6)
    frames = [stand(os.path.join(IDLE, cid + '-idle.webp'))] + run
    frames += cast_frames(os.path.join(IDLE, cid + '-attack.webp'))
    sheet = Image.new('RGBA', (FW * len(frames), FH), (0, 0, 0, 0))
    heads = [head_center(f) for f in frames]
    for i, fr in enumerate(frames):
        sheet.alpha_composite(fr, (i * FW + (FW // 2 - heads[i]), 40))
    fp = os.path.join(OUT, cid + '-anim.webp')
    sheet.save(fp, 'WEBP', quality=92, method=6)
    prev = Image.new('RGB', sheet.size, (245, 245, 245))
    prev.paste(sheet, (0, 0), sheet)
    prev.save(r'D:\creator\_tmp\charsheet_' + cid + '.png')
    return fp, len(frames)


if __name__ == '__main__':
    for cid in CHARS:
        print(cid, compose(cid))

