# -*- coding: utf-8 -*-
"""把 idle 立绘 + AI 跑步/施法帧合成一张统一尺寸的动画精灵表（帧 220x420）。"""
import os
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, gaussian_filter1d, binary_closing, binary_dilation
from scipy.signal import find_peaks

RAW = r'D:\creator\milkbubble-v2\tools\art_raw\anim'
IDLE = r'D:\creator\milkbubble-v2\web\assets\gen\chars'
OUT = r'D:\creator\milkbubble-v2\web\assets\gen\anims'
os.makedirs(OUT, exist_ok=True)

FW, FH = 220, 420
CONTENT_H = 372
BASE_Y = FH - 8
CHARS = ['doubao', 'thanos', 'raccoon']


def body_mask(im):
    rgb = np.asarray(im.convert('RGB')).astype(np.float32)
    h, w, _ = rgb.shape
    edge = max(12, w // 40)
    left = np.median(rgb[:, :edge], axis=1)
    right = np.median(rgb[:, -edge:], axis=1)
    bg = (left + right) / 2.0
    diff = np.sqrt(((rgb - bg[:, None, :]) ** 2).sum(axis=2))
    alpha = np.clip((diff - 10) / 22.0, 0, 1)
    alpha = gaussian_filter(alpha, 0.7)
    return rgb.astype(np.uint8), alpha


def centers(alpha, want):
    col = alpha.sum(axis=0).astype(np.float32)
    sm = gaussian_filter1d(col, 10)
    peaks, props = find_peaks(sm, distance=95, height=max(6.0, sm.max() * 0.12))
    if len(peaks) > want:
        idx = np.argsort(props['peak_heights'])[::-1][:want]
        peaks = np.sort(peaks[idx])
    if len(peaks) < want:
        w = alpha.shape[1]
        peaks = np.array([int((i + 0.5) * w / want) for i in range(want)])
    return list(map(int, peaks))


def load_frames(path, want):
    im = Image.open(path).convert('RGB')
    rgb, alpha = body_mask(im)
    cs = centers(alpha, want)
    src = Image.fromarray(np.dstack([rgb, (alpha * 255).astype(np.uint8)]), 'RGBA')
    frames = []
    boxes = []
    for cx in cs:
        half = 96
        x0, x1 = max(0, cx - half), min(im.width, cx + half)
        sub = alpha[:, x0:x1]
        rows = np.where((sub > 0.4).sum(axis=1) > 3)[0]
        if len(rows) == 0:
            continue
        y0, y1 = int(rows.min()), int(rows.max()) + 1
        crop = np.array(src.crop((x0, max(0, y0 - 3), x1, min(im.height, y1 + 3))))
        crop[:, :, 3] = np.where(crop[:, :, 3] > 40, crop[:, :, 3], 0)
        ew = max(6, int(crop.shape[1] * 0.09))
        crop[:, :ew, 3] = 0
        crop[:, -ew:, 3] = 0
        frames.append(Image.fromarray(crop, 'RGBA'))
        boxes.append(y1 - y0)
    if not frames:
        return []
    med = float(np.median(boxes))
    scale = CONTENT_H / max(1.0, med)
    out = []
    for fr in frames:
        out.append(fr.resize((max(1, round(fr.width * scale)), max(1, round(fr.height * scale))), Image.LANCZOS))
    return out


def idle_frame(path):
    im = Image.open(path).convert('RGBA')
    im = im.crop(im.getbbox())
    scale = CONTENT_H / im.height
    return im.resize((max(1, round(im.width * scale)), CONTENT_H), Image.LANCZOS)


def compose(cid):
    run_fr = load_frames(os.path.join(RAW, cid + '-run-sheet.png'), 6) if os.path.exists(os.path.join(RAW, cid + '-run-sheet.png')) else []
    cast_fr = load_frames(os.path.join(RAW, cid + '-cast-sheet.png'), 4) if os.path.exists(os.path.join(RAW, cid + '-cast-sheet.png')) else []
    print('   ', cid, 'run', len(run_fr), 'cast', len(cast_fr))
    if len(cast_fr) > 0:
        frames = [cast_fr[0]]
    else:
        frames = [idle_frame(os.path.join(IDLE, cid + '-idle.webp'))]
    if len(run_fr) >= 2:
        frames += run_fr
    if len(cast_fr) >= 2:
        frames += cast_fr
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
        fp, n = compose(cid)
        print(cid, 'frames', n, '->', fp, os.path.getsize(fp))
