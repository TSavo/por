# Packaged Electron: newer Enhanced features

Built with `npm run release:pack -- linux` from d039065b3 (the map Picture and Auto Join at menus with
View included), and tested on the staged executable `dist/stage/linux/pool-of-radiance-0.1.0-beta.4/pool-of-radiance`
with no POR_LOOSE_DIR override, a private profile, under `xvfb-run` with `--no-sandbox`, on the
shipped data. Script: `tools/web/check-packaged-features.mjs` (`POR_PACKAGED_APP`, `POR_QA_OUTPUT`).

Passed:
- Settings' save import (A from qa/fixtures/guide-party-new-phlan, H from walk-grishnak-inn with AELAR's
  arrows split 12 and 8, B the spell-aim fight) and a restart;
- the roster library beside the game's Add list: Export saves AELAR.por-character.json as a real
  download, holding the roster's native files exactly (roster-library.png). The roster is the guide
  party's files with CHARLIST.TXT listing them (the fixture's list is empty, the six being in A's party);
- More Info: View's Next level line for AELAR, "Next level: Fighter 2 at 2,001, ready to train;
  Magic-User 2 at 2,501, 276 to go" (view-next-level.png);
- Auto Join: loading H, Items lists one stack of 20 Arrows (items-joined.png);
- at Items the Long Sword's rules line, "Long Sword · Damage 1d8 man-sized, 1d12 large · One hand ·
  Weight 60" (items-long-sword.png), and View's Record page for AELAR (view-record.png);
- Move in B's fight shows the reachable squares (move-preview.png), and G, the step keys and Enter walk
  to a square two steps away along the previewed route (move-walked.png);
- Quick bandaging (#403): C is B's fight with every member on Quick and BAKSHI dying; with the fight
  left to run by itself, a Quick party member bandages BAKSHI with the game's own Bandage. That Bandage
  prints nothing on Quick, so the check reads the engine's `POR_QUICK_BANDAGE` line from the worker
  (quick-bandage.png, taken just after);
- Settings: Autosave No until chosen, then Yes (settings-autosave.png);
- the map's Picture command downloads a PNG of the Local map (map-new-phlan-discovered-map.png, the file
  the app saved);
- loading A at the inn and walking into the Slums keeps an autosave in the app's own save store; File >
  Load Game (what the app's menu runs) asks before leaving the game, restarts, and the game's Load prompt
  lists the autosave on A's row (save-list-autosave.png).

Downloads are saved straight to a folder (CDP Browser.setDownloadBehavior); a player sees Electron's
save dialog instead, which is not driven here. The page reload stands in for a full app restart.
