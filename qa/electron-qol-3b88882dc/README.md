# Packaged Electron QoL acceptance

Built and tested the local Linux release folder from production commit 3b88882dc974220f277ca104f4d95ac5ee8becce. The release archive was generated with npm run release:pack -- linux. Its SHA-256 is recorded in runtime.json. The cached official Electron 45.4.1 ZIP was reused and verified against its release checksums. The archive remains in the local dist directory.

The test launched the actual staged executable with no POR_LOOSE_DIR override. Its page loaded from por://localhost with cross-origin isolation enabled. An isolated QA profile imported the normal guide-party-slums-first-training save through Settings. The native game loaded H. The test selected DORIAN's Long Sword and Short Bow through the HTML controls, edited a usual Cure Light Wounds plan, and opened the journal bestiary. It saved I, terminated the Electron process, launched it again with the same profile, and loaded I. Both weapon designations and the usual spell count survived. The test then walked to the Training Hall, selected DORIAN for the duel and clicked Fire, which opened native Aim with the Short Bow.

DORIAN is the fixture's original male half-elf Cleric/Fighter/Magic-User. No caster data was edited for this test. The displayed native capacity is three level-one cleric spells and one level-one magic-user spell. The plan panel's character field was DORIAN both before saving and after loading.

The committed script tools/web/check-packaged-qol.mjs takes POR_PACKAGED_APP as the executable path and POR_QA_OUTPUT as its evidence directory. Run it under xvfb-run on Battleaxe. It creates a private profile unless POR_QA_PROFILE names one. The script uses --headless, --mute-audio and --no-sandbox for this controlled Xvfb run. This evidence covers the unpacked release folder and shared Electron game runtime. It does not assert installer behavior, desktop audio listening, purchased bestiary lore or later production commits.

## Screenshots

- spell-plan.png shows the expanded preparation table with the native menu visible below.
- reloaded-spell-plan.png captures the normal collapsed panel after the process restart.
- bestiary.png shows the journal's empty bestiary after scrolling to it.
- fire.png shows the designated weapons and Fire and Melee controls in actual combat.
- fire-aim.png shows the native Aim menu with the Short Bow active.
- journal.png captures the journal before scrolling.
