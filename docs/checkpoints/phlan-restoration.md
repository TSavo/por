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
- Art list (2026-12-01, Sir: "you need to build the art list for the art agent"): five requests in
  qa/art-requests.json, listed at the top of docs/ART-WORKLIST.md: the river before and after (R3,
  scene illustrations on the game's own river text, area 0 a113 / a129), Atlas plate variants for the
  Slums cleared (R4), New Phlan liberated (R5) and the temple restored to Ilmater (R6). Dirten's farewell
  already has art (bane-dirten-farewell.png); R6 adds no words beyond his original line.
- R3 to R6 wired (2026-12-01, art from PR #500): the river pictures show on the game's own river text
  at New Phlan (1,0) (the script's cursor sits on its EXIT, a128 / a13f, and the instruction after,
  so the keys cover those too; the text picks barren or clean, as the original's 0x4ab3 >= 245 test
  does). Atlas plates take `variants` in src/maps/atlas.json, each shown once its place is reclaimed
  (R1's reader): Phlan with the Slums cleared (20), New Phlan liberated (castle, 7), the temple's
  interior to Ilmater (24). `tools/web/check-restoration-art.mjs` (in verify:reclaimed-places): a new
  party at the river sees the poisoned river; slot I (castle and Sokal Keep reported) shows the
  liberated New Phlan and the other plates unchanged. Screenshot docs/screenshots/restoration.
- Touch-ups asked of the art agent (PR #502): a gloomier poisoned river, a plainer Slums change.
