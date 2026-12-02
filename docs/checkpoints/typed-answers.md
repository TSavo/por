# Typed-answer reminders (#528)

Done. The 20 INPUT STRING sites (ECL opcode 0x10) check: OHLO (ECL2), SAMOSUD/SHESTNI and LUX x2
(ECL4 Sokal), HARASH and TYRANTHRAXUS (guards, ECL2/ECL5), RHODIA (gate, ECL5), NOKNOK (runes, ECL7),
SAVIOR (lizard men, ECL8), and one giants' trick with no word. tools/typed-answers.ts reads the words
from the running script right after the prompt (data.eclCursor, the buffer at eclCode) and shows those
whose telling event is in the journal: commission-ohlo, sokal-departure, sokal-parchment,
valjevo-password-list (new lead), castle-hedge-gate-password, tyranthraxus-signature (new lead),
river-pump-prisoners-freed. LUX and NOKNOK are never shown. Setting: options word "typed-answers".
Checks: `npm run verify:typed-answers`.
