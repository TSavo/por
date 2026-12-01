# Final staged Electron control smoke

Pinned compiled runtime source: `a7ec465b7d9bb382a8e06fc992d2d776f3e2312f`.

Built with `npm run release:build`. Reused the official Linux Electron stage from the successful `163fa21e9` release:pack run, replacing compiled `resources/app/{main.js,preload.cjs,package.json}` and the complete `resources/web/` directory exactly as installApp stages them. No development server or loose-directory override was used. The unchanged committed game/assets stayed in the stage; both package content checks passed. The old archive remains identified as 163fa21e9; no new archive or release is claimed here.

The actual `por://localhost/` application reported `v0.1 Beta 4 (a7ec465)` and passed the autonomous narrow smoke:

- Final served play.js and enhanced-controls.css matched dist/web byte for byte, with correct JavaScript/CSS MIME and the stylesheet attached under CSP.
- F10 from a focused weapon selector entered Classic and returned to Enhanced with both designations retained.
- Expanded Plan disappeared on native Magic Exit; Plan Return still allowed native Memorize input.
- Opening selected-spell Info did not advance native input. Journal hid Info and preview surfaces; returning left Info collapsed.

Served SHA-256 values are in runtime.json. The actual screenshots were visually inspected: native Camp shows no stale Plan overlay, Journal shows no spell surface, and the returned spell page keeps its native frame/title and commands readable.

Run via `tools/web/check-packaged-controls.mjs`, with POR_PACKAGED_APP naming the staged executable, POR_QA_SOURCE naming the SHA above, and POR_QA_ORIGINAL_FOLDER naming a valid optional GOG 1.3 folder. The driver seeds only its own isolated profile's documented original-files.json to enable Classic for the F10 check; it does not test the native folder picker. Headless/muted Electron runs under Xvfb/SwiftShader with --no-sandbox. Full Save/restart/Load/Fire acceptance remains documented separately at 163fa21e9.
