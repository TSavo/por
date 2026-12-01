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

## Stage 2 done (2026-12-01): overwrite backups and Restore

- The overwritten save is kept inside the slot record (`save:E` -> `backup`), so every resource
  provider (disk, IndexedDB, http) stores it with no new ids, in one write. One backup per slot.
- Load shows an "Earlier: ..." line with Restore (`:restore-save X`, validated in play-session against
  the catalog). Restore swaps slot and backup, so pressing it twice gets the later save back.
- A Load serves the slot's own DAT file from the slot store (dos.ts read hook), so a restored save is
  what loads, never the game's older copy in memory.
- `npm run verify:save-catalog` covers save, overwrite, Restore, then Load to the first position.

## Descriptions done (2026-12-01)
- `Slot.description` (40 printable characters). `describe(letter, text)` rewrites only the slot record
  (empty clears it). A new save over the slot starts without one, and the backup keeps its own.
- `:describe-save X text` is validated in play-session against the catalog (occupied slots only).
- save-catalog.mjs: a Name command on every saved row; the description is typed in place in the game
  font (`Name E: … Keep Exit`). Keys there never reach the game's prompt.
- `npm run verify:save-catalog` names E at Load, and checks the row and E.json. After Restore, the
  name is on E's backup.

## Copies of saves (stage 4, managed saves, 2026-12-01)
- A slot record keeps up to 5 `copies` (whole saves without backup, each with `keptAt`), so every
  resource provider stores them with no new ids. A new save over the slot and the backup Restore keep
  them. A sixth Copy is refused; nothing is ever dropped silently. Unreadable copies are skipped.
- Restore on a copy swaps it with the slot's save in one write of the record: the copy goes in the
  slot, the save that was there becomes that copy. The game then loads the slot by its own letter,
  so no new letters or file names are needed. Forget lets a copy go, at the player's word.
- Commands `:copy-save X`, `:restore-copy X N`, `:forget-copy X N`, validated in play-session against
  the catalog. Page: Copy on each saved row; "Copy kept <when>: ..." lines with Restore (Load) and Forget.
- `npm run verify:save-copies` (records) and `npm run verify:save-catalog` (Chrome, a third session).

## Next steps (issue stages 3-4)

- Autosaves at proven safe boundaries;
  managed slots beyond A-J. Electron File menu uses the same prompts, so it gets the list too
  (not yet checked packaged).
