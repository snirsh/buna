# Give the native ă enough room

This proposal keeps the full final letter of Bună and switches from Figtree Bold 700 to the bundled Figtree Regular 400. The complete glyph is 56 pixels high inside the 64-pixel yellow tile, with four pixels above and below. The native outline and the relative position of the a and breve remain exact. The change uses the app's existing body weight rather than inventing a modified symbol.

The name remains the reason for choosing ă. It is the final letter in bună, including the accent the learner must preserve in written Romanian. Its breve is a spelling mark. It is not a new smile or a claim that the character belongs exclusively to Romanian. The original bună. header remains unchanged.

## What changes at 16 pixels

The old 48-pixel Bold outline reduced to a 12-pixel-high glyph. The new outline reduces to 14 pixels. The lighter weight opens the a counter and the inside of the breve. Its native accent also ends slightly higher above the a.

These measurements describe vector geometry at a 16-pixel output size. They do not prove raster legibility.

| Measured space | Round 1, 700 at 48 | This proposal, 400 at 56 |
| --- | ---: | ---: |
| Gap between breve and a | 0.69 px | 1.02 px |
| Breve's central depth from its top edge to its inner curve | 0.91 px | 1.40 px |
| Maximum vertical extent of the enclosed a counter | 1.79 px | 3.40 px |

The top of the breve falls at exactly one output pixel. That leaves a whole pixel of outer padding at 16 pixels. Horizontal centering preserves the native outline; it does not force the glyph onto a new pixel grid.

## Alternatives considered

Figtree 500 is a plausible compromise, but its counter and breve opening are smaller at the same fit. Figtree 600 moves further toward the original small-size problem. Enlarging Bold alone leaves its shallow inner breve and small counter intact. Regular 400 therefore makes the largest useful change available within the exact-glyph constraint. A heavier large-size variant could be considered later, but this proposal uses one consistent glyph at all sizes so reviewers can judge the actual result directly.

Separating or moving the accent would violate the native-glyph constraint. A breve alone would lose the direct letter reading. A new pictorial symbol would avoid the spelling problem by abandoning the user's idea, so it is outside this revision.

## Limits and reproduction

The larger fit has less padding and the Regular weight looks lighter at thumbnail sizes. Rasterization can still soften the one-pixel accent gap, especially at DPR1. Review the actual 16-pixel images at DPR1 and DPR2 before accepting it. If the breve still reads as a cap, this proposal has not solved the objection; another enlargement should not be called a success without evidence.

The colors remain #f1d044 and #242b30. The tile radius remains 14 pixels. source-outline.json records the exact source path, native component positions, bounds, and source-font SHA-256 hash. Run `python3 generate.py` to regenerate proposal.svg without any external dependencies. No files outside this assigned round-2 candidate directory were changed.
