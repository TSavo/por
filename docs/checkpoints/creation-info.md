# Races at character creation checkpoint (#524)

2026-12-01. Creation is slice 16 056c (0559 in 1.0). After the rolls it moves abilities by age category
(thresholds data 0x3f31 + race*10) and then holds each inside the race's range: `data.raceAbilities`
(1.3 0x3da3, 1.0 0x3d1b), 16 bytes a race: STR min (m, f), max (m, f), exceptional max (m, f), then
min/max of INT, WIS, DEX, CON, CHA. No flat +1/-1 by race was found; races also get innate effects at
07a8 on. Level limits: `raceClosed` (the trainer) by STR 16/17/18, else the class table's last level.
tools/creation-info.ts sends `creationInfo` (all offered races, and the race Pick Class last read, from
class-rules' Pick Class hook) while the creation frame is up; tools/creation-panel.mjs words the
highlighted race (Pick Race) or the chosen race while a class row is highlighted (Pick Class).
Check: tools/verify-creation-info.mjs: every race's 12 rolls fall inside the ranges shown.
