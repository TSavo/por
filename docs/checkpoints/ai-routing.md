# Routing for computer-run combatants (#403, second part)

## The game's pieces (1.3; first release in brackets)
- The AI step, slice 9 07f2 (07e8), `(combatant far)`: with a locked target (combat +0x14 clear) it asks
  slice 13 263d (261b), `(actor far, target far)` → AL direction 0-7, which way the target lies.
- It then tries five directions around that one, in the order of the table at ds:0x2ae, row combat
  +0x15 (row 1: straight, left, two left, right, two right), through slice 9 0675: the step probe
  (slice 31 0cb9 / slice 32 0cb9) and the terrain cost against the moves left.
- Turning back counts in ds:0x443d (last direction ds:0x443c): the second time it drops its target,
  the third ends its moves. Behind a wall that is how a turn is wasted.
- The step probe reads the terrain at `data.combatArena` (+7, 50 by 25) and who stands where at
  `data.combatOccupancy` (ds:0x60db; 0x6039); footprints come from ds:0x2844 (size 4 is 2 by 2).

## Enhanced seam
- `tools/ai-routing.ts` wraps slice 13 263d, only for the call that returns into the AI step
  (`code.aiStepFacingReturn`). It answers with the first step of the cheapest route (2 half-moves, 3 on
  a diagonal) to a square next to the target, from the game's own probe in a copy of memory
  (`tools/combat-step-query.ts`, shared with the Move preview). The edge, walls (cost 255), terrain
  clouds (terrain 0x1e, which Stinking Cloud writes, slice 22 1ea9) and other combatants block. A
  combatant with one of the effects 0675 accepts (0x20, 0x1e, 0x6f, 0x7d; START.EXE 2d39 / slice 25
  21dc) may cross clouds, as the native step lets it. Row 1 is set so the chosen way is tried first.
- No route to the locked target (#403, third part): the first step toward the nearest enemy a route
  does reach, enemies as the game's adjacency list counts them (START.EXE 2f57: the other team by
  +0x10e). The lock is left as it is; next to an enemy, the game's own attack choice runs.
- No route at all: the game's own direction. Classic, or `POR_AI_ROUTING=off`: the game's own.
- `POR_TRACE_ROUTE=1` prints `POR_AI_ROUTE`; `=2` also a map around the route.

## Checks
- `npm run verify:ai-routing`: hand-built arenas on both releases (U-shaped wall, closed room, crowd,
  a one-square gap a 2 by 2 creature cannot take, a sealed-off target with another enemy reachable past
  an ally, a Stinking Cloud gone around, or crossed with protection); asking never changes memory.

## Remaining acceptance fixtures (2026-12-01)
- Costly terrain: the game's table gives every combat terrain (0-65) cost 1 or 255, on both releases,
  so a step costs 2 half-moves (3 diagonal) anywhere. The check asserts the table, and a route of one
  diagonal and two straight steps costs 7 (`routePlan`).
- Corpses: in a real fight (spell-aim fixture, every member on Quick, a temporary trace in routeDecision)
  every combatant at status 4, 5 or 6 had no square in `combatOccupancy`: the game takes the downed off
  the map at once. The fixture leaves a dead record off the map and the route crosses its square.
- Hasted or slowed: the step wrapper leaves 24 moves untouched, and with fewer than a step's moves the
  game's own step runs. Fleeing or no lock (combat +0x14): the AI step asks no way; the direction question
  asked from anywhere else gets the game's own answer.

## A real fight in Chrome (done, 2026-12-01)
- `tools/web/check-ai-routing-fight.mjs` (in `verify:ai-routing`): the spell-aim fixture's fight, loaded
  through the game's own Load and combat entry, fixed clock, POR_TRACE_ROUTE=1, every member on Quick.
  Enhanced: AI steps take a route's first step (POR_AI_ROUTE lines now name the actor's combat row);
  one combatant's consecutive steps land where the route pointed and spend 2 half-moves straight and 3
  diagonal. Baseline: Classic on the original's files, else POR_AI_ROUTING=off: no route is asked.
  F10 there and back at a combat menu sends no key and leaves the same screen.
- Evidence: qa/evidence/ai-routing-fight/{port,gog-1.3} (traces and screenshots). Passes on the port's
  data and on GOG 1.3.
- The fixture's arena is the Slums street fight, not a one-square passage; the passage case is the unit
  check's (the step wrapper and the wait).

## Next steps
- Packaged Electron: tools/web/check-packaged-combat.mjs (route trace through the worker's settings).

## Ally bottleneck (done, 2026-12-01)
- Native step (slice 9 07f2 / 07e8): before asking the way it checks the moves left (combat +6); none
  left goes to the native end of movement (0f56: the turn's end, as when the moves run out). Asked a
  way that allies block, it tries five directions and then wanders or drops its target.
- Plan: when no route reaches any enemy but one would with allies passable (each ally square costing
  extra), take that route's first step when it is free; when an ally stands on it, wait: wrap the step
  itself (a near call in slice 9, so the module's own table) and set the moves left to 0 before it
  runs, so the step takes the game's own no-moves path. Unit check with a stand-in step.
- Done: `routeDecision` searches again with allies passable (4 half-moves extra a square) when no
  route reaches an enemy; a free first square is the way, an ally's square means wait.
  `code.aiStep` is wrapped in `LoadedSlice.near` (the module's own table; `procs` may be a wrapper's
  copy). `verify:ai-routing` covers the passage (step up two squares, then wait) and the wrapper with a
  stand-in step on both releases. `POR_TRACE_ROUTE` prints `POR_AI_WAIT`.
