# Checkpoint: native Settings panel (audit item 3)

## Plan
- Move `#settings` from above the game into `#play`, placed like the journal and the map (inside the
  rope frame, `inset: 4% 2.5% 8%`), in the game font with paper text and green commands.
- Rows read like the game: `Master: 8` with a segmented meter (still a range input, so arrow keys and
  the tests' `#audio-master` keep working), `Mute: Yes/No`, hardware as a native-styled choice.
- Saves and original files become `Saves: Import` / `Files: Choose Restore Stop` command lines; the
  folder picker stays the system dialog.
- A `Settings: Exit` command line closes it (Escape still closes it). Keep every control id the
  checks use (`#audio-*`, `#save-import*`, `#original-files*`, `#combat-code-status`).
- Styles inline in `tools/play.html` beside the map's (a new stylesheet would need wiring into the
  runner, the web build and Electron packaging).

## Status
Done. `#settings` now sits in `#play` (z-index 6), rows `Classic sound / Master / Effects / Narration / Mute`,
`Saves: Import`, `Files: Choose Restore Stop`, `Settings: Exit`. Opening focuses the first row; Exit or
Escape returns focus to the game. Volume step is now 0.1 (ten segments). Screenshots in
`docs/screenshots/settings/`.

## Next steps
- Audit items still open in other threads: header strip (1, 2), Moonsea map (4), dialogs (6).
- Once the header strip lands, `#audio-toggle` may move; the panel itself does not depend on it.
