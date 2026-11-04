---
name: Bună
description: A Romanian learning companion with a clear next step.
colors:
  yellow: "#f1d044"
  yellow-hover: "#e7c330"
  ink: "#242b30"
  muted: "#637078"
  line: "#e0e4e6"
  surface: "#fff"
  ground: "#f5f6f7"
  green: "#28624c"
  green-soft: "#e6f0e9"
  focus: "#32677f"
  field-border: "#b8c2c8"
  primary-hover: "#3b464e"
typography:
  display:
    fontFamily: "Figtree, sans-serif"
    fontSize: "48px"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.035em"
  headline:
    fontFamily: "Figtree, sans-serif"
    fontSize: "38px"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "-0.035em"
  practice-headline:
    fontFamily: "Figtree, sans-serif"
    fontSize: "34px"
    fontWeight: 600
    lineHeight: 1.17
    letterSpacing: "-0.035em"
  title:
    fontFamily: "Figtree, sans-serif"
    fontSize: "21px"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.025em"
  body:
    fontFamily: "Figtree, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Figtree, sans-serif"
    fontSize: "14px"
    fontWeight: 500
    lineHeight: 1.5
  button:
    fontFamily: "Figtree, sans-serif"
    fontSize: "13px"
    fontWeight: 600
    lineHeight: 1.3
  status:
    fontFamily: "Figtree, sans-serif"
    fontSize: "10px"
    fontWeight: 600
    lineHeight: 1.3
rounded:
  status: "4px"
  icon: "5px"
  control: "6px"
  inset: "8px"
  assignment: "9px"
  panel: "10px"
  circle: "50%"
spacing:
  "4": "4px"
  "8": "8px"
  "12": "12px"
  "16": "16px"
  "20": "20px"
  "24": "24px"
  "28": "28px"
  "32": "32px"
components:
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.surface}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    padding: "11px 17px"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    padding: "11px 17px"
  button-text:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    padding: "11px 17px"
  button-yellow:
    backgroundColor: "{colors.yellow}"
    textColor: "{colors.ink}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    padding: "11px 17px"
  button-yellow-hover:
    backgroundColor: "{colors.yellow-hover}"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "11px 13px"
  status-green:
    backgroundColor: "{colors.green-soft}"
    textColor: "{colors.green}"
    typography: "{typography.status}"
    rounded: "{rounded.status}"
    padding: "4px 8px"
  next-lesson:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.panel}"
    padding: "25px 27px"
  navigation-item-active:
    textColor: "{colors.ink}"
    padding: "0 14px"
  practice-reveal:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.display}"
    padding: "42px 30px 28px"
---

# Design System: Bună

## Overview

**Creative North Star: "Clear next step"**

Bună adapts airport wayfinding through its yellow band, humanist type, compact information, and one bilingual reveal. Familiar web navigation and form controls carry the learning work. The interface uses charcoal text, cool gray ground, white work areas, and restrained corners.

Large Romanian words and clear action labels establish the hierarchy. Supporting dates, durations, and statuses remain nearby at a smaller size. Motion belongs to revealing a meaning and showing progress, while the rest of the workspace stays quiet.

**Key Characteristics:**

- Yellow orientation and practice emphasis.
- Figtree for headings, words, controls, and supporting text.
- Flat work areas divided by thin borders.
- One short reveal between recall and rating.

## Colors

The palette combines saturated yellow with cool neutrals and small semantic accents. The frontmatter records the reused source values. The sidecar's tonal ramps are generated swatch previews, not additional implementation tokens.

### Primary

`yellow` fills the navigation band and daily practice area. It also marks selected booking dates and review progress. `yellow-hover` supplies the yellow button hover state.

**The Yellow Orientation Rule.** Use yellow for navigation, practice emphasis, and current selection. Use green for completion and confirmation.

### Secondary

`green` marks confirmed bookings, teacher checks, and positive scheduling information. `green-soft` supplies the green status background. `focus` identifies keyboard focus and the text caret. The source also has pale yellow, blue, and neutral status variants for other workflow states.

### Neutral

`ink` carries headings, body text, and primary button fills. `muted` carries supporting copy, including the footer, year, and inline tips. `surface` is the white work area over `ground`. `line` divides rows and outlines standard panels. `field-border` outlines form fields. `primary-hover` lightens the charcoal button on hover.

## Typography

Figtree is the display and body family, with a sans-serif fallback. The project bundles its Latin and Latin Extended files at weights 400, 500, 600, and 700 through `@fontsource/figtree`. Romanian diacritics use the same family. There is no separate monospace face.

The logo uses exact outlined Figtree Bold glyphs rather than a live text style. Its asset geometry is separate from the typography tokens.

The frontmatter records the desktop roles. Page headings use `headline`; the yellow practice heading uses `practice-headline`; recall words use `display`. Section titles vary with context, including compact section labels at 18px. Body paragraphs have a maximum width of 72ch.

At widths up to 800px, page headings reduce to 31px. At widths up to 540px, the practice heading is 31px and recall words are 39px. Lesson times and booking slots use tabular numerals.

**The Word Emphasis Rule.** Give the Romanian word the strongest type in the recall area. Keep its meaning and example sentence subordinate.

## Layout

The full-width navigation contains a centered inner row with a maximum width of 1440px. The main workspace has a maximum width of 1304px and desktop padding of 35px 36px 0. At widths of 1600px and above, it expands to 1380px with 42px top padding.

The daily view uses a 1.25fr to 1fr split with a 29px gap. Practice and lesson pages use a main column with a smaller explanatory column. Rows, tables, and inline details handle repeated content. The spacing tokens record common increments, while individual layouts retain their observed intermediate values.

At widths up to 1050px, columns and gaps narrow. At widths up to 800px, the header uses a menu button, the daily view stacks, and practice and lesson pages become one column. At widths up to 540px, the main horizontal padding is 20px, vocabulary rows become compact records, and booking times use four columns. The page supports a minimum width of 320px.

## Elevation & Depth

Work areas are flat. White fills, cool gray ground, thin borders, and inset tones provide separation. Panels and buttons have no resting shadows. The transient toast is the exception, with a soft `0 6px 24px #192c3626` shadow.

**The Flat Work Area Rule.** Separate persistent work with borders and background tones. Reserve the observed shadow for transient feedback.

## Shapes

Controls have modest rounded corners. Status labels are tighter than fields and buttons; panels are broader. The frontmatter records these radii. Avatars and small completion dots are circular. Vocabulary and review containers clip their internal rows to the panel edge. Thin one-pixel borders define panels, fields, rows, and booking selections.

## Components

### Brand logo

The full logo pairs a lowercase b mark with the outlined bună wordmark. Both the b and its smile are exact outlines from Figtree Bold. The smile is the breve component used in the font’s ă. The two glyphs keep the same uniform scale and are positioned together without redrawing their contours. Preserve the Romanian breve in the wordmark and omit a trailing period. Both use `ink`; the compact icon places the mark on a rounded `yellow` square.

Use `public/brand/buna-logo.svg` for the full logo in the app header, sign-in, proposal review, and public information pages. The shared React `Logo` component supplies the Bună accessible name. The full logo displays at 138px wide, reducing to 118px at the app's 800px breakpoint and the public pages' 540px breakpoint. Keep its aspect ratio and use the asset rather than recreating its lettering with text.

Use `public/brand/buna-logo.png`, the transparent 516 × 174 export, in email. Reserve the standalone mark for browser and device icons: `public/brand/buna-icon.svg`, `public/brand/favicon-32.png`, and the 180 × 180 `public/brand/apple-touch-icon.png`. Use the full logo wherever the product name introduces the app. The source generator is `scripts/create-brand-assets.py`; `scripts/render-brand-assets.mjs` produces the PNG exports.

### Buttons

Buttons use literal action labels and optional trailing icons. The charcoal primary variant has white text; secondary is white with a gray border; text is transparent; yellow uses the primary accent. Standard buttons have a minimum height of 43px. Compact toolbar buttons use 39px, with a further mobile adjustment.

Hover changes the fill and, for secondary buttons, the border. Background and border transitions last 150ms with `ease-out`. Disabled buttons have 0.48 opacity and a `not-allowed` cursor. Keyboard focus uses a three-pixel `focus` outline with a four-pixel offset.

### Status labels

Compact labels name the state in text. Green identifies booked or completed work; yellow, blue, and neutral variants distinguish other states. The label remains visible beside its associated content, including on mobile.

### Cards / Containers

White panels use `line` borders and the panel radius. The next-lesson card is the representative padded panel. Capture and booking forms use their own stronger gray borders. Homework uses expandable bordered rows. Vocabulary uses a table with an inset detail row.

### Inputs / Fields

Fields use white fills, the field border, control corners, and a minimum height of 43px. Visible labels sit above the field. Optional sentence context sits inside a native disclosure. Validation appears as inline red text. The search field combines an outlined white container with an icon and borderless input. All fields retain the shared keyboard focus outline.

### Navigation

The yellow header holds the wordmark, labeled icon links, prototype badge, and perspective selector. Desktop active links gain bold text and a short charcoal underline. Hover adds a darker yellow fill. At widths up to 800px, a conventional menu button opens wrapping navigation links below the header. Mobile selection uses a darker yellow fill.

Lucide icons use consistent strokes, usually 1.8px through the shared icon wrapper. Use SVG icons with accessible labels on icon-only buttons. Decorative icons stay hidden from assistive technology.

### Written bilingual recall

Practice places the Romanian word above a labeled answer field. Snir types its meaning in English or Hebrew, then submits with Enter or the charcoal Check answer button. The direction switch reverses the exercise to a Romanian answer. A personal connection remains an optional hint, and I don’t know reveals the answer without a typed response.

Feedback replaces the field with the submitted answer, saved meaning, and optional example sentence. Correct feedback uses green text and a check icon; retry feedback uses red text and an explicit result label. A text action lets Snir mark an unrecognized equivalent answer correct. The Next word footer states when the word will return and saves the result when pressed. On narrow screens, the footer stacks and the primary action fills its width.

The answer enters over 220ms with `cubic-bezier(0.16, 1, 0.3, 1)`, moving upward from five pixels while blur and opacity resolve. Review progress changes width over 220ms with `ease-out`. Reduced-motion preferences disable animations, transitions, and smooth scrolling.

## Do's and Don'ts

### Do:

- Do keep yellow tied to orientation, practice, and current selection.
- Do use the bundled Figtree family and preserve Romanian diacritics.
- Do pair statuses with text and preserve visible keyboard focus.
- Do use flat white work areas, thin borders, and conventional web controls.
- Do keep the meaning reveal short and respect reduced-motion preferences.

### Don't:

- Don't use green as a decorative replacement for yellow emphasis.
- Don't turn the wayfinding reference into transport navigation or physical sign decoration.
- Don't add resting shadows to persistent cards or oversized rounded corners to ordinary controls.
- Don't make an icon or color the only label for an action or state.
