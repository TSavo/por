# A paladin at the New Phlan gate (#380)

Slot H of `qa/fixtures/guide-party-slums-first-training` (the guide's party at the gate to the
Slums, (0,4)), with ELSPETH, a human Lawful Good cleric there, and AELAR made paladins by hand
for the paladin's checks (`tools/verify-paladin.mjs`): class 3, no spells, 5,000 gold pieces each;
ELSPETH paladin level 7 with 175,001 experience (CotAB's eighth level), AELAR paladin level 8 with
999,999 (no ninth level: POR closes the paladin with the fighter at 8). Everything else is as the game saved it. `roster.json` is the source fixture's.

Two diseases are added to the saved effects (`.SPC`, 9-byte nodes: type, time, data, flag, next):
CAELUM has cause_disease_1 (0x22), for the paladin's Cure; AELAR, a paladin, has cause_disease_2
(0x2c), which a paladin's immunity takes off.
