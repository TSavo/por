# Checkpoint

## Current task: automap notes editor (#396)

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

### Status

- [ ] 1 Data  - [ ] 2 Command  - [ ] 3 Page  - [ ] 4 Checks  - [ ] 5 Credits and PR
