"""Google Fonts deposundan (OFL) alınan yazı tiplerini Türkçe ve Batı dilleri için küçültür.
Kullanım: python make_fonts.py <google/fonts klasörü>/ofl ui/fonts"""
import sys
from pathlib import Path
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

FONTS = {
    'Anton': ('anton/Anton-Regular.ttf', None),
    'League Gothic': ('leaguegothic/LeagueGothic[wdth].ttf', {'wdth': 75}),
    'Six Caps': ('sixcaps/SixCaps.ttf', None),
    'Archivo Narrow': ('archivonarrow/ArchivoNarrow[wght].ttf', {'wght': 400}),
    'Inter': ('inter/Inter[opsz,wght].ttf', {'opsz': 28, 'wght': 560}),
    'Instrument Serif': ('instrumentserif/InstrumentSerif-Italic.ttf', None),
    'Pirata One': ('pirataone/PirataOne-Regular.ttf', None),
    'VT323': ('vt323/VT323-Regular.ttf', None),
    'Caveat': ('caveat/Caveat[wght].ttf', {'wght': 500}),
}
source, target = map(Path, sys.argv[1:])
target.mkdir(parents=True, exist_ok=True)
letters = set(range(0x20, 0x250)) | {0x1E9E} | set(range(0x2010, 0x2027)) | {0x20AC, 0x20BA}
for name, (file, axes) in FONTS.items():
    font = TTFont(source / file)
    if axes:
        font = instantiateVariableFont(font, axes)
    missing = [c for c in 'ğüşıöçĞÜŞİÖÇ’' if ord(c) not in font.getBestCmap()]
    options = subset.Options(layout_features=['kern', 'liga', 'mark', 'ccmp', 'locl'], notdef_outline=True)
    maker = subset.Subsetter(options)
    maker.populate(unicodes=letters)
    maker.subset(font)
    out = target / f"{name.replace(' ', '')}.ttf"
    font.save(out)
    print(f'{name:18} {out.stat().st_size // 1024:4} KB', 'eksik: ' + ''.join(missing) if missing else '')
    (target / f"{name.replace(' ', '')}-OFL.txt").write_bytes((source / file).with_name('OFL.txt').read_bytes())
