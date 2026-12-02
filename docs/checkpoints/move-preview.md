# Combat movement preview (#408, first milestone: read-only reachability)

## The game's step rules (1.3 addresses; the first release in brackets)
- The Move loop is slice 8 09df (09c3), the combatant's far pointer at bp+0xa. Each direction key:
  1. the step probe, slice 31 0cb9 (slice 32 0cb9), `(combatant far, direction, occupant far, terrain far)`,
     looks at every cell of the footprint moved one step: another combatant there is the occupant (the
     key attacks it), and the terrain is the costliest one under the footprint (0 = edge: flee prompt);
  2. refused ("too far") when `terrainCost[terrain*4]` (ds:0x2744, 0x2758) is more than the moves left
     (combat record +0x108 -> +6, in half-moves);
  3. slice 13 08b2: free attacks from enemies the step leaves;
  4. slice 13 0712: the step costs 2, or 3 on a diagonal (odd direction); if that is more than is left,
     the moves are set to 0 and the combatant stays put.
- Direction deltas: ds:0x2736 / 0x273f (0x274a / 0x2753), signed, direction 0 north, clockwise.
- The first release's `data.terrainCost` binding was 0x26de, which no 1.0 code reads; it is 0x2758.

## The preview
- `tools/move-preview.ts`: at a key wait inside the Move loop, a cheapest-first search from the
  combatant's square. For each square it moves the combatant's location bytes in a copy of memory and
  calls the native probe for all 8 directions, applying rules 2 and 4. The live CPU is never written.
- Frame field `movePreview { cells, viewportOrigin, moves, from }`; `POR_MOVE_PREVIEW=off` turns it off.
- The page tints the reachable squares on the battlefield canvas (the spell preview's) and says
  "Reachable this turn: N squares · Leaving an enemy still draws its free attack".
- Not predicted: free attacks (rule 3) and what they do, clouds or effects a step sets off.

## Checks
- `npm run verify:move-preview`: a real fight from the spell-aim fixture; at a party member's Move the
  preview is non-empty, and each step the game then takes lands on a previewed square, costing 2 or 3.
  Then `tools/web/check-move-preview.mjs` in Chrome: the tinted squares and the line at Move, a step
  onto a previewed square. Screenshots in docs/screenshots/move-preview.

## Walking to a selected square (2026-12-01)
- The preview also gives `via`, the square each cell's cheapest route steps from. Selecting a tinted
  square (mouse) makes the page send one direction key per step of that route, the same keys a
  player presses (up, pageup, right, pagedown, down, end, left, home for directions 0-7).
- Before each step the page checks it is on the route's square and that the rest of the route is
  still in the game's current preview; after it, that the game put the combatant on the next square.
  Anything else (an attack, a free attack that ends the Move, a prompt, the turn's end), Escape or
  F10 stops the walk. Free attacks happen exactly as they would for the same keys pressed by hand.
- The Chrome check selects a square three steps away and sees one native key per step.

## Routes that draw fewer free attacks (2026-12-01)
- The step's free attacks (slice 13 08b2) compare the game's list of adjacent enemies (1.3 START.EXE
  2fd3 = 00ba:2433, filling ds:0x6de4; 1.0 slice 25 246d via 010a:00c0, ds:0x6cd7) before and after
  the step. The search asks that list in its memory copy for each square and, between routes leaving
  the same moves, keeps the one that leaves fewer enemies' reach. Reachability is unchanged.

## Go to from the keyboard (2026-12-01)
- G at Move (Enhanced, preview shown) puts a cursor on the combatant's square. The step keys (arrows,
  Home, End, PageUp, PageDown) move it over the 7 by 7 squares in view; they are caught before the
  game sees them. Enter walks to the cursor exactly as a click does (same route, same checks); an
  unreachable square says so and stays. Escape or G puts the cursor away. The cursor goes when the
  preview does.
- The Chrome check walks two steps with G, the keys and Enter (no key reaches the game until Enter,
  then one per step), then the click walk as before.

## Equivalence (2026-12-01)
- `tools/web/check-move-preview.mjs` records the POR_KEY commands both preview walks sent, replays them
  by hand in a fresh game from the same save, and asserts the same square, moves left and screen.

## Cursor beyond the view (2026-12-01)
- The G cursor's step keys now reach every square the preview lists, beyond the 7 by 7 in view
  (`cursorBounds`: the view and the preview's squares). Outside the view it rides the view's edge as a
  dashed square, and the line reads "Go to: 1 west beyond the view, ..." (`beyondView`). Enter walks
  there by the same route and checks as a click. The game's view recentres as the combatant moves.
- The Chrome check, in a fresh game, moves the cursor to the nearest reachable square outside the view
  (22,12, 1 west), sees no key reach the game, and Enter walks there. Screenshot
  combat-move-beyond-view.png.

## Clouds (2026-12-01)
- Plan: Stinking Cloud writes terrain 0x1e into the arena (visible on the battlefield). The search marks
  reachable cloud squares (the probe's terrain under the footprint) unless the combatant has one of the
  effects the game's AI step lets cross clouds (`cloudProtection` in tools/ai-routing.ts). Between
  routes that leave the same moves, the one entering fewer cloud squares wins, before the fewer free
  attacks rule. Reachability is unchanged.
- Page: cloud squares are tinted yellow, and the line adds "N in a cloud, marked yellow; routes keep out
  of clouds where they can".
- Check: `tools/verify-move-clouds.ts` (hand-built arena, the game's own probe; shipped data, 1.3 and
  1.0): the cloud square is reachable and marked, an equal-cost route avoids it, a cheaper route
  through it is kept, memory untouched. Red without the tie-break, green with it.

## Next steps
- (Done 2026-12-01, at the runner) `tools/verify-move-cloud-fight.mjs`: in the spell-aim fight a party
  member casts Stinking Cloud with the game's Aim and Target; the next member's Move marks the cloud's
  reachable squares, all of them squares the cast covered. Passes on game/ and 1.3.
- 2026-12-02: that check had started failing on main: the fight now puts the first kobold's cloud wholly
  on combatants' squares (kobolds and a party member), which no one can enter, so nothing is marked (the
  preview is right). It now uses the game's Next to an enemy in range whose cloud covers a free floor
  square (frame.battlefield). In Chrome, `tools/web/check-move-cloud.mjs` (`verify:move-cloud-page`,
  also last in `verify:move-preview`) does the same, falling back to the game's Manual aim and the step
  keys when no enemy fits; at Move the line counts the cloud squares and the canvas draws each in yellow.
  Screenshot docs/screenshots/move-preview/combat-move-cloud.png.
- Packaged: `tools/web/check-packaged-features.mjs` shows the reachable squares in the staged Linux app
  (qa/electron-features-*), and G, the step keys and Enter walk to a square two steps away there.

## Stopping and refusing (2026-12-01)
- Escape during a walk now stops it and is swallowed: the game's own Escape at Move would end the move
  too. F10 stops it and still changes the presentation.
- `tools/web/check-move-preview.mjs` adds, in Chrome: a square the preview does not list sends no key and
  changes nothing; Escape mid-walk stops after whole native steps, on the route, one square per key,
  with no Escape reaching the game and the combatant still at Move; selecting the square again walks the
  rest; F10 mid-walk stops it the same way. Passes on game/ (port data) and on the first release
  (POR_GAME_SOURCE=original POR_GAMEDATA=../por-assets/pool).
- Hasted or slowed actors and large footprints need nothing of the page: the walk follows the game's
  own preview (its moves and footprint), and the routing check covers hasted steps (#494).

## Reach on hand-built arenas (2026-12-01)
- `tools/verify-move-reach.ts` (first in `verify:move-preview`), the game's own step probe on both
  releases: a straight step costs 2 half-moves and a diagonal 3; walls and other combatants' squares are
  never reached, a square behind a wall is reached around it (not with too few moves); 1, 6, 12 and 24
  half-moves reach 0, 28, 104 and 355 squares (slowed less, hasted more); a 2 by 2 creature does not pass
  a one-square gap a man-sized one does; asking never changes memory.
- With this, #408's acceptance list is covered: same keys by hand and by walk (Chrome), terrain and
  diagonals, walls, occupied squares, large footprints, haste and slow, clouds, interrupted walks
  (Escape, F10, a step the game refuses), unreachable squares, no state change from the preview, both
  data sources, Chrome and packaged Electron, screenshots and traces.
