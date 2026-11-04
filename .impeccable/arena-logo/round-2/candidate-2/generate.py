"""Generate the standalone native Figtree Regular ă proposal."""
from argparse import ArgumentParser
from hashlib import sha256
from pathlib import Path
from xml.etree import ElementTree

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.ttLib import TTFont

parser = ArgumentParser(description=__doc__)
parser.add_argument('font', type=Path, help='Figtree Latin Extended Regular 400 WOFF2')
args = parser.parse_args()
font = TTFont(args.font)
assert font['OS/2'].usWeightClass == 400, 'This proposal uses native Regular 400'
glyph_name = font.getBestCmap()[ord('ă')]
glyphs = font.getGlyphSet()
bounds_pen = BoundsPen(glyphs)
glyphs[glyph_name].draw(bounds_pen)
x0, y0, x1, y1 = bounds_pen.bounds
path_pen = SVGPathPen(glyphs)
glyphs[glyph_name].draw(path_pen)

# Use a single complete native glyph at every size.
# A 0.08 scale gives 56.96 units of height and near-one-pixel margins at 16px.
scale = 0.08
tx = 32 - scale * (x0 + x1) / 2
ty = 59
svg = f'''<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64" role="img" aria-labelledby="title desc">
  <title id="title">Bună</title>
  <desc id="desc">The lowercase ă from Figtree Regular, in charcoal on yellow.</desc>
  <metadata>Source: Figtree Regular 400, glyph {glyph_name}, U+0103. Font SHA-256: {sha256(args.font.read_bytes()).hexdigest()}. Complete original outline and native accent placement. Only uniform scale and placement change.</metadata>
  <rect width="64" height="64" rx="14" fill="#f1d044"/>
  <path fill="#242b30" data-source-glyph="{glyph_name}" transform="matrix({scale} 0 0 {-scale} {tx:.12f} {ty})" d="{path_pen.getCommands()}"/>
</svg>
'''
output = Path(__file__).with_name('proposal.svg')
output.write_text(svg)
ElementTree.fromstring(svg)
assert 0 < tx + scale*x0 < tx + scale*x1 < 64
assert 0 < ty - scale*y1 < ty - scale*y0 < 64
print(f'{output}: glyph={glyph_name}; weight=400; bounds=({tx+scale*x0:.3f}, {ty-scale*y1:.3f}, {tx+scale*x1:.3f}, {ty-scale*y0:.3f})')
