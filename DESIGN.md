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
  warning: "#74571a"
  warning-soft: "#fbf2d2"
  danger: "#a82f2f"
  danger-soft: "#fbeaea"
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
  status-yellow:
    backgroundColor: "{colors.warning-soft}"
    textColor: "{colors.warning}"
    typography: "{typography.status}"
    rounded: "{rounded.status}"
    padding: "4px 8px"
  status-red:
    backgroundColor: "{colors.danger-soft}"
    textColor: "{colors.danger}"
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

`green` marks confirmed bookings, teacher checks, and positive scheduling information. `green-soft` supplies the green status background. `focus` identifies keyboard focus and the text caret. The source also has pale yellow, blue, and neutral status variants for other workflow states. `warning` with `warning-soft` (the amber of an Almost answer on the pale yellow status, 6.0:1) and `danger` (the form-error red, 6.8:1 on white) with `danger-soft` (its chip fill, 5.8:1) are named so a checked homework answer reads correct, almost or not correct in green, amber or red without a new hue.

### Neutral

`ink` carries headings, body text, and primary button fills. `muted` carries supporting copy, including the footer, year, and inline tips. `surface` is the white work area over `ground`. `line` divides rows and outlines standard panels. `field-border` outlines form fields. `primary-hover` lightens the charcoal button on hover.

## Typography

Figtree is the display and body family, with a sans-serif fallback. The project bundles its Latin and Latin Extended files at weights 400, 500, 600, and 700 through `@fontsource/figtree`. Romanian diacritics use the same family. There is no separate monospace face.

The in-page wordmark is live Figtree text. Standalone thumbnail artwork uses exact font outlines and is separate from the typography tokens.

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

### Brand name and thumbnail icon

In-page branding uses the original plain `bună.` text wordmark. The shared React `Wordmark` component contains text only, with Figtree Bold at 37px, reducing to 33px at the app's 800px breakpoint. Keep its 44px minimum tap target. Public pages retain their 37px Figtree semibold wordmark, and email headers use text.

The standalone symbol is reserved for thumbnail contexts such as browser and Home Screen icons. Do not place it beside the wordmark in app headers, sign-in, proposal review, public pages, or emails. The current icon files are `public/brand/buna-icon.svg`, `public/brand/favicon-32.png`, and `public/brand/apple-touch-icon.png`. The active icon is the complete native ă from Figtree Regular 400, selected in the two-round Arena review. Its accent retains its original placement. Full lockup SVG and PNG exports are retained as earlier design references, not active header assets.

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

### Footer credit

Every screen carries one credit: "made by Snir Sharristh". Only the name is a link, to `https://snirsh.codes`, in a new tab with `rel="noopener noreferrer"` so a practice round survives. The shared `Credit` component renders it. In the app footer it ends the context line after a `·`. On sign-in and proposal review it sits under the card in `quiet` text. On public pages it is the last footer item, pushed to the far end on desktop and wrapped under the links at 600px.

The credit inherits the surrounding size and `muted` colour. The name keeps a 1px underline, because a person's name does not say it is a link, and turns `ink` on hover. It never wraps inside the name. A transparent `::after` gives the name a 44px tap area while the focus ring stays tight around the text, at a 1px offset so it clears the "y" of "by". When large text wraps the credit, the app footer's Privacy link paints above that tap area and keeps its own taps. Do not add a logo, a second line, bold, or colour.

### Sign-in links and password reset

Sign-in, forgot password and reset share the auth card. Secondary actions there ("Forgot password?", "Back to sign in") are `text-link`s at the foot of the form, after the primary button. A transparent `::after` gives each a 44px tap area that stays clear of the button above. The reset form checks length itself (`noValidate`): a short password shows an inline `form-error` under the field, the field gets `aria-invalid` and a border in the same red, and focus returns to it. After a submit that changes the screen ("Check your email", "This link can’t be used"), focus moves to the heading; like a focused `main`, it shows no ring, because it is not a control. The reset page drops the token from the address bar, so a reload has none; it then asks for the email link again rather than calling the link invalid.

### Vocabulary sections

Section names are the Hebrew subject headings of the doc tab "חוברת מתכללת". Sections list in booklet order, then others, then Unsorted. A chosen section stays selected across Vocabulary and Practice for the browser tab. A chosen section that loses its last word is forgotten, in storage too, so it can't come back by itself. Today's Start a short review always opens Practice on All sections, because Today counts every due word.

**The picker.** Vocabulary ("Section") and Practice ("Practising") share one picker block: a visible label, a native select, and one summary line. The select stays native for type-ahead and platform menus. Native options can't hold markup, so the select and its options are `dir="ltr"` and each name ends with a left-to-right mark (U+200E). The name reads right to left, the count stays after it, and type-ahead still matches the start of the name. The summary never repeats the Hebrew name the select already shows. It reads counts first, in ink, then muted detail, then the English label: "**5 words** · 5 due today · Describing people & places". Lines break only between parts, and the English label moves to the next line whole.

- **Vocabulary.** The picker sits between the page heading and the filters. The summary is the select's `aria-describedby`. With a section chosen, Practice this section sits beside the select (full width at 540px and below). Its accessible name starts with its visible text: "Practice this section: <name>, 5 words due". The heading's Review your words shows only when no section is chosen, so the page never offers two buttons that go to the same place.
- **Practice.** The section is the round's scope, so the picker heads the study card: a ground-toned (`#f5f6f7`) band with a bottom rule, the label over the select, and the summary beside it on wide screens (under it at 540px and below). Here the summary is a polite `role="status"` region and is not also the select's description, so a change is announced once. The round-score line stays quiet (`aria-live="off"`) for the render where a round starts from the picker. At 540px and below, Practice hides the page lede so the word sits nearer the top.

**Section identity.** Every place that names a section uses one pattern. The name sits in its own block with `lang="he"` and an explicit `dir="rtl"`. `dir="auto"` on a parent ignores text inside a `<bdi>`, so the block states its direction. A name counts as Hebrew when its first strong letter is Hebrew, so "Verbs (פעלים)" stays left to right. The block is anchored at the row's start edge like every other heading. A muted 14px English label (`.section-en`, `lang="en"`) sits beside the name on wide screens and under it at 800px and below. Unsorted gets "Words without a section" (`.section-note`). Hebrew is never placed inside an English sentence.

- **Grouped headings** (h2, All sections without a search) are quiet dividers, not bands. They have one top rule and no tint, 24px above and 4px below so each heading sits with its own words, a 15px semibold name, and the count as plain muted 14px tabular text at the row's end.
- **Search tags.** A search across all sections shows the section under the meaning as two blocks: the name in ink (an RTL block for Hebrew), then the booklet's English label in muted 14px.

**Hebrew type.** Figtree has no Hebrew glyphs. `:lang(he)`, selects, inputs and textareas use `"Figtree", system-ui, "Segoe UI", "Arial Hebrew", "Noto Sans Hebrew", sans-serif`. Figtree still sets Latin and digits, and Hebrew falls to the platform's Hebrew face. No web font is downloaded. Hebrew gets `letter-spacing: 0`, because the headings' negative tracking cramps its letterforms.

**Practice states.** The summary in the card's band reads:

- In a round: "**5 of 5 due words** · Describing people & places". The due count is frozen when the round starts, so ratings don't change it mid-round.
- Going over: "**Going over 2 of 2 words** · earliest due first". Going over words before their date and remembering them keeps their schedule. A slip still brings a word back sooner. Repeated early rounds therefore can't make a word familiar in one sitting.
- Nothing due: "**No words due today** · next review Mon 23 Nov". The card shows a calendar icon, "Nothing due in this section today.", a line saying the words wait for a later date, Your vocabulary, and Go over this section anyway (up to 10 words, earliest review date first). The date appears once, in the summary.
- Round finished: "**Round finished** · 1 due word still waiting in this section" (or "in all sections", or "nothing left due today"), directly above the round summary in the same card. With nothing left due in a section, the action is Go over this section again.

Changing the select starts a new round without moving focus off it. Sections come from words already in memory, so there is no loading state.

**Vocabulary empty states.** "No matching words yet" with Clear search covers a search. When a section has words but the filter hides them all, the page shows "Nothing due here today." or "Every word here is checked." with Show all words. "A little space for new words" with Add your first word appears only when there are no words at all.

**Word form.** The optional Section field is a text input with a datalist of the 15 booklet headings plus existing sections. It shows the same end-side chevron as the selects. The native datalist arrow is kept clickable but invisible, because it would otherwise jump to the left once Hebrew is typed. The field takes `lang="he"` when it holds Hebrew and is at most 460px wide, so a right-aligned name stays near its label. Its hint, the field's description (not a live region, which would speak on every keystroke), confirms the result: "Booklet section · Free time & hobbies", "One of your sections" or "A new section, listed after the booklet ones". A word added while browsing a section in Vocabulary or Practice starts in that section; from anywhere else it starts in none.

**English meaning.** The required English meaning field follows Meaning, so Tab goes Romanian, Meaning, English. It is `lang="en"` and `dir="ltr"` and reuses the Connection field's block and hint. While it is untouched it shows the meaning when the meaning is already English, so an English meaning needs no second entry; a Hebrew meaning leaves it empty. It has no native `required`, so an inline error, not a browser bubble, explains a missing or Hebrew gloss. That error sits directly under the field in the form-error red, not at the foot of the form, because focus moves to the field and on a phone the foot of the form is then below the fold. The field gets `aria-invalid`, a border in the same red, and is described by its hint and the error. A stored English meaning that only copies the meaning keeps following the meaning while editing.

**English line.** A vocabulary row shows the English meaning as a second line under the meaning, in muted 13px (12px at 540px and below, muted on white is 5.1:1), only when it differs from the meaning. The meaning sits in a `bdi dir="auto"`, so a Hebrew meaning and a mixed one such as "יש לכם Wi-Fi? מה הסיסמה" keep their order without moving the column. Search matches the English meaning too.

**Sizes and focus.** Selects and the Section field are 46px tall. At widths up to 540px they are 48px with 16px text: 16px is off the type ramp on purpose, because it stops iOS from zooming on focus. Section actions and the nothing-due and round-summary buttons are at least 44px at that width. All use the global 3px focus outline. The search box draws that ring around the whole field (`:focus-within`), icon included.

**Contrast.**

| Text | Background | Ratio |
|---|---|---|
| Muted `#637078` | White | 5.1:1 |
| Muted `#637078` | Ground band `#f5f6f7` | 4.7:1 |
| Filter count chips, ink | `#e4e9ec` | 11.7:1 (muted there was 4.2:1 and failed) |
| Hovered filter button, ink | `#e8edef` | 12.2:1 (muted there was 4.3:1 and failed) |
| Focus ring `#32677f` | Ground band | 5.7:1 |
| Practice switch, chosen: ink | `#eef1f3` | 12.6:1 |
| Practice switch, other: muted | White | 5.1:1 (on the old `#eef1f3` track: 4.4:1, failed) |
| Disabled grade: muted | `#fafbfb` | 4.9:1 |
| Swipe badge: white | Green `#28624c` / red `#8a3b2c` | 7.1:1 / 7.7:1 |

### Written bilingual recall

Practice places the Romanian word above a labeled answer field. Snir types its meaning in English or Hebrew, then submits with Enter or the charcoal Check answer button. The direction switch reverses the exercise to a Romanian answer and adds a row of 44px accent buttons for ă, â, î, ș and ț. A personal connection remains an optional hint, and I don’t know reveals the answer without a typed response.

A first wrong or almost answer stays in the field with a warm `#d4b634` border and a short amber (`#74571a`) message. Wrong text is selected for replacement; almost text keeps the caret at the end for a fix. Check stays disabled until the text changes, and I don’t know becomes Show answer.

Feedback replaces the field with the submitted answers, saved meaning, and optional example sentence. Correct feedback uses green text and a check in a green-soft circle. Almost feedback uses amber; wrong feedback uses red. Both carry an explicit result label. When a correct answer had missing accents or a small typo, a quiet muted line reads "Accepted. Exact spelling:" followed by the saved spelling, with changed letters marked by a pale yellow `#fbf2d2` tint and a yellow underline and named for screen readers. When an Almost answer slipped, a comparison line shows the typed answer beside the saved spelling with the same marks. In Type meaning the field's label is "Your answer" and a muted hint under it reads "Answer in Hebrew or English", then a dot and the same words in Hebrew (`lang="he"`, `dir="rtl"`). A text action lets Snir mark an unrecognized equivalent answer correct. The Next word footer states when the word will return and saves the result when pressed; it ignores presses in the first 400ms so a double Enter cannot skip the feedback. On narrow screens, the footer stacks and the primary action fills its width.

### Flip mode, shortcuts and swipes

**The round strip.** Under the section band, one white strip carries the round: "Word 2 of 8" (15px semibold, tabular) with the One more look label when it applies, over one muted 13px line with the round goal, session XP and streak (green from 3 in a row). The Type / Flip / Sentence switch and the direction link sit at its end on wide screens and on their own row at 540px and below, where both are 44px tall. The yellow progress rule closes the strip. This replaces the separate score line and toolbar, so the word sits under two strips, not three.

**The switch.** Type / Flip / Sentence is an outlined group: three `aria-pressed` buttons in a white container with a 1px `line` border and 8px corners. The chosen mode is ink, 600 weight, on the inset grey `#eef1f3` (12.6:1). The other is muted on white (5.1:1). Muted on the old grey track was 4.4:1 and failed axe. Type is the default and the choice is remembered on the device. Flip shows the word with a Show meaning button that takes focus on every new card. Revealing shows the saved meaning, connection and example; Snir grades with Again, Almost or Got it, which save as forgot, difficult and easy and reuse the same scheduling, XP, retry pass and summary. A 52px yellow rule separates the word from the revealed meaning.

**The grade band.** Grading and its shortcut hint share one ground-toned (`#f5f6f7`) band under the card, the same tone as the section band above. A muted 13px question heads three buttons, each at least 64px tall: a 15px semibold grade over a muted 13px line saying when the word returns, with an arrow for its key. Before the flip they stay in place but disabled: muted text on `#fafbfb` with the `line` border (4.9:1). This is the one place a disabled control does not fade to 48%, because the choices to come should stay legible. Each button is named by its visible words ("Again, Later today"). The digit shows in a `kbd` only with a fine pointer and is announced through `aria-keyshortcuts`, so the name still matches the label. There is no previous word or undo: each grade is saved at once.

Keys: in Flip, Space or Enter flips and 1 / 2 / 3 or ← / ↓ / → grade; a grade key before the flip only announces "Flip the card first". In Type, Esc in the answer field shows the answer, and after feedback → or Enter goes to the next word. Keys never act from a text field, select, contenteditable, dialog, while the word form is open, with Ctrl, Cmd or Alt held, or on auto-repeat. Shift blocks arrows, Space and Enter (it selects text), but digits typed with Shift still grade, because layouts such as AZERTY need it. Space and Enter on a focused button stay native. Once a grade is chosen, by button, key or a committed swipe, the card ignores further flips and grades, including during the 150ms swipe exit. A 13px hint at the foot of the grade band lists the keys on fine pointers and the gestures on touch screens. One visually hidden polite status line announces the meaning on reveal ("Meaning: cat", or "Romanian: pisică" in reverse) and "Got it. Next: pisică, word 3 of 10" on each grade; in Flip the round score is not a live region, so the two do not talk over each other.

Touch: tap the card to flip (buttons inside it keep working). After the flip, swipe right for Got it and left for Again; Almost is button-only. In Type feedback, a left swipe goes to the next word. A swipe commits at 96px or a quarter of the card, whichever is less, and only when it is more than twice as horizontal as vertical; the card has `touch-action: pan-y pinch-zoom`, so vertical scrolling and zoom are never blocked, and drags that start within 24px of the screen edge are left to the browser's back swipe. While dragging, the card follows the finger and tilts up to 6° on a phone, or 2400 ÷ card width degrees on wider cards (about 2.7° at 890px), so a wide card's corner doesn't swing over the strip. A green or red (`#8a3b2c`) tint grows on the trailing edge, and a Got it / Again badge on the side that stays on screen fades in and turns solid at the threshold. White on the solid badges is 7.1:1 on green and 7.7:1 on red. On release the card slides out over 150ms. With reduced motion the card stays still, the badge is level, only the tint and badge show, and the grade applies at once. The finger's position is painted onto the card once per animation frame. React renders only when the lean changes, so a drag that stays under the threshold costs two renders. The card draws no focus ring of its own; the focused control carries the global 3px ring. Repeated taps don't select the card's text or flash a tap highlight.

Words returning in the same session carry a yellow One more look label beside the count. The session ends with a summary that lists each practiced word with a text status: Remembered in green, Tomorrow in yellow, Again today in neutral.

Motion stays inside the review card and uses `cubic-bezier(0.16, 1, 0.3, 1)` without bounce. Each new word enters over 320ms, moving 14px from the right while blur and opacity resolve. The answer enters over 220ms, moving upward from five pixels. The check scales in over 260ms and draws its stroke over 360ms. A first miss nudges the field sideways by at most four pixels over 300ms. The footer rises eight pixels over 220ms. Summary words rise in sequence, 35ms apart, with the total delay capped at 400ms. Review progress scales horizontally over 320ms. Reduced-motion preferences disable animations, transitions, and smooth scrolling; color and text still carry every state.

### Sentence mode

Sentence is the third button in the Type / Flip / Sentence switch. It shows a short Romanian sentence with the practised word blanked, the word's English gloss under it as the hint, and the same answer field, accent keys, retry message, feedback and Next word footer as Type in its Romanian direction. The sentence is 25px (the revealed-meaning size), not the 48px word size, centred and at most 30ch wide; a dialogue keeps its line break. The blank is a fixed 3.5em pale yellow `#fbf2d2` box with a 2px muted underline, so it never shows the answer's length; screen readers hear "blank". The underline is 4.6:1 against the yellow and 5.1:1 against white, above the 3:1 a graphic needs. There is no Listen on the front, because it would say the answer.

The hint sits under a muted "Meaning" label in 15px ink, `lang="en"` and `dir="ltr"`. When a word has no usable English gloss (a word saved before glosses were required), the hint is the saved meaning instead, with `lang="he"` and `dir="rtl"` when its first strong letter is Hebrew. There is no toggle: every word on the list has a gloss, and the card has no control row. Once the word is answered, a Hebrew saved meaning joins the English hint as one muted 13px line (`.quiet`, `lang="he"`, `dir="rtl"`), the same size and colour as the English line under a vocabulary row. The answer field names the hint in `aria-describedby`, so a screen reader hears it in the voice of its language.

A word has several sentences. Each finished card moves the word on to its next sentence, so the retry pass after a miss and the word's next round show a different sentence when there is one. The device remembers how many cards of each word it has finished, beside the remembered mode.

Feedback shows the verdict and submitted answers as in Type, then the filled sentence with the answer in a `mark` (pale yellow tint, yellow underline, ink on `#fbf2d2` is 12.8:1), the English translation in the muted example style, Listen and Slower for the whole sentence, and, only when the blank is a different form from the entry, the dictionary entry, so mănânc ties back to "a mânca – mănânc". The hint is not repeated there, because it stays on the card above. In the round strip, the direction link gives way to a muted "Answer in Romanian" note that keeps the link's 141px box on wide screens, so the switch does not move when the mode changes; at 540px and below it starts its own row like the link. Sentence states without a card (loading, a failed load, a section with no sentences, nothing due, the summary) each carry a "Practise in Type mode" way back, because the mode switch only shows with a card.

### Homework exercises

A lesson plan with exercises shows each group as a quiet 15px heading with its instruction; Examples, a reference table and a reading text sit in native disclosures, and the table scrolls sideways in its own focusable region, the only thing that does at 390px. Each item is a flat white card (1px `line` border, 8px corners, a muted tabular number) with its prompt (a Hebrew prompt reads right to left but sits at the card's start edge, beside its number, like every other heading), an optional muted cue (dropped when it only repeats a transform's label), and the answer in the item's own shape: a field with a small RO or HE tag inside its end edge, blanks inline in the sentence, 44px choice chips and letter pills (native radios; the chosen one is ink, 600, on `#eef1f3`), word and line banks that place on a tap, or a Done row. A Romanian card shows the five 44px accent keys at its foot while it has focus, so they never move a control above them. The status row says the state in words: "Not saved" with a muted dot, Saving…, a failure in `danger`, a muted Saved tick, or a chip: `status-green` for Correct and Marked correct, `status-yellow` for Almost with the book answers under it, `status-red` for Not correct with Show answer, neutral for Self-check. The card border takes the verdict's colour (green, the `#d4b634` almost border, `danger`), and a checked blank takes green or `danger` with its verdict named for screen readers. Check or Save shows only while there is something to send; a group of two or more items gets a sticky white footer with its unsaved count and Save group, and Save all heads the plan with a `warning` dot. A Check, Save, Mark correct, Undo or Save group that goes away with its save hands focus to the card's next action (else its verdict) or the group's title; Save all is `aria-disabled` when there is nothing to send, so it keeps focus. The teacher sees the same cards in a disabled fieldset, text in ink on the ground tone, with Show answer as the only action.

An item with stored enrichment shows it last in its card and as wide as the card, after the verdict, the actions and the accent keys (which focus in it neither shows nor hides, so nothing moves), once an answer is saved and while that answer stands unchanged. A correct or almost answer shows its own notes and the "always" ones, a marked, self-check or saved answer only the "always" ones, and a wrong answer shows nothing until Show answer, so the notes never give the book answer away.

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
