"""Pravi ikonice aplikacije (T-16): sat na plavoj podlozi. Deterministički izlaz.

Pokretanje: python3 -I scripts/make-icons.py
apple-touch-icon nema providnost (iOS bi providne delove obojio crno);
maskable ima sat unutar sigurne zone (80 % prečnika) jer Android seče ivice.
"""
import math
import pathlib
from PIL import Image, ImageDraw

OUT = pathlib.Path(__file__).resolve().parent.parent / "src" / "icons"
BLUE = (10, 95, 216, 255)
WHITE = (255, 255, 255, 255)
SCALE = 4  # crta se 4× veće pa smanjuje, radi glatkih ivica


def icon(size, *, rounded, clock_ratio):
    s = size * SCALE
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0) if rounded else BLUE)
    d = ImageDraw.Draw(img)
    if rounded:
        d.rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * 0.22), fill=BLUE)
    c = s / 2
    r = s * clock_ratio / 2
    w = max(1, int(s * 0.055))
    d.ellipse([c - r, c - r, c + r, c + r], outline=WHITE, width=w)
    for i in range(12):  # podeoci
        a = math.radians(i * 30)
        r1, r2 = r * 0.78, r * 0.9
        d.line([c + r1 * math.sin(a), c - r1 * math.cos(a), c + r2 * math.sin(a), c - r2 * math.cos(a)], fill=WHITE, width=max(1, w // 2))
    # kazaljke: 8:00 (početak smene)
    for angle, length in ((240, 0.5), (0, 0.72)):
        a = math.radians(angle)
        d.line([c, c, c + r * length * math.sin(a), c - r * length * math.cos(a)], fill=WHITE, width=w)
    d.ellipse([c - w, c - w, c + w, c + w], fill=WHITE)
    return img.resize((size, size), Image.LANCZOS)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    specs = {
        "apple-touch-icon.png": icon(180, rounded=False, clock_ratio=0.66),
        "icon-192.png": icon(192, rounded=True, clock_ratio=0.66),
        "icon-512.png": icon(512, rounded=True, clock_ratio=0.66),
        "icon-maskable-512.png": icon(512, rounded=False, clock_ratio=0.56),
    }
    for name, img in specs.items():
        if name in ("apple-touch-icon.png", "icon-maskable-512.png"):
            img = img.convert("RGB")
        img.save(OUT / name, optimize=True)
        print(name, img.size)


if __name__ == "__main__":
    main()
