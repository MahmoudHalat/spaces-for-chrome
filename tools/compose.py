"""Sets the raw window captures from screenshots.mjs on plain colour, with soft shadows. Needs Pillow.
python3 tools/compose.py <folder printed by screenshots.mjs> docs/images"""
import json, os, sys
from PIL import Image, ImageDraw, ImageFilter

raw, out = sys.argv[1], sys.argv[2]
PAPER = "#e9e5dc"
# Each space stands on its own colour: the one Chrome gives its tab group.
BLOCKS = {"space": "#c9a4f4", "work": "#a8bdf9", "trip": "#f4b483", "home": "#9fdc97"}


def windows(name):
    """The sidebar and Chrome's window, as they were on screen at that moment."""
    wins = sorted(json.load(open(os.path.join(raw, f"{name}.json"))), key=lambda w: w["w"])
    return [Image.open(os.path.join(raw, f"{name}-{w['id']}.png")).convert("RGBA") for w in wins]


def put(canvas, layer, at):
    """Three warm shadows: one tight for the edge, two wide for the height."""
    alpha = layer.getchannel("A")
    for blur, drop, strength in ((6, 3, .22), (34, 26, .26), (90, 70, .24)):
        pad = blur * 3
        shape = Image.new("L", (layer.width + pad * 2, layer.height + pad * 2))
        shape.paste(alpha, (pad, pad))
        shape = shape.filter(ImageFilter.GaussianBlur(blur)).point(lambda v: round(v * strength))
        shade = Image.new("RGBA", shape.size, (38, 24, 16, 0))
        shade.putalpha(shape)
        x, y = at[0] - pad, at[1] - pad + drop
        canvas.alpha_composite(shade, (max(0, x), max(0, y)), (max(0, -x), max(0, -y)))
    canvas.alpha_composite(layer, at)


def save(canvas, name, width):
    img = canvas.convert("RGB")
    img = img.resize((width, round(img.height * width / img.width)), Image.LANCZOS)
    img.save(os.path.join(out, name), optimize=True)
    print(name, img.size, f"{os.path.getsize(os.path.join(out, name)) // 1024} KB")


def in_front(window):
    """The capture leaves your own windows in front, so Chrome's three buttons come out grey. Gives them their colours."""
    dots = Image.new("RGBA", (window.width * 4, 92 * 4))
    draw = ImageDraw.Draw(dots)
    for x, colour in ((40, "#ec6a5e"), (86, "#f4bf4f"), (132, "#61c554")):
        draw.ellipse([(x - 14) * 4, (46 - 14) * 4, (x + 14) * 4, (46 + 14) * 4], fill=colour)
    window.alpha_composite(dots.resize((window.width, 92), Image.LANCZOS))
    return window


# Spaces beside Chrome.
sidebar, chrome = windows("space")
chrome = in_front(chrome)
both = Image.new("RGBA", (sidebar.width + chrome.width, chrome.height))
both.paste(sidebar, (0, 0))
both.paste(chrome, (sidebar.width, 0))
margin = 150
canvas = Image.new("RGBA", (both.width + margin * 2, both.height + margin * 2), PAPER)
put(canvas, both, (margin, margin))
save(canvas, "docked.png", 2000)

# Four spaces, each on its own colour.
side, top = 92, 130
block = sidebar.width + side * 2
canvas = Image.new("RGBA", (block * len(BLOCKS), sidebar.height + top * 2))
for i, (name, colour) in enumerate(BLOCKS.items()):
    tile = Image.new("RGBA", (block, canvas.height), colour)
    put(tile, windows(name)[0], (side, top))
    canvas.paste(tile, (block * i, 0))
save(canvas, "spaces.png", 2000)
