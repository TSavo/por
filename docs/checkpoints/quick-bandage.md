# Quick-mode bandaging (#403, first part)

## The game's pieces (1.3; first release in brackets)
- A combatant's turn, slice 8 01f6 (01e4): Quick (+0x10f) set runs the computer's turn, slice 9 000f
  (both), the same procedure monsters take; otherwise the player's menu (slice 8 031a).
- Done's Bandage, slice 8 0fff (0fe9), `(doIt)`: walks the party list (ds:0x5d96, next at +0x104); a
  member of team 0, combat +0x13 clear, status 5 (dying) is found; with doIt the first one becomes
  status 4, its combat +0xe is cleared and "<name> is bandaged" is shown. Returns whether one was dying.
  It needs no adjacency. Done then ends the turn with START.EXE 31d7 (in the first release slice 25 266d, reached through stub 010a:00ca), `(combatant far)`.
- The original never bandages on a Quick turn.

## Enhanced seam
- `tools/quick-bandage.ts` wraps slice 9 000f. Only when the page's presentation is Enhanced
  (`POR_QUICK_BANDAGE=off` disables it), in battle, for a party member on Quick whose status is Okay:
  if Bandage(0) finds someone dying, it runs Bandage(1) and the turn-ending routine, exactly the Done
  menu's choice, and skips the computer's turn. Otherwise the native turn runs unchanged.
- `POR_TRACE_BANDAGE=1` prints `POR_QUICK_BANDAGE` to stderr each time. The engine also always prints
  `POR_QUICK_BANDAGE <segment>:<offset>` (the bandaging member) on its own output, which the page ignores:
  the bandage line passes between the page's frames and does not go through the text routine, so the
  desktop check reads this line from the engine worker.

## Checks
- `npm run verify:quick-bandage`: spell-aim fixture, everyone on Quick, one member dying. Classic: no
  bandage (the original). Enhanced: a Quick member bandages.
- `tools/web/check-packaged-features.mjs` (packaged Electron): the same fight imported as slot C, run
  by itself on Quick; passes (qa/electron-features-1c3a8e053).

## Next steps
- Combat routing around obstacles for computer-run combatants (#403's other half).

## Ineligible members (2026-12-01)
- `verify:quick-bandage` also runs the fight with a dead member (status 6). It is never bandaged while
  dead. The engine's bandage line now names who the game's own Bandage took, and `POR_TRACE_BANDAGE=2`
  prints the party's status at each computer-run turn.
- Found on the way: the game's own damage routine (START.EXE 2e3c) makes a dead body dying (status 5)
  again when a blow takes it less than 10 below zero. Only then does the native Bandage find it. That is
  the original's rule, kept as it is.
- Bandage needs no adjacency in the original (it walks the whole party list), so "unreachable" does not
  arise: range is the native one.
