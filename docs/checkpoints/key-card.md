# Key card checkpoint (#516)

Done 2026-12-01. tools/key-card.mjs holds one table per kind of screen (`when` reads the command line and
the frame); play.js opens #key-card on F1 with the tables that apply; no key or poll reaches the game
while it is open. tools/verify-key-card.mjs fails when play.js binds a key (event.key, its lower case,
event.code) the card does not list: add a line to tools/key-card.mjs with every new binding.
