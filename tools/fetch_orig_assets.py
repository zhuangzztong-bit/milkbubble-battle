import os, re, json, urllib.request, io, sys

BASE = "https://h5.metaapp.cn/online/h5/BUsvkkbBiAq2pF2Ttx4j/1.0.2/6/"
SRC = r"D:\creator\naowa\h5src"
DST = r"D:\creator\milkbubble-v2\assets\orig"

paths = set()
for fn in ("main.js", "game.js"):
    t = open(os.path.join(SRC, fn), encoding="utf-8", errors="replace").read()
    for m in re.finditer(r'["\'](\./assets/[^"\']+)["\']', t):
        paths.add(m.group(1)[2:])
    for m in re.finditer(r'["\'](\./manifest\.json|\./favicon\.svg|\./index\.html)["\']', t):
        paths.add(m.group(1)[2:])

extra = [
    "assets/main-B4FeNT19.css",
    "assets/game-DhG0Y0Ys.css",
    "assets/main-BsKo9vWW.js",
    "assets/game-BDvRcsxG.js",
    "assets/phaser-0YPJO2g1.js",
]
paths.update(extra)
paths = sorted(paths)
print("paths found:", len(paths))

ok = 0
fail = []
total = 0
for p in paths:
    url = BASE + p
    out = os.path.join(DST, p.replace("/", os.sep))
    os.makedirs(os.path.dirname(out), exist_ok=True)
    if os.path.exists(out) and os.path.getsize(out) > 0:
        total += os.path.getsize(out); ok += 1; continue
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        data = urllib.request.urlopen(req, timeout=30).read()
        open(out, "wb").write(data)
        total += len(data); ok += 1
    except Exception as e:
        fail.append((p, str(e)))

print("downloaded ok:", ok, "fail:", len(fail), "total MB:", round(total/1048576, 1))
for f in fail:
    print("FAIL", f)
