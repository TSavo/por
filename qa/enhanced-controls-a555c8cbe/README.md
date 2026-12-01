# Native-pane Enhanced controls

Captured from the running GOG 1.3 browser game at source commit a555c8cbe, with the shared control stylesheet applied. The source-specified Game Web Font and Enhanced presentation attribute were asserted before capture.

The expanded plan replaces the native upper-right party pane. Bounds relative to the game are left 0.4301, top 0.0413 and bottom 0.6396. The narrator pane and original command row remain unobscured. The collapsed title sits below the party list and above the coordinates.

The test verifies Return and Escape collapse the host view, focus returns to its summary, and the native frame sequence is unchanged. It scrolls to the lower spells and back, checks the overflow-only More indicator, compares every visible Ready/Queued/Usual value to the backend frame, and checks occupied slot totals. Cure Light Wounds has four ready copies in the captured state.

Run POR_SPELL_PLAN_PAGE=1 node tools/web/check-fix.mjs --shots /tmp/por-controls-style-v4, setting POR_GAMEDATA to the GOG 1.3 directory. The same check exercises focused F10 and preparation count keyboard behavior.

Earlier packaged screenshots in qa/electron-qol-3b88882dc show the previous generic controls. These new captures establish native-pane layout and typography. Final packaged Electron and the other feature panel captures are the integration owner's next verification.
