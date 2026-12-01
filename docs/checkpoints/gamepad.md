# Gamepad checkpoint (#515)

Done 2026-12-01. tools/gamepad.mjs polls navigator.getGamepads each frame (Enhanced, page visible) and
play.js turns each newly pressed button into that key's keydown on the focused element (a focused button
takes A as a click). Map: d-pad/stick arrows, A Enter, B Escape, LB Home, RB End, Start Settings.
browser-play.ts now serves any page module listed in tools/web/static-files.ts (no per-file route needed).
Check: tools/web/check-gamepad.mjs with a stand-in pad.
Next: the pad's key card goes in the command keys page (#516).
