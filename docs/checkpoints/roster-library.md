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

## The vault round trip (#400, Sir chose "Roster as the vault", 2026-12-01)
- `tools/verify-roster-vault.mjs` (in `verify:roster-library`), at the runner with the game's own menus:
  a new party saved in camp (slot A); BROTHER SEAN removed at the training hall: the roster holds his
  record (money included) byte for byte and his items byte for byte; in another campaign Add brings him
  back and a camp save (slot B) holds the same items. Joining a party the game rewrites only memory links
  (+0xc8, +0x104, each item's +0x2a) and +0xbf; the check allows exactly those.
- Acceptance as the owner's choice reads it: no new service, so nothing to cancel half-way or refuse
  (Trade, Remove and Add are the game's own, with its own rules on cursed and readied items and
  capacity); the roster is the original's shared storage, so it is shared between campaigns by design.

## Import (2026-12-01)
- Rule (recommended on a decision card, taken while it waits): refuse a character already here. "Here"
  is any .CHA on the roster as the game reads it (listed, or in a party: the game keeps its file) and any
  record in a saved party, matched by name, race and +0x9e (the Record's key). A different character
  whose 8-letter file name is taken is refused too; nothing is overwritten.
- `tools/roster-import.ts` parses the Export file (`:roster-import <json>`, up to 8 KB through the session,
  the Node server and the worker) and decides; `save-slots` `addRosterFiles` writes the files and
  CHARLIST.TXT in one roster write; `mountDosFiles` (src/runtime/dos.ts) puts them on the running game's
  disk. The notice says "NAME joined the roster." or why not.
- Taken at the party menu only. Leaving the Add list the game rewrites CHARLIST.TXT from its own copy
  (create 3c), and opening the list reads the file (open 3d), so an import at the list would be lost.
  The library panel now also stands beside the party menu that offers Add (an empty roster opens no
  list). From the list the page presses Exit, imports, and presses Add again.
- Page: Import in the panel's title, a file chooser, and the answer under the title.
- Checks: `tools/verify-roster-import.mjs` (refused where exported; joins elsewhere byte for byte and
  survives the game's own rewrite of its list; a second import refused; a saved party's member refused;
  nothing taken at the Add list) and `check-roster-library.mjs` (Chrome: refusal, a new character joins
  and the reopened native list shows it). Screenshot docs/screenshots/roster-library/roster-import.png.

## Next steps
- Packaged: `tools/web/check-packaged-features.mjs` downloads an Export in the staged Linux app and
  checks its files (qa/electron-features-*). Electron's save dialog itself is not driven.
- Curse of the Azure Bonds export (issue stage 3) after verifying its import rules.

## Native rebuild (2026-12-01)

The coordinator flagged the panel as web-looking. It is now lines of game text at the game's own grid
size (2.55cqw, letter-spacing .3em; pinned in enhanced-controls.css, which otherwise set 1.65cqw), showing
only the character highlighted in the game's own Add list (the white row), with a `Library: Import eXport`
command line (I and X; the party menu has neither letter). check-roster-library follows the highlight.

## Curse of the Azure Bonds transfer (2026-12-01, issue stage 3)
- Finding (jjanow / OpenGoldBox at 63e72a9, MIT: docs/re/cotab-por-import.md, CotabPorImport.cs): Curse's own
  party menu Add, in Pool mode, scans its save folder for `*.cha` (285 bytes), reads `NAME.SPC`, and converts
  with its own rules (LoadChar tpov_00a1:22a0, conversion :14b3, then the item and class recalculations).
  Items are dropped, money becomes 300 platinum, memorized spells cleared (known spells 1-56 kept, 36
  forgotten), only effects {18, 26, 47, 48, 97, 107, 124} kept, abilities clamped to the race's limits,
  THAC0/saves/slots/thief skills rebuilt from Curse's own tables. NAME = the name without
  ` .*,?/\:;|`, 8 characters, upper case (root:61ea).
- So the faithful transfer is the character's own Pool files under that NAME; Curse converts them itself.
  `cUrse` (U) in the library previews those rules for the highlighted character; Save (S) hands over
  NAME.CHA and NAME.SPC byte for byte; Cancel (C, Escape) goes back. Nothing of Curse is needed or shipped.
- Not done here: OpenGoldBox's converter reads Curse's tables (race limits DS:3F88, THAC0 DS:3E3A, saves
  DS:45BE, ...) from the player's START.EXE; the values are not in its repository. A preview with the exact
  converted numbers needs that file.

## Checked in Curse itself (2026-12-01)
- DOSBox with Sir's Curse v1.3 (por-assets curse/gog-1.3): its Add > Pool lists the exported THRENDER and
  BAKSHI, takes both into the party, and View shows 300 platinum, no items, level/XP/HP kept. Evidence:
  qa/evidence/curse-transfer. #404 closed.
- Optional later: the exact converted numbers in the preview, by porting CotabPorImport (MIT, credit) and
  reading the player's START.EXE tables.
