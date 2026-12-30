"""Uygulamayla gelen açık yazı tiplerini Google Fonts deposundan hazırlar.

Kullanım: git clone --depth 1 https://github.com/google/fonts; python scripts/yazi-tipleri.py fonts/ofl
Yalnızca Latin harfleri (Türkçe dahil) kalır, değişken kalınlık 400-700'e iner. Adı lisansla
korunan (Reserved Font Name) yazı tipleri değiştirilmeden kopyalanır.
"""

import shutil
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

OFL = Path(sys.argv[1])
OUT = Path(__file__).parent.parent / "ui" / "fonts"
NAMES = """Space Grotesk, Manrope, Outfit, Sora, DM Sans, Poppins, Syne, Bricolage Grotesque, Unbounded, Bebas Neue, Oswald,
Staatliches, Teko, Fraunces, Young Serif, Gloock, Cormorant Garamond, JetBrains Mono, Space Mono, Major Mono Display,
Shadows Into Light, Pacifico, Grenze Gotisch, Michroma, Chakra Petch, Tektur, Handjet, Rubik Glitch, Rubik Wet Paint, Bungee,
Righteous, Monoton, Press Start 2P, Audiowide, Nosifer"""
LETTERS = [*range(0x20, 0x17F), *range(0x1E00, 0x1F00), 0x218, 0x219, 0x21A, 0x21B, *range(0x2010, 0x2028), 0x2030, 0x2039, 0x203A, 0x20AC, 0x20BA, 0x2122, 0x2190, 0x2191, 0x2192, 0x2193, 0x2212, 0x2022]

for name in (one.strip() for one in NAMES.replace("\n", " ").split(",")):
    folder, plain = OFL / name.lower().replace(" ", ""), name.replace(" ", "")
    files = [path for path in folder.glob("*.ttf") if "Italic" not in path.name]
    source = next((p for p in files if "[" in p.name), None) or next((p for p in files if "Regular" in p.name), files[0])
    licence = folder / "OFL.txt"
    target = OUT / f"{plain}.ttf"
    if "Reserved Font Name" in licence.read_text("utf-8", "ignore").split("-----")[0]:
        shutil.copy(source, target)
    else:
        font = TTFont(source)
        options = subset.Options(layout_features=["kern", "liga", "ccmp", "locl", "mark", "mkmk", "calt"], hinting=False, name_IDs=["*"], notdef_outline=True)
        cutter = subset.Subsetter(options)
        cutter.populate(unicodes=LETTERS)
        cutter.subset(font)
        if "fvar" in font:
            pins = {axis.axisTag: axis.defaultValue for axis in font["fvar"].axes}
            low = min(axis.minValue for axis in font["fvar"].axes if axis.axisTag == "wght")
            pins["wght"] = (max(400, low), 700)
            if "opsz" in pins:
                pins["opsz"] = 24
            font = instancer.instantiateVariableFont(font, pins)
        font.save(target)
    shutil.copy(licence, OUT / f"{plain}-OFL.txt")
    print(f"{name}: {target.stat().st_size // 1024} KB")
