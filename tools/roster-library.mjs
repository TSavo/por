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

export function renderLibrary(list, library, { save }) {
  const key = JSON.stringify(library.map(({ file, name, levels, savedAt, version, files }) => [file, name, levels, savedAt, version, files]));
  if (list.dataset.key === key) return;
  list.dataset.key = key;
  list.replaceChildren(...library.map((entry) => {
    const item = document.createElement("li");
    const name = document.createElement("span");
    name.className = "library-name";
    name.textContent = entry.name;
    const classes = document.createElement("span");
    classes.className = "library-classes";
    classes.textContent = classesText(entry.levels);
    const origin = document.createElement("p");
    origin.className = "library-origin";
    origin.textContent = provenanceText(entry);
    const carried = document.createElement("p");
    carried.className = "library-items";
    carried.textContent = carriedText(entry);
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.export = entry.file;
    button.textContent = "Export";
    button.setAttribute("aria-label", `Export ${entry.name}`);
    button.addEventListener("click", () => save(`${entry.file}.por-character.json`, exportFile(entry)));
    item.append(name, " ", classes, button, origin, carried);
    return item;
  }));
}
