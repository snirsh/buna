# Teacher and student mobile validation

Recorded on 2 November 2026. The checks below used the disposable local preview, never production accounts, invitations, or Calendar events.

## Result and limits

Chromium checks passed at 402 × 874 CSS pixels in portrait and 874 × 402 in landscape, with no horizontal page overflow. Desktop checks used 1280 × 900. These are viewport-size emulations. They do not establish compatibility with an actual iPhone 17 Pro or iOS Safari.

The size choice uses the iPhone 17 Pro's 1206 × 2622 display resolution at an assumed 3× scale. See [Apple's technical specifications](https://support.apple.com/en-gw/125090). CSS viewport height can differ with browser controls, display settings, and orientation. [Apple's Responsive Design Mode documentation](https://developer.apple.com/documentation/safari-developer-tools/responsive-design-mode) describes Safari's desktop responsive testing tools.

Native Safari 27 automation was attempted, but WebDriver refused because **Allow remote automation** was disabled. An Xcode simulator was unavailable because the required simulator framework was missing. No Safari or iOS simulator pass is claimed. The Impeccable detector did not run after its earlier launcher permission refusal, so there is no detector score for this refinement.

## Checks completed

- Teacher navigation contains Today, Lessons, and Homework only. Direct teacher hashes for student-only views resolve to Today.
- Teacher Today shows submitted work ready for review, Snir's work in progress, and the next lesson.
- Teacher Homework defaults to Submitted. Feedback saved in the disposable session. Unfinished homework has no learner draft editor or submission controls for the teacher.
- A simulated 90-minute lesson booking completed in the fixture.
- The disposable student session captured a word with a personal connection and exercised practice.
- Portrait and landscape checks found no horizontal overflow. A desktop capture checked the teacher Today layout.
- All 26 automated tests passed. The strict TypeScript check, production build, and frontend bundle privacy check passed.
- Independent finish review returned a ship verdict after the teacher Lessons copy was corrected and the affected views were recaptured.

The mobile stylesheet gives inputs a 16px font and key navigation, icon, segmented, and time-slot controls a 44px minimum target at widths up to 540px. The viewport uses `viewport-fit=cover`, and the main content applies safe-area padding at that breakpoint. Chromium emulation cannot verify iOS keyboard zoom, actual device safe areas, browser chrome changes, VoiceOver, or touch behavior.

## Captured evidence

The captures below were written to `.impeccable/review/` and are not committed. The `iphone17pro` filename suffix identifies the chosen emulation size, not a physical device or Safari engine.

| Capture | State |
| --- | --- |
| `teacher-today-iphone17pro.png` | Teacher Today in portrait |
| `teacher-menu-iphone17pro.png` | Three-item teacher mobile navigation |
| `teacher-homework-iphone17pro.png` | Teacher homework review |
| `teacher-assignment-iphone17pro.png` | Teacher assignment form |
| `teacher-booking-iphone17pro.png` | Teacher booking form |
| `teacher-landscape-iphone17pro.png` | Teacher layout in landscape |
| `teacher-today-desktop.png` | Teacher Today at 1280 × 900 |
| `student-capture-iphone17pro.png` | Student word capture with personal connection |
| `student-practice-iphone17pro.png` | Student practice |

## Reproduce the checks

1. Follow [the preview instructions](TEACHER-PREVIEW.md) to start the fixture and enter each role.
2. In Chromium DevTools, use responsive mode with a 402 × 874 CSS-pixel viewport. Repeat the teacher navigation, feedback, assignment, and booking flows. Switch to the student session and repeat capture and practice.
3. Rotate the emulated viewport to 874 × 402. Check menu and form wrapping, then use 1280 × 900 for desktop Today.
4. In the browser console, compare `document.documentElement.scrollWidth` with `document.documentElement.clientWidth`. The former must not exceed the latter in each checked state.
5. Run the automated checks from the repository:

```sh
npm test
npm run check
npm run build
node scripts/verify-package.mjs
```

For a future Safari check, open the local preview in Safari and repeat the flows using Responsive Design Mode. Record the actual browser version and viewport. A physical iPhone requires a reachable test deployment or a separate device-access setup because this preview binds to loopback. On a real device, also test field focus with the keyboard open, safe-area insets in both orientations, and controls near the browser toolbar. Record those results separately before claiming iOS Safari verification.
