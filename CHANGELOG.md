# Changelog

## Unreleased

### Enhanced improvements

- Remembered spell plans and replenishment at Rest ([#385](https://github.com/TSavo/por/issues/385)).
- Spell and item information with combat targeting previews ([#386](https://github.com/TSavo/por/issues/386)).
- A journal bestiary based on party knowledge and purchased lore ([#387](https://github.com/TSavo/por/issues/387)).
- Melee and missile weapon designations with a Fire command ([#388](https://github.com/TSavo/por/issues/388)).
- Notes on the Local map: select any explored square to write, edit or remove a label and a longer note ([#396](https://github.com/TSavo/por/issues/396)).
- The map (Local, Region and Atlas) now opens inside the game's frame in the game's font, with a native `Map:` command line, instead of a separate full-window page.
- Journal and map links: a journal lead learned on an explored square has a Map command that shows that square on its Local map, and the map's Journal command opens the journal with the square's leads marked ([#397](https://github.com/TSavo/por/issues/397)).
- On the Enhanced View sheet, a "Next level" line gives each class's experience for its next level and whether the character can train for it, by the trainer's own rule including its race limits ([#398](https://github.com/TSavo/por/issues/398), first part).
- A thief's View sheet also shows the thief skills the game itself keeps and tests: Pick Pockets, Open Locks, Find/Remove Traps, Move Silently, Hide in Shadows, Hear Noise, Climb Walls and Read Languages ([#398](https://github.com/TSavo/por/issues/398)).
- A cleric's View sheet shows Turn Undead against each kind of undead in the game, as the chance on the game's own d20 table at the cleric's level, or Destroy ([#398](https://github.com/TSavo/por/issues/398)).
- The View sheet lists a character's active effects by the names the game's own spell and item tables give them, marking those the game never ends as lasting and showing the game time left on the others ([#398](https://github.com/TSavo/por/issues/398)).
- Record: on the Enhanced View sheet, R (or the Record command under the portrait) opens the character's record for this campaign: kills, damage dealt and damage taken, counted once for each call of the game's own damage routine, exactly as the fight reports it. Each save slot keeps its own record; a save from before starts at zero ([#399](https://github.com/TSavo/por/issues/399), first part). Inspired by Talonius and Brazen Crows.
- At a shop's Buy list, the highlighted weapon or armor gets the same line, for the character the shop menu has chosen as buyer: whether that character's classes may use it, and what that character has readied of the same kind. Choosing another buyer at the shop menu, as the game always allowed, changes the line; buying is the game's own ([#407](https://github.com/TSavo/por/issues/407), first part). Inspired by por-go.
- At Items, a selected weapon, shield or armor gets a line with the base rules the game's own tables give: damage against man-sized and large, range and shots per round, armor class, hands, weight, and whether the character's classes may use it. An unidentified item shows only what any item of its kind has ([#406](https://github.com/TSavo/por/issues/406), first part). Inspired by OpenGoldBox and por-go.
- Auto Join: when Enhanced opens a character's View sheet outside combat, identical stacks (arrows, darts and the like) are joined by the game's own Join, exactly as Join at Items would; a readied stack stays readied, more than 255 stays in a second stack, and stacks that differ in magic, charges or any other property stay apart ([#405](https://github.com/TSavo/por/issues/405)). Inspired by Talonius and Brazen Crows.
- The Record also counts healing: hit points a character restored with spells or items (healing given), and hit points it regained, natural healing at Rest included (healing received), from the game's own heal routine ([#399](https://github.com/TSavo/por/issues/399)).
- The Record counts spells cast: each spell from a character's memory that the game's casting routine carried through to its effect, once per cast. A cast given up at the aim, and a wand's or scroll's spell, are not counted ([#399](https://github.com/TSavo/por/issues/399)).
- Name: at the Save and Load lists, each saved slot has Name, which takes up to 40 characters of the player's own words for that save; they lead its row and stay with that save, through Restore too ([#402](https://github.com/TSavo/por/issues/402)).
- Saving over a slot keeps the save it replaced as that slot's backup until the next overwrite; Load shows it as an "Earlier" line with Restore, which swaps the two so nothing is lost ([#402](https://github.com/TSavo/por/issues/402), second stage).
- Beside the game's Save and Load prompts, Enhanced lists the saved games: each slot's party, the area it was saved in and the real date and time; choosing a row presses its letter at the game's own prompt ([#402](https://github.com/TSavo/por/issues/402), first stage).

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
