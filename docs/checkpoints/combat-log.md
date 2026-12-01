# Combat log checkpoint (#512)

Done 2026-12-01.

- Engine: tools/combat-log.ts keeps the fight's reports by round. Reports are taken where live-input
  already takes each new report for the page (capturePresentationDelay), plus at prompts. Rounds count
  the combat loop's call at slice 8 00b3 (1.3) / 00aa (1.0), `code.combatRound`. A fight's start
  (battleBegins) empties it. Sent as `combatLog` in Enhanced frames while fighting. POR_COMBAT_LOG=off
  stops it.
- Page: #combat-log panel (tools/play.html), tools/combat-log-panel.mjs, F7 opens; no key and no poll
  reaches the game while open. Settings "Combat log" row (localStorage por.combat-log.v1).
- Checks: tools/verify-combat-log.mjs (the same fight with and without the log ends identically),
  tools/web/check-combat-log.mjs (Chrome). npm run verify:combat-log.

Next: Guarding is only logged when the panel shows it at a prompt; the game prints it with no pause.
