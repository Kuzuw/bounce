"""brand/ içindeki SVG'lerden uygulama ikonlarını üretir. rsvg-convert ve Pillow gerekir.

32 piksel ve altı için daha kalın çizilmiş ayrı SVG kullanılır.
"""
import io
import subprocess
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "src-tauri" / "icons"


def render(size: int) -> Image.Image:
    name = "icon-small.svg" if size <= 32 else "icon.svg"
    png = subprocess.run(
        ["rsvg-convert", "-w", str(size), "-h", str(size), str(ROOT / "brand" / name)],
        check=True,
        capture_output=True,
    ).stdout
    return Image.open(io.BytesIO(png)).convert("RGBA")


OUT.mkdir(parents=True, exist_ok=True)
for name, size in {"32x32": 32, "128x128": 128, "128x128@2x": 256}.items():
    render(size).save(OUT / f"{name}.png")

frames = [render(n) for n in (256, 64, 48, 32, 24, 20, 16)]
frames[0].save(
    OUT / "icon.ico",
    sizes=[frame.size for frame in frames],
    append_images=frames[1:],
)
