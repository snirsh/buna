"""Reproduce proposal.svg from the bundled, unmodified Figtree outline.

Run with Python 3. No packages or installed fonts are required.
source-outline.json records the exact source font hash and glyph components.
"""
from pathlib import Path
import json

HERE = Path(__file__).resolve().parent
source = json.loads((HERE / "source-outline.json").read_text())
x_min, y_min, x_max, y_max = source["bounds"]
scale = 56 / (y_max - y_min)
translate_x = 32 - scale * (x_min + x_max) / 2
translate_y = 32 + scale * (y_min + y_max) / 2
svg = f'''<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64" role="img" aria-labelledby="title desc">
  <title id="title">Bună</title>
  <desc id="desc">The final letter ă in Bună, in the original Figtree Regular outline, on the app's yellow tile.</desc>
  <rect width="64" height="64" rx="14" fill="#f1d044"/>
  <path fill="#242b30" data-source-glyph="abreve" data-source-weight="400" transform="matrix({scale} 0 0 {-scale} {translate_x} {translate_y})" d="{source['path']}"/>
</svg>
'''
(HERE / "proposal.svg").write_text(svg)
print(HERE / "proposal.svg")
