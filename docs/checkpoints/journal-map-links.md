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
