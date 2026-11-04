# A more open native ă

Use the complete Figtree Regular 400 ă at a larger uniform size. Keep the established charcoal #242b30 on yellow #f1d044 and the existing 14-unit corner radius.

The meaning remains literal. ă is the final character in Bună, and the complete letter makes the breve part of the name. The letter relates to the Romanian writing practiced in this app. It does not depict a lesson or conversation, and it is not exclusive to Romanian.

## What changes at 16 pixels

Round 1 used Bold 700 at a 50-unit glyph height. This proposal uses the font's native Regular 400 outline at 56.96 units high. The top is 3 units below the tile edge and the bottom is 4.04 units above it. At a 16-pixel display size, these are 0.75 and 1.01 pixels of clearance.

The lighter native design makes the a's counter larger and the breve's opening less compressed. The larger uniform fit adds space inside these details without changing their relationship. Projected from the source geometry at a 16-pixel icon size:

| Detail | Round 1 | Round 2 |
| --- | ---: | ---: |
| Counter height | 1.86 px | 3.46 px |
| Breve opening width at its tips | 2.26 px | 3.68 px |
| Breve interior depth | 0.95 px | 1.42 px |

These numbers describe the vector geometry before rasterization. They support this direction but do not establish that the rendered icon passes. The parent's actual DPR1 and DPR2 boards must decide whether the counter stays open and the accent reads as a curved breve rather than a dark cap.

This single outline applies at every size. No contour changes, stroke effects, independent accent movement, size-triggered substitutions or synthetic weights are present.

## Alternatives considered

- Native **500** and **600** keep more of the Bold wordmark's weight, but retain smaller counters and shallower breve openings at the same fit. Their extra mass is the wrong trade for the objection found in round 1.
- Enlarging **700** further increases its existing small openings, but preserving enough tile clearance limits that gain. It does not address how much of the breve's shape is filled by ink.
- A size-specific **400/700** switch could retain heavier lettering in large thumbnails. One native outline is easier to inspect and keeps the same shape across the shared board. This proposal gives the favicon's readability priority over the heavier thumbnail appearance.
- Moving or widening only the breve would address the symptom but would violate the exact-glyph requirement.
- A breve alone loses the immediate relation between the letter and its accent. A different pictorial symbol would require a new concept rather than fix this proposal.

## Limits and acceptance

The 400 outline will look lighter than the header's Bold lettering. Regular 400 is already part of the app's bundled Figtree family, but the different weight is a deliberate compromise for the small icon.

The breve's interior remains only 1.42 pixels deep at DPR1. A 16-pixel raster can still soften this curve. If the shared board cannot show an open counter and a recognizable curved breve at DPR1, this proposal has not resolved the objection. The honest next conclusion would be that a full native Figtree ă cannot carry every desired detail reliably at that size under these constraints. It should not be approved solely because its 32- or 64-pixel rendering looks good.

This is an isolated proposal. Keep the simple bună. header unchanged.

## Reproduce and verify

```sh
/tmp/buna-brand-tools/bin/python /tmp/arena-buna-logo/round-2/candidate-2/generate.py ~/PrivateProjects/buna/node_modules/@fontsource/figtree/files/figtree-latin-ext-400-normal.woff2
```

The generator extracts U+0103, glyph `abreve`, with its existing `a` and `uni0306` components. It checks the actual font weight, SVG validity and canvas bounds. The SVG records the font checksum. The master is self-contained and needs no installed font. Small-size visual judgment is intentionally left to the shared Arena board.
