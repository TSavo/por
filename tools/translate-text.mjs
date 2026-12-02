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
 * The original's stack names (#535): a count of two or more puts the plural "s" at the very end of the
 * name, after a bonus or an "of" ("5 Dart +1s", "2 Potion of Healings"). Enhanced draws "5 Darts +1"
 * and "2 Potions of Healing" over the same cells; the item and its count are the game's.
 */
export function stackNameRuns(row) {
  const runs = [];
  const patterns = [
    [/\b([2-9]|[1-9]\d+) ([A-Z][A-Za-z'-]*(?: [A-Z][A-Za-z'-]*)*) ([+-]\d+)s\b/g, (count, name, bonus) => `${count} ${name}s ${bonus}`],
    [/\b([2-9]|[1-9]\d+) ([A-Z][A-Za-z'-]*(?: [A-Z][A-Za-z'-]*)*) of ([A-Z][A-Za-z' -]*?[A-Za-z])s\b/g, (count, name, what) => `${count} ${name}s of ${what}`],
  ];
  for (const [pattern, fixed] of patterns) {
    for (const match of row.matchAll(pattern)) {
      if (runs.some((run) => match.index < run.end && match.index + match[0].length > run.start)) continue;
      runs.push({ start: match.index, end: match.index + match[0].length, english: match[0], text: fixed(...match.slice(1)) });
    }
  }
  return runs;
}

/**
 * The game's text cells ([cell, character, colour]) as drawn in a language: the cells left as they are and
 * the translated runs, each with its row, first cell, width in cells, colour, and the key letter's colour
 * when the run is a menu word whose first letter the game marks as its key. With `stackNames`, the
 * original's stack names are drawn right first (stackNameRuns).
 */
export function translateScreen(cells, phrases = phraseTable({}), { stackNames = false } = {}) {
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
    const line = chars.join("");
    const fixes = stackNames ? stackNameRuns(line) : [];
    const accept = (at, english) => (!phrases.menu.has(english) || marked(at)) &&
      !fixes.some((fix) => at < fix.end && at + english.length > fix.start);
    for (const run of [...fixes, ...translateRow(line, phrases, accept)]) {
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
