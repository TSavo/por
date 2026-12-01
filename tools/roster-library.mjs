// The character library (#404, first part): beside the game's own "Add a character" list, Enhanced
// lists the roster's characters with their classes and, for those the game wrote here, when and by
// which release. Export hands the player that character's native files, byte for byte, in one file.
// Only characters the game itself put on the roster are listed; nothing here writes the roster.
import { savedWhen } from "/save-catalog.mjs";

const classNames = ["Cleric", "Druid", "Fighter", "Paladin", "Ranger", "Magic-User", "Thief", "Monk"];

/** "Fighter 3 / Thief 2" from the record's class levels. */
export function classesText(levels) {
  return levels.map((level, index) => level > 0 && level < 128 ? `${classNames[index]} ${level}` : "").filter(Boolean).join(" / ");
}

/** Where the character's files came from, in the game's words. */
export function provenanceText(entry) {
  if (!entry.savedAt) return "From the roster files you started with";
  return `On the roster since ${savedWhen(entry.savedAt)} · Pool of Radiance ${entry.version}`;
}

/**
 * What the character carries, from its native .ITM file (#400, the roster as the vault): one 63-byte
 * record an item, whose name is the one the game itself last wrote there (so nothing identification
 * hides is shown). The name's own count and its Ready-list "Yes"/"No" can be stale; a stack's count is
 * the record's quantity (+0x39).
 */
export function carriedItems(entry) {
  const file = Object.keys(entry.files ?? {}).find((name) => /\.ITM$/i.test(name));
  if (!file) return [];
  const bytes = Uint8Array.from(atob(entry.files[file]), (character) => character.charCodeAt(0));
  const items = [];
  for (let at = 0; at + 63 <= bytes.length; at += 63) {
    const length = Math.min(40, bytes[at]);
    const raw = String.fromCharCode(...bytes.subarray(at + 1, at + 1 + length));
    const name = raw.replace(/^\s*(?:Yes|No)\s+/, "").replace(/^\d+\s+/, "").replace(/\s+/g, " ").trim();
    const quantity = bytes[at + 0x39];
    if (name) items.push(quantity ? `${quantity} ${name}` : name);
  }
  return items;
}

/** The line under a character: what it carries, in the game's words. */
export function carriedText(entry) {
  const items = carriedItems(entry);
  return items.length ? `Carries: ${items.join(", ")}` : "Carries nothing";
}

/** The export: the native files exactly as the game wrote them, with what is known of them. */
export function exportFile(entry) {
  return JSON.stringify({ format: "por-character", version: 1, name: entry.name, file: entry.file,
    ...(entry.savedAt ? { savedAt: entry.savedAt, release: entry.version } : {}), files: entry.files }, null, 1);
}

// Curse of the Azure Bonds transfer (#404, Curse half). Curse's own party menu Add, in Pool mode, reads a Pool
// of Radiance character from its save folder (NAME.CHA, and NAME.SPC for its effects) and converts it with its
// own rules (LoadChar tpov_00a1:22a0, conversion tpov_00a1:14b3). So the faithful transfer is the character's
// own Pool files under the name Curse looks for, and Curse does the rest exactly as SSI shipped it. The preview
// says what that import does, from jjanow / OpenGoldBox's study of the routine (docs/re/cotab-por-import.md at
// 63e72a9, MIT): items stay behind, money becomes 300 platinum, memorized spells are forgotten, only the racial
// abilities among the effects go along, and abilities are held to the race's limits.

/** Effect ids Curse keeps from a Pool character's .SPC (the set at tpov_00a1:2280): the racial abilities. */
export const curseKeptEffects = new Set([18, 26, 47, 48, 97, 107, 124]);

/** The file stem Curse looks for (root:61ea): no space or . * , ? / \ : ; |, the first 8 characters, upper case. */
export function curseStem(name) {
  return name.replace(/[ .*,?/\\:;|]/g, "").slice(0, 8).toUpperCase();
}

const bytesOf = (base64) => Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
const fileOf = (entry, extension) => Object.keys(entry.files ?? {}).find((name) => name.toUpperCase().endsWith(`.${extension}`));

/** The files to put in Curse's save folder: the character's own .CHA and .SPC, byte for byte, as STEM.CHA / STEM.SPC. */
export function curseFiles(entry) {
  const stem = curseStem(entry.name);
  const files = {};
  for (const extension of ["CHA", "SPC"]) {
    const file = fileOf(entry, extension);
    if (file) files[`${stem}.${extension}`] = bytesOf(entry.files[file]);
  }
  return files;
}

/** What Curse's import will do to this character, one line each, in the game's words. */
export function cursePreview(entry, carried) {
  const spc = fileOf(entry, "SPC");
  const effects = [];
  if (spc) { const bytes = bytesOf(entry.files[spc]); for (let at = 0; at + 9 <= bytes.length; at += 9) effects.push(bytes[at]); }
  const kept = effects.filter((id) => curseKeptEffects.has(id)).length;
  const stem = curseStem(entry.name);
  return [
    "For Curse:",
    "  Keeps levels, XP, HP",
    carried.length ? `  ${carried.length === 1 ? "1 item stays" : `${carried.length} items stay`} behind` : "  Nothing to leave",
    "  Money: 300 platinum",
    "  Memorized spells lost",
    effects.length ? `  ${kept} of ${effects.length} effects kept` : "  No effects",
    "  Abilities held to race",
    `Save gives ${stem}.CHA${spc ? ` and ${stem}.SPC` : ""} for Curse's save folder; Add them there.`,
  ];
}

/**
 * The library as the game draws a sheet (#404, native look): at the game's Add list, the character the
 * list highlights, its name in white and the rest in the game's green, one fact a line; at the party
 * menu, the roster's names one a line, as the game lists them. `highlighted` is the list's white row;
 * `curse` shows instead what Curse of the Azure Bonds' own import will do with it.
 */
export function renderLibrary(container, library, { highlighted, curse }) {
  const entry = highlighted && library.find((candidate) => candidate.file === highlighted || candidate.name.startsWith(highlighted));
  const lines = entry && curse
    ? [[entry.name, "name"], ...cursePreview(entry, carriedItems(entry)).map((text, index) => [text, index === 0 ? "name" : ""])]
    : entry
    ? [[entry.name, "name"], [classesText(entry.levels), ""], [provenanceText(entry), ""],
      ...(carriedItems(entry).length ? [["Carries:", "name"], ...carriedItems(entry).map((item) => [`  ${item}`, ""])] : [["Carries nothing", ""]])]
    : [["On the roster:", "name"], ...library.map((candidate) => [`  ${candidate.name}`, ""])];
  const key = JSON.stringify(lines);
  if (container.dataset.key === key) return entry;
  container.dataset.key = key;
  container.replaceChildren(...lines.map(([text, kind]) => {
    const line = document.createElement("p");
    if (kind) line.className = `library-${kind}`;
    line.textContent = text;
    return line;
  }));
  return entry;
}
