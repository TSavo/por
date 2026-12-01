# Checkpoint: native dialogs and helpers (audit items 5-7)

Kept apart from the root `checkpoint.md`, which other threads are writing at the same time.
Audit: project files `map-notes/bolted-on-ui-audit.md`.

## Plan (2026-12-01)

1. **Item 6, dialogs** (own PR). `#original-files-restart` and `#storage-error` are browser
   `<dialog>`s with web buttons. Make them native message boxes inside `#play`, over the game's text
   window, in the game font: paper text and a command line such as `Restart the game? Yes No`
   (green commands, first letter lit, keys Y/N, Enter and Escape). Classic and Enhanced both.
   Update `tools/web/check-play.mjs` (it reads `.open`).
2. **Item 5, Code wheel** (own PR if anything is off). Check the controls and labels of
   `#code-wheel` and the boot wheel use the game font and a native command line.
3. **Item 7, character helpers** (own PR if anything is off). MaX, Fix, paladin powers, weapon
   controls, spell plan/info, `#max-character-status`, `#party-refusal`.

## Status

(updated as work lands)
