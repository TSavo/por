# Packaged Electron: newer Enhanced features

Built with `npm run release:pack -- linux` from d039065b3 (the map Picture and Auto Join at menus with
View included), and tested on the staged executable `dist/stage/linux/pool-of-radiance-0.1.0-beta.4/pool-of-radiance`
with no POR_LOOSE_DIR override, a private profile, under `xvfb-run` with `--no-sandbox`, on the
shipped data. Script: `tools/web/check-packaged-features.mjs` (`POR_PACKAGED_APP`, `POR_QA_OUTPUT`).

Passed:
- Settings' save import (qa/fixtures/guide-party-new-phlan) and a restart;
- Settings: Autosave No until chosen, then Yes (settings-autosave.png);
- the map's Picture command hands the app a PNG of the Local map (map-new-phlan-discovered-map.png);
- loading A at the inn and walking into the Slums keeps an autosave in the app's own save store, and the
  game's Save prompt lists it on A's row (save-list-autosave.png).

Not covered: Electron's own save dialog for the picture (the check takes the PNG at the page), a full
app restart after the autosave.
