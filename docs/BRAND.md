# Bună logo assets

The logo pairs a custom lowercase **b** with an outlined **bună** wordmark. The counter inside the b forms a speech shape. Its curved accent repeats the breve on ă, connecting the mark to the Romanian name.

Use the full logo in app navigation, sign-in, proposal review, public information pages, and email headers. Use the standalone mark for browser and Home Screen icons. Charcoal artwork sits on the existing yellow or light backgrounds. Keep the original proportions and preserve the accent.

The master files are `public/brand/buna-logo.svg` and `public/brand/buna-icon.svg`. The wordmark uses outlines from the bundled Figtree Bold face. The font license is available in `public/figtree-license.txt`. The custom mark is authored as SVG paths in `scripts/create-brand-assets.py`.

PNG exports provide the email logo, a 32-pixel browser icon, and a 180-pixel Apple touch icon. These files are browser renders of the master SVG artwork through `scripts/render-brand-assets.mjs`. The Apple export has an opaque yellow background.

To regenerate the vector and raster files:

```sh
python3 -m venv /tmp/buna-brand-tools
/tmp/buna-brand-tools/bin/pip install fonttools brotli
/tmp/buna-brand-tools/bin/python scripts/create-brand-assets.py
node scripts/render-brand-assets.mjs
```

The application build uses the committed assets and does not need Python. `CHROME_EXECUTABLE` can select a Chrome installation for raster exports and browser verification. With the disposable preview running, `npm run verify:brand` checks asset responses, visible logos, header fit, public pages, proposal review, and the email template. It does not send email or change calendar events.
