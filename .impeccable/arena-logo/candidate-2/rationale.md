# The last letter

Use the complete lowercase **ă**, taken directly from the bundled Figtree Bold face, on the existing yellow square. This is a literal fragment of the name Bună. It also makes the letter's breve part of what the learner sees each time they open their Romanian study app.

The case for this mark is narrow and credible. It connects to a character in the product name and to the writing that happens inside the product. It does not depict lessons, friendship or conversation. Those meanings belong to the product and its name.

The complete letter earns the accent. A breve alone needs explanation and can look like a generic smile. Here the curve remains in its normal typographic relationship to the a. It is a curved breve, not the angular caron in ǎ.

The yellow #f1d044 and charcoal #242b30 retain the app's established identity. The rounded square keeps the incumbent icon's 14-unit radius. The outlined glyph is 50 units high and sits 1.5 units above geometric center because its body carries more weight than its accent. No contour, stroke, accent spacing or letter proportion has been altered. The SVG needs no installed font.

## Alternatives considered

- **b with a breve or smile.** The initial is easier to connect to the name, but a relocated accent suggests a constructed character and repeats the direction the user rejected.
- **A breve alone.** It is simple at small sizes, but its relation to Bună depends on an explanation. The curve is too generic to carry this private app's identity by itself.
- **The full bună wordmark.** It identifies the name best, but its four letters lose definition inside a 16-pixel favicon. Keep the original simple bună. in the header, as requested.
- **A Romanian flag or book.** Either would communicate a category more directly, but neither is specific to Bună. Both add a visual language the interface does not need.

## Limits

ă is not exclusive to Romanian. A standalone final letter is less immediate than an initial, and the mark will depend on the full Bună name during first use. At 16 pixels its breve and counter need inspection in the parent's shared comparison board. The accent's native spacing must stay intact even if a small raster export looks less distinct than the 64-pixel master. If that test fails, this proposal should be declined rather than redrawing the font to rescue it.

This is an icon proposal only. It does not authorize a symbol beside the header wordmark or any repository change.

## Reproduce

```sh
/tmp/buna-brand-tools/bin/python /tmp/arena-buna-logo/candidate-2/generate.py ~/PrivateProjects/buna/node_modules/@fontsource/figtree/files/figtree-latin-ext-700-normal.woff2
```

The generator extracts U+0103, glyph `abreve`, from Figtree Bold 700. Its existing components are `a` and `uni0306`. The SVG embeds its font checksum and records the source glyph. The generator checks XML validity and that the exact scaled glyph stays inside the 64 × 64 canvas. Small-size visual review belongs to the shared Arena board.
