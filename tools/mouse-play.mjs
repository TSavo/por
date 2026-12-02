// Playing the game's own screens with the mouse (#514), Enhanced. Everything here reads the text the game
// drew (a frame's `text`: [cell, character, colour]) and answers with a key the game already takes: the
// letter of a menu word, Home or End to move a list's highlight, Enter, Escape, or a turn or step.

const columns = 40, rows = 25, commandLine = 24, highlight = 15;
const pressEnter = /(?:press <enter>\/<return>|press button or <return>) to continue\s*$/i;

/** The text cell under a point of `rect` (the game's 40 by 25 text grid laid over the screen). */
export function cellAt(rect, x, y) {
  if (!rect.width || !rect.height) return;
  const column = Math.floor(((x - rect.left) / rect.width) * columns);
  const row = Math.floor(((y - rect.top) / rect.height) * rows);
  if (column < 0 || column >= columns || row < 0 || row >= rows) return;
  return { column, row };
}

function rowText(text, row) {
  const chars = Array(columns).fill(" "), colours = Array(columns).fill(-1);
  for (const [cell, character, colour] of text ?? []) {
    if (Math.floor(cell / columns) !== row) continue;
    chars[cell % columns] = character > 32 ? String.fromCharCode(character) : " ";
    colours[cell % columns] = colour;
  }
  return { chars, colours };
}

/**
 * The words of the command line the game offers, each with its columns and its key: the word's first
 * capital letter (or first character), as the game takes it. A prompt's own words, up to the last one
 * ending in ":" ("Camp:", "Load Which Game:"), are not choices.
 */
export function menuWords(text) {
  const { chars, colours } = rowText(text, commandLine);
  // "Press <enter>/<return> to continue": the whole line is one choice, Enter.
  const line = chars.join("");
  const press = pressEnter.exec(line);
  if (press) return [{ word: press[0].trim(), start: press.index, end: press.index + press[0].trimEnd().length, key: "enter" }];
  const words = [];
  for (let at = 0; at < columns;) {
    if (chars[at] === " ") { at++; continue; }
    let end = at + 1;
    // A prompt can run into its first choice ("View:Items Trade Drop Exit"): the word ends at the colon.
    while (end < columns && chars[end] !== " " && chars[end - 1] !== ":") end++;
    // The game draws a word's key letter in a colour of its own: the highlight colour in most menus, or,
    // where the rest of the word is in the highlight colour ("Body", "Keep" at the portrait), the plain one.
    const shades = colours.slice(at, end);
    // One letter in a colour of its own, the other three or more alike: that letter.
    const odd = shades.length < 3 ? -1 : shades.findIndex((colour, index) =>
      shades.filter((other, at2) => at2 !== index && other !== colour).length === shades.length - 1 &&
      new Set(shades.filter((_, at2) => at2 !== index)).size === 1);
    const marked = odd >= 0 ? odd : shades.findIndex((colour) => colour === highlight);
    const allMarked = shades.every((colour) => colour === highlight);
    words.push({ word: chars.slice(at, end).join(""), start: at, end, mark: marked >= 0 && !allMarked ? chars[at + marked] : undefined });
    at = end;
  }
  const prompt = words.findLastIndex(({ word }) => word.endsWith(":"));
  return words.slice(prompt + 1).map((entry) => {
    const capital = entry.mark ?? /[A-Z0-9]/.exec(entry.word)?.[0] ?? entry.word[0];
    const { mark: _mark, ...word } = entry;
    return { ...word, key: capital.toLowerCase() };
  });
}

/**
 * A list the game highlights a row of (shop stock, items, spells, the party): the rows that start in the
 * highlighted row's column, from the first to the last, each with its row number. Undefined without one.
 */
export function highlightedList(text) {
  const lines = Array.from({ length: commandLine }, (_, row) => rowText(text, row));
  const first = (line) => line.chars.findIndex((char) => char !== " ");
  let best;
  // A heading can be drawn in the highlight's colour too ("Name AC HP"): the highlighted row is the one
  // with a list around it, the longest such list.
  lines.forEach(({ colours, chars }, selected) => {
    // A highlighted row has a word or more in the highlight colour (a party member's name, a whole
    // shop row); a row with only its key letter marked is a choice of its own (see rowKey).
    if (chars.filter((char, at) => char !== " " && colours[at] === highlight).length < 2) return;
    if (/^\s*Name\s+AC\s+HP\s*$/.test(chars.join(""))) return;
    const column = first(lines[selected]);
    const listed = (row) => row >= 0 && row < commandLine && first(lines[row]) >= 0 && Math.abs(first(lines[row]) - column) <= 1;
    let top = selected, bottom = selected;
    while (listed(top - 1)) top--;
    while (listed(bottom + 1)) bottom++;
    if (!best || bottom - top > best.bottom - best.top) best = { selected, top, bottom, column };
  });
  return best;
}

/** A row the game marks with one key letter in the highlight colour ("Load Saved Game"): that letter. */
export function rowKey(text, row) {
  const { chars, colours } = rowText(text, row);
  const marked = chars.flatMap((char, at) => char !== " " && colours[at] === highlight ? [char] : []);
  const plain = chars.some((char, at) => char !== " " && colours[at] !== highlight);
  return marked.length === 1 && plain ? marked[0].toLowerCase() : undefined;
}

/**
 * The keys a click on `cell` stands for: a menu word's letter; on a list row, Home or End until it is
 * highlighted, and Enter on the highlighted one; on the 3D view while exploring, turn left, step, turn
 * right. `up` and `down` are the keys that move the list's highlight on this screen.
 */
export function clickKeys(text, cell, { exploring = false, up = "home", down = "end" } = {}) {
  if (!cell) return [];
  // At "Press <enter>/<return> to continue" a click anywhere on the game goes on, as Enter does.
  if (pressEnter.test(rowText(text, commandLine).chars.join(""))) return ["enter"];
  if (cell.row === commandLine) {
    const word = menuWords(text).find(({ start, end }) => cell.column >= start && cell.column < end);
    return word ? [word.key] : [];
  }
  const key = rowKey(text, cell.row);
  if (key) return [key];
  const list = highlightedList(text);
  if (list && cell.row >= list.top && cell.row <= list.bottom && cell.column >= list.column - 1) {
    const steps = cell.row - list.selected;
    return steps === 0 ? ["enter"] : Array(Math.abs(steps)).fill(steps > 0 ? down : up);
  }
  // The 3D view: the top-left 15 by 15 cells of the exploring screen.
  if (exploring && cell.row >= 1 && cell.row <= 15 && cell.column >= 1 && cell.column <= 15) {
    return [cell.column <= 5 ? "left" : cell.column >= 11 ? "right" : "up"];
  }
  return [];
}

/** The word under the pointer, for the highlight that follows it: columns and row, or undefined. */
export function wordAt(text, cell) {
  if (cell?.row !== commandLine) return;
  return menuWords(text).find(({ start, end }) => cell.column >= start && cell.column < end);
}
