# Changelog

## Unreleased

### Enhanced improvements

#### Interface

- The map (Local, Region and Atlas) now opens inside the game's frame in the game's font, with a native `Map:` command line, instead of a separate full-window page.
- Enhanced's own panels (the character library, the save list, the character Record and the shop buyer) are drawn in the game's font at the game's text size inside its frame, with native command lines, instead of web-styled text.

#### Spells

- Remembered spell plans and replenishment at Rest ([#385](https://github.com/TSavo/por/issues/385)).
- Spell and item information with combat targeting previews ([#386](https://github.com/TSavo/por/issues/386)).

#### Fighting

- Melee and missile weapon designations with a Fire command ([#388](https://github.com/TSavo/por/issues/388)).
- Combat Move shows, on the battlefield, every square the moving combatant can still reach this turn by the game's own step rules: another combatant in the way, the terrain's cost against the moves left, 2 half-moves a step and 3 on a diagonal. It is read from a copy of memory, so it changes nothing, and it reports reachability, not safety: leaving an enemy still draws its free attack ([#408](https://github.com/TSavo/por/issues/408), first part). Inspired by retro-ware's por-go.
- The combat movement preview marks squares inside a Stinking Cloud in the cloud's yellow, and a walk to a selected square keeps out of clouds when another route leaves the same moves. Reachability is the game's own, and a combatant the game lets cross clouds sees none marked ([#408](https://github.com/TSavo/por/issues/408)). Inspired by retro-ware / por-go's moveReach, which weighs clouds.
- At combat Move, selecting one of the reachable squares walks there one step at a time: the page presses the same direction keys a player would, checks each step against the game, and stops at an attack, a prompt, the turn's end, Escape or F10 ([#408](https://github.com/TSavo/por/issues/408)).
- Go to from the keyboard: at combat Move, G puts a cursor on the battlefield; the arrow keys (with Home, End, PageUp and PageDown for diagonals) move it, Enter walks to it step by step as a click does, and Escape puts it away ([#408](https://github.com/TSavo/por/issues/408)).
- The walk to a selected square takes, among equally short routes, the one that leaves the fewest enemies' reach, by the game's own list of adjacent enemies, so it draws no more free attacks than it must ([#408](https://github.com/TSavo/por/issues/408)).
- In Enhanced, a party member on Quick bandages a dying ally: when the computer takes such a member's turn and someone in the party is dying, the member uses the game's own Bandage from the Done menu and the turn ends, as if the player had chosen it. Monsters and Classic are unchanged ([#403](https://github.com/TSavo/por/issues/403), first part). Inspired by Talonius and Brazen Crows, after Curse of the Azure Bonds.
- Computer-run combatants wait behind allies: when only allies stand in every way to an enemy (a narrow passage), a monster or a party member on Quick steps up behind them and ends its move, the game's own way for a combatant out of moves, instead of wandering off or dropping its target. Classic is unchanged ([#403](https://github.com/TSavo/por/issues/403)). Inspired by Talonius and Brazen Crows (RouteToEnemy).
- In Enhanced, computer-run combatants (monsters and party members on Quick) route around walls, closed-off corners, Stinking Clouds (unless protected from them) and other combatants to reach their target, instead of walking into a wall, turning back and giving up their turn. Only the direction of the next step changes: it is the first step of the cheapest legal route by the game's own step rules and costs, and the step, its cost, free attacks and attacks are the game's own. When no route reaches the target it is locked on, it heads for the nearest enemy a route does reach; with no route at all, the game's own choice stands. Classic is unchanged ([#403](https://github.com/TSavo/por/issues/403), routing). Inspired by Talonius and Brazen Crows (RouteToEnemy).
- Combat log: in a fight, F7 opens the fight's reports in a native panel, grouped by round with the newest at the bottom: every attack, hit, miss, damage, fall and status the game shows in its report panel, in order. Up, Down, Page Up, Page Down, Home and End scroll; Escape closes it, and the fight waits while it is open. It reads only what the screen showed, and the Combat log row in Settings turns it off ([#512](https://github.com/TSavo/por/issues/512)). Inspired by Talonius's Brazen Crows F7 combat log, DrEvil-TitaniumHelix's Gold Box Plus combat log panel and jjanow's OpenGoldBox combat information: [Brazen Crows](https://github.com/talonius/bc-pool-of-radiance/blob/HEAD/docs/CHANGELOG.md) by Talonius, [Gold Box Plus](https://github.com/DrEvil-TitaniumHelix/pool-of-radiance-remake#gold-box-plus-optional-additions-v020-alpha) by DrEvil-TitaniumHelix, and [OpenGoldBox](https://github.com/jjanow/OpenGoldBox#status) by jjanow.

#### Characters

- On the Enhanced View sheet, a "Next level" line gives each class's experience for its next level and whether the character can train for it, by the trainer's own rule including its race limits ([#398](https://github.com/TSavo/por/issues/398), first part).
- A thief's View sheet also shows the thief skills the game itself keeps and tests: Pick Pockets, Open Locks, Find/Remove Traps, Move Silently, Hide in Shadows, Hear Noise, Climb Walls and Read Languages ([#398](https://github.com/TSavo/por/issues/398)).
- A cleric's View sheet shows Turn Undead against each kind of undead in the game, as the chance on the game's own d20 table at the cleric's level, or Destroy ([#398](https://github.com/TSavo/por/issues/398)).
- The View sheet lists a character's active effects by the names the game's own spell and item tables give them, marking those the game never ends as lasting and showing the game time left on the others ([#398](https://github.com/TSavo/por/issues/398)).
- The View sheet's Effects line also says how many levels a character has lost to energy drain, by the game's own count on the character, which training gives back one level at a time ([#398](https://github.com/TSavo/por/issues/398)). Inspired by Joonas / Gold Box Companion's level-drain display.
- Record: on the Enhanced View sheet, R (or the Record command under the portrait) opens the character's record for this campaign: kills, damage dealt and damage taken, counted once for each call of the game's own damage routine, exactly as the fight reports it. Each save slot keeps its own record; a save from before starts at zero ([#399](https://github.com/TSavo/por/issues/399), first part). Inspired by Talonius and Brazen Crows.
- The Record also counts healing: hit points a character restored with spells or items (healing given), and hit points it regained, natural healing at Rest included (healing received), from the game's own heal routine ([#399](https://github.com/TSavo/por/issues/399)).
- The Record counts spells cast: each spell from a character's memory that the game's casting routine carried through to its effect, once per cast. A cast given up at the aim, and a wand's or scroll's spell, are not counted ([#399](https://github.com/TSavo/por/issues/399)).
- The Record counts items looted: treasure items a character took with the treasure menu's Take, as the game's own Take moved them. A Take the game refuses counts nothing; money is not counted, since the game keeps no single total for pooled coins of five kinds ([#399](https://github.com/TSavo/por/issues/399)).
- A character's Record now goes with it to the roster: a character removed from the party keeps its counts, and adding it to another party brings them along, unless that game already keeps a Record for the character ([#399](https://github.com/TSavo/por/issues/399)).

#### Items and shops

- At Items, a selected weapon, shield or armor gets a line with the base rules the game's own tables give: damage against man-sized and large, range and shots per round, armor class, hands, weight, and whether the character's classes may use it. An unidentified item shows only what any item of its kind has ([#406](https://github.com/TSavo/por/issues/406), first part). Inspired by OpenGoldBox and por-go.
- Sort: on the Enhanced View sheet, O (the sOrt command beside Record; S stays the game's Spells) puts the character's items in order for the game's Items list: readied first, then weapons, ammunition, shields, armor and the rest, each group in the order it had. Only the list's order changes; it is offered out of battle, when the items are not already in that order, and never sorts by anything an unidentified item hides ([#406](https://github.com/TSavo/por/issues/406)). Inspired by OpenGoldBox.
- Auto Join: at the exploring prompt, the Camp menu and a shop's menu (for the whole party, as any member could be picked there and View, Items, Join), and when Enhanced opens a character's View sheet outside combat, identical stacks (arrows, darts and the like) are joined by the game's own Join, exactly as Join at Items would; a readied stack stays readied, more than 255 stays in a second stack, and stacks that differ in magic, charges or any other property stay apart ([#405](https://github.com/TSavo/por/issues/405)). Inspired by Talonius and Brazen Crows.
- At a shop's Buy list, the highlighted weapon or armor gets the same line, for the character the shop menu has chosen as buyer: whether that character's classes may use it, and what that character has readied of the same kind. Choosing another buyer at the shop menu, as the game always allowed, changes the line; buying is the game's own ([#407](https://github.com/TSavo/por/issues/407), first part). Inspired by por-go.
- At a shop's Buy list, a weapon's or shield's line also names the buyer's readied things that take hands ("Hands in use: 1 (Flail)"), from the game's own tables, so a two-handed purchase can be weighed against what is held ([#407](https://github.com/TSavo/por/issues/407)). Inspired by retro-ware / por-go's shop Look.
- At a shop's Buy list, Enhanced names the buyer over the stock list, and next bUyer (U) hands the purchase to the next character: it presses the game's own keys (back to the shop menu, the next character, Buy) and returns to the same row ([#407](https://github.com/TSavo/por/issues/407)). Inspired by retro-ware / por-go's buyer switching.

#### Journal and maps

- A journal bestiary based on party knowledge and purchased lore ([#387](https://github.com/TSavo/por/issues/387)).
- A turned-in commission in the journal quotes what the council clerk said when it was reported, in the game's own words ("With Sokal Keep in our hands, we can use boats to bypass the Barren River.") ([#401](https://github.com/TSavo/por/issues/401)).
- Journal and map links: a journal lead learned on an explored square has a Map command that shows that square on its Local map, and the map's Journal command opens the journal with the square's leads marked ([#397](https://github.com/TSavo/por/issues/397)).
- Journal leads link to the illustrated atlas: beside Map, a lead learned at a place with an atlas plate offers Atlas, which opens the map's Atlas view on that plate ([#397](https://github.com/TSavo/por/issues/397)). Inspired by Joonas / Gold Box Companion and jjanow / OpenGoldBox, which combine their maps and journals.
- A council commission in the journal offers Region once the party has found where it is done: the Region map opens with that place ringed (Sokal Keep for its commission, the Slums for theirs). Places not yet discovered give no Region, so nothing is revealed ([#397](https://github.com/TSavo/por/issues/397)). Inspired by Joonas / Gold Box Companion and jjanow / OpenGoldBox.
- Notes on the Local map: select any explored square to write, edit or remove a label and a longer note ([#396](https://github.com/TSavo/por/issues/396)).
- Map pictures: Picture on the map's `Map:` line (or P with the map open) saves the Local or Region map, as drawn with its notes and legend, as a PNG named for the map ([#396](https://github.com/TSavo/por/issues/396)). Inspired by jjanow / OpenGoldBox's automap export.
- Reclaimed places on the maps: once the council has accepted a report that frees a place (the Slums, Sokal Keep, Kovel Mansion, Valhingen Graveyard, Stojanow Gate, Valjevo Castle, the Temple of Bane, Lizardman Keep, the kobold caves), the Region map marks it Reclaimed and its Atlas plate says so. It is read from the game's own commission record and is presentation only ([#401](https://github.com/TSavo/por/issues/401), first milestone). Inspired by Talonius / Brazen Crows' reclaimed New Phlan.

#### The restored city

- The city as it is restored: walking by the river at New Phlan shows it poisoned and barren with the game's own text, and clean once the river is cleansed; the Atlas plates of New Phlan, the Slums and the Temple of Bane show the reclaimed city once the council has freed those places. New art, presentation only ([#401](https://github.com/TSavo/por/issues/401)). Inspired by Talonius / Brazen Crows' reclaimed New Phlan. [Screenshots and art comparisons](docs/RELEASE-SCREENSHOTS.md#phlan-restoration-artwork-401).

#### Saves

- Beside the game's Save and Load prompts, Enhanced lists the saved games: each slot's party, the area it was saved in and the real date and time; choosing a row presses its letter at the game's own prompt ([#402](https://github.com/TSavo/por/issues/402), first stage).
- Name: at the Save and Load lists, each saved slot has Name, which takes up to 40 characters of the player's own words for that save; they lead its row and stay with that save, through Restore too ([#402](https://github.com/TSavo/por/issues/402)).
- Copies of saves: at the Save and Load lists, Copy keeps a copy of a slot's save beside it (up to five a slot), and Restore on a copy swaps it with the save in the slot, so nothing is lost and the game loads it by its own letter. Forget lets a copy go ([#402](https://github.com/TSavo/por/issues/402)). Inspired by jjanow / OpenGoldBox's extra slots and Joonas / Gold Box Companion's save lists.
- Saving over a slot keeps the save it replaced as that slot's backup until the next overwrite; Load shows it as an "Earlier" line with Restore, which swaps the two so nothing is lost ([#402](https://github.com/TSavo/por/issues/402), second stage).
- Autosave (Settings, off until chosen): on entering a new area, at the first exploring prompt, the game's own Save routine runs in a copy of memory and the result is kept beside the slot the party last loaded or saved. Each slot keeps the two newest autosaves among its copies, and a copy the player kept is never dropped for one. A fight also keeps one, from the last exploring prompt before it ("Autosave before a fight"). The Save and Load lists show them as "Autosave <when>", and Restore loads one the same way as a copy ([#402](https://github.com/TSavo/por/issues/402)). Inspired by jjanow / OpenGoldBox's autosaves.
- A save the disk cannot write (full or read-only) no longer stops the game: the status line says the slot still holds its earlier save, and play goes on ([#402](https://github.com/TSavo/por/issues/402)).
- A damaged save file no longer stops the game from starting: the Save and Load lists show that slot as "Unreadable", it cannot be loaded, and saving over it keeps the damaged file's text inside the new save, so nothing is lost ([#402](https://github.com/TSavo/por/issues/402)).

#### Roster, library and Curse of the Azure Bonds

- The roster as the party's vault: beside the game's "Add a character" list, each roster character shows what it carries, so items left with a character removed at the Training Hall can be found again ([#400](https://github.com/TSavo/por/issues/400), the original's own storage). Inspired by Talonius / Brazen Crows' New Phlan vault.
- Character library: at the game's own "Add a character" list, Enhanced lists the roster's characters with their classes and, for characters the game put there in this port, when and by which release. Export saves a character's native roster files, byte for byte, in one file. Only the game's own roster is listed: nothing copies a character out of a saved game ([#404](https://github.com/TSavo/por/issues/404), first part). Inspired by jjanow / OpenGoldBox's character manager.
- Character library Import: an exported character file joins the roster (its native files byte for byte, its name on the game's own list), beside the party menu or the Add list. A character already here, on the roster or in a saved party, is refused and the library says why, so nothing is duplicated ([#404](https://github.com/TSavo/por/issues/404)). Inspired by jjanow / OpenGoldBox's character manager.
- Characters for Curse of the Azure Bonds: in the character library, cUrse shows what Curse's own import will do with the highlighted character (items stay behind, money becomes 300 platinum, memorized spells are forgotten, only racial abilities go along, abilities are held to the race's limits), and Save hands over its Pool files under the name Curse looks for. Curse's party menu Add then converts the character itself, exactly as SSI shipped it ([#404](https://github.com/TSavo/por/issues/404)). The import rules come from jjanow / OpenGoldBox's study of Curse's routine.
- The Curse transfer was checked in Curse of the Azure Bonds itself (GOG 1.3, under DOSBox): two characters saved from the library were found by Curse's Add > Pool and joined its party with Curse's own conversion. The screenshots are in `qa/evidence/curse-transfer/`.

#### Desktop app

- The packaged desktop app (Electron, its `por://` page and engine worker) is checked as shipped: saves made by the engine are loaded, copied, restored and forgotten from its save list, and the shop's buyer line and next bUyer work there (`npm run verify:packaged`).

#### Fixes

- Fixed: the first release's terrain cost table address (spell area previews over the Stinking Cloud squares read the wrong bytes there).

## Feature idea credits

The Enhanced improvements tracked in [#385](https://github.com/TSavo/por/issues/385)–[#388](https://github.com/TSavo/por/issues/388) draw on the following projects and contributors.

- Remembered spell plans and automatic replenishment were inspired by retro-ware's por-go and jjanow's OpenGoldBox. OpenGoldBox also documents its stored spell sets as an idea from Gold Box Companion. [por-go](https://github.com/retro-ware/por-go), [OpenGoldBox camp care](https://github.com/jjanow/OpenGoldBox/blob/main/src/GoldBox.Client/Play/CampCare.cs), [Gold Box Companion](https://gbc.zorbus.net/)
- Spell preparation summaries, full spell and item information, area target counts, and Lightning Bolt and Javelin previews were inspired by Talonius and the Brazen Crows Pool of Radiance project. [Brazen Crows](https://github.com/talonius/bc-pool-of-radiance)
- A bestiary that grows from encounters, with additional lore purchased from the fortune teller, was inspired by Talonius and Brazen Crows. [Brazen Crows](https://github.com/talonius/bc-pool-of-radiance)
- Per-character kills and damage on a Record page were inspired by Talonius and Brazen Crows' character statistics; here they are counted from the game's own damage routine. [Brazen Crows](https://github.com/talonius/bc-pool-of-radiance#highlights)
- The buyer and equipment line at a shop's Buy list was inspired by retro-ware's por-go buyer switching, class-usable indicators and shop Look page; the party purse and economy are the original's. [por-go checklist](https://github.com/retro-ware/por-go/blob/main/PORT_CHECKLIST.md)
- Equipment details at Items (damage, range, armor class, hands, weight and class use) follow jjanow's OpenGoldBox party-tools specification and retro-ware's por-go equipment Look; unlike OpenGoldBox's technical page, nothing an unidentified item hides is shown. [OpenGoldBox party tools](https://github.com/jjanow/OpenGoldBox/blob/63e72a99041685efdd379a2f7d51041715d59dc2/docs/party-tools.md), [por-go checklist](https://github.com/retro-ware/por-go/blob/main/PORT_CHECKLIST.md)
- Automatically joining identical stacks was inspired by Talonius and Brazen Crows ("Auto Join"); here the game's own Join does the joining, on stacks the player could join at Items. [Brazen Crows detailed changes](https://github.com/talonius/bc-pool-of-radiance/blob/ff9a3a28f2a5d4a0f2b81f862b34cca59edc50c5/docs/DETAILED-CHANGES.md)
- Designating melee and missile weapons with a direct Fire command was inspired by jjanow's OpenGoldBox. [OpenGoldBox weapon handling](https://github.com/jjanow/OpenGoldBox/blob/main/src/GoldBox.Client/Play/WeaponSetQol.cs)
- Notes on explored map squares were inspired by Joonas's Gold Box Companion annotated automaps and jjanow's OpenGoldBox automap notes. [Gold Box Companion](https://gbc.zorbus.net/), [OpenGoldBox](https://github.com/jjanow/OpenGoldBox#status)
- Linking journal leads to the squares where they were learned, and back, was inspired by how Joonas's Gold Box Companion and jjanow's OpenGoldBox combine their automaps, annotations and journals; the cross-link design is this project's own. [Gold Box Companion](https://gbc.zorbus.net/), [OpenGoldBox](https://github.com/jjanow/OpenGoldBox#status)

These credits describe the sources of the feature ideas. Implementation status and verification are tracked in the linked issues.
