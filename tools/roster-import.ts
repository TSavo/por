import type { DosFile } from "../src/runtime/dos.js";

/**
 * Import of an exported character to the roster (#404). The file is the library's Export
 * (`NAME.por-character.json`: the character's native .CHA, .ITM and .SPC, byte for byte). The rule
 * against duplication (Sir's choice, 2026-12-01): a character already here is refused. "Here" is any
 * character file on the roster (listed or in a party, as the game keeps its file there) and any
 * character in a saved party, matched as the Record matches one: name, race and the age byte (+0x9e).
 * A file of the same name for a different character is refused too, as nothing is overwritten.
 * Otherwise the files go on the roster and the name on CHARLIST.TXT, as the game's own Remove leaves them.
 */
export const rosterImportCommand = ":roster-import ";
export const rosterImportCommandLimit = 8192;

export interface RosterImport { file: string; name: string; files: Map<string, Uint8Array>; release?: "1.0" | "1.3" }

/** The import's files from the command's JSON, or the reason it is not a character file. */
export function parseRosterImport(command: string): RosterImport | string {
  let parsed: { format?: unknown; version?: unknown; file?: unknown; files?: unknown; release?: unknown };
  try { parsed = JSON.parse(command.slice(rosterImportCommand.length)); } catch { return "it is not a character file"; }
  if (parsed?.format !== "por-character" || parsed.version !== 1) return "it is not a character file";
  const file = parsed.file;
  if (typeof file !== "string" || !/^[A-Z0-9_]{1,8}$/.test(file) || !parsed.files || typeof parsed.files !== "object") return "it is not a character file";
  const files = new Map<string, Uint8Array>();
  for (const [name, data] of Object.entries(parsed.files as Record<string, unknown>)) {
    const extension = new RegExp(`^${file}\\.(CHA|ITM|SPC)$`).exec(name)?.[1];
    if (!extension || typeof data !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(data)) return "it is not a character file";
    files.set(`SAVE\\${name}`, Buffer.from(data, "base64"));
  }
  const record = files.get(`SAVE\\${file}.CHA`);
  if (!record || record.length < 0x11c || record[0]! < 1 || record[0]! > 15) return "it has no character record";
  const items = files.get(`SAVE\\${file}.ITM`);
  if (items && items.length % 63) return "its item file is damaged";
  const release = parsed.release === "1.0" || parsed.release === "1.3" ? parsed.release : undefined;
  return { file, name: nameOf(record), files, ...(release ? { release } : {}) };
}

const nameOf = (record: Uint8Array) => Buffer.from(record.subarray(1, 1 + Math.min(15, record[0] ?? 0))).toString("latin1").trim();
const identity = (record: Uint8Array) => JSON.stringify([nameOf(record), record[0x2e], record[0x9e]]);

/** Why `entry` cannot join the roster, or undefined when it can. `roster` is the roster as the game reads it. */
export function rosterImportRefusal(entry: RosterImport, roster: DosFile[], saved: { letter: string; record: Uint8Array }[]): string | undefined {
  const own = identity(entry.files.get(`SAVE\\${entry.file}.CHA`)!);
  for (const file of roster) {
    if (!/^SAVE\\[A-Z0-9_]{1,8}\.CHA$/i.test(file.name) || file.data.length < 0x11c) continue;
    if (identity(file.data) === own) return `${entry.name} is already on the roster`;
  }
  const party = saved.find(({ record }) => record.length >= 0x11c && identity(record) === own);
  if (party) return `${entry.name} is already in the party saved in slot ${party.letter}`;
  if (roster.some((file) => file.name.toUpperCase() === `SAVE\\${entry.file}.CHA`)) return `another character's file is named ${entry.file} on the roster`;
}

/** The files to add: the character's, and CHARLIST.TXT with its name, as the game's Remove writes it. */
export function rosterImportFiles(entry: RosterImport, roster: DosFile[]): Map<string, Uint8Array> {
  const list = Buffer.from(roster.find((file) => file.name.toUpperCase() === "SAVE\\CHARLIST.TXT")?.data ?? []).toString("latin1");
  const lines = list.split(/\r?\n/).filter((line) => line.trim());
  return new Map([...entry.files, ["SAVE\\CHARLIST.TXT", Buffer.from([...lines, entry.file].map((line) => `${line}\r\n`).join(""), "latin1")]]);
}
