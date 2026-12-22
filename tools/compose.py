"""Puts the raw window captures from screenshots.mjs on a soft background, with shadows. Needs Pillow."""
import glob, json, os, sys
from PIL import Image, ImageDraw, ImageFilter

raw, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)


def backdrop(size, hues=((70, 110, 210), (40, 170, 160), (140, 95, 230))):
    """A dark base with large, very soft patches of colour, like a desktop wallpaper."""
    w, h = size
    bg = Image.new("RGB", size, (22, 28, 38))
    glow = Image.new("RGB", size, (0, 0, 0))
    d = ImageDraw.Draw(glow)
    for (cx, cy, r), colour in zip(((0.15, 0.2, 0.55), (0.85, 0.3, 0.5), (0.55, 1.0, 0.6)), hues):
        d.ellipse([w * cx - w * r, h * cy - w * r * 0.7, w * cx + w * r, h * cy + w * r * 0.7], fill=colour)
    glow = glow.filter(ImageFilter.GaussianBlur(w * 0.12))
    return Image.blend(bg, glow, 0.45).convert("RGBA")


def shadow(layer, at, canvas, blur=40, drop=24, strength=150):
    alpha = layer.split()[-1].point(lambda a: strength if a > 0 else 0)
    pad = blur * 3
    big = Image.new("RGBA", (layer.width + pad * 2, layer.height + pad * 2), (0, 0, 0, 0))
    shade = Image.new("RGBA", layer.size, (0, 0, 0, 0))
    shade.putalpha(alpha)
    big.paste(shade, (pad, pad))
    canvas.alpha_composite(big.filter(ImageFilter.GaussianBlur(blur)), (at[0] - pad, at[1] - pad + drop))


def save(img, name, width):
    img = img.convert("RGB")
    if img.width > width:
        img = img.resize((width, round(img.height * width / img.width)), Image.LANCZOS)
    img.save(os.path.join(out, name), optimize=True)
    print(name, img.size)


def windows(name):
    wins = json.load(open(os.path.join(raw, f"{name}.json")))
    for w in wins:
        w["img"] = Image.open(os.path.join(raw, f"{name}-{w['id']}.png")).convert("RGBA")
    return wins


def scene(name, margin=80, floating=False):
    """Every window of one moment, where they were on screen, the biggest (Chrome) first.
    floating: just Chrome and the floating window, not the placeholder left where Spaces was docked."""
    wins = sorted(windows(name), key=lambda w: (w["layer"], -w["w"] * w["h"]))
    if floating:
        wins = [w for i, w in enumerate(wins) if i == 0 or w["layer"] > 0]
    scale = wins[0]["img"].width / wins[0]["w"]
    left, top = min(w["x"] for w in wins), min(w["y"] for w in wins)
    right, bottom = max(w["x"] + w["w"] for w in wins), max(w["y"] + w["h"] for w in wins)
    m = round(margin * scale)
    canvas = backdrop((round((right - left) * scale) + m * 2, round((bottom - top) * scale) + m * 2))
    for w in wins:
        at = (m + round((w["x"] - left) * scale), m + round((w["y"] - top) * scale))
        shadow(w["img"], at, canvas, *((24, 10, 170) if w["w"] < 400 else (40, 24, 150)))
        canvas.alpha_composite(w["img"], at)
    return canvas


def helper_only(name):
    return min(windows(name), key=lambda w: w["w"])["img"]


save(scene("docked"), "docked.png", 2000)
save(scene("floating", floating=True), "floating.png", 2000)

panels = [helper_only(n) for n in ("chosen", "import", "settings")]
scale = 2
gap, margin = 56 * scale, 70 * scale
canvas = backdrop((sum(p.width for p in panels) + gap * (len(panels) - 1) + margin * 2, max(p.height for p in panels) + margin * 2))
x = margin
for p in panels:
    shadow(p, (x, margin), canvas, blur=24, drop=10, strength=170)
    canvas.alpha_composite(p, (x, margin))
    x += p.width + gap
save(canvas, "panels.png", 1700)
