# Character More Info (#398)

Started 2026-12-01. Branch `claude/project-thread-f4pkmm-more-info`.

## Plan (first slice: experience and training)

On the Enhanced View sheet, a native line in the game font (like the paladin's `Heal Cure` line,
`tools/paladin-powers.ts`) gives, for each of the character's classes, its level, the experience for
the next level and whether the character can train now, using the game's own rule. Later slices:
thief skills, Turn Undead by undead type, effects with durations, level drain.

## Research so far

- Character record (0x11d bytes, `.SAV` in a slot's party): name Pascal string at 0; class levels one
  byte each at 0x96 (cleric, druid, fighter, paladin, ranger, magic-user, thief, monk); **experience is
  a 32-bit value at 0xac** (seen in the trainer: ovl16 0x2b9a/0x2ba3 compares `[rec+0xae]:[rec+0xac]`).
  Fixture walk-grishnak-inn/after H: AELAR 2225, BRENNAN 4004, CURATE 11954.
- Experience table: `data.classExperience` (1.0 0x4013, 1.3 0x409b), 14 dwords (0x38 bytes) a class;
  entry L is the experience for level L; 0 or -1 closes the class (see installClassRules).
- The trainer's eligibility test is ovl16 0x2add-0x2c5a (1.0 numbering): before comparing experience
  it closes some race/class/level cases, some by a stat byte at record +0x10 (17/18 thresholds:
  probably the racial level limits by strength), and a flag at ds:0x466e. Multiclass characters
  compare the one total against each class's table. Training bits per class at ds:0x5f2.
- To be faithful the line must reuse this rule, not restate tabletop limits: either call the original
  routine (callOriginal, as paladin-powers does) if it can run without side effects, or translate
  exactly that block and check it against the routine on both 1.0 and 1.3 for every race/class/level.

## Superseded next steps (done below)

1. Find the routine's entry and arguments (the function containing 0x2add in ovl16, and its 1.3
   address); check whether it is pure.
2. Runner: `characterProgress(cpu)` when the menu starts with `VIEW:`; send `characterInfo` in frames.
3. Page: a native line on the sheet; Chrome check from the H fixture; both data sources.

## Done, part 1 (2026-12-01)

- The trainer is ovl16 2997 (1.0) / 29ae (1.3); the eligibility code is identical in both builds.
  It prints and writes experience, so it is not called: `tools/character-progress.ts` mirrors its
  test exactly (race limits, next-level table entry, free-training flag `data.freeTraining`
  1.0 0x466e / 1.3 0x470c). `npx tsx tools/verify-character-progress.ts` checks the race limits.
- `live-input.ts` sends `characterProgress` on frames at the `VIEW:` menu; `play.js` shows
  `Next level: Fighter 2 at 2,001, ready to train; Magic-User 2 at 2,501, 276 to go` in the game font
  on the sheet's blank row under Level/Exp (`#character-progress`).
- `npm run verify:character-progress` (Chrome) passes on the shipped data. Screenshot in
  docs/screenshots/more-info/.

## Done, part 2: thief skills

- The game keeps a thief's eight skills on the record at +0x77..+0x7e (PP, OL, F/RT, MS, HS, HN, CW,
  RL), written by ovl23 0333 from thief level (+0x9c), race and DEX tables (1.0 0x3c6b/0x3cb3/0x3cc6,
  1.3 0x3cf3/0x3d3b/0x3d4e) and tested by ovl14 0544 and ovl03 1624. The sheet shows those bytes.
- `verify:character-progress` views all 7 fixture members from Camp: only FINN (thief) gets the line,
  equal to his record bytes. Screenshot docs/screenshots/more-info/view-thief-skills.png.

## Done, part 3: Turn Undead

- ovl13 116a (both builds): column = cleric level 1-8, 9 for 9-13, 10 above; score =
  table[type * 10 + column] (`data.turnUndead`, 1.0 0x45b, 1.3 0x447, identical bytes); a 1d20 roll
  >= |score| succeeds; score <= 0 destroys. Undead type is the monster record's +0x76: 1 skeleton,
  2 zombie, 3 ghoul, 5 wight, 7 wraith, 8 mummy/giant skeleton, 9 spectre/juju zombie, 10 vampire
  (4 shadow and 6 ghast are only in the table). The line shows the types the game has.
- `verify:character-progress` checks ELSPETH (3), DORIAN (1), CURATE (4) against the literal table,
  on the shipped data and on the 1.0 GOG files (POR_GAMEDATA=por-assets/pool); next level and thief
  lines pass there too.

## Done, part 4: effects

- Effects are the record's list at +0x7f (nodes: type, time word, data, flag, next far), the layout
  Add Effect makes. Names: the first spell or item (ids 1-67, `spellInfo`) whose table byte 10 is the
  type. Unnamed types (elves' innate effects, the paladin's timers) are left out. Time 0 = lasting;
  other times are not shown as countdowns because their unit is not yet confirmed.
- `npx tsx tools/verify-character-progress.ts` builds a list in memory and checks names/order/lasting
  on game/ and the 1.0 files. Chrome check: no fixture sheet shows a line (only innate effects);
  docs/screenshots/more-info/view-effects-placement.png shows the line's place with sample text.

## Done, part 5: effect durations

- The unit is the game minute: slice 20 proc 0000 (time advance, args amount and unit) multiplies by
  the table at ds:0x363a ([10, 10, 6, 24, 30, ...], so unit 2 is 10 minutes, unit 3 an hour, unit 4
  a day) and takes each step off every effect node's time word. The sheet shows the minutes left
  ("Bless (6 min)", "2 h 10 min", "3 days"), the longest when a name appears twice; time 0 stays
  "lasting". The unit test checks Bless at 6 minutes.

## Level drain (2026-12-01)
- Energy drain is ovl12 2122 (both builds): per level taken it adds one to the record's +0x74 and
  keeps the hit points lost in +0x75. Training (ovl16 2f48) and slice 22 2c43 take one level off the
  count. `characterProgress().drained` is +0x74; the sheet's Effects line ends "Drained N levels".
- `npx tsx tools/verify-character-progress.ts` checks the count on both builds.
- The Curate's record ships with 0xff in +0x74 and +0x75. Counts above 13 (the class tables' last
  level) are blanks, not drains, so the sheet no longer reads "Drained 255 levels". Found by the 1.3
  Chrome check.

## Next steps

- Packaged Electron: the Next level line passes in the staged Linux app
  (tools/web/check-packaged-features.mjs, qa/electron-features-1c3a8e053). The Turn and thief lines are
  not checked there.

## Saving throws and attacks (#521, 2026-12-01)
- The saving throw is slice 24 0d63 (0d61 in 1.0): d20 (1 fails, 20 saves) + record +0x101 + the caller's
  bonus into data.saveRoll, then the record's effects (slice 24 02fa/02e2, event 0xc, kind in
  data.saveKind) add theirs; it saves when record +0x6d + kind <= the total. +0x6d..+0x71 are written by
  slice 23 0255 (best of each class's table). Attacks: record +0xa1 in half attacks (2, or 3 for 3/2).
- tools/character-saves.ts shows +0x6d+kind less +0x101 less the effects' bonus, which it gets by running
  02fa in a copy of memory. `#character-saves` sits in the blank row between the class and STR.
- `npx tsx tools/verify-character-saves.ts` forces the d20 in copies and finds the least roll the game's
  routine saves with, for the 7 fixture members (with their .SPC innate effects) and edge cases; equal on
  1.3 and on the 1.0 files. The Chrome check (check-character-progress) asserts the line for each member.
- Not shown: a caller's own bonus (a spell's or a monster's modifier), which belongs to the attack, not
  the character.

## Ready to train on the party list (#522, 2026-12-01)
- `classProgress`/`readyToTrain` in tools/character-progress.ts are the sheet's trainer test alone. The
  runner sends `readyToTrain` (names) at Enhanced prompts outside a fight (POR_READY_MARK=off stops it).
- tools/ready-mark.mjs finds those names on the highlighted list (mouse-play's highlightedList) and play.js
  draws their glyphs in colour 13, never a glyph already in the highlight colour 15.
- `node tools/verify-ready-mark.mjs` (slot H of walk-grishnak-inn): six of seven are ready, the sheet agrees
  for all seven, and the highlighted member is never recoloured.
