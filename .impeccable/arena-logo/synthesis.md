# Bună thumbnail Arena synthesis

## Result

The reviewed proposal is `final/icon.svg`: the complete native Figtree Regular 400 **ă**, charcoal on the existing yellow rounded tile. It is thumbnail-only. The original plain bună. wordmark was restored to app, sign-in, proposal, public and email headers and deployed in commit 8b75e1a. The proposed ă has not replaced the live icon while Snir considers the direction.

## Meaning

The symbol takes the final letter of Bună and keeps its Romanian spelling intact. That is a direct name association and fits written-language practice. It does not independently depict friendship or lessons, and ă is not exclusive to Romanian. Newcomers will learn the final-letter association through the full product name.

## Runners and process

The pstack configuration requested Fable and Opus. Both aliases and the Arena skill's Claude fallback were rejected by the available subagent tool. The documented substitutes were GPT-6 Astra for candidate 1, GPT-6.1 Sol for candidate 2, and GPT-6.1 Terra as the separate readonly cross-judge. Each runner owned its own temporary directory; completed artifacts were archived here before judging. Both runners received the same task. The judge received the rubric and completed candidates only.

Every candidate rationale, generator, source record and SVG was read end to end. Two rounds were necessary. Round 1 converged on native Bold 700 ă but did not resolve the 16px counter and breve. The cross-judge preferred candidate 1's padding over candidate 2's optical adjustment. The parent initially preferred candidate 2's position, then accepted that no actual 16px improvement justified it. The unresolved small-size issue caused an explicit reframe and another independent round rather than a qualified pass.

Round 2 independently converged on native Regular 400 and a larger uniform fit. The final outlines retain the font's original letter and accent placement.

## Pick

Parent and cross-judge agreed on round 2 candidate 2 after inspecting actual-size DPR 1 and DPR 2 boards. Both candidates scored21/25; the actual small-size reading decided the base.

| Criterion, 0–5 | Candidate1 | Candidate2 | Evidence |
| --- | ---: | ---: | --- |
| Meaning | 4 | 4 | Same direct final-letter/name association, honestly limited. |
| User fit | 5 | 5 | Complete native ă, thumbnail-only, original header preserved. |
| Small-size performance | 3 | 4 | Candidate2's16px curve and counter remain separated; candidate 1's curve looks more cap-like. |
| Distinctiveness and restraint | 4 | 4 | Existing palette and typography, no extra educational illustration. |
| Maintainability | 5 | 4 | Candidate1 has dependency-free regeneration from a checked-in source record. |

Candidate2 uses scale 0.08, centered x placement and baseline 59 on a 64-unit tile. The faint curve and tight top spacing remain visible tradeoffs. Evidence covers the tested Chromium rendering, not all platforms.

## Graft and rejections

Kept candidate 2's exact geometry. Grafted candidate 1's checked-in native source outline, source-font SHA-256, component metadata and dependency-free generator. The result has one complete native glyph and one layout transformation. No glyph contours or independent accent positions were changed.

Rejected Bold 700 because its small breve and counter were less readable at 16px. Rejected the other centering/size treatment because it lost the stronger DPR 1 curve reading. The rationales also considered and rejected a detached breve, the prior b-plus-breve construction, a dense full wordmark, and generic book/flag imagery. None improved the direct association with Bună's name under these constraints.

There were no candidate dropouts. Model substitutions are disclosed above.

## Verification and final reviews

`final/verify-source.py` passed against the actual bundled Figtree 400 font: source checksum, complete unmodified outline, and exact selected-candidate path/transform/rectangle attributes. `final/generate.py` reproduces the SVG without external dependencies. `final/render.mjs` creates actual 16/20/32/64/180px boards atDPR 1 andDPR 2 using integer placement and a separate preview.

The final boards show an open counter and recognizable curved breve at 16px in tested Chromium; both are clearer atDPR 2. No clipping was found. All three reviewers inspected the synthesized artifact and were satisfied with it as a proposal, with no material objections remaining. They retained the limits that other rasterizers are untested, a final-letter identity needs name association, and large thumbnails have tight upper spacing.

Header restoration separately passed strict build, the browser check at 1280/900/402px, plain-wordmark assertions across app/auth/public/review/email, and both email template tests. Its production deployment is READY and the live bundle includes the plain text Wordmark.
