"""Puts the raw window captures from screenshots.mjs on a soft background, with shadows. Needs Pillow."""
import glob, json, os, sys
from PIL import Image, ImageDraw, ImageFilter

raw, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)


def backdrop(size):
    w, h = size
    top, bottom = (36, 52, 64), (20, 26, 34)
    bg = Image.new("RGB", size)
    d = ImageDraw.Draw(bg)
    for y in range(h):
        t = y / max(1, h - 1)
        d.line([(0, y), (w, y)], fill=tuple(round(a + (b - a) * t) for a, b in zip(top, bottom)))
    return bg.convert("RGBA")


def shadow(layer, at, canvas, blur=40, drop=24, strength=150):
    alpha = layer.split()[-1].point(lambda a: strength if a > 0 else 0)
    shade = Image.new("RGBA", layer.size, (0, 0, 0, 0))
    shade.putalpha(alpha)
    pad = blur * 3
    big = Image.new("RGBA", (layer.width + pad * 2, layer.height + pad * 2), (0, 0, 0, 0))
    big.paste(shade, (pad, pad))
    canvas.alpha_composite(big.filter(ImageFilter.GaussianBlur(blur)), (at[0] - pad, at[1] - pad + drop))


def save(img, name, width):
    img = img.convert("RGB")
    if img.width > width:
        img = img.resize((width, round(img.height * width / img.width)), Image.LANCZOS)
    img.save(os.path.join(out, name), optimize=True)
    print(name, img.size)


# The floating helper over Chrome.
wins = json.load(open(os.path.join(raw, "floating.json")))
main = next(w for w in wins if w["layer"] == 0 and w["w"] > 600)
pip = next(w for w in wins if w["layer"] > 0)
load = lambda w: Image.open(glob.glob(os.path.join(raw, f"floating-{w['layer']}-{w['id']}.png"))[0]).convert("RGBA")
chrome, helper = load(main), load(pip)
scale = chrome.width / main["w"]
margin = round(70 * scale)
canvas = backdrop((chrome.width + margin * 2, chrome.height + margin * 2))
shadow(chrome, (margin, margin), canvas)
canvas.alpha_composite(chrome, (margin, margin))
at = (margin + round((pip["x"] - main["x"]) * scale), margin + round((pip["y"] - main["y"]) * scale))
shadow(helper, at, canvas, blur=24, drop=10, strength=170)
canvas.alpha_composite(helper, at)
save(canvas, "floating.png", 1800)

# Three panels side by side.
panels = [Image.open(os.path.join(raw, f"{n}.png")).convert("RGBA") for n in ("chosen", "import", "settings")]
gap = round(56 * scale)
h = max(p.height for p in panels)
canvas = backdrop((sum(p.width for p in panels) + gap * (len(panels) + 1), h + margin * 2))
x = gap
for p in panels:
    shadow(p, (x, margin), canvas, blur=24, drop=10, strength=170)
    canvas.alpha_composite(p, (x, margin))
    x += p.width + gap
save(canvas, "panels.png", 1500)
