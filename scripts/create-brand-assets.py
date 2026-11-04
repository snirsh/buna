from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from pathlib import Path
root=Path(__file__).resolve().parent.parent
fonts=[TTFont(root/'node_modules/@fontsource/figtree/files'/f'figtree-{subset}-700-normal.woff2') for subset in ['latin','latin-ext']]
mark='<path fill-rule="evenodd" d="M5 6h8v17c3-4 7-6 12-6 11 0 18 8 18 18S36 53 25 53c-5 0-9-2-12-6l-8 6V6Zm9 29v9l5-4c2 3 4 5 7 5 6 0 10-4 10-10s-4-10-10-10c-7 0-12 4-12 10Z"/><path d="M23 6q7 9 14 0" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round"/>'
# Outline the bundled Figtree face. No runtime fonts or text rendering dependencies.
x=58;paths=[]
for letter in 'bună':
 for font in fonts:
  glyph=font.getBestCmap().get(ord(letter))
  if glyph:break
 assert glyph,letter
 glyphset=font.getGlyphSet();pen=SVGPathPen(glyphset)
 glyphset[glyph].draw(TransformPen(pen,(.052,0,0,-.052,x,49)))
 paths.append('<path d="'+pen.getCommands()+'"/>')
 x+=font['hmtx'][glyph][0]*.052-1.3
width=round(x+2,2)
logo=f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} 58" role="img" aria-label="Bună"><title>Bună</title><g fill="#242b30" color="#242b30">{mark}{"".join(paths)}</g></svg>'
(root/'public/brand/buna-logo.svg').write_text(logo)
icon=f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><title>Bună</title><rect width="64" height="64" rx="14" fill="#f1d044"/><g transform="translate(8 3) scale(.94)" fill="#242b30" color="#242b30">{mark}</g></svg>'
(root/'public/brand/buna-icon.svg').write_text(icon)
print({'logoViewBox':f'0 0 {width} 58','svgBytes':len(logo)})
