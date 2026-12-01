# Mouse play checkpoint (#514)

Done 2026-12-01 (first pass).

- tools/mouse-play.mjs reads the frame's text: the command line's words (key = the letter the game draws
  in the highlight colour, else the first capital), rows marked with one key letter (the start menu),
  highlighted lists (two or more glyphs in colour 15; "Name AC HP" is a heading), the 3D view (cells
  1-15). play.js sends the keys through sendToGameInTurn; lists move with Home/End, the original's keys.
- Right-click: Escape. Wheel: Home/End on a list. #mouse-word outlines the hovered word.
- tools/web/check-mouse-play.mjs checks each click's key in the runner's POR_KEY trace.

Next: replay evidence for character creation, a shop and a fight by mouse alone; packaged Electron.
