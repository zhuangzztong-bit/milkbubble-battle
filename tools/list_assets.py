import os, json
from PIL import Image

root = r"D:\creator\milkbubble-v2\assets\orig\assets"
rows = []
for dirpath, _, files in os.walk(root):
    for f in sorted(files):
        if f.endswith((".webp", ".png", ".jpg", ".svg")):
            p = os.path.join(dirpath, f)
            rel = os.path.relpath(p, r"D:\creator\milkbubble-v2\assets\orig")
            size = os.path.getsize(p)
            try:
                im = Image.open(p)
                dim = f"{im.width}x{im.height}"
                mode = im.mode
            except Exception as e:
                dim = "?"
                mode = str(e)[:30]
            rows.append((rel, dim, mode, size))

print(len(rows), "images")
for r in rows:
    print(f"{r[0]:60s} {r[1]:>12s} {r[2]:>6s} {r[3]/1024:9.1f} KB")
json.dump([{"path": r[0], "dim": r[1], "mode": r[2], "size": r[3]} for r in rows],
          open(r"D:\creator\milkbubble-v2\assets\manifest-orig.json", "w", encoding="utf-8"),
          ensure_ascii=False, indent=1)
