# The final letter of Bună

Use the exact Figtree Bold **ă** on the existing yellow square as the standalone browser and device icon. Keep the original **bună.** text in the app header.

The meaning comes from the name. The icon takes its last letter, including the breve that matters to its Romanian spelling. This also fits an app where the learner practices written words and their accents. The mark does not need an added illustration to explain that connection.

The icon uses the native U+0103 glyph from bundled Figtree Bold 700. It preserves the original a, breve, component placement, counters, and curves. One uniform scale and translation fit the complete outline into a 48-pixel-high area, centered within a 64-pixel tile. The yellow is #f1d044, the ink is #242b30, and the corner radius is 14 pixels, matching the previous standalone tile. The SVG contains paths and requires no font at display time.

I considered the breve by itself. It would be simpler at a glance, but without the letter it is easy to read as a smile or bowl, and its link to the name becomes weaker. I considered b because it is the initial. It identifies the name's beginning but drops its most useful spelling cue, and the prior b-and-smile direction was already rejected. A full bună wordmark belongs in the header; it is too dense for a small favicon. A book or speech bubble would describe many study apps while losing the direct connection to this name.

This is a name fragment, not an initial, so recognition depends on repeated use beside the product name in browser and device contexts. The letter ă is not exclusive to Romanian. The breve is a spelling mark here, not an invented symbol for a smile, progress, or teacher feedback. At 16 pixels, the original gap between the accent and letter becomes small. This proposal preserves the font geometry rather than promising pixel-perfect sharpness at every raster size; the shared size board should decide whether that is sufficient.

The source-outline.json file records the original glyph path, composite positions, bounds, and source-font SHA-256 hash. Run `python3 generate.py` from any directory to regenerate proposal.svg with no external dependencies. No application or repository files were changed.
