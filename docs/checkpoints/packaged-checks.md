# Packaged Electron checks (2026-12-01)

The open issues ask for each feature in the packaged app as well as in Chrome. The staged Linux app
is driven over its DevTools port, with a private profile and the saves imported through Settings.

- `tools/web/packaged-game.mjs`: opens the staged app (`POR_PACKAGED_APP`), imports a saves folder,
  restarts, and collects the engine worker's lines: its reports (from the worker's messages) and its
  console's `POR_` traces (auto-attached to the worker over DevTools). `env` adds engine settings such as
  `POR_TRACE_ROUTE` to the worker's start message, as a launcher would. The app itself is unchanged.
- `tools/web/check-packaged-combat.mjs` (#403, #408): F10 there and back at a combat menu; Escape stops
  a Move walk after whole native steps; with everyone on Quick, the AI's steps follow routes at the
  game's half-move costs. Evidence: qa/electron-combat-a7e3e1124.
- `tools/web/check-packaged-map-items.mjs` (#396, #397, #398, #404, #406): journal Map and back; a map
  note saved with the game and shown after a restart; Next level and thief lines; Sort; roster Import.
  Evidence: qa/electron-map-items-a7e3e1124.
- `npm run verify:packaged` runs these and `check-packaged-features.mjs` (build first:
  `npm run release:pack -- linux`, then `POR_PACKAGED_APP=dist/stage/linux/pool-of-radiance-*/pool-of-radiance
  xvfb-run -a npm run verify:packaged`).
- `chrome-check.mjs`'s `command` takes an optional sessionId for an attached target.

- `tools/web/check-packaged-shop-saves.mjs` (#402, #407): a runner-made save at the silver shop door
  imported as A; the Load list's Copy, Restore on the copy and Forget; at Buy, the buyer's line and
  next bUyer through the game's own shop menu. Evidence: qa/electron-shop-saves.
