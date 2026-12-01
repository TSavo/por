# Packaged Enhanced QoL acceptance — 3f95601e3

Source: `3f95601e308c362a74ac9966fa778daca30f42d8`.
Built with the actual `TMPDIR=/dev/shm npm run release:pack -- linux` path and cached official Electron 45.4.1. Local archive SHA-256: `62aea7cc805a693f556b568192455d2f1cf54f58ab83de6c8ebe30fd4696f6ce`.

The staged production executable served `por://localhost/`; no loose-directory override or dev server was used. Enhanced controls CSS returned 200 with `text/css; charset=utf-8`, matched its source exactly and attached under the packaged CSP. The app imported the tracked Training Hall fixture, remembered both DORIAN weapon designations and a usual Cure Light Wounds, saved slot I, fully exited/restarted and loaded the same enhancements. Fire opened native Short Bow Aim. Expanded plan scrolling exposed lower levels and removed the More cue at the bottom. Opening spell Info left the native input sequence unchanged.

Visual review: plan, Fire and journal use the shared native styling and leave native commands readable. This intermediate build still positions expanded Info over part of the header, fixed after this source.

One manual intervention was required in this run: after the Plan Return button focused its collapsed summary, native M was consumed. Focusing the game and pressing M continued the test. Root has accepted this as a UI defect to fix; this run does not certify that interaction. The clean final candidate run supersedes this intermediate evidence.

Xvfb/SwiftShader, `--headless --mute-audio --no-sandbox`; no installer/publication or audible narration assertion. `runtime.json` contains the observed controls and persistence metadata; screenshots show the actual packaged renderer.
