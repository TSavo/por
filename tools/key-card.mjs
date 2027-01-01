// The keys for the current screen (#516): F1 opens this card in Enhanced. One table per kind of screen,
// kept beside the page's own key bindings; tools/verify-key-card.mjs fails when tools/play.js binds a key
// this card does not list. `when` reads the game's command line (`menu`) and the frame (`view`).

export const keyCard = [
  { title: "Everywhere", when: () => true, keys: [
    ["F1", "These keys"],
    ["F10", "Switch between Enhanced and Classic"],
    ["J", "Journal"],
    ["M", "Map (Local, Region, Atlas)"],
    ["Alt+1 to Alt+8", "That member's Items, wherever the game offers View (Option on a Mac); Escape goes back"],
    ["F5", "Quick save, where the game could save"],
    ["F8", "Quick load"],
    ["Escape", "Close a panel, or the game's own Escape"],
    ["Enter", "Choose"],
    ["Mouse", "Click a menu word or row; right-click is Escape"],
    ["Gamepad", "D-pad moves, A Enter, B Escape, LB/RB Home/End, Start Settings"],
  ] },
  { title: "Exploring", when: ({ menu }) => /(?:Area )?Cast View Encamp Search Look$/.test(menu), keys: [
    ["Arrows / keypad", "Step forward or back, turn left or right"],
    ["Home / End", "Pick the party member before or after"],
    ["A C V E S L", "The game's Area, Cast, View, Encamp, Search, Look"],
    ["Alt+M", "The game's own Alt+M"],
  ] },
  { title: "The map", when: ({ mapOpen, menu }) => mapOpen && /(?:Area )?Cast View Encamp Search Look$/.test(menu), keys: [
    ["P", "Save the map as a picture"],
    ["Escape", "Close the map"],
  ] },
  { title: "Camp", when: ({ menu }) => /^Camp:/.test(menu), keys: [
    ["F", "Fix: the party heals with its own spells"],
    ["S V M R A E", "The game's Save, View, Magic, Rest, Alter, Exit"],
  ] },
  { title: "A character's View", when: ({ menu }) => /^View:/.test(menu), keys: [
    ["R", "Record: kills, damage, healing, spells, loot"],
    ["O", "sOrt the items"],
    ["E", "Exit the Record"],
  ] },
  { title: "Combat", when: ({ fighting }) => fighting, keys: [
    ["F7", "Combat log (E or Escape closes it)"],
    ["F6", "Show or hide the whole battlefield"],
    ["G", "At Move: a cursor to walk to; Escape puts it away"],
    ["Arrows / keypad", "Step, or move the Aim"],
    ["I", "Information on the spell or item aimed"],
    ["Space", "The game's own Space: clears Quick"],
    ["Alt+Q", "The game's own Alt+Q: the party fights on Quick"],
    ["F9", "Win the fight (developer mode only)"],
  ] },
  { title: "Lists and menus", when: ({ list }) => list, keys: [
    ["Up / Down", "Move the highlight (the game's Home and End)"],
    ["Home / End", "Move the highlight"],
    ["Enter", "Choose the highlighted row"],
    ["Wheel", "Move the highlight"],
  ] },
  { title: "Spells", when: ({ menu }) => /Memorize|Scribe|^Spells?\b/.test(menu), keys: [
    ["I", "Information on the highlighted spell"],
  ] },
  { title: "A shop's Buy list", when: ({ menu }) => /^Items: Buy/.test(menu), keys: [
    ["U", "next bUyer: the next character buys"],
  ] },
  { title: "Making a character", when: ({ modifying }) => modifying, keys: [
    ["X", "maX the abilities and hit points"],
  ] },
  { title: "Quick load", when: ({ asking }) => asking, keys: [
    ["Y", "Yes, load the quick save"],
    ["N", "No"],
  ] },
  { title: "In a panel", when: () => true, keys: [
    ["Tab", "The next command"],
    ["Backspace", "Delete in a note or a name"],
    ["Left / Right", "The next command on a panel's line"],
    ["U S C", "The character library's cUrse, Save, Cancel"],
  ] },
];

/** The tables that apply to this screen, in order. */
export function cardFor(screen) {
  return keyCard.filter(({ when }) => when(screen));
}
