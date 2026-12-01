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

## Next steps

1. Find the routine's entry and arguments (the function containing 0x2add in ovl16, and its 1.3
   address); check whether it is pure.
2. Runner: `characterProgress(cpu)` when the menu starts with `VIEW:`; send `characterInfo` in frames.
3. Page: a native line on the sheet; Chrome check from the H fixture; both data sources.
