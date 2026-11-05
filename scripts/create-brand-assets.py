from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

root = Path(__file__).resolve().parent.parent
fonts = [
    TTFont(root / 'node_modules/@fontsource/figtree/files' /
           f'figtree-{subset}-700-normal.woff2')
    for subset in ['latin', 'latin-ext']
]


def glyph_for(letter):
    for font in fonts:
        name = font.getBestCmap().get(ord(letter))
        if name:
            return font, name
    raise ValueError(f'Missing Figtree glyph: {letter}')


def outline(font, name, transform, source=None):
    glyphs = font.getGlyphSet()
    pen = SVGPathPen(glyphs)
    glyphs[name].draw(TransformPen(pen, transform))
    provenance = f' data-source-glyph="{source}"' if source else ''
    return f'<path{provenance} d="{pen.getCommands()}"/>'


# Both mark shapes are exact font outlines at one uniform scale.
# Take the smile from the accent component actually used by Figtree's ă.
b_font, b_name = glyph_for('b')
a_font, a_name = glyph_for('ă')
accents = [component.glyphName for component in a_font['glyf'][a_name].components
           if component.glyphName != 'a']
assert len(accents) == 1, 'Expected one breve component in Figtree ă'
mark = outline(b_font, b_name, (.066, 0, 0, -.066, 1, 53), 'b')
mark += outline(a_font, accents[0], (.066, 0, 0, -.066, 15.85, 53), accents[0])

x = 58
paths = []
for letter in 'bună':
    font, name = glyph_for(letter)
    paths.append(outline(font, name, (.052, 0, 0, -.052, x, 49)))
    x += font['hmtx'][name][0] * .052 - 1.3
width = round(x + 2, 2)
logo = (
    f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} 58" '
    'role="img" aria-label="Bună"><title>Bună</title>'
    f'<g fill="#242b30" color="#242b30">{mark}{"".join(paths)}</g></svg>'
)
(root / 'public/brand/buna-logo.svg').write_text(logo)
# The reviewed thumbnail is the complete native Figtree Regular ă.
# Keep the selected outline and geometry identical to the Arena artifact.
import runpy
import shutil

proposal = root / '.impeccable/arena-logo/final'
runpy.run_path(str(proposal / 'generate.py'), run_name='__main__')
shutil.copyfile(proposal / 'icon.svg', root / 'public/brand/buna-icon.svg')
print({'logoViewBox': f'0 0 {width} 58', 'markGlyphs': [b_name, accents[0]]})
