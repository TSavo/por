# Quick save checkpoint (#513)

Done 2026-12-01.

- F5 (Enhanced): `:quick-save`. The runner allows it only at the exploring prompt outside a fight
  (`quickSaveOffered`, the same place the game's Encamp > Save is). boot-translated runs snapshotSave in
  a copy of memory for the home slot's letter (A without one) and keeps it as `save:quick`
  (tools/save-slots.ts quickSave). Slots A-J are untouched. A failed write keeps the earlier one.
- F8: if play went on since a save, a native "Quick load: lose play since saving? Yes No" line; then the
  page reloads, and at "Load Saved Game" sends `:quick-load` (arms the quick save under its letter:
  saves.get/partyFiles return it until that load finishes), then L and the letter: the game's own Load.
- The Save and Load panels show "Quick save (F8): party · place · time".
- tools/verify-quick-save.mjs: refused at Camp, saved at exploring, reloaded in a new game to the same
  square; a quick save made at once after is the same bytes (party files, and the game file before its
  text buffers at 0x32e0).

Chrome check (2026-12-02): tools/web/check-quick-load.mjs (`npm run verify:quick-load`) on the web build
(tools/web/serve.ts): import slot H, load it, F5, turn, F8, Y; the page restarts and loads the quick save
to the same square and facing. Packaged (2026-12-02): tools/web/check-packaged-quick-load.mjs passes in the
staged Linux app; evidence in qa/electron-quick-load-*/.
