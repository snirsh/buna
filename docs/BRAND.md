# Bună logo assets

The logo pairs a lowercase **b** with the smile-shaped breve from **ă**, beside the outlined **bună** wordmark. Both shapes come directly from Figtree Bold. The generator extracts the b glyph and the accent component actually used by the font’s ă, then applies the same uniform scale to both. It preserves their original contours.

Use the standalone symbol only for thumbnail contexts: browser tabs and Home Screen icons. App headers, sign-in, proposal review, public pages, and email headers use the original plain `bună.` text. Do not place the symbol beside that text. The React `Wordmark` component and the browser verification enforce this separation.

The master files are `public/brand/buna-logo.svg` and `public/brand/buna-icon.svg`. The wordmark uses outlines from the bundled Figtree Bold face. The font license is available in `public/figtree-license.txt`. `scripts/create-brand-assets.py` extracts the exact font paths for both the mark and wordmark.

PNG exports provide the email logo, a 32-pixel browser icon, and a 180-pixel Apple touch icon. These files are browser renders of the master SVG artwork through `scripts/render-brand-assets.mjs`. The Apple export has an opaque yellow background.

To regenerate the vector and raster files:

```sh
python3 -m venv /tmp/buna-brand-tools
/tmp/buna-brand-tools/bin/pip install fonttools brotli
/tmp/buna-brand-tools/bin/python scripts/create-brand-assets.py
node scripts/render-brand-assets.mjs
```

The application build uses the committed assets and does not need Python. `CHROME_EXECUTABLE` can select a Chrome installation for raster exports and browser verification. With the disposable preview running, `npm run verify:brand` checks asset responses, visible logos, header fit, public pages, proposal review, and the email template. It does not send email or change calendar events.

The icon direction is under review in `.impeccable/arena-logo/`. The full b-plus-wordmark exports remain earlier design references and are not used in current headers or emails. The Arena proposal will remain separate from production until the direction is settled with Snir.
