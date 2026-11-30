#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""奶泡大冒险 v2 — 美术后期处理脚本 (Pillow + numpy)

子命令:
  char     角色图去背 / 去阴影 / 裁边 / 缩放到统一高度 / 输出透明 webp
  avatar   从已去背角色图裁头部 → 256x256 png
  bg       背景图裁切/缩放/补边到 1376x768 并输出 webp
  check    检查透明底图是否干净（背景残留 / 裁切 / 脚踩底边）
  preview  把透明图合成到棋盘格上，方便肉眼验收

用法示例:
  python cutout.py char --in raw/doubao-idle.png --out out/doubao-idle.webp --height 800
  python cutout.py avatar --in out/doubao-idle.webp --out out/doubao-avatar.png
  python cutout.py bg --in raw/yz-gate.png --out out/yz-gate.webp
  python cutout.py check --in out/doubao-idle.webp
  python cutout.py preview --in out/doubao-idle.webp --out raw/preview-doubao.png

去背原理（针对摄影棚式浅灰无缝背景 + 柔和接地阴影）:
1. 只用画面顶部 72% 的左右边缘条带估计背景亮度，按行拟合二次曲线 → 每行背景色 B(y)。
   接地阴影通常压在画面底部，不会污染拟合。
2. 逐像素色差 d = ||I - B(y)||。
3. 强前景 = d > Tstrong（角色主体/五官/暗部），做形态学闭运算封住"角色明暗过渡带恰好等于背景色"的通道，
   只保留足够大的连通域（丢掉噪点）。
4. 弱前景 = d > Tweak，只取强前景外扩 R 像素内的弱前景 → 柔和边缘，且**不会把大片接地阴影带进来**
   （阴影离主体轮廓远，落在 R 之外）。
5. 填洞：不与画布边缘连通的非前景区域 → 前景（修复角色身上与背景色相同的高光空洞）。
6. alpha 羽化 + 用 B(y) 反预乘去白边；裁到内容框、等比缩放到目标高度、底部对齐。
"""
import argparse
import json
import os

import numpy as np
from PIL import Image, ImageFilter


# ---------------------------------------------------------------- basic
def _load_rgb(path):
    im = Image.open(path)
    if im.mode == "RGBA":
        bg = Image.new("RGB", im.size, (255, 255, 255))
        bg.paste(im, mask=im.split()[-1])
        im = bg
    return im.convert("RGB")


def estimate_bg(a, deg=3, iters=6, subsample=2, border=6):
    """用稳健迭代最小二乘拟合二维背景曲面（多项式 deg 阶），返回同形状 B(x,y)。
    初始只信画布边框，之后按残差给权重（Cauchy），角色/阴影这类“离群点”权重被压掉，
    因此能准确还原带渐变的摄影棚背景。"""
    h, w, _ = a.shape
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    X, Y = xx / float(w), yy / float(h)
    terms = []
    for i in range(deg + 1):
        for j in range(deg + 1 - i):
            terms.append((X ** i) * (Y ** j))
    T = np.stack([t.ravel() for t in terms], axis=1).astype(np.float64)   # [N,k]
    Af = a.reshape(-1, 3).astype(np.float64)
    bmask = np.zeros((h, w), bool)
    bmask[:border, :] = bmask[-border:, :] = True
    bmask[:, :border] = bmask[:, -border:] = True
    wgt = bmask.ravel().astype(np.float64) + 1e-3
    sub = np.zeros(h * w, bool)
    sub[::subsample] = True
    coef = None
    for _ in range(max(1, iters)):
        Tw = T * wgt[:, None]
        coef, *_ = np.linalg.lstsq(Tw, Af * wgt[:, None], rcond=None)
        pred = T @ coef
        r = np.sqrt(((Af - pred) ** 2).sum(axis=1))
        sigma = max(3.0, float(np.percentile(r[bmask.ravel()], 90)) * 1.5)
        wgt = 1.0 / (1.0 + (r / sigma) ** 2)
        wgt = np.where(sub, wgt, 0.0) + 1e-3
    pred = (T @ coef).reshape(h, w, 3)
    return pred.astype(np.float32)


def dilate(mask, r):
    m = mask.copy()
    for _ in range(int(r)):
        d = m.copy()
        d[1:, :] |= m[:-1, :]
        d[:-1, :] |= m[1:, :]
        d[:, 1:] |= m[:, :-1]
        d[:, :-1] |= m[:, 1:]
        m = d
    return m


def erode(mask, r):
    return ~dilate(~mask, r)


def close_mask(mask, r):
    return erode(dilate(mask, r), r)


def label_keep(mask, min_area):
    """保留面积 >= min_area 的连通域（4 邻域 BFS）。"""
    h, w = mask.shape
    seen = np.zeros((h, w), bool)
    keep = np.zeros((h, w), bool)
    ys, xs = np.nonzero(mask)
    from collections import deque
    for sy, sx in zip(ys.tolist(), xs.tolist()):
        if seen[sy, sx]:
            continue
        q = deque([(sy, sx)])
        seen[sy, sx] = True
        comp = []
        while q:
            y, x = q.popleft()
            comp.append((y, x))
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                ny, nx = y + dy, x + dx
                if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not seen[ny, nx]:
                    seen[ny, nx] = True
                    q.append((ny, nx))
        if len(comp) >= min_area:
            cy = np.fromiter((p[0] for p in comp), int, len(comp))
            cx = np.fromiter((p[1] for p in comp), int, len(comp))
            keep[cy, cx] = True
    return keep


def fill_holes(fg):
    """把不与画布边缘连通的非前景区域填成前景。"""
    h, w = fg.shape
    free = ~fg
    from collections import deque
    q = deque()
    seen = np.zeros((h, w), bool)
    for x in range(w):
        for y in (0, h - 1):
            if free[y, x] and not seen[y, x]:
                seen[y, x] = True
                q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if free[y, x] and not seen[y, x]:
                seen[y, x] = True
                q.append((y, x))
    while q:
        y, x = q.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < h and 0 <= nx < w and free[ny, nx] and not seen[ny, nx]:
                seen[ny, nx] = True
                q.append((ny, nx))
    holes = free & ~seen
    return fg | holes


def shadow_mask(a, B, y_from=0.55, max_dark=52.0, spread_max=15.0):
    """接地影子 = 背景的“中性乘性变暗”：三个通道同时变暗、变暗幅度接近、且幅度不大。
    角色的暗部通常带色（暖白/紫/金），不会三通道等幅变暗，因此能被区分开。
    只在地面附近（画面下部）起作用，避免误伤角色身上的黑色部件。"""
    h, w, _ = a.shape
    D = a - B
    mag = -D.min(axis=2)                       # 变暗幅度
    spread = D.max(axis=2) - D.min(axis=2)
    dark_all = (D[:, :, 0] < 0) & (D[:, :, 1] < 0) & (D[:, :, 2] < 0)
    m = dark_all & (mag < max_dark) & (spread < spread_max)
    m[:int(h * y_from), :] = False
    return m


def despeckle_alpha(alpha, min_frac=0.004):
    """去掉与主体不相连的小碎块（阴影残留、噪点）。"""
    mask = alpha > 10
    h, w = mask.shape
    seen = np.zeros((h, w), bool)
    comps = []
    from collections import deque
    ys, xs = np.nonzero(mask)
    for sy, sx in zip(ys.tolist(), xs.tolist()):
        if seen[sy, sx]:
            continue
        q = deque([(sy, sx)])
        seen[sy, sx] = True
        comp = []
        while q:
            y, x = q.popleft()
            comp.append((y, x))
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                ny, nx = y + dy, x + dx
                if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not seen[ny, nx]:
                    seen[ny, nx] = True
                    q.append((ny, nx))
        comps.append(comp)
    if not comps:
        return alpha
    biggest = max(len(c_) for c_ in comps)
    out = alpha.copy()
    dropped = 0
    for comp in comps:
        if len(comp) < biggest * min_frac:
            cy = np.fromiter((q[0] for q in comp), int, len(comp))
            cx = np.fromiter((q[1] for q in comp), int, len(comp))
            out[cy, cx] = 0
            dropped += 1
    return out


def bg_like_mask(a, B, m_lo=0.40, m_hi=1.06, spread_max=0.05):
    """“背景的乘性变暗”判定：I ≈ k*B（三通道按同一比例变暗）。
    影子、阴影、反光都满足；角色的彩色/亮部不满足。与亮度无关，比绝对色差更稳。"""
    denom = np.maximum(B, 1.0)
    r = a / denom
    m = r.mean(axis=2)
    spread = r.max(axis=2) - r.min(axis=2)
    return (spread < spread_max) & (m < m_hi) & (m > m_lo)


def trim_shadow_by_rows(fg, sure, bg_like, bottom_from=0.55, pad=5, shine=None):
    """用“高置信角色像素”的逐行水平跨度裁剪前景，并删除跨度以外/脚下方的背景乘性变暗区域。
    接地影子总在角色轮廓外侧或脚下，而角色自阴影在轮廓内部，不会被误删。
    shine 传入时，只删除跨度以外的“地面高光”（保护白色角色自身的白色毛发/高光）。"""
    h, w = fg.shape
    s = dilate(sure, 2)
    allowed = np.zeros((h, w), bool)
    ys = np.nonzero(s.any(axis=1))[0]
    if len(ys) == 0:
        return fg
    sure_bottom = int(ys.max())
    for y in range(h):
        xs = np.nonzero(s[y])[0]
        if len(xs):
            x0, x1 = int(xs.min()), int(xs.max())
            allowed[y, max(0, x0 - pad): min(w, x1 + pad + 1)] = True
        elif y <= sure_bottom:
            allowed[y, :] = True
    y0 = int(h * bottom_from)
    kill = fg & bg_like
    kill[:y0, :] = False
    kill &= ~allowed
    if shine is not None:
        kill |= fg & shine & ~allowed
    return fg & ~kill


def keep_main(fg, sure, min_frac=0.02):
    """只保留与主体（最大 sure 连通域）相连的前景，丢掉游离的阴影/噪点块。"""
    from collections import deque
    h, w = fg.shape
    seed = sure.copy()
    seen = np.zeros((h, w), bool)
    q = deque()
    ys, xs = np.nonzero(seed)
    for y, x in zip(ys.tolist(), xs.tolist()):
        if not seen[y, x]:
            seen[y, x] = True
            q.append((y, x))
    out = np.zeros((h, w), bool)
    while q:
        y, x = q.popleft()
        out[y, x] = True
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < h and 0 <= nx < w and fg[ny, nx] and not seen[ny, nx]:
                seen[ny, nx] = True
                q.append((ny, nx))
    return out


def remove_bg(im, tweak=8.0, tstrong=16.0, cweak=6.0, cstrong=10.0,
              grow=3, close_r=4, feather=0.7, sure_d=120.0, kill_shine=True, bottom_clean=False,
              shine_scope="global", log=None):
    """去背。用“亮度色差 d + 色度差 chroma”找前景，再按逐行跨度裁掉接地影子。"""
    a = np.asarray(im).astype(np.float32)
    h, w, _ = a.shape
    B = estimate_bg(a)
    D = a - B
    d = np.sqrt((D ** 2).sum(axis=2))
    chroma = (a[:, :, 0] - a[:, :, 2]) - (B[:, :, 0] - B[:, :, 2])
    chroma = np.abs(chroma)

    strong = (d > tstrong) | (chroma > cstrong)
    strong = close_mask(strong, close_r)
    strong = label_keep(strong, max(300, int(0.0015 * h * w)))
    weak = (d > tweak) | (chroma > cweak)
    fg = strong | (weak & dilate(strong, grow))
    fg = fill_holes(fg)
    fg = close_mask(fg, 2)

    # 高置信“角色”像素：带色/很亮/极暗（眼睛）
    bright = (a.mean(axis=2) - B.mean(axis=2)) > 18
    sure = (chroma > 12) | (d > sure_d) | bright
    sure = sure & fg
    sure = close_mask(sure, 3)
    sure = label_keep(sure, max(400, int(0.004 * h * w)))

    bgl = bg_like_mask(a, B)
    # 底部“地面高光/反光”：比背景略亮、中性无色 —— 只在画面下部当作背景丢掉（角色内部的
    # 高光点会在后面的填洞步骤被补回来）
    denom = np.maximum(B, 1.0)
    rr = a / denom
    mm = rr.mean(axis=2)
    ss = rr.max(axis=2) - rr.min(axis=2)
    shine = (ss < 0.055) & (mm > 1.004) & (mm < 1.20)
    shine[:int(h * 0.65), :] = False
    if kill_shine and shine_scope == "global":
        fg = fg & ~shine
    inner_shine = (kill_shine and shine_scope == "outside")
    fg = trim_shadow_by_rows(fg, sure, bgl, shine=shine if inner_shine else None)
    if bottom_clean:
        # 脚下最后一层极淡的接地阴影：只清“比背景略暗的中性灰”（0.80~1.10 倍背景亮度），
        # 深色鞋/脚（<0.8 倍）不会被误删。
        bc = (ss < 0.07) & (mm > 0.80) & (mm < 1.10)
        bc[:int(h * 0.80), :] = False
        fg = fg & ~bc
    fg = keep_main(fg, sure)
    fg = fill_holes(fg)
    fg = close_mask(fg, 2)

    alpha = np.where(fg, 255.0, 0.0)
    alpha = despeckle_alpha(alpha)

    A = Image.fromarray(np.clip(alpha, 0, 255).astype(np.uint8))
    if feather > 0:
        A = A.filter(ImageFilter.GaussianBlur(feather))
    alpha = np.asarray(A).astype(np.float32)

    # 反预乘去白边
    af = np.clip(alpha / 255.0, 0, 1)[:, :, None]
    out = np.where(af > 0.01, B + D / np.maximum(af, 0.01), 0.0)
    out = np.clip(out, 0, 255)
    rgba = np.dstack([out, alpha]).astype(np.uint8)
    if log is not None:
        log["bg_d_p99"] = round(float(np.percentile(d, 99)), 1)
        log["fg_pct"] = round(float(100.0 * fg.mean()), 2)
        log["d_pct"] = [round(float(np.percentile(d, q)), 1) for q in (50, 90, 95, 99)]
    return Image.fromarray(rgba, "RGBA")


def content_bbox(img, thr=8):
    a = np.asarray(img.split()[-1])
    ys, xs = np.nonzero(a > thr)
    if len(xs) == 0:
        return None
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


def check_char(img):
    """检查裁好的透明 sprite：不应有内部空洞（背景残留）、应脚踩底边、不应有大片半透明。"""
    a = np.asarray(img.split()[-1])
    h, w = a.shape
    rep = {"size": [w, h], "issues": []}
    bbox = content_bbox(img)
    rep["bbox"] = list(bbox) if bbox else None
    if not bbox:
        rep["issues"].append("空白图，没有内容")
        return rep
    opaque = int((a > 240).sum())
    rep["opaque_px"] = opaque
    if opaque < 5000:
        rep["issues"].append("不透明像素太少(去背失败?)")

    # 内部空洞：透明区域中与画布边缘不连通的块（= 背景残留）
    free = a <= 10
    from collections import deque
    hh, ww = free.shape
    seen = np.zeros((hh, ww), bool)
    q = deque()
    for x in range(ww):
        for y in (0, hh - 1):
            if free[y, x] and not seen[y, x]:
                seen[y, x] = True
                q.append((y, x))
    for y in range(hh):
        for x in (0, ww - 1):
            if free[y, x] and not seen[y, x]:
                seen[y, x] = True
                q.append((y, x))
    while q:
        y, x = q.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < hh and 0 <= nx < ww and free[ny, nx] and not seen[ny, nx]:
                seen[ny, nx] = True
                q.append((ny, nx))
    holes = free & ~seen
    rep["hole_pct"] = round(float(holes.mean() * 100), 2)
    if rep["hole_pct"] > 0.02:
        rep["issues"].append("有内部空洞(背景残留) %.2f%%" % rep["hole_pct"])

    # 脚踩底边
    cover = int((a[-1, :] > 16).sum())
    rep["bottom_cover_pct"] = round(100.0 * cover / w, 1)
    if cover == 0:
        rep["issues"].append("底部为空(脚没踩底边)")
    rep["top_cover_pct"] = round(100.0 * int((a[0, :] > 16).sum()) / w, 1)
    rep["left_cover_pct"] = round(100.0 * int((a[:, 0] > 16).sum()) / h, 1)
    rep["right_cover_pct"] = round(100.0 * int((a[:, -1] > 16).sum()) / h, 1)
    semi = float(((a > 8) & (a < 240)).mean() * 100.0)
    rep["semi_alpha_pct"] = round(semi, 2)
    if semi > 12:
        rep["issues"].append("半透明像素过多 %.2f%%" % semi)
    if not rep["issues"]:
        rep["issues"].append("OK")
    return rep


# ---------------------------------------------------------------- commands
def cmd_char(a_):
    im = _load_rgb(a_.inp)
    log = {}
    rgba = remove_bg(im, a_.tweak, a_.tstrong, a_.cweak, a_.cstrong, a_.grow, a_.close_r,
                     a_.feather, a_.sure_d, kill_shine=not a_.no_shine,
                     bottom_clean=a_.bottom_clean,
                     shine_scope=("outside" if a_.shine_outside else "global"), log=log)
    bbox = content_bbox(rgba, a_.alpha_cut)
    if not bbox:
        raise SystemExit("去背后没有内容，检查阈值")
    content = rgba.crop(bbox)
    cw, ch = content.size
    nw = max(1, int(round(cw * a_.height / ch)))
    content = content.resize((nw, a_.height), Image.LANCZOS)
    os.makedirs(os.path.dirname(a_.out) or ".", exist_ok=True)
    content.save(a_.out, "WEBP", quality=a_.quality, method=6)
    rep = check_char(content)
    rep.update(log)
    rep["out"] = a_.out
    rep["raw_bbox"] = list(bbox)
    print(json.dumps(rep, ensure_ascii=False))


def cmd_avatar(a_):
    im = Image.open(a_.inp).convert("RGBA")
    w, h = im.size
    bbox = content_bbox(im)
    x0, y0, x1, y1 = bbox
    ch = y1 - y0
    head_h = int(ch * 0.46)
    band = np.asarray(im.crop((x0, y0, x1, y0 + head_h)).split()[-1])
    xs = np.nonzero((band > 16).any(axis=0))[0]
    cx = x0 + int(xs.min() + xs.max()) // 2
    side = max(24, int(head_h * 1.18))
    left = max(0, min(w - side, cx - side // 2))
    top = max(0, y0 - int(ch * 0.02))
    side = min(side, h - top, w - left)
    crop = im.crop((left, top, left + side, top + side)).resize((a_.size, a_.size), Image.LANCZOS)
    canvas = Image.new("RGBA", (a_.size, a_.size), (0, 0, 0, 0))
    canvas.alpha_composite(crop)
    os.makedirs(os.path.dirname(a_.out) or ".", exist_ok=True)
    canvas.save(a_.out, "PNG", optimize=True)
    print(json.dumps({"out": a_.out, "size": [a_.size, a_.size],
                      "src_crop": [left, top, side]}, ensure_ascii=False))


def cmd_bg(a_):
    im = _load_rgb(a_.inp)
    tw, th = a_.size
    sw, sh = im.size
    # 先按目标宽度等比缩放，再裁/补高度
    scale = tw / float(sw)
    nh = int(round(sh * scale))
    im = im.resize((tw, nh), Image.LANCZOS)
    crop_top = 0
    if nh > th:
        extra = nh - th
        crop_top = int(round(extra * a_.top_bias))
        im = im.crop((0, crop_top, tw, crop_top + th))
    elif nh < th:
        canvas = Image.new("RGB", (tw, th))
        canvas.paste(im, (0, 0))
        canvas.paste(im.crop((0, nh - 1, tw, nh)).resize((tw, th - nh)), (0, nh))
        im = canvas
    os.makedirs(os.path.dirname(a_.out) or ".", exist_ok=True)
    im.save(a_.out, "WEBP", quality=a_.quality, method=6)
    print(json.dumps({"out": a_.out, "size": list(im.size), "crop_top": crop_top,
                      "src": [sw, sh]}, ensure_ascii=False))


def cmd_check(a_):
    im = Image.open(a_.inp).convert("RGBA")
    print(json.dumps(check_char(im), ensure_ascii=False))


def cmd_preview(a_):
    im = Image.open(a_.inp).convert("RGBA")
    w, h = im.size
    cell = a_.cell
    cb = np.zeros((h, w, 3), np.uint8)
    yy, xx = np.mgrid[0:h, 0:w]
    pat = ((yy // cell) + (xx // cell)) % 2
    cb[pat == 0] = 200
    cb[pat == 1] = 245
    arr = np.asarray(im).astype(np.float32)
    al = arr[:, :, 3:4] / 255.0
    comp = arr[:, :, :3] * al + cb * (1 - al)
    Image.fromarray(np.clip(comp, 0, 255).astype(np.uint8)).save(a_.out)
    print(json.dumps({"out": a_.out, "size": [w, h]}, ensure_ascii=False))


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)

    c = sub.add_parser("char")
    c.add_argument("--in", dest="inp", required=True)
    c.add_argument("--out", required=True)
    c.add_argument("--height", type=int, default=800)
    c.add_argument("--tweak", type=float, default=7.0)
    c.add_argument("--tstrong", type=float, default=13.0)
    c.add_argument("--cweak", type=float, default=6.0)
    c.add_argument("--cstrong", type=float, default=10.0)
    c.add_argument("--grow", type=int, default=3)
    c.add_argument("--close-r", type=int, default=4)
    c.add_argument("--feather", type=float, default=0.7)
    c.add_argument("--sure-d", type=float, default=120.0)
    c.add_argument("--no-shine", action="store_true")
    c.add_argument("--shine-outside", action="store_true")
    c.add_argument("--bottom-clean", action="store_true")
    c.add_argument("--alpha-cut", type=int, default=24)
    c.add_argument("--quality", type=int, default=92)
    c.set_defaults(func=cmd_char)

    v = sub.add_parser("avatar")
    v.add_argument("--in", dest="inp", required=True)
    v.add_argument("--out", required=True)
    v.add_argument("--size", type=int, default=256)
    v.set_defaults(func=cmd_avatar)

    b = sub.add_parser("bg")
    b.add_argument("--in", dest="inp", required=True)
    b.add_argument("--out", required=True)
    b.add_argument("--size", default="1376x768")
    b.add_argument("--top-bias", type=float, default=0.35)
    b.add_argument("--quality", type=int, default=92)
    b.set_defaults(func=cmd_bg)

    k = sub.add_parser("check")
    k.add_argument("--in", dest="inp", required=True)
    k.set_defaults(func=cmd_check)

    p = sub.add_parser("preview")
    p.add_argument("--in", dest="inp", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--cell", type=int, default=16)
    p.set_defaults(func=cmd_preview)

    a_ = ap.parse_args()
    if a_.cmd == "bg":
        a_.size = tuple(int(t) for t in a_.size.lower().split("x"))
    a_.func(a_)


if __name__ == "__main__":
    main()



