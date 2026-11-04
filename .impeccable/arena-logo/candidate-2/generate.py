"""Extract the complete Figtree Bold ă outline. Requires fonttools and brotli."""
from argparse import ArgumentParser
from hashlib import sha256
from pathlib import Path
from xml.etree import ElementTree

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.ttLib import TTFont

parser = ArgumentParser(description=__doc__)
parser.add_argument('font', type=Path, help='Figtree Latin Extended Bold WOFF2')
args = parser.parse_args()
font = TTFont(args.font)
glyph_name = font.getBestCmap()[ord('ă')]
glyphs = font.getGlyphSet()
bounds_pen = BoundsPen(glyphs)
glyphs[glyph_name].draw(bounds_pen)
x0, y0, x1, y1 = bounds_pen.bounds
path_pen = SVGPathPen(glyphs)
glyphs[glyph_name].draw(path_pen)

# Preserve the full glyph, including its native breve placement and proportions.
# The 50-unit height and 1.5-unit upward offset compensate for its heavier body.
scale = 50 / (y1 - y0)
tx = 32 - scale * (x0 + x1) / 2
ty = 30.5 + scale * (y0 + y1) / 2
svg = f'''<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64" role="img" aria-labelledby="title desc">
  <title id="title">Bună</title>
  <desc id="desc">The lowercase ă from Figtree Bold, in charcoal on yellow.</desc>
  <metadata>Source: Figtree Bold 700, glyph {glyph_name}, U+0103. Font SHA-256: {sha256(args.font.read_bytes()).hexdigest()}. Complete original outline. Only uniform scale and placement change.</metadata>
  <rect width="64" height="64" rx="14" fill="#f1d044"/>
  <path fill="#242b30" data-source-glyph="{glyph_name}" transform="matrix({scale:.12f} 0 0 {-scale:.12f} {tx:.12f} {ty:.12f})" d="{path_pen.getCommands()}"/>
</svg>
'''
output = Path(__file__).with_name('proposal.svg')
output.write_text(svg)
ElementTree.fromstring(svg)
assert 0 < tx + scale*x0 < tx + scale*x1 < 64
assert 0 < ty - scale*y1 < ty - scale*y0 < 64
print(f'{output}: glyph={glyph_name}; height=50; bounds=({tx+scale*x0:.3f}, {ty-scale*y1:.3f}, {tx+scale*x1:.3f}, {ty-scale*y0:.3f})')
