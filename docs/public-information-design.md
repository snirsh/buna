# Public information pages

The about and privacy pages extend Bună's existing visual system. `DESIGN.md` and `.impeccable/design.json` remain unchanged. This work introduces no new identity or imagery.

## Purpose and content

`public/about.html` explains the private Romanian learning space, invitation access, shared learning work, and the learner's optional Google Calendar connection. It links to the learning space and privacy notice.

`public/privacy.html` explains saved learning records, requested Google permissions, calendar processing, role access, providers, retention, revocation, export, and operator-handled deletion. Its effective date is 2 November 2026. The notice distinguishes the broad Google event permission from Bună's actual use and distinguishes revoking Google access from deleting stored records.

These are static public documents. Neither page requires an account to explain the product or its data practices. Their production deployment is in progress; this record does not certify production availability or OAuth approval.

## Existing design applied

The yellow navigation band, Figtree typography, charcoal text, gray page ground, and flat white bordered reading area follow the existing application. `public/information.css` supplies the shared implementation. The pages use locally served Figtree files and no new imagery.

Desktop content has a single centered reading column rather than the application's working grid. A page heading and short introduction establish the subject; section headings divide the document. The privacy page adds wrapping section links. The about page ends with a charcoal link to open Bună. Both pages include about, privacy, and contact links in the footer. The footer ends with the "made by Snir Sharristh" credit, whose name links to `https://snirsh.codes` in a new tab.

At widths up to 600px, the reading area reduces its margins and padding, headings become smaller, and the section links and footer can wrap. Paragraphs retain a maximum line length of 72ch. These are document-specific layout choices, not new global design tokens.

The HTML includes a skip link, named navigation regions, one main landmark, and ordered heading levels. Links use underlines and a visible keyboard focus outline. Reduced-motion preferences disable smooth scrolling. These observations come from source inspection; they do not constitute an assistive-technology audit.

## Review evidence

On 2 November 2026, the public HTML and stylesheet were checked against the existing `DESIGN.md` and `PRODUCT.md`. All four rendered screenshots were inspected for text wrapping, reading hierarchy, navigation, and consistency with the existing design:

- `.impeccable/review/about-desktop.png`
- `.impeccable/review/about-mobile.png`
- `.impeccable/review/privacy-desktop.png`
- `.impeccable/review/privacy-mobile.png`

The finish reviewer returned a ship verdict with no material findings after reviewing all four screenshots. The rendered pages preserve the existing yellow, Figtree, and charcoal treatment, and the mobile captures show the full documents without clipped text.

The detector did not run because launcher execution permission was denied. No detector score or automated audit result is claimed. This record covers the checked source and screenshot evidence only.
