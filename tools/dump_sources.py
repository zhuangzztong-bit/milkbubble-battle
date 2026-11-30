import sys, os
sys.path.insert(0, r"D:\creator\milkbubble-v2\tools")
from fetch_refs import ITEMS, ROOT
lines = []
for char, items in ITEMS.items():
    lines.append(f"# {char}")
    for i, (url, title) in enumerate(items, 1):
        lines.append(f"{i:02d}\t{title}\t{url}")
    lines.append("")
open(os.path.join(ROOT, "sources.txt"), "w", encoding="utf-8").write("\n".join(lines))
print("ok", len(lines))
