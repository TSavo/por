// Translated game text (#530), Enhanced: the page redraws the game's 40 by 25 text in the game font; with a
// language chosen, a run of that text the language's table knows is drawn in that language over the same
// cells, and everything else stays English. Only the drawing changes: the game, its keys and its saves are
// the same. A menu word keeps its key: the key letter is coloured as the game colours it, or added after
// the word in brackets when the translation does not contain it.
// Ideas: wicanr2's Pool-of-Radiance-cht (a full translation with a key back to English) and grannypron's
// PoR_L10n (localisation patches keyed by the original text).

/** The languages the page offers; English is the game's own text. */
export const languages = { en: "English", es: "Español" };

const letter = /[A-Za-z0-9'’]/;

/** The runs of one row the table knows: [{start, end, english, text}], longest phrases first, never overlapping. */
export function translateRow(row, phrases, accept = () => true) {
  const found = [];
  for (const english of phrases.order) {
    for (let at = row.indexOf(english); at >= 0; at = row.indexOf(english, at + 1)) {
      const end = at + english.length;
      if (letter.test(row[at - 1] ?? " ") || letter.test(row[end] ?? " ")) continue;
      if (found.some((run) => at < run.end && end > run.start) || !accept(at, english)) continue;
      found.push({ start: at, end, english, text: phrases.table[english] });
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

/**
 * A language's table, ready to look up: `text` holds phrases and lines, `menu` the command words, which are
 * used only where the game marks the word's first letter as its key.
 */
export function phraseTable({ text = {}, menu = {} }) {
  const table = { ...text, ...menu };
  return { table, menu: new Set(Object.keys(menu)), order: Object.keys(table).sort((a, b) => b.length - a.length) };
}

/**
 * The game's text cells ([cell, character, colour]) as drawn in a language: the cells left as they are and
 * the translated runs, each with its row, first cell, width in cells, colour, and the key letter's colour
 * when the run is a menu word whose first letter the game marks as its key.
 */
export function translateScreen(cells, phrases) {
  const rows = Array.from({ length: 25 }, () => Array(40).fill(" "));
  const colours = new Map();
  for (const [cell, character, colour] of cells) {
    if (cell >= 1000) continue;
    rows[Math.floor(cell / 40)][cell % 40] = String.fromCharCode(character);
    colours.set(cell, colour);
  }
  const covered = new Set();
  const runs = [];
  rows.forEach((chars, row) => {
    const marked = (at) => colours.get(row * 40 + at) !== colours.get(row * 40 + at + 1);
    const accept = (at, english) => !phrases.menu.has(english) || marked(at);
    for (const run of translateRow(chars.join(""), phrases, accept)) {
      const first = row * 40 + run.start;
      const second = colours.get(first + 1) ?? colours.get(first);
      const keyed = phrases.menu.has(run.english) && marked(run.start);
      for (let cell = first; cell < row * 40 + run.end; cell++) covered.add(cell);
      runs.push({ row, cell: first, width: run.end - run.start, text: run.text, colour: second,
        ...(keyed ? { key: run.english[0], keyColour: colours.get(first) } : {}) });
    }
  });
  return { kept: cells.filter(([cell]) => !covered.has(cell)), runs };
}

/** A menu word's parts: before the key letter, the key letter, after it; or the word and the key added. */
export function keyedWord(text, key) {
  const at = text.toLowerCase().indexOf(key.toLowerCase());
  return at >= 0 ? [text.slice(0, at), text[at], text.slice(at + 1)] : [`${text}(`, key, ")"];
}
