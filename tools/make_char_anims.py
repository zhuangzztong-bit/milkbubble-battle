# -*- coding: utf-8 -*-
"""把 AI 出的横排跑步/施法精灵表切成等尺寸透明帧，生成 Phaser spritesheet 用的横条 webp。"""
import os, sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, gaussian_filter1d
from scipy.signal import find_peaks

RAW = r'D:\creator\milkbubble-v2\tools\art_raw\anim'
OUT = r'D:\creator\milkbubble-v2\web\assets\gen\anims'
os.makedirs(OUT, exist_ok=True)
FRAME_W, FRAME_H = 220, 420


def analyse(im):
    a = np.asarray(im.convert('RGB')).astype(np.int16)
    mx = a.max(axis=2); mn = a.min(axis=2); lum = a.mean(axis=2)
    mask = ((mx - mn) > 26) | (lum < 172)
    alpha = np.clip(gaussian_filter(mask.astype(np.float32), 1.1), 0, 1)
    return a.astype(np.uint8), alpha


def find_centers(alpha, frames):
    col = alpha.sum(axis=0).astype(np.float32)
    sm = gaussian_filter1d(col, 14)
    peaks, props = find_peaks(sm, distance=130, height=max(8.0, sm.max() * 0.1))
    if len(peaks) >= frames:
        order = np.argsort(props['peak_heights'])[::-1][:frames]
        peaks = np.sort(peaks[order])
    if len(peaks) != frames:
        w = alpha.shape[1]
        peaks = np.array([int((i + 0.5) * w / frames) for i in range(frames)])
    return peaks


def process(path, frames=6, name=None, fw=FRAME_W, fh=FRAME_H):
    im = Image.open(path).convert('RGB')
    rgb, alpha = analyse(im)
    centers = find_centers(alpha, frames)
    rows = np.where((alpha > 0.35).sum(axis=1) > 2)[0]
    top, bottom = int(rows.min()), int(rows.max()) + 1
    content_h = bottom - top
    scale = (fh - 16) / content_h
    src = Image.fromarray(np.dstack([rgb, (alpha * 255).astype(np.uint8)]), 'RGBA')
    sheet = Image.new('RGBA', (fw * frames, fh), (0, 0, 0, 0))
    for i, cx in enumerate(centers):
        half = int(fw / 2 / scale)
        x0 = max(0, int(cx) - half)
        x1 = min(im.width, int(cx) + half)
        crop = src.crop((x0, top, x1, bottom))
        nw, nh = max(1, round(crop.width * scale)), max(1, round(crop.height * scale))
        crop = crop.resize((nw, nh), Image.LANCZOS)
        px = i * fw + (fw - nw) // 2
        py = fh - 8 - nh
        sheet.alpha_composite(crop, (max(0, px), max(0, py)))
    name = name or os.path.splitext(os.path.basename(path))[0]
    fp = os.path.join(OUT, name + '.webp')
    sheet.save(fp, 'WEBP', quality=92, method=6)
    prev = Image.new('RGB', sheet.size, (245, 245, 245))
    prev.paste(sheet, (0, 0), sheet)
    prev.save(r'D:\creator\_tmp\anim_' + name + '.png')
    return fp, list(map(int, centers)), (fw * frames, fh)


if __name__ == '__main__':
    for f in sorted(os.listdir(RAW)):
        if not f.lower().endswith('.png'):
            continue
        nm = os.path.splitext(f)[0]
        fr = 6 if 'run' in nm else (4 if 'cast' in nm else None)
        if not fr:
            continue
        fp, centers, size = process(os.path.join(RAW, f), fr, nm)
        print(nm, 'centers=', centers, size, '->', fp, os.path.getsize(fp))
