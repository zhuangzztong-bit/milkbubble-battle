from PIL import Image, ImageDraw
import os

src = r"D:\creator\milkbubble-v2\web\assets\orig\assets\characters\hero-poster.webp"
out = r"D:\creator\milkbubble-v2\web\assets\gen\chars\naowa-avatar.png"
im = Image.open(src).convert("RGBA")
w, h = im.size
print("src", w, h)
# 头部大致在画面上部中央，按比例裁一个正方形，再缩放到 256
side = int(min(w, h) * 0.62)
left = int(w * 0.20)
top = int(h * 0.02)
crop = im.crop((left, top, left + side, top + side))
crop = crop.resize((256, 256), Image.LANCZOS)
# 圆角方框背景（浅奶油色）+ 圆形底
bg = Image.new("RGBA", (256, 256), (0, 0, 0, 0))
d = ImageDraw.Draw(bg)
d.rounded_rectangle([4, 4, 251, 251], radius=54, fill=(255, 246, 225, 255))
d.ellipse([28, 28, 227, 227], fill=(255, 228, 150, 255))
bg.alpha_composite(crop, (0, 0))
bg.save(out)
print("saved", out)
