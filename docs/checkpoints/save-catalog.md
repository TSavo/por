# Save catalog (#402)

Started 2026-12-01. Branch `claude/project-thread-f4pkmm-saves`.

## Plan (stage 1 of the issue)

Slots keep the real save time and the party's area; Enhanced lists the slots beside the game's own
Save/Load prompts in the game font; a row only presses that slot's letter at the native prompt.

## Done (2026-12-01)

- `tools/save-slots.ts`: `savedAt` (Date.now()) and `place` ({ area }, ECL global 0x49f2, read in
  boot-translated `savedPlace()`) on each save; `catalog()` gives A-J with party names from the slot's
  CHRDAT?n.SAV files. Older slots list their party only.
- `live-input.ts` sends `saveCatalog` on frames whose menu is SAVE/LOAD WHICH GAME.
- `tools/save-catalog.mjs` + `#save-catalog` in play.html: Load lists the slots the game offers;
  Save lists A-J with Empty ones. Place names from the geography model, else area number.
- `npm run verify:save-catalog` (Chrome) passes. Screenshots docs/screenshots/save-catalog/.

## Next steps (issue stages 2-4)

- Overwrite backups with Restore; optional descriptions; autosaves at proven safe boundaries;
  managed slots beyond A-J. Electron File menu uses the same prompts, so it gets the list too
  (not yet checked packaged).
