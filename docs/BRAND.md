# Bună logo assets

The thumbnail is the complete lowercase **ă** from Figtree Regular 400, in charcoal on yellow. It is the final letter of Bună, retaining its native Romanian spelling mark. The two-round Arena review selected its lighter outline for legibility at small sizes.

Use the standalone symbol only for thumbnail contexts: browser tabs and Home Screen icons. App headers, sign-in, proposal review, public pages, and email headers use the original plain `bună.` text. Do not place the symbol beside that text. The React `Wordmark` component and the browser verification enforce this separation.

The active master is `public/brand/buna-icon.svg`. Its exact source outline, font checksum, generator and review are in `.impeccable/arena-logo/`. The font license is in `public/figtree-license.txt`. `scripts/create-brand-assets.py` reproduces the approved icon and the retained historical full lockup.

Browser renders provide a 32-pixel favicon and an opaque 180-pixel Apple touch icon. The full b-plus-wordmark SVG and PNG remain earlier design references and are not used in current headers or emails.

To regenerate the vector and raster files:

```sh
python3 -m venv /tmp/buna-brand-tools
/tmp/buna-brand-tools/bin/pip install fonttools brotli
/tmp/buna-brand-tools/bin/python scripts/create-brand-assets.py
node scripts/render-brand-assets.mjs
```

The application build uses the committed assets and does not need Python. `CHROME_EXECUTABLE` can select a Chrome installation for raster exports and browser verification. With the disposable preview running, `npm run verify:brand` checks asset responses, visible logos, header fit, public pages, proposal review, and the email template. It does not send email or change calendar events.


Snir approved publishing the reviewed ă thumbnail on November 5, 2026. Icon links use the `abreve-2` version to refresh previously cached browser icons.
