"""Check the recorded font source and equality with the selected candidate.

Requires fonttools and brotli. The icon generator itself has no dependencies.
"""
from hashlib import sha256
import json
from pathlib import Path
from xml.etree import ElementTree
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.ttLib import TTFont

here = Path(__file__).resolve().parent
repo = here.parents[2]
source = json.loads((here / 'source-outline.json').read_text())
font_path = repo / 'node_modules/@fontsource/figtree/files' / source['font_file']
assert sha256(font_path.read_bytes()).hexdigest() == source['font_sha256']
font = TTFont(font_path)
assert font['OS/2'].usWeightClass == 400
glyphs = font.getGlyphSet()
glyph_name = font.getBestCmap()[ord('ă')]
pen = SVGPathPen(glyphs)
glyphs[glyph_name].draw(pen)
assert pen.getCommands() == source['path']
namespace = {'s': 'http://www.w3.org/2000/svg'}
base = ElementTree.parse(here.parent / 'round-2/candidate-2/proposal.svg').getroot()
final = ElementTree.parse(here / 'icon.svg').getroot()
for tag in ['path', 'rect']:
    assert base.find('s:' + tag, namespace).attrib == final.find('s:' + tag, namespace).attrib
print('Verified exact native Figtree400 outline, source checksum and selected-candidate geometry.')
