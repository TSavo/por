# Party vault: research and options (#400)

Status: research only (2026-12-01). The issue requires an explicit owner decision before any vault
that changes gameplay. Nothing here is built.

## Does the original store possessions?

- **No storage service.** No script in any `ECLn.DAX` (1.0, 1.3 and the shipped data disassemble alike)
  offers to keep items or money. The only "storage" text is a room description in the Slums
  ("YOU HAVE ENTERED A SMALL STORAGE ROOM"). New Phlan's services are shops, the temple, the training
  hall, the inn, the harbor and City Hall.
- **The roster is the original's own store.** The Training Hall's Remove writes a character to the
  roster as `NAME.CHA`, `NAME.ITM` and `NAME.SPC`. Every item is kept byte for byte (identification,
  enchantments, curses, charges, quantities), and so are the character's coins. Add brings them back
  into any campaign. Players use this: give the items to a "mule" character with the
  game's own Trade, then Remove the mule. The game's limits still apply. A character carries at most
  16 items, the weight limits hold, the game's own restrictions on cursed items apply, and the party holds at
  most six player characters (eight slots in all).
- **Scope.** The roster is global, not per campaign, so a mule can carry items between campaigns. The
  issue asks that another campaign must not reach a campaign's vault, so the roster as it stands does
  not meet that requirement.

## Options

| | What | Rules | Work |
| --- | --- | --- | --- |
| A | **Roster as the vault.** No new service. The roster library at the Training Hall (#404) lists each roster character's items read-only, so a mule's contents can be seen before adding it. | Entirely native. Trade, Remove and Add are the game's own. Cross-campaign carrying stays as in the original. | Small: read `.ITM` beside the existing roster library. |
| B | **Campaign vault at the Training Hall.** A game-styled Deposit and Withdraw beside the roster commands. Contents live in the slot's enhancement data. | New service. Native item records are moved whole with the game's own give and take routines. Capped at 16 items a character and in total, with no weight relief beyond what a mule gives. Readied and cursed items are refused. | Large: transactions, atomicity, Classic and F10 handling, save and restore. |
| C | **No vault.** Close the issue with this research. | Original. | None. |

Recommendation: **A**. It is the original's own mechanism, it cannot duplicate or waive anything, and
it delivers what the issue's player outcome needs most: knowing what is stored and getting it back.
B would only be worth building if the per-campaign separation matters more than staying native.

## Credit

Talonius / [Brazen Crows](https://github.com/talonius/bc-pool-of-radiance#highlights) documents a
persistent New Phlan vault. Any vault built here will credit it.
