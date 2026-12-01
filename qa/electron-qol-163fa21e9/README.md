# Final packaged Enhanced QoL acceptance

Pinned runtime source: `163fa21e9ca2af7a34abcec219c1480244c9706e`.

Built with the real `TMPDIR=/dev/shm npm run release:pack -- linux` flow, reusing official cached Electron 45.4.1. Both release-package checks passed: committed game data (16 files) and package paths/links/41 Classic recordings. Archive SHA-256: `75ecb92706acdc59854967e11831fc153546fb57d29bd2e1a57205ca14b34fd0`.

The production staged executable ran at `por://localhost/`, with no development server or loose-directory override. The final autonomous run passed:

- Enhanced controls stylesheet: HTTP 200, `text/css; charset=utf-8`, exact source body, attached under the packaged CSP.
- Tracked Training Hall save import and both DORIAN melee/missile designations.
- Usual spell editing, expanded plan scrolling to lower levels, and More cue hiding at the bottom.
- Plan Return followed by native M opens Memorize without clicking or focusing the game. This verifies the prior summary-focus defect is fixed.
- Native selected-spell Info opens read-only: the game input sequence does not advance.
- Native Save I, full Electron process exit/restart, native Load I, and restoration of both weapon selections and the usual Cure Light Wounds count.
- Journal bestiary empty state and physical Fire control entering native Short Bow Aim.

Visual inspection of actual packaged screenshots confirmed readable native styling, intact frame/title geometry, clear native command/narrator rows, and the journal covering underlying party text. `runtime.json` contains observed state and the exact source. Screenshots include the plan at both scroll positions, expanded Info, the journal/bestiary, and Fire before/after Aim.

Scope: Linux under Xvfb/SwiftShader, `--headless --mute-audio --no-sandbox`. This verifies the production application shell and shared UI; it does not claim audible listening, installer/publication, or another platform's runtime. Native attack resource/turn rules and Classic switching are covered separately by the feature's both-source tests. No package binary is committed.
