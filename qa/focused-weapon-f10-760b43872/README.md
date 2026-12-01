# Focused weapon controls and F10

Pinned runtime source: `760b43872fca54b4f67354dccd32bfc5a48f5ad6`.

`tools/web/check-weapons.mjs` now focuses each real weapon control before an Enhanced → Classic → Enhanced F10 round trip. It checks the melee and missile selectors in View, then enters the native Training Hall duel and checks the actual Fire and Melee buttons. Each round trip must preserve the native text buffer and designated weapon metadata.

Both sources passed all four controls (8/8 round trips):

- Shipped game: `POR_GAME_SOURCE=port POR_GAMEDATA=/home/tsavo/por-assets/gog-1.3/POOLRAD POR_CLASSIC_PICTURES=/home/tsavo/por-assets/pool TMPDIR=/dev/shm node tools/web/check-weapons.mjs`
- GOG 1.3: `POR_GAME_SOURCE=original POR_GAMEDATA=/home/tsavo/por-assets/gog-1.3/POOLRAD TMPDIR=/dev/shm node tools/web/check-weapons.mjs`

The shipped-source run supplies the optional first-release Classic pictures solely to enable the supported F10 path. Tests run in headless, muted Chrome on Battleaxe. The inherited startup check now waits for the publisher splash before sending game input. This is a targeted browser regression; the earlier actual packaged acceptance at `163fa21e9` remains separately documented.
