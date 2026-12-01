# Restoring Phlan (#401)

- 2026-12-01: audit and matrix in docs/design/phlan-restoration.md; the commission table (ECL 0x4aa6 + N,
  254 done, 255 reported) and every read and write by area in docs/design/phlan-restoration-flags.txt
  (tools/restoration-flags.py). Same triggers on 1.0, 1.3 and game/.
- R1 done 2026-12-01: `tools/reclaimed-places.ts` reads the reclaiming commissions (Slums, Sokal Keep,
  Kovel Mansion, the graveyard, Stojanow Gate, the castle, the Temple of Bane, Lizardman Keep, the kobold
  caves) and lists their areas once a commission is 255; the runner sends `reclaimed` with
  `POR_AUTOMAP`. The Region map marks those places "Reclaimed" (gold outline), and an Atlas plate says
  "Reclaimed for the council: ...". Checks: `npm run verify:reclaimed-places` (unit on both releases,
  mapping checked against the audit; Chrome from campaign slot F, Sokal Keep reported).
- R2 done 2026-12-01: a turned-in commission's journal lead quotes the clerk's own report line
  (`clerkWords` in src/runtime/commission-journal.ts, from the report routines of ECL3 block 8) instead
  of "The council acknowledged the result." Screenshots of R1 in docs/screenshots/reclaimed-places.
- Next: R3 to R6 wait for art; R6 (restored
  temple) needs an owner decision.
