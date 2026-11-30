# -*- coding: utf-8 -*-
"""Final: idle(cast0) + run 6 + cast 4, clean per-frame alpha. 帧 220x420。"""
import os
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, gaussian_filter1d
from scipy.signal import find_peaks

RAW = r'D:\creator\milkbubble-v2\tools\art_raw\anim'
IDLE = r'D:\creator\milkbubble-v2\web\assets\gen\chars'
OUT = r'D:\creator\milkbubble-v2\web\assets\gen\anims'
FW, FH, CH, BASE_Y = 220, 420, 372, 412
CHARS = ['doubao', 'thanos', 'raccoon']


def bg_alpha(im):
    rgb = np.asarray(im.convert('RGB')).astype(np.float32)
    h, w, _ = rgb.shape
    edge = max(10, w // 50)
    left = np.median(rgb[:, :edge], axis=1)
    right = np.median(rgb[:, -edge:], axis=1)
    bg = (left + right) / 2.0
    diff = np.sqrt(((rgb - bg[:, None, :]) ** 2).sum(axis=2))
    a = np.clip((diff - 16) / 28.0, 0, 1)
    a = gaussian_filter(a, 0.8)
    return rgb.astype(np.uint8), a


def centers(a, want):
    col = gaussian_filter1d(a.sum(axis=0).astype(np.float32), 12)
    pk, pr = find_peaks(col, distance=100, height=max(5.0, col.max() * 0.12))
    if len(pk) > want:
        pk = np.sort(pk[np.argsort(pr['peak_heights'])[::-1][:want]])
    if len(pk) < want:
        w = a.shape[1]
        pk = np.array([int((i + 0.5) * w / want) for i in range(want)])
    return list(map(int, pk))


def frames_from(path, want):
    im = Image.open(path).convert('RGB')
    rgb, a = bg_alpha(im)
    cs = centers(a, want)
    src = Image.fromarray(np.dstack([rgb, (a * 255).astype(np.uint8)]), 'RGBA')
    out = []
    for cx in cs:
        half = 104
        x0, x1 = max(0, cx - half), min(im.width, cx + half)
        win = a[:, x0:x1].copy()
        ww = win.shape[1]
        # 只保留中间 72%（按中心在窗口里的位置）
        cc = cx - x0
        keep0, keep1 = max(0, int(cc - ww * 0.36)), min(ww, int(cc + ww * 0.36))
        win[:, :keep0] = 0
        win[:, keep1:] = 0
        rows = np.where((win > 0.45).sum(axis=1) > 3)[0]
        if len(rows) == 0:
            continue
        y0, y1 = int(rows.min()), int(rows.max()) + 1
        crop = np.array(src.crop((x0, max(0, y0 - 2), x1, min(im.height, y1 + 2))))
        mask = np.zeros_like(crop[:, :, 3], dtype=np.float32)
        mask[:, keep0:keep1] = a[max(0, y0 - 2):min(im.height, y1 + 2), x0 + keep0:x0 + keep1] * 255
        crop[:, :, 3] = np.clip(mask, 0, 255).astype(np.uint8)
        out.append(Image.fromarray(crop, 'RGBA'))
    heights = [f.height for f in out]
    if not heights:
        return []
    scale = CH / float(np.median(heights))
    return [f.resize((max(1, round(f.width * scale)), max(1, round(f.height * scale))), Image.LANCZOS) for f in out]


def compose(cid):
    run = frames_from(os.path.join(RAW, cid + '-run-sheet.png'), 6)
    cast = frames_from(os.path.join(RAW, cid + '-cast-sheet.png'), 4)
    frames = ([cast[0]] if cast else []) + run + cast
    if not frames:
        return None
    sheet = Image.new('RGBA', (FW * len(frames), FH), (0, 0, 0, 0))
    for i, fr in enumerate(frames):
        sheet.alpha_composite(fr, (i * FW + (FW - fr.width) // 2, BASE_Y - fr.height))
    fp = os.path.join(OUT, cid + '-anim.webp')
    sheet.save(fp, 'WEBP', quality=92, method=6)
    prev = Image.new('RGB', sheet.size, (245, 245, 245))
    prev.paste(sheet, (0, 0), sheet)
    prev.save(r'D:\creator\_tmp\charsheet_' + cid + '.png')
    return fp, len(frames)


if __name__ == '__main__':
    for cid in CHARS:
        r = compose(cid)
        print(cid, r)
