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
  (File > Load Game checked packaged, 2026-12-01).

## Stage 3 plan: autosave snapshots (2026-12-01)
- First prove a snapshot equals a native save. `tools/save-snapshot.ts` runs the game's own Save
  procedure (slice 17) in a copy of memory: its key reads (int 16) get the slot letter and No to Quit
  to DOS, its file calls (int 21) go to a capture, not the disk. The live game, dice and screen are
  untouched. A check saves natively and by snapshot from the same prompt and compares the files.
- Then: opt-in autosaves at the first exploring prompt after an area change, kept as a small ring
  beside the slots, restored into a slot through the existing overwrite backup.

## Stage 3a done (2026-12-01): snapshots equal the native save
- `tools/save-snapshot.ts` `snapshotSave(cpu, nativeSave, letter)`: the unwrapped slice 17 Save runs on a
  copy of the CPU. Key reads (int 16) are paced like a player: the slot's letter, then No if asked; a
  poll right after a read finds the buffer empty, because the game's read drains the key behind it.
  File calls (int 21) go to an in-memory capture; MkDir reports the folder exists; Get Time moves a
  hundredth per reading so the game's pauses end. Anything else throws, and the caller reports
  `POR_SNAPSHOT_FAILED` without touching the live game.
- The runner command `:snapshot-save X` (only with `POR_SNAPSHOT_OUT=dir`) writes the files there.
- `npm run verify:save-snapshot`: at Camp, the snapshot's 18 files equal the native save's, but for
  the slot letter and the stack residue after each party file name in the save's last block (natively
  that residue is the Camp menu's text). A snapshot taken while exploring loads back to the same
  screen: square, facing, time and party.

## Stage 3b done (2026-12-01): autosaves
- Settings > Game > `Autosave: No/Yes` (localStorage `por.autosave.v1`), sent as `X-POR-Autosave` on each
  key. The session tells the runner `:autosave on|off` when it changes, as it does for the presentation.
  `POR_AUTOSAVE=on` turns it on for runner checks. Enhanced only.
- live-input calls the boot's hook at each awaited exploring menu (city or overland), outside combat.
  The boot keys places by the running script block (`data.eclBlock`): New Phlan and the Slums share
  the 0x49f2 area value. The first prompt after a load or a save only notes the block. A new block makes
  a snapshot for the home slot (the slot last loaded or saved) and `saves.autosave()` keeps it.
- `autosave()` keeps it among the slot's copies with `auto: true`. There are at most 2 autosaves, and a
  full slot (5) drops its oldest autosave, never the player's copy. With 5 player copies, nothing is kept.
  Restore turns an autosave into the slot's save, and the save it replaces becomes an ordinary copy.
- Lists: "Autosave <when>: ..." (`.slot-autosave`) instead of "Copy kept".
- Checks: `npm run verify:save-copies` (the ring), `npm run verify:autosave`. The runner check passes on
  game/ and 1.3: one autosave on walking into the Slums, the slot untouched, and Restore loads it at
  the Slums square. The Chrome check covers the setting, the walk and the Save list line
  (docs/screenshots/autosave).
- Known: the lists name a place by the 0x49f2 area. At a new area's first prompt that value (and the
  shown square) can still be the place the party came from, so an autosave made on entering the Slums
  reads "New Phlan". The save itself is right: it loads at the Slums square.

## Before a fight (2026-12-01)
- Each safe prompt with autosaves on copies the CPU (memory and registers) into one reused `Cpu`.
  The first awaited key with gameState 5 after one that was not runs the snapshot from that copy,
  once per safe prompt (`POR_AUTOSAVE kept X block N before a fight`). The copy is marked `fight` and
  listed as "Autosave before a fight". Enhanced state (spell plans and so on) is the live one.
- `verify-autosave.mjs` also starts the spell-aim fixture's set fight: one autosave as it starts, none
  over the next turns, and Restore loads back to the exploring prompt before the step.

## Next steps
- (Done 2026-12-01) The place a save records goes through `arrivalArea(area, block)` (live-input's
  district-road arrivals table): on the first prompt after a road the record still names the district
  left, while the arrival's script runs. An autosave on entering the Slums now lists as the Slums.

## Packaged (2026-12-01)
- `tools/web/check-packaged-features.mjs` on the staged Linux app: Autosave set in Settings, the walk into
  the Slums keeps an autosave in the app's own save store, and the Save prompt lists it on A's row.
  Evidence in qa/electron-features-*.

## Live state untouched (2026-12-01)
- The runner hashes the live game's memory (dice, clock, the game's dispatch state) and registers before
  and after a snapshot: `POR_SNAPSHOT_STATE unchanged` with `:snapshot-save`, and
  `POR_AUTOSAVE_STATE unchanged` for each autosave when `POR_TRACE_AUTOSAVE` is set.
  `verify-save-snapshot` and `verify-autosave` (area and fight) assert it.

## Unreadable slots (2026-12-01)
- Before: one damaged slot file (cut short, empty, or not a save record) made `openSaveSlots` throw, and
  the game would not start. Now it is set aside: the runner logs `POR_SAVE_UNREADABLE <letter> <why>`,
  the catalog lists the row as "Unreadable: the file is damaged" (in the warning red, not chosen at
  Load), and the file is left as it was. A save over that letter keeps the old text, exactly, in the new
  record's `unreadable` field, through later saves too, so nothing is lost.
- Checks: `verify-save-copies.ts` (damaged, empty, not a save; the others open; the text kept) and
  `check-save-catalog.mjs` (a damaged J listed as Unreadable beside H). Screenshot
  docs/screenshots/save-catalog/load-catalog-unreadable.png.

## Failed writes (2026-12-01)
- Before: when the store could not write a slot (full or read-only disk), the error escaped the game's
  Save and the game stopped. Now the runner logs `POR_SAVE_FAILED <letter> <why>`, the status line says
  "Slot E could not be saved, so it still holds its earlier save. Free some space and save again.", and
  the game goes on at its own prompt. The disk store already writes a temporary file and renames it, so
  the slot's earlier record is whole.
- Check: `tools/verify-save-failure.mjs` (a folder where E.json would go): reported, the game goes on,
  H untouched, a save to D then works. Red before the fix ("The game stopped after e").
