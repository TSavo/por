# Journal and map links (#397)

Started 2026-12-01. Branch `claude/project-thread-f4pkmm`.

## Plan

1. **Data (tools/automap.ts).** A journal marker remembers the lead ids it was stamped for
   (`leads?: string[]`, at most 16 ids of `a-z0-9-`). `mark(kind, position, leadId)` adds the id to an
   existing journal marker on the same square. Old saves (markers without ids) load unchanged and
   simply have no links.
2. **Runner (tools/boot-translated.ts).** `noteNewJournalLeads` passes each new lead's id.
3. **Journal (tools/play.js).** A lead whose id is on a discovered marker gets a native `Map` command
   beside Track. It closes the journal and opens the Local map of that area and floor with the square
   selected. Viewing another area's map hides the party arrow; nothing about undiscovered squares
   is shown (only squares the party stood on when it learned the lead).
4. **Map.** When the selected square holds linked leads, their titles show on a line under the map
   and the Map command line gains `Journal`, which opens the journal with those leads marked.
5. **Checks.** Extend `tools/verify-automap.ts` (lead ids stored, merged, cleaned, survive save) and a
   Chrome check `tools/web/check-journal-map.mjs` from a fixture save.
6. Credits (Gold Box Companion, OpenGoldBox as inspiration), CHANGELOG, screenshots, PR, merge.

Later (not this PR): area-only clues and explicit quest locations, Atlas plate links.

## Done (2026-12-01)

- `tools/automap.ts`: journal markers keep `leads` (cleaned, max 16); `mark(kind, position, leadId)`
  adds a lead to an existing journal marker. Older saves load unchanged. `boot-translated.ts` passes ids.
- `tools/automap-leads.ts`: the runner sends `leads` (id to title, only leads the journal holds) with
  each `POR_AUTOMAP`, so the map can name a square's leads without the journal open.
- `tools/journal-map-links.mjs` (page module) + hooks in `play.js`: journal `Map` command beside Track;
  `mapFocus` shows another area's/floor's Local map (no party arrow, no Mark, no note editing there);
  `Learned here: ...` line and `Journal` command on the Map line for a selected linked square; the
  journal marks those leads with the objective's gold bar and focuses the first.
- Checks: `npx tsx tools/verify-automap.ts` passes on game/ and GOG 1.3. New Chrome check
  `npm run verify:journal-map` passes; `verify:map-notes` re-run. Screenshots in
  docs/screenshots/journal-map/.

## Next steps

- (Done 2026-12-01) Area clues: a council commission's lead offers Region when a place where it is
  done (`commissionPlaces` in journal-map-links.mjs, from the areas whose scripts mark the objective in
  the restoration audit) is discovered and drawn on the Region map. Region closes the journal and
  opens the Region map with that place ringed (`regionFocus`, cleared when the map closes). An
  undiscovered place gives no Region, so nothing new is revealed. `verify:journal-map` checks Sokal
  Keep and Slums offered, the auction (Podal Plaza undiscovered) not.
- (Done 2026-12-01) Errands the journal files as commissions also map to their places: records (Mendor's
  Library), textile (Cadorna Textile House), ohlo (the Slums), bottle (Kobold Caves), bottle-vampire
  (Valhingen Graveyard); the river adds Yarash's island (22), since the pyramid's lower level is not drawn.
- (Done 2026-12-01) Atlas beside Map: a linked lead whose place has an illustrated plate offers Atlas,
  which closes the journal and opens the map's Atlas view on that plate (`atlasPlate`: the floor's own
  plate, else the area's; the same rule the Atlas view uses). `verify:journal-map` checks it.
- (Done 2026-12-01) Lead titles are also sent again when the adventure log takes a message and the
  linked leads changed (`setJournalStamp`, a message count), so a commission turned in shows done
  without waiting for the map to change.
- Packaged Electron check not yet run.

Merged 2026-12-01 as PR #417. Found on the way and fixed in PR #418: a lost `}` in
enhanced-controls.css had disabled the native header and status strips (#410) on main.
