# Character library (#404, first part)

Started 2026-12-01. Decision (Sir, through the coordinator): roster only. The library lists only
characters the game itself put on the roster; nothing copies a character out of a campaign save.

## Done
- `tools/save-slots.ts`: the roster record (`save:roster`) keeps `provenance` per `SAVE\NAME.CHA`:
  when the game wrote it and which release (`gameVersion()`), set in boot-translated's roster write.
  `rosterLibrary(base)` lists the roster as the game reads it (`mountRoster`), each character with
  its native files (.CHA, .ITM, .SPC) as exact base64, name, race and class levels. Read only.
- `live-input.ts`: frame field `rosterLibrary` while the game's "Add a character" list waits for a key,
  Enhanced only.
- Page: `tools/roster-library.mjs` and `#roster-library` (game font, right of the game's own list,
  which still works). Each row: name, classes and levels, where it came from, Export. Export saves
  `NAME.por-character.json`: `{ format: "por-character", version: 1, name, file, savedAt?, release?,
  files }`, the files byte for byte.
- Checks (`npm run verify:roster-library`): `tools/verify-roster-library.mjs` (runner: the list matches
  the game's, Classic sends none, looking writes nothing, Remove stamps when and the release) and
  `tools/web/check-roster-library.mjs` (Chrome: rows, Export's bytes, the game's Add beside it).

## What each character carries (#400, option A, 2026-12-01)
- Each row says what the character carries ("Carries: Dagger, 4 Darts, Leather Armor"), read from its
  native .ITM (63-byte records). The name is the one the game itself last wrote in the record, so
  nothing identification hides is shown; its Ready-list Yes/No and count can be stale, so they are
  dropped and a stack's count is the record's quantity (+0x39). This makes the roster usable as the
  original's own vault: Trade items to a character, Remove it, and see them here before Add.
- `verify:roster-library` checks one name per record on every row.

## Next steps
- Import of an exported file back to the roster needs a rule against duplication (a character already
  in a party or on the roster); hold until that is decided.
- Packaged: `tools/web/check-packaged-features.mjs` downloads an Export in the staged Linux app and
  checks its files (qa/electron-features-*). Electron's save dialog itself is not driven.
- Curse of the Azure Bonds export (issue stage 3) after verifying its import rules.
