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

## Panels at the game's text size (2026-12-01)
- Audit after the library rebuild: the save list (#402), a character's Record (#399) and the shop's
  buyer line (#407) used the Enhanced controls' small 1.65cqw text without letter-spacing. They now
  share the library's rule in enhanced-controls.css: the game's 40-column grid size (2.55cqw / 3cqw,
  letter-spacing .3em), headings at that size. The save list's copy lines wrap, indented, inside the
  frame (no sideways scroll).
- Left as it is: the equipment line under the Items and Buy lists (#406, #407) stays at the smaller
  size, since at the grid size it would cover a full list's rows.
