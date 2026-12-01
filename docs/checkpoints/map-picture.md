# Map picture (#396, optional PNG export)

Plan: a native `Picture` command on the map's `Map:` line (and P while the map is open) that saves the
Local or Region map as a PNG. Atlas plates are already pictures, so they get no Picture.

Done:
- `tools/map-picture.mjs`: copies each shape's computed style into a copy of `#automap-svg`, inlines the
  game font, draws it over the map's background on a canvas (via a data: URL, as the page's policy only
  allows data: images), and hands the browser `map-<title>.png`.
- Served by `tools/browser-play.ts` and `tools/web/static-files.ts` (browser build and packaged game).
- Check: `npm run verify:map-picture` (Chrome): the Local picture's size and colours (background, walls,
  party marker), P on Region, no Picture on Atlas, nothing sent to the game. Passes on the shipped data.

Next: run the check on 1.3 and in the Electron build (a download there opens Electron's save dialog).
