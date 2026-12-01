# Restoring Phlan: audit and first milestone (#401)

Status: design only (2026-12-01). Nothing here changes the game yet. A change that alters campaign
behavior is marked **needs owner decision** and will not be built without one.

## How the original records the council's commissions

The council clerk (City Hall, `ECL3.DAX` block 8) keeps one byte per commission in the ECL globals
from `0x4aa6`. Index N runs from 0 to 25:

| Value | Meaning |
| --- | --- |
| 0 | Not done |
| 254 | Done in the field, not yet reported. The area's own script writes it when the objective falls. |
| 255 | Reported. The clerk writes it at `9f5a` (`SAVE TABLE 255, 0x4aa6, N`) after paying the reward, or at once for N > 22. |
| other | Progress inside a few commissions: the Slums counts cleared fights 1 to 25 (then 254); Zhentil 1 and 253 (packet given or taken); Bivant 1 and 128 (rescue failed); Podal Plaza 1 (offered). |

The clerk's report table (`9d63 ON GOSUB`) gives each N its meaning. Every read and write of the
table, by area, is in [phlan-restoration-flags.txt](phlan-restoration-flags.txt), regenerated with
`npm run tools -- disasm` and `python3 tools/restoration-flags.py out/ecl.txt`. The GOG 1.3 files and
the shipped `game/` data disassemble identically. The first release differs only in one address in
New Phlan (`ab8a` instead of `ab8d`), so every trigger below holds on both supported versions.

The major victories also add one to `0x4ac1`. The clerk's final assault offer needs at least 4
(`a592`).

Defeated enemies, completed objectives and turn-ins are therefore three different facts: combat
results (`0x6dc7`) are per fight; 254 is the objective; 255 is the turn-in. Restoration should follow
**255** (the city knows), except where the original itself already reacts to 254.

## What the original already changes (original content)

| Commission (N, global) | Field trigger (area, address) | What the original changes |
| --- | --- | --- |
| Slums (21, 4abb) | The Slums `b69c`: after 25 counted fights, 254 | Slums random encounters stop (`9a19`), the "monster-crawling slums" and Rope Guild entry texts stop (`9aa9`, `ad61`, `a51f`). |
| Sokal Keep (1, 4aa7) | Sokal Keep `adaa`/`add0` | New Phlan's harbor master offers boats to Sokal Keep (`9c5c`). |
| River (13, 4ab3) | Yarash's Pyramid lower level `ac53` | New Phlan's river view reads "BEAUTIFUL STOJANOW RIVER" instead of "POISONOUS BARREN RIVER" (`a108`); central and eastern wilderness encounters change (`9a46`, `9aeb`, `af52`, `b130`; eastern `ac76`). |
| Castle (20, 4aba) | Valjevo maze `a815` | New Phlan's random-encounter setting (`0x6dd2`/`0x6dd3`) is cleared (`9a63`), and one of its street events no longer runs (`996e`). |
| Temple of Bane (23, 4abd) | Temple of Bane `abc8`, when the half-orc cleric falls | Dirten leaves the party: "THANK YOU FOR HELPING US REGAIN OUR TEMPLE. I MUST STAY HERE NOW." (`ac73`). Later visits read 254 (`a402`, `a93b`, `ad50`, `b63b`). |
| Temple area (2, 4aa8) | Temple of Bane `9b3e` | Temple entry events read it (`99ff`, `ad5f`, `b646`). |
| Kovel Mansion (12, 4ab2) | Kovel Mansion `b361` | The mansion's events read it (`9b36`, `b4d8`). |

**Dirten finding.** The original *does* have Dirten stay to restore the temple. It is one line of
text when the cleric falls, with no later visit to a restored temple. A restored-temple scene would
be new authored content: **needs owner decision**.

## Restoration matrix (proposed Enhanced presentation)

The columns follow the issue. "Art" is a new key for the art worklist, never an original picture.
Every row is presentation only, read from the flags above. None changes encounters, shops, services,
travel, rewards or quests. Classic shows the original. F10 changes only presentation, and the flags
are the game's own, so state is preserved.

| # | Change | Trigger (both versions) | Locations | Art keys | Dialogue | Atlas | Regression route |
| --- | --- | --- | --- | --- | --- | --- | --- |
| R1 | Atlas plates and the Region map mark a reclaimed place ("Reclaimed", game font) | that place's commission = 255 | Slums, Sokal Keep, Kovel Mansion, Podol Plaza, Valhingen Graveyard, Stojanow Gate, Valjevo Castle, Lizardman Keep, Kobold Caves, Nomad Camp, Temple of Bane (23) | none | none | label on the plate | load fixture saves before and after each report; Atlas and Region show the mark only after |
| R2 | Journal: a reported commission's lead says what the council said it means ("the city can expand west", "boats now sail to Sokal Keep") | 255 | Journal | none | the clerk's own report line, quoted | none | journal-map check with a reported commission |
| R3 | New Phlan river view: a clean-river Enhanced picture | 4ab3 >= 245, the same test as the original text | New Phlan river square | `new-phlan-river-clean` (new) | none (original text) | none | river square before and after the pyramid |
| R4 | Slums streets lose the monster dressing once cleared | 4abb >= 254 (as the original stops its encounters) | The Slums | `slums-cleared-*` (new) | none | Slums plate variant (later) | Slums walk before and after the 25th fight |
| R5 | New Phlan banners or crowds after the castle falls | 4aba >= 254 | New Phlan streets | `new-phlan-liberated-*` (new) | narration only if approved | New Phlan plate variant (later) | castle win, then a New Phlan walk |
| R6 | Temple of Bane restored to Ilmater (interior) | 4abd >= 254 | Temple of Bane | `temple-ilmater-*` (new) | Dirten's original line; any more is **needs owner decision** | Temple plate variant | Temple clear with and without Dirten in the party |

R1 and R2 use only the flags and the game's own words, with no new art or narration. R3 to R6 need
art (and R6 possibly words), so they wait on the art worklist and, for R6, the owner.

## First milestone

**R1, reclaimed places on the Atlas and Region map.** It reads only the 255 values (what the city
knows), never marks an undiscovered place (a plate is shown only for discovered areas, as now), and
adds no art, dialogue, encounters or rules. Implementation sketch:

- The runner reads the 26 bytes at ECL `0x4aa6` (the same reader as the area global `0x49f2`) and sends
  them with `POR_AUTOMAP`, Enhanced only.
- A static table maps N to areas, taken from the field triggers above (for example 21 to area 20,
  1 to 21, 20 to 3 to 7).
- The page draws the label on the plate and the Region map in the game font.
- Checks: a unit check of the mapping against `phlan-restoration-flags.txt`; Chrome from fixture saves
  before and after a report.

Old saves already past a trigger show the mark at once, because the flags are in every save.
No mark can appear early, since 255 is written only at the clerk.

## Credit

Talonius / [Brazen Crows](https://github.com/talonius/bc-pool-of-radiance#highlights) describes
reclaimed New Phlan changes and Dirten restoring the Temple of Bane. The audit above checks those ideas
against the original scripts. Every proposed row is this project's adaptation and is marked as such.
