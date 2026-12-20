"""Build every app icon, the splash screens and the favicon from src/logo-source.png.

The source is a full-bleed 1254x1254 square (gradient + white fridge + leaf, made with ChatGPT).
- Android adaptive icon: the whole source is the layer, so the launcher mask shows its middle
  two thirds and the fridge stays inside the safe circle on every phone shape.
- Store icon and legacy icons: a square cropped around the fridge so it fills the icon.
Run from apps/mobile:  python store-assets/src/from_logo.py
"""
import base64
import io
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
RES = ROOT / "android/app/src/main/res"
SRC = Image.open(Path(__file__).with_name("logo-source.png")).convert("RGB")
W = SRC.width

# Fridge + leaf sit around (632, 598) of 1254; a 940 square keeps an even margin.
CX, CY, SIDE = 632 * W // 1254, 598 * W // 1254, 940 * W // 1254
TIGHT = SRC.crop((CX - SIDE // 2, CY - SIDE // 2, CX + SIDE // 2, CY + SIDE // 2))
PAPER = (0xFF, 0xFC, 0xF6)


def sized(img: Image.Image, px: int) -> Image.Image:
    return img.resize((px, px), Image.LANCZOS)


def rounded(img: Image.Image, px: int, radius: float = 0.22, circle: bool = False) -> Image.Image:
    big = sized(img, px * 4).convert("RGBA")
    mask = Image.new("L", big.size, 0)
    draw = ImageDraw.Draw(mask)
    if circle:
        draw.ellipse((0, 0, big.width - 1, big.height - 1), fill=255)
    else:
        draw.rounded_rectangle((0, 0, big.width - 1, big.height - 1), radius=int(big.width * radius), fill=255)
    big.putalpha(mask)
    return big.resize((px, px), Image.LANCZOS)


for density, scale in {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}.items():
    folder = RES / f"mipmap-{density}"
    layer = round(108 * scale)
    legacy = round(48 * scale)
    sized(SRC, layer).save(folder / "ic_launcher_foreground.png")
    sized(SRC, layer).save(folder / "ic_launcher_background.png")
    rounded(TIGHT, legacy).save(folder / "ic_launcher.png")
    rounded(TIGHT, legacy, circle=True).save(folder / "ic_launcher_round.png")

for splash in RES.glob("drawable*/splash.png"):
    w, h = Image.open(splash).size
    canvas = Image.new("RGB", (w, h), PAPER)
    px = round(min(w, h) * 0.32)
    mark = rounded(TIGHT, px)
    canvas.paste(mark, ((w - px) // 2, (h - px) // 2), mark)
    canvas.save(splash)

sized(TIGHT, 512).save(ROOT / "store-assets/icon-512.png")
rounded(TIGHT, 512).save(ROOT / "store-assets/icon-512-rounded-preview.png")

buf = io.BytesIO()
rounded(TIGHT, 96).save(buf, "PNG", optimize=True)
data = base64.b64encode(buf.getvalue()).decode()
(ROOT / "public/favicon.svg").write_text(
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 96 96">'
    f'<image width="96" height="96" href="data:image/png;base64,{data}" xlink:href="data:image/png;base64,{data}"/></svg>\n',
    encoding="utf-8",
)
print("done")
