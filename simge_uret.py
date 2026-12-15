"""Masaüstü JARVIS simgesinden (jarvis.ico) Android uygulama simgelerini üretir.
Kullanım: ..\\JarvisAsistan\\.venv\\Scripts\\python.exe simge_uret.py"""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent
RES = ROOT / "android" / "app" / "src" / "main" / "res"
ICO = Path(r"C:\Users\Efe\JarvisAsistan\jarvis.ico")
BG = (3, 8, 15, 255)

src = Image.open(ICO)
src = max((src.copy() for _ in [0]), key=lambda im: im.size[0])
try:
    src.size = max(src.ico.sizes())  # en büyük katman
    src = src.convert("RGBA")
except Exception:
    src = src.convert("RGBA")

SIZES = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
for dens, s in SIZES.items():
    d = RES / f"mipmap-{dens}"
    # Kare simge: koyu zemin + logo
    sq = Image.new("RGBA", (s, s), BG)
    logo = src.resize((int(s * 0.86), int(s * 0.86)), Image.LANCZOS)
    sq.alpha_composite(logo, ((s - logo.width) // 2, (s - logo.height) // 2))
    sq.save(d / "ic_launcher.png")
    # Yuvarlak simge
    mask = Image.new("L", (s, s), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, s - 1, s - 1), fill=255)
    rd = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    rd.paste(sq, (0, 0), mask)
    rd.save(d / "ic_launcher_round.png")
    # Uyarlanabilir simge ön yüzü (108dp; logo ortadaki 66dp güvenli alanda)
    f = int(s * 108 / 48)
    fg = Image.new("RGBA", (f, f), (0, 0, 0, 0))
    lg = src.resize((int(f * 0.58), int(f * 0.58)), Image.LANCZOS)
    fg.alpha_composite(lg, ((f - lg.width) // 2, (f - lg.height) // 2))
    fg.save(d / "ic_launcher_foreground.png")

(RES / "values" / "ic_launcher_background.xml").write_text(
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#03080F</color>\n</resources>\n',
    encoding="utf-8")
print("simgeler üretildi:", src.size)
