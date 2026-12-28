# BidBeacon Lantern

The dashboard keeps the light and dark marks and the adaptive SVG favicon in
`src/dashboard/public`. This folder contains the matching wordmarks, monochrome
marks, app tile and simplified small-size artwork. The animated desktop header
is a separate illustration.

Run `bun run brand:icon` with librsvg and ImageMagick installed to rebuild the
committed raster assets. Use `bun run brand:icon -- --out /tmp/icon` to compare
a fresh render without replacing them.

- `mark-small.svg` supplies the 16 and 32 px favicons. Keep the SVG favicon in
  sync with it, including the dark palette.
- The full mark supplies the 48 px ICO image and the 128 px MCP icon at
  `/icon.png`, which must stay below 64 KiB.
- `app-icon.svg` supplies the 180 px Apple touch icon.
