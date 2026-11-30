"""扫描 web/assets/gen/ 自动生成 manifest.json（也可在 art-gen 交付后补全缺失项）"""
import json, os
from PIL import Image

ROOT = r"D:\creator\milkbubble-v2\web\assets\gen"
CHARS = ["doubao", "thanos", "raccoon"]
POSES = ["idle", "run", "attack"]

def dims(p):
    try:
        im = Image.open(p)
        return im.width, im.height
    except Exception:
        return 0, 0

manifest = {"chars": {}, "bosses": {}, "backgrounds": {}}

for cid in CHARS:
    spec = {}
    ok = False
    for pose in POSES:
        rel = f"chars/{cid}-{pose}.webp"
        p = os.path.join(ROOT, rel.replace("/", os.sep))
        if os.path.exists(p):
            spec[pose] = rel
            ok = True
    av = f"chars/{cid}-avatar.png"
    if os.path.exists(os.path.join(ROOT, av.replace("/", os.sep))):
        spec["avatar"] = av
    if ok:
        idle = spec.get("idle")
        w, h = dims(os.path.join(ROOT, idle.replace("/", os.sep))) if idle else (0, 0)
        spec["w"], spec["h"] = w, h
        manifest["chars"][cid] = spec

for bid in ["zaoba"]:
    spec = {}
    for key, name in (("normal", f"chars/{bid}.webp"), ("phase2", f"chars/{bid}-phase2.webp")):
        if os.path.exists(os.path.join(ROOT, name.replace("/", os.sep))):
            spec[key] = name
    if spec:
        manifest["bosses"][bid] = spec

for bg in ["yz-gate", "yz-square", "yz-lotus", "yz-canteen", "yz-dorm"]:
    rel = f"bg/{bg}.webp"
    if os.path.exists(os.path.join(ROOT, rel.replace("/", os.sep))):
        manifest["backgrounds"][bg] = rel

out = os.path.join(ROOT, "manifest.json")
json.dump(manifest, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(json.dumps(manifest, ensure_ascii=False, indent=1))
