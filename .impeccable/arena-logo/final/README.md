# Reviewed icon proposal

A standalone ă from Figtree Regular 400 on the existing yellow tile. It is the final letter of Bună, retaining the spelling mark used in its Romanian name. The full native glyph keeps the letter and breve together. It is not a pictogram for friendship or lessons, and the letter is not exclusive to Romanian.

Use it only as a thumbnail: browser tab or Home Screen icon. The original plain bună. header has been restored in production. Snir approved publishing this reviewed icon on November 5, 2026. It is now the production thumbnail.

The base is round 2 candidate 2: uniform scale 0.08, native accent placement and a centered x translation with baseline 59 on a 64-unit tile. Candidate1 contributed the recorded source outline and dependency-free generator. No contours or accent placement were modified. The font's lighter regular weight opens its counter and breve better at small sizes than the bold first-round proposals.

The reviewed Chromium16px raster atDPR 1 has a visible counter and curved breve. AtDPR 2 the letter and accent are clearer. This is evidence for the tested Chromium rendering, not a claim of identical rendering across every platform. The heavier outline and geometric-centering variants are retained in the candidate folders as rejected alternatives.

`python3 generate.py` reproduces icon.svg with the recorded font outline. `node render.mjs` reproduces the final actual-size verification boards and preview. The font checksum, component positions and exact untransformed path are recorded in source-outline.json.

All three Arena reviewers accepted the synthesized proposal after reviewing its final DPR 1 and DPR 2 boards. The fixed scope is meaning, source fidelity and the supplied Chromium renders. Other browser and OS renderers remain untested. `verify-source.py` independently compares the recorded path and font checksum with the bundled source font, and the final path and transform with the selected candidate.
