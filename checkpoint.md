# Checkpoint

## Current task: docs up to date and release candidate 1 (2026-12-02)

Branch `claude/project-thread-ro9kgf` (docs PR, then the version PR from the same branch). Plan:

1. CHANGELOG: inline credit (author, project, link) on every borrowed feature still missing one
   (#385-#388, #396-#398, #402, the Curse transfer); the closing credits section mirrors
   docs/FEATURE-CREDITS.md in full.
2. README "Less busywork": credits with links for the older features that have none.
3. docs/RELEASE-NOTES.md: framed as RC1, every author's project linked, missing older features added.
Done in the docs PR (#568, merged): steps 1-3. Step 4 in the version PR (#569, merged at 82f7c84d).

Blocked: cloud sessions cannot push tags or create releases (the proxy refuses both). Sir tags
`v0.1.0-rc.1` on 82f7c84d (or publishes it from the GitHub Releases page); release.yml then builds
the packages and writes the notes. Next: check the release run and its notes once the tag exists.

4. Version 0.1.0-rc.1 (package.json + lockfile), the title shows "v0.1 RC 1", CHANGELOG
   "Unreleased" becomes "0.1.0-rc.1". Merge, then tag v0.1.0-rc.1; release.yml publishes the
   prerelease with RELEASE-NOTES.md and FEATURE-CREDITS.md appended.

## Current task: CI `checks` job hangs in verify:arrow-menus (2026-12-01)

Branch `claude/project-thread-56pzl0`. Diagnosis from the GitHub job logs: on the self-hosted
runner Chrome sometimes fails to write DevToolsActivePort within 30 s. `openChrome` then throws
"Chrome did not start" but leaves the spawned Chrome running, so its child-process handle keeps
node alive; the check prints "1 failed" and then hangs until the 30-minute job timeout. With one
runner, that hang also queues every other run behind it.

Plan: openChrome kills Chrome and removes its profile when startup fails, fails fast if Chrome
exits early, reports Chrome's stderr, and retries startup once. check-play exits even if a handle
lingers. The arrow-menus step gets a 10-minute step timeout so a future hang fails fast.

Done: `tools/web/chrome-launch.mjs` (new) does the start, kill-on-failure, stderr report and one
retry; `chrome-check.mjs` uses it. Reproduced with a fake Chrome that never opens a port: old code
prints "1 failed" then hangs; new code exits in ~95 s with Chrome's stderr. Real run: all passed
in 2m21s. Next: if CI shows the new "Chrome did not start" report, its stderr says why the
runner's Chrome is slow to start (stale profiles, a Chrome update, load).

## Current task: native Moonsea travel map (bolted-on UI audit item 4)

Started 2026-12-01. Branch `claude/project-thread-pz2ldc`.

### Plan

1. Move `#travel-map` inside `#play` so it sits inside the game's rope frame like the journal and the
   automap (PR #409), in the game font, with the game's command row still visible under it.
2. Replace the web buttons ("Return to game", "Back to map") with a native command line:
   `Travel: Phlan Exit` on the painting, `Travel: Choose More Back Exit` on the Phlan list.
3. Phlan destinations become a native green list in the frame (Up/Down select, Enter or Choose
   travels); the `<details>` disclosure becomes the `More` command (entrances and ferry docks).
4. Update the Chrome checks that clicked `#phlan-approaches summary` or asserted the full-window map.
5. Screenshot, PR, run Chrome checks in the background, merge when green.

### Done (2026-12-01)

- `#travel-map` now lives inside `#play` (inset like the automap), class `enhanced-controls`, game font.
- Command line `Travel: Phlan Exit` on the painting; `Travel: Choose More Back Exit` on Phlan's list
  (C, M, B, E keys there; Up/Down move the highlight; Escape goes back, then exits).
- Phlan's destinations are a two-column green list replacing the painting; More reveals the entrances
  and ferry docks. The Valhingen marker label uses the game font.
- New check `npm run verify:travel-map` (tools/web/check-travel-map.mjs) from the committed
  middle-wilderness-patrols fixture; passes in Chrome. Screenshots in docs/screenshots/travel-map/.
- verify-slums-presentation.mjs: map asserted inside the frame; `#phlan-more` replaces the summary.

### Next steps

- Audit items 1-3, 5-7 are other threads. The hint line under the frame is item 2.

## Earlier task: automap notes editor (#396)

Started 2026-12-01. Branch `claude/project-thread-1w93l8`. Chosen by the owner from three open
feature issues (#396, #406, #398).

### Plan

1. **Data (tools/automap.ts).** Add an optional `note` (longer text) beside each cell's `label`.
   Bounds: label 40 characters, note 400 characters, printable ASCII; notes keep line breaks
   (at most 8 lines). Add `annotate(target, label, note)` that works on any *explored* cell of the
   party's current area and floor, not only the party's tile. Unknown cells refuse. `label()` stays
   as the Mark-location shortcut. `cleanFloor` keeps notes; older saves without notes load as before.
   Markers and entrances are never touched by annotation.
2. **Command.** New runner command `:map-note X Y <label>|<note>` with both texts URI-encoded,
   validated in `tools/play-session.ts` (exploration only, current frame) and handled in
   `tools/live-input.ts` against the current mapped area/floor. The 64-byte /key body limit is raised
   only for a well-formed `:map-note` (`tools/browser-play.ts`).
3. **Page (tools/play.js, tools/play.html).** Small module `tools/play-map-notes.js` for the editor
   logic, to keep play.js from growing: click an explored square (or arrow keys + Enter on the
   map) to select it; a dashed selection square distinct from the party arrow; a game-styled
   panel with Label and Note fields, Save, Remove and Cancel. Escape cancels. Mark location opens
   the same panel for the party's tile instead of `window.prompt`. Notes show as a tooltip
   (`<title>`) and a small note glyph on the map.
4. **Checks.** Extend `tools/verify-automap.ts` (annotate, bounds, unknown cells, floors kept apart,
   markers survive removal, save round trip). New Chrome check `tools/web/check-map-notes.mjs`
   (`npm run verify:map-notes`) from a fixture save: select, edit, cancel, remove, save/load, F10.
5. Credits in CHANGELOG.md and docs/FEATURE-CREDITS.md. PR for review; do not merge.

### Status (2026-12-01)

Done, on the branch, PR open for review:
- `tools/automap.ts`: `note` field, `cleanNote`, `annotate()` for any explored square of a map/floor.
- `tools/map-note-command.ts`: the `:map-note X Y LABEL NOTE` command (URI-encoded, tolerant of the
  runner trimming trailing spaces). Validated in `play-session.ts`, applied in `live-input.ts`;
  `browser-play.ts` accepts its longer body.
- `tools/map-notes.mjs` (page module, served like held-portrait-loops) + small hooks in `play.js`:
  click or arrow-select a square (arrows select only while the map itself has focus), Enter edits,
  Mark location edits the party's square (no more `window.prompt`). Editor styled in
  `enhanced-controls.css` like the Enhanced journal: game font, paper text, green commands.
- Checks: `npx tsx tools/verify-automap.ts` passes on shipped data and GOG 1.3.
  `npm run verify:map-notes` (Chrome, fixture slot H) covers click/unexplored/typing/Escape/save/
  arrows/Mark/Remove/F10/save and reload. Run with `POR_CHROME` pointing at Chrome.
- Credits in CHANGELOG.md and docs/FEATURE-CREDITS.md. Screenshots in docs/screenshots/map-notes/.

- Owner rule (2026-12-01): nothing may look bolted on; new AND old features must look native.
  So the whole map screen moved inside `#play` (inside the rope frame, like the journal), uses the
  game font everywhere (SVG labels too), and its controls are a native `Map: Local Region Atlas Mark
  Exit` command line. The note editor is part of that pane: `Label:`/`Note:` input lines and a
  `Note: Save Remove Exit` line that replaces the map's command line while editing.

### Next steps
- Audit done (project files: map-notes/bolted-on-ui-audit.md). Each item gets its own thread and PR.
  Items 1-2 done in PR #410: in Enhanced the page header is a native command strip above the frame
  (title hidden visually) and the status line a native strip below it (enhanced-controls.css).
  Next: items 3-7 (Settings pane, Moonsea map + Phlan destinations, browser dialogs, code wheel,
  character helpers), one PR each.
- (Original note) Audit the other existing features for bolted-on UI (page header buttons Settings/Journal/Map/
  Enhanced display, settings panel, code wheel frame, original-files dialog, etc.) and list them
  for the owner.
- Packaged Electron check of the editor (`check-packaged-qol.mjs` pattern) not yet run.

## Native Settings panel (audit item 3)

Branch `claude/project-thread-virqqz`, PR #412. Settings moved inside the game frame with native rows
and a `Settings: Exit` line. Plan, status and next steps: `docs/checkpoints/native-settings.md`.

## Journal and map links (#397)

Branch `claude/project-thread-f4pkmm`. Plan, status and next steps: `docs/checkpoints/journal-map-links.md`.

## Character More Info (#398)

Branch `claude/project-thread-f4pkmm-more-info`. Research and plan: `docs/checkpoints/character-more-info.md`.

## Save catalog (#402)

Plan, status and next steps: `docs/checkpoints/save-catalog.md`.
