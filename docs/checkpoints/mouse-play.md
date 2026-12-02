# Mouse play checkpoint (#514)

Done 2026-12-01 (first pass).

- tools/mouse-play.mjs reads the frame's text: the command line's words (key = the letter the game draws
  in the highlight colour, else the first capital), rows marked with one key letter (the start menu),
  highlighted lists (two or more glyphs in colour 15; "Name AC HP" is a heading), the 3D view (cells
  1-15). play.js sends the keys through sendToGameInTurn; lists move with Home/End, the original's keys.
- Right-click: Escape. Wheel: Home/End on a list. #mouse-word outlines the hovered word.
- tools/web/check-mouse-play.mjs checks each click's key in the runner's POR_KEY trace.

2026-12-02, a fight by mouse alone: tools/web/check-mouse-fight.mjs (npm verify:mouse-fight, also in
verify:mouse-play) loads the thrown-axe fixture and wins its kobold fight with clicks only (Load, B, a step,
Quick per member, No at Continue Battle, Exit at the treasure): 13 clicks, 13 keys, no other key. It found
two gaps, fixed in tools/mouse-play.mjs: "Press <enter>/<return> to continue" had no clickable choice (a
click on "Press" sent p); now the line is one word, Enter, and a click anywhere on the game sends Enter
there. And "View:Items Trade Drop Exit" read "View:Items" as one word (key v); a word now ends at a colon.
Screenshots docs/screenshots/mouse-play/mouse-fight-*.png.
2026-12-02, a shop by mouse alone: tools/web/check-mouse-shop.mjs (npm verify:mouse-shop, in verify:mouse-play;
helpers in tools/web/mouse-clicks.mjs): from slot A at New Phlan's silver shop door, Load, A, turns and a
step, Yes to the greeting, Pool, Buy, a click on the Silver Dagger's row (End x5), Buy, Exit, View, Items
(the dagger is there), Exit and No back out: 20 keys, all from clicks. Screenshots mouse-shop-*.png.
Next: character creation by mouse alone; packaged Electron.
