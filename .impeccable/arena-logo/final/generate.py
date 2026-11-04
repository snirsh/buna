"""Reproduce the reviewed icon using the recorded native Figtree outline."""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
source = json.loads((HERE / 'source-outline.json').read_text())
x0, y0, x1, y1 = source['bounds']
scale = 0.08
tx = 32 - scale * (x0 + x1) / 2
ty = 59
svg = f'''<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64" role="img" aria-labelledby="title desc">
  <title id="title">Bună</title>
  <desc id="desc">The lowercase ă from Figtree Regular, in charcoal on yellow.</desc>
  <metadata>Source: {source['font']}, glyph {source['glyph']}, {source['unicode']}. Font SHA-256: {source['font_sha256']}. Complete original outline and native accent placement. Only uniform scale and placement change.</metadata>
  <rect width="64" height="64" rx="14" fill="#f1d044"/>
  <path fill="#242b30" data-source-glyph="{source['glyph']}" transform="matrix({scale} 0 0 {-scale} {tx:.12f} {ty})" d="{source['path']}"/>
</svg>
'''
assert 0 < tx + scale*x0 < tx + scale*x1 < 64
assert 0 < ty - scale*y1 < ty - scale*y0 < 64
(HERE / 'icon.svg').write_text(svg)
print(HERE / 'icon.svg')
