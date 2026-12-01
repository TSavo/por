# Enhanced gameplay improvements

Tracks [#385](https://github.com/TSavo/por/issues/385), [#386](https://github.com/TSavo/por/issues/386), [#387](https://github.com/TSavo/por/issues/387) and [#388](https://github.com/TSavo/por/issues/388). All four features must work through the normal browser and Electron game page. Use translated procedures and verified native rules wherever they implement an operation. Keep generated translations untouched.

## Shared behavior

New controls appear in Enhanced. Classic menus keep their original commands. Persistent character rules and equipment remain valid across F10. Existing saves load with empty enhancement metadata. Enhancement metadata must travel with the selected save slot and roster where appropriate. Loading another slot must replace its metadata, including clearing it for an older slot.

Use stable character identity from the native record rather than party order. Validate commands against the current frame and native game state. Opening, cancelling and inspecting a panel must not advance time, consume ammunition or spells, alter dice, or spend a combat turn. Native actions retain their normal costs. New spoken game responses use the approved narrator and committed recordings with transcript verification.

## Spell plans — [#385](https://github.com/TSavo/por/issues/385)

Each caster has one editable usual plan, with counts per spell. Show ready, queued, usual and remaining slots by casting class and spell level. Store the plan with the character and selected save. Restore usual spells and automatic replenishment at Rest add missing copies as pending native memorization. Preserve already ready and queued exceptions. Never duplicate a pending copy or exceed available slots, spell availability, or 21 record entries.

For three first-level slots, Bless ready, one Cure queued, and a usual plan of three Cures, queue exactly one more Cure. Repeat the operation without further change. Use the original preparation clock, rest and interruption paths. Fix may temporarily select healing spells and must restore the preparation state as its current implementation does.

The coordinator owns spell-plan logic, shared save schema and final integration.

## Spell information and previews — [#386](https://github.com/TSavo/por/issues/386)

Spell selection, preparation and spell-bearing items expose a concise summary and full Info view. Describe actual game range, area, duration, saves and restrictions. Determine item spell identity through native data. Avoid revealing unidentified item properties.

Preview affected cells and ally/enemy counts before committing an area spell. Include native Lightning Bolt and Javelin paths, wall interactions and target eligibility. Derive preview geometry from native resolution or verified equivalent calculations. Inspection must preserve state and random number generation. Compare preview cells with actual resolved effects in representative combat replays.

The feature owner owns new spell information/preview modules and targeted UI additions.

## Bestiary — [#387](https://github.com/TSavo/por/issues/387)

Create a journal entry on an actual encounter. Reveal only observed properties and explicitly purchased lore. Record sightings and observations with the party. A first encounter must not reveal every engine statistic. Present observed attacks and defenses with their evidence.

The existing fortune teller in the Slums offers lore for a quoted fee of 20 gold pieces, deducts money once and reveals the purchased information. Failed or cancelled purchases change neither knowledge nor money. Persist knowledge with save/load and clear on loading a different or older slot.

The feature owner owns new bestiary modules and journal/purchase UI additions. Coordinate save metadata signatures with the coordinator.

## Weapon readiness and Fire — [#388](https://github.com/TSavo/por/issues/388)

Designate one legal melee weapon and one legal missile weapon. Fire uses native range, ammunition, attacks and turn costs. Only the active weapon supplies combat effects. Hands and shields must reflect the active weapon, including two-handed bows. Reject illegal or unavailable equipment and recover when an item is dropped, traded, exhausted or destroyed. Never grant a free attack or retain incompatible bonuses.

Persist selections without changing DOS record layouts. Existing characters need no migration. Verify ranger bow-to-sword behavior, exhausted ammunition, shield interactions, combat turns, F10 and save/load.

The feature owner owns new weapon-selection logic and combat control additions. Coordinate save metadata with the coordinator.

## Delivery and verification

Each owner claims its GitHub issue and works in a separate RAM checkout on Battleaxe. Shared dependencies are /dev/shm/por-class-deps/node_modules. Read AGENTS.md. Commit and push regularly. Publish a draft PR with feature scope and remaining acceptance items. Send integration commits to the coordinator; do not merge into main independently.

Coordinate edits to tools/live-input.ts, tools/play-session.ts, tools/play.js and tools/play.html before touching a shared region. Prefer feature modules with small explicit integration hooks. The coordinator resolves shared-file integration.

Provide focused native and gameplay regressions, with failing baseline evidence and passing evidence from shipped game data and GOG 1.3. Cover real Chrome interactions and shared Electron page/runtime entry points. Run typecheck and syntax checks. Report any unverified requirement explicitly. Final completion requires main integration and issue closure with evidence.
