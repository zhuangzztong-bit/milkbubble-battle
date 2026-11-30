from PIL import Image, ImageDraw
src = r"D:\creator\milkbubble-v2\web\assets\orig\assets\characters\hero-poster.webp"
out = r"D:\creator\milkbubble-v2\web\assets\gen\chars\naowa-avatar.png"
im = Image.open(src).convert("RGBA")
box = (185, 25, 425, 265)
crop = im.crop(box).resize((256, 256), Image.LANCZOS)
bg = Image.new("RGBA", (256, 256), (0, 0, 0, 0))
d = ImageDraw.Draw(bg)
d.rounded_rectangle([4, 4, 251, 251], radius=54, fill=(255, 246, 225, 255))
d.ellipse([26, 26, 229, 229], fill=(255, 228, 150, 255))
bg.alpha_composite(crop, (0, 0))
bg.save(out)
print("ok")
