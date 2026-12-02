# Temple Repair (#526)

Done. The temple's Heal list (slice 4 09d7 in 1.3) dispatches row 0 Cure Blindness (1000, effect 0x21),
1 Cure Disease (1000, an effect in the table at ds:0x113+1..6, 0x111 in 1.0), 2-4 Cure Light/Serious/
Critical Wounds (100/350/600, no test), 5 (1000, effect 0x37), 6 Raise Dead (5500, status 6 or 1),
7 Remove Curse (3500, effect 0x24 or a cursed item: only the effect is used here), 8 Stone to Flesh
(2000, status 7). Each asks "anyway" when the test fails (0x13) and charges through 0xbf. Raise Dead
has no survival roll in this release.

tools/temple-care.ts gives the frame's templeCare at the temple menu; tools/temple-repair.mjs plans and
presses the keys (End to the member, h, End to the row, h, y, e) for both the page and the checks.
A purchase that changes nothing (not enough money) is skipped. Checks: `npm run verify:temple-repair`
(runner, sokal-six-fighters H: 2 Raise Dead and 12 Cure Light Wounds, 12,200 gp, Theurgist refused)
and `npm run check:temple-repair` (Chrome).
