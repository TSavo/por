# Curse of the Azure Bonds takes the library's export (#404)

Run 2026-12-01 in the cloud container: DOSBox 0.74-3 under Xvfb, Curse of the Azure Bonds DOS v1.3
(GOG, por-assets `curse/gog-1.3`, copied to a scratch folder), keys sent with `dosbox-keys.sh`.

Into Curse's save folder (`C:\SAVE\`, the third line of CURSE.CFG) went exactly what the library's
cUrse > Save gives (PR #509; `check-roster-library` asserts these bytes equal the roster's files):
`THRENDER.CHA`, `THRENDER.SPC` and `BAKSHI.CHA`, `BAKSHI.SPC`, from the GOG 1.3 Pool party (CHRDATA1, CHRDATA2).

1. Party menu, Add, "Add from where? Curse Pool Hillsfar Exit": Pool lists BAKSHI and THRENDER GRONE
   (`curse-add-pool-list.png`).
2. Add takes BAKSHI (Cleric/Fighter/Magic-User): in the party with HP 7, AC 10 (no items)
   (`curse-party-bakshi.png`), then THRENDER GRONE (`curse-party-both.png`).
3. View THRENDER GRONE (`curse-view-thrender.png`): male dwarf fighter, level 1, 32 experience, 11 hit
   points kept; Platinum 300 and nothing carried; THAC0 19, AC 7 and movement rebuilt by Curse; status
   Okay. As the library's preview says.

The start-up translation-wheel question was answered with a guess and Curse went on to its menu.
Nothing of Curse is in this repository; the run needs the player's own copy.
