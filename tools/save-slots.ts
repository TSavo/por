import { trackedJournalObjective, type JournalLead } from "../src/runtime/adventure-log.js";
import type { DosFile } from "../src/runtime/dos.js";
import { readTextNow, type ResidentResources } from "../src/resources/provider.js";
import type { AutomapData } from "./automap.js";
import { NodeDiskResources } from "./resources/node-disk.js";

export interface SaveEnhancements {
  spellPlans?: unknown;
  bestiary?: unknown;
  weapons?: unknown;
  /** Each character's kills and damage (#399). */
  statistics?: unknown;
}

interface Slot {
  version: 1;
  name: string;
  data: string;
  leads: JournalLead[];
  tracked?: string;
  party?: Record<string, string>;
  /** The tiles the party had discovered when it saved. */
  automap?: AutomapData;
  enhancements?: SaveEnhancements;
  /** When the slot was written, in milliseconds since 1970 (#402). Older slots have none. */
  savedAt?: number;
  /** The area (and floor) the party was in when it saved (#402). */
  place?: { area: number; mapId?: number };
  /** The save this slot held before it was last saved over (#402), kept until the next overwrite. */
  backup?: Omit<Slot, "backup">;
  /** The player's own words for this save (#402), up to 40 characters. */
  description?: string;
  /** Copies the player kept of this slot's saves (#402), oldest first. They stay through new saves. */
  copies?: KeptCopy[];
  /** The slot's earlier file, exactly as it was, when it could not be read and the game saved over it. */
  unreadable?: { text: string; reason: string; replacedAt: number };
}
type KeptCopy = Omit<Slot, "backup" | "copies"> & { keptAt: number; auto?: true; fight?: true };
/** How many copies a slot keeps; a further Copy is refused, never made by dropping an old one. */
export const copiesPerSlot = 5;
/** Autosaves a slot keeps among its copies (#402): a new one replaces the oldest autosave only. */
export const autosavesPerSlot = 2;

export interface RosterProvenance { savedAt: number; version: "1.0" | "1.3" }

/** A roster character for the Enhanced library (#404): its native files byte for byte, and what is known of them. */
export interface RosterCharacter {
  /** The file name the game gave it, without SAVE\\ and .CHA. */
  file: string;
  name: string;
  race: number;
  /** Class levels, the record's +0x96 to +0x9d. */
  levels: number[];
  /** The native files, NAME.CHA, .ITM, .SPC, as base64 of their exact bytes. */
  files: Record<string, string>;
  savedAt?: number;
  version?: "1.0" | "1.3";
}

/** What the save and load prompts list for a slot (#402): nothing from inside the game's own data. */
export interface SlotSummary {
  letter: string;
  savedAt?: number;
  place?: { area: number; mapId?: number };
  /** The party's names, from its saved character files, in party order. */
  party: string[];
  /** The save this slot held before it was last saved over, kept until the next overwrite. */
  backup?: { savedAt?: number; place?: { area: number; mapId?: number }; party: string[]; description?: string };
  /** The player's own words for the save. */
  description?: string;
  /** Why the slot's file could not be read (#402): the slot shows as unreadable, and nothing loads from it. */
  unreadable?: string;
  /** Copies of saves in this slot the player kept (#402), oldest first, with when each was kept. */
  copies?: { keptAt: number; auto?: true; fight?: true; savedAt?: number; place?: { area: number; mapId?: number }; party: string[]; description?: string }[];
}

/** A slot's record for a save the game wrote: its files, journal and Enhanced state. */
function record(name: string, letter: string, data: Uint8Array, leads: JournalLead[], tracked: string | undefined, party: DosFile[],
  automap: AutomapData | undefined, enhancements: SaveEnhancements | undefined, place: { area: number; mapId?: number } | undefined, savedAt: number): Slot {
  return {
    version: 1, name, data: Buffer.from(data).toString("base64"), leads,
    tracked: trackedJournalObjective(leads, tracked),
    party: Object.fromEntries(party.filter((file) => isPartyFile(file.name, letter))
      .map((file) => [file.name, Buffer.from(file.data).toString("base64")])),
    ...(automap ? { automap } : {}),
    ...(enhancements ? { enhancements: structuredClone(enhancements) } : {}),
    savedAt,
    ...(place ? { place } : {}),
  };
}

function partyNames(party: Record<string, string> | undefined): string[] {
  return Object.entries(party ?? {})
    .filter(([name]) => /\.SAV$/i.test(name))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, bytes]) => {
      const record = Buffer.from(bytes, "base64");
      return record.subarray(1, 1 + Math.min(15, record[0] ?? 0)).toString("latin1").trim();
    })
    .filter(Boolean);
}

export function saveSlotLetter(name: string): string | undefined {
  return /^(?:SAVE\\)?SAVGAM([A-J])\.DAT$/.exec(name)?.[1];
}

/** A slot's record, `save:A`..`save:J` or `save:roster`: today's `<name>.json` files on disk. */
function readRecord(store: ResidentResources, name: string): string | undefined {
  return readTextNow(store, `save:${name}`);
}

function writeRecord(store: ResidentResources, name: string, data: unknown): void {
  store.putNow(`save:${name}`, JSON.stringify(data));
}

const rosterName = /^SAVE\\(?:CHARLIST\.TXT|[A-Z0-9_]{1,8}\.(?:CHA|ITM|SPC))$/;
export function isPartyFile(name: string, slot?: string): boolean {
  const letter = /^(?:SAVE\\)?CHRDAT([A-J])[1-8]\.(?:SAV|ITM|SPC)$/.exec(name)?.[1];
  return letter !== undefined && (slot === undefined || letter === slot);
}
const canonicalName = (name: string) => name.replaceAll("/", "\\").toUpperCase();
const savePath = (name: string) => name.startsWith("SAVE\\") ? name : `SAVE\\${name}`;

/** The save slots and roster, from a directory of them or from the resource layer's `save:` ids (#224). */
export function openSaveSlots(directory: string | ResidentResources) {
  const store = typeof directory === "string" ? new NodeDiskResources({ saves: directory }) : directory;
  const slots = new Map<string, Slot>();
  const files: DosFile[] = [];
  // A slot file that cannot be read is listed as unreadable and left as it is (#402): the other slots and
  // the game still start, and a save over it keeps its text in the new record.
  const unreadable = new Map<string, { text: string; reason: string }>();
  for (const letter of "ABCDEFGHIJ") {
    const raw = readRecord(store, letter);
    if (raw === undefined) continue;
    let slot: Slot;
    try {
      slot = JSON.parse(raw) as Slot;
      if (!slot || typeof slot !== "object") throw new Error("not a save record");
    } catch {
      unreadable.set(letter, { text: raw, reason: raw.trim() ? "the file is damaged" : "the file is empty" });
      continue;
    }
    if (slot.version !== 1 || saveSlotLetter(slot.name) !== letter ||
        typeof slot.data !== "string" || !Array.isArray(slot.leads) ||
        (slot.party !== undefined && (!slot.party || typeof slot.party !== "object" ||
          Object.entries(slot.party).some(([name, bytes]) => !isPartyFile(name, letter) || typeof bytes !== "string")))) {
      unreadable.set(letter, { text: raw, reason: "it is not a Pool of Radiance save" });
      continue;
    }
    const backup = slot.backup;
    if (backup && (backup.version !== 1 || saveSlotLetter(backup.name) !== letter || typeof backup.data !== "string")) {
      delete slot.backup; // An unreadable backup is not offered; the slot itself still loads.
    }
    if (slot.copies !== undefined) {
      const good = Array.isArray(slot.copies) ? slot.copies.filter((copy) => copy?.version === 1 &&
        saveSlotLetter(copy.name) === letter && typeof copy.data === "string" && Number.isSafeInteger(copy.keptAt)) : [];
      if (good.length) slot.copies = good.slice(0, copiesPerSlot); else delete slot.copies;
    }
    slots.set(letter, slot);
    files.push({ name: savePath(slot.name), data: Buffer.from(slot.data, "base64") });
  }
  // The quick save (#513): one save beside the slots, made by the game's own Save in a copy of memory. It
  // never touches A-J; a quick load hands the game its files under the letter it was made for.
  let quick: Slot | undefined;
  try {
    const raw = readRecord(store, "quick");
    const parsed = raw === undefined ? undefined : JSON.parse(raw) as Slot;
    if (parsed?.version === 1 && saveSlotLetter(parsed.name) && typeof parsed.data === "string") quick = parsed;
  } catch { /* A damaged quick save is not offered. */ }
  let quickArmed = false;
  // The crash recovery save: the last safe exploring moment, written when the engine stops on an error.
  // It never touches A-J or the quick save.
  let crash: Slot | undefined;
  try {
    const raw = readRecord(store, "crash");
    const parsed = raw === undefined ? undefined : JSON.parse(raw) as Slot;
    if (parsed?.version === 1 && saveSlotLetter(parsed.name) && typeof parsed.data === "string") crash = parsed;
  } catch { /* A damaged crash save is not offered. */ }
  let crashArmed = false;
  const slotFor = (name: string) => crashArmed && crash && saveSlotLetter(crash.name) === saveSlotLetter(name) ? crash
    : quickArmed && quick && saveSlotLetter(quick.name) === saveSlotLetter(name) ? quick
    : slots.get(saveSlotLetter(name) ?? "");
  const roster = new Map<string, string | null>();
  /** When the game wrote each roster character file, and which release wrote it (#404). */
  const provenance = new Map<string, RosterProvenance>();
  let rosterEnhancements: SaveEnhancements | undefined;
  const savedRoster = readRecord(store, "roster");
  if (savedRoster !== undefined) {
    const data = JSON.parse(savedRoster);
    if (data.version !== 1 || !data.files || typeof data.files !== "object") throw new Error("Invalid saved character roster");
    rosterEnhancements = data.enhancements;
    for (const [name, entry] of Object.entries(data.provenance ?? {})) {
      const { savedAt, version } = (entry ?? {}) as Partial<RosterProvenance>;
      if (rosterName.test(name) && Number.isSafeInteger(savedAt) && (version === "1.0" || version === "1.3")) provenance.set(name, { savedAt: savedAt!, version });
    }
    for (const [name, bytes] of Object.entries(data.files)) {
      if (!rosterName.test(name) || (bytes !== null && typeof bytes !== "string")) throw new Error("Invalid saved roster file");
      roster.set(name, bytes);
    }
  }
  const writeRoster = (files: Map<string, string | null>) => writeRecord(store, "roster", {
    version: 1, files: Object.fromEntries(files),
    ...(rosterEnhancements ? { enhancements: rosterEnhancements } : {}),
    ...(provenance.size ? { provenance: Object.fromEntries(provenance) } : {}),
  });
  return {
    files,
    rosterEnhancements: () => rosterEnhancements,
    saveRosterEnhancements(enhancements: SaveEnhancements) {
      rosterEnhancements = structuredClone(enhancements);
      writeRoster(roster);
    },
    mountRoster(base: DosFile[]): DosFile[] {
      const mounted = new Map(base.map((file) => [canonicalName(file.name), file]));
      for (const [name, data] of roster) {
        if (data === null) mounted.delete(name);
        else mounted.set(name, { name, data: Buffer.from(data, "base64") });
      }
      return [...mounted.values()];
    },
    saveRoster(name: string, bytes?: Uint8Array, version?: "1.0" | "1.3") {
      if (!rosterName.test(name)) return;
      const data = bytes === undefined ? null : Buffer.from(bytes).toString("base64");
      if (roster.get(name) === data) return;
      const next = new Map(roster).set(name, data);
      const before = provenance.get(name);
      if (data === null) provenance.delete(name);
      else if (version && /\.CHA$/.test(name)) provenance.set(name, { savedAt: Date.now(), version });
      try { writeRoster(next); } catch (error) {
        if (before) provenance.set(name, before); else provenance.delete(name);
        throw error;
      }
      roster.set(name, data);
    },
    /** Puts several roster files at once, in one write (#404's import), each .CHA stamped as `version`'s. */
    addRosterFiles(added: Map<string, Uint8Array>, version: "1.0" | "1.3") {
      if ([...added.keys()].some((name) => !rosterName.test(name))) throw new Error("Not a roster file");
      const next = new Map(roster);
      const before = new Map(provenance);
      for (const [name, bytes] of added) {
        next.set(name, Buffer.from(bytes).toString("base64"));
        if (/\.CHA$/.test(name)) provenance.set(name, { savedAt: Date.now(), version });
      }
      try { writeRoster(next); } catch (error) {
        provenance.clear();
        for (const [name, kept] of before) provenance.set(name, kept);
        throw error;
      }
      for (const [name, data] of next) roster.set(name, data);
    },
    /** Every character record in the saved parties, by slot letter (#404's import refuses these). */
    savedPartyRecords(): { letter: string; record: Uint8Array }[] {
      return [...slots].flatMap(([letter, slot]) => Object.entries(slot.party ?? {})
        .filter(([name]) => /\.SAV$/i.test(name)).map(([, bytes]) => ({ letter, record: Buffer.from(bytes, "base64") })));
    },
    /**
     * The roster's characters as the game will read them (`base` with this store's files over it),
     * each with its native files' exact bytes and, for files the game wrote here, when and by which
     * release (#404). Nothing is written.
     */
    rosterLibrary(base: DosFile[]): RosterCharacter[] {
      const mounted = this.mountRoster(base);
      const byName = new Map(mounted.map((file) => [canonicalName(file.name), file]));
      // The characters the game's Add lists, in its order: CHARLIST.TXT, one name a line. A
      // character file it does not list (the first release ships one) is not on the roster.
      const listed = Buffer.from(byName.get("SAVE\\CHARLIST.TXT")?.data ?? []).toString("latin1")
        .split(/\r?\n/).map((line) => line.trim().toUpperCase()).filter(Boolean);
      // A line is the character's name; its file is named from the name's first eight letters.
      const stems = listed.map((line) => [line.split(" ")[0]!.slice(0, 8), line.replace(/[^A-Z0-9_]/g, "").slice(0, 8)]);
      const position = (stem: string) => stems.findIndex((names) => names.includes(stem));
      const order = (name: string) => { const at = position(name.slice(5, -4)); return at < 0 ? listed.length : at; };
      return [...byName.keys()].filter((name) => /^SAVE\\[A-Z0-9_]{1,8}\.CHA$/.test(name) && (!listed.length || position(name.slice(5, -4)) >= 0))
        .sort((a, b) => order(a) - order(b) || a.localeCompare(b)).map((name) => {
        const stem = name.slice(5, -4);
        const record = byName.get(name)!.data;
        const files: Record<string, string> = {};
        for (const extension of ["CHA", "ITM", "SPC"]) {
          const file = byName.get(`SAVE\\${stem}.${extension}`);
          if (file) files[`${stem}.${extension}`] = Buffer.from(file.data).toString("base64");
        }
        const known = provenance.get(name);
        return {
          file: stem,
          name: Buffer.from(record.subarray(1, 1 + Math.min(15, record[0] ?? 0))).toString("latin1").trim(),
          race: record[0x2e] ?? 0,
          levels: Array.from(record.subarray(0x96, 0x9e)),
          files,
          ...(known ? { savedAt: known.savedAt, version: known.version } : {}),
        };
      });
    },
    get(name: string) {
      return slotFor(name);
    },
    /** Keep a quick save (#513); a failed write throws and leaves the earlier one. */
    quickSave(name: string, data: Uint8Array, leads: JournalLead[], tracked: string | undefined, party: DosFile[],
      automap?: AutomapData, enhancements?: SaveEnhancements, place?: { area: number; mapId?: number }) {
      const letter = saveSlotLetter(name);
      if (!letter) throw new Error(`Invalid Pool of Radiance save filename ${name}`);
      const made = record(name, letter, data, leads, tracked, party, automap, enhancements, place, Date.now());
      writeRecord(store, "quick", made);
      quick = made;
    },
    /** The quick save for the save list (#513). */
    quickSummary: () => quick && { letter: saveSlotLetter(quick.name)!, party: partyNames(quick.party),
      ...(quick.savedAt ? { savedAt: quick.savedAt } : {}), ...(quick.place ? { place: quick.place } : {}) },
    /**
     * The next Load of the quick save's letter reads the quick save (#513), until that load is done. The
     * letter, or nothing without a quick save. `files` gets the game file when no slot of that letter
     * exists, so the game's own Load offers the letter.
     */
    armQuickLoad(files: DosFile[]): string | undefined {
      if (!quick) return;
      quickArmed = true;
      const path = savePath(quick.name);
      if (!files.some((file) => canonicalName(file.name) === path)) files.push({ name: path, data: Buffer.from(quick.data, "base64") });
      return saveSlotLetter(quick.name);
    },
    quickLoaded() { quickArmed = false; },
    /** Keep a crash recovery save beside the slots; a failed write throws and leaves the earlier one. */
    crashSave(name: string, data: Uint8Array, leads: JournalLead[], tracked: string | undefined, party: DosFile[],
      automap?: AutomapData, enhancements?: SaveEnhancements, place?: { area: number; mapId?: number }) {
      const letter = saveSlotLetter(name);
      if (!letter) throw new Error(`Invalid Pool of Radiance save filename ${name}`);
      const made = record(name, letter, data, leads, tracked, party, automap, enhancements, place, Date.now());
      writeRecord(store, "crash", made);
      crash = made;
    },
    crashSummary: () => crash && { letter: saveSlotLetter(crash.name)!, party: partyNames(crash.party),
      ...(crash.savedAt ? { savedAt: crash.savedAt } : {}), ...(crash.place ? { place: crash.place } : {}) },
    armCrashLoad(files: DosFile[]): string | undefined {
      if (!crash) return;
      crashArmed = true;
      const path = savePath(crash.name);
      if (!files.some((file) => canonicalName(file.name) === path)) files.push({ name: path, data: Buffer.from(crash.data, "base64") });
      return saveSlotLetter(crash.name);
    },
    crashLoaded() { crashArmed = false; },
    /**
     * What a Load reads with the slot's game file: the slot's own game file (so a restored backup is
     * what loads, never the game's older copy in memory) and its party files.
     */
    partyFiles(name: string): DosFile[] | undefined {
      const slot = slotFor(name);
      if (!slot) return;
      return [{ name: savePath(slot.name), data: Buffer.from(slot.data, "base64") },
        ...Object.entries(slot.party ?? {}).map(([filename, data]) => ({ name: savePath(filename), data: Buffer.from(data, "base64") }))];
    },
    /**
     * Put a slot's backup back (#402). The slot's current save becomes the backup, so nothing is lost:
     * Restore again swaps them back. Returns false when the slot has no backup.
     */
    restore(letter: string): boolean {
      const current = slots.get(letter);
      if (!current?.backup) return false;
      const { backup: earlier, copies: kept, ...now } = current;
      const restored: Slot = { ...earlier, backup: now, ...(kept ? { copies: kept } : {}) };
      writeRecord(store, letter, restored);
      slots.set(letter, restored);
      return true;
    },
    /** Keep a copy of the save in `letter` (#402). False for an empty slot, or one with all its copies. */
    copy(letter: string): boolean {
      const slot = slots.get(letter);
      if (!slot || (slot.copies?.length ?? 0) >= copiesPerSlot) return false;
      const { backup: _backup, copies: kept = [], ...now } = slot;
      const next: Slot = { ...slot, copies: [...kept, { ...now, keptAt: Date.now() }] };
      writeRecord(store, letter, next);
      slots.set(letter, next);
      return true;
    },
    /**
     * Put copy `index` back in its slot (#402). The save the slot holds now takes the copy's place, so
     * nothing is lost and Restore on it swaps them back. One write of the slot's record does both.
     */
    restoreCopy(letter: string, index: number): boolean {
      const slot = slots.get(letter);
      const copy = slot?.copies?.[index];
      if (!slot || !copy) return false;
      const { backup, copies: kept = [], ...now } = slot;
      const { keptAt: _keptAt, auto: _auto, fight: _fight, ...restored } = copy;
      const next: Slot = { ...restored, ...(backup ? { backup } : {}),
        copies: kept.map((entry, at) => at === index ? { ...now, keptAt: Date.now() } : entry) };
      writeRecord(store, letter, next);
      slots.set(letter, next);
      return true;
    },
    /** Let go of copy `index` of `letter`'s saves, at the player's word (#402). */
    forgetCopy(letter: string, index: number): boolean {
      const slot = slots.get(letter);
      if (!slot?.copies?.[index]) return false;
      const copies = slot.copies.filter((_, at) => at !== index);
      const next: Slot = { ...slot };
      if (copies.length) next.copies = copies; else delete next.copies;
      writeRecord(store, letter, next);
      slots.set(letter, next);
      return true;
    },
    /**
     * Give a saved slot the player's own words (#402), or clear them with empty text. Only the
     * slot's record changes: the game's own save data is untouched. Returns false for an empty slot.
     */
    describe(letter: string, text: string): boolean {
      const slot = slots.get(letter);
      const words = text.replace(/[^\x20-\x7e]/g, "").trim().slice(0, 40);
      if (!slot) return false;
      const described: Slot = { ...slot };
      if (words) described.description = words;
      else delete described.description;
      writeRecord(store, letter, described);
      slots.set(letter, described);
      return true;
    },
    /** Every slot A-J, occupied or not, for the save and load prompts (#402). */
    /** Slots whose files could not be read, with why (#402). */
    unreadable: () => [...unreadable].map(([letter, { reason }]) => ({ letter, reason })),
    catalog(): SlotSummary[] {
      return [..."ABCDEFGHIJ"].map((letter) => {
        const slot = slots.get(letter);
        const summary = (record: Omit<Slot, "backup">) => ({ party: partyNames(record.party),
          ...(record.savedAt ? { savedAt: record.savedAt } : {}), ...(record.place ? { place: record.place } : {}),
          ...(record.description ? { description: record.description } : {}) });
        const bad = unreadable.get(letter);
        if (!slot) return { letter, party: [], ...(bad ? { unreadable: bad.reason } : {}) };
        const backup = slot.backup;
        const copies = slot.copies?.map((copy) => ({ keptAt: copy.keptAt, ...(copy.auto ? { auto: true as const } : {}),
          ...(copy.fight ? { fight: true as const } : {}), ...summary(copy) }));
        return { letter, ...summary(slot), ...(backup ? { backup: summary(backup) } : {}), ...(copies?.length ? { copies } : {}) };
      });
    },
    /**
     * Keep an autosave (#402 stage 3) among `name`'s slot's copies, made by the game's own Save in a copy
     * of memory (`fight`: from the last safe prompt before a fight). The slot keeps at most `autosavesPerSlot`, within its `copiesPerSlot`: when either is
     * reached a new one replaces the oldest autosave, never a copy the player kept. False when the slot is empty or its copies are all the player's.
     */
    autosave(name: string, data: Uint8Array, leads: JournalLead[], tracked: string | undefined, party: DosFile[],
      automap?: AutomapData, enhancements?: SaveEnhancements, place?: { area: number; mapId?: number }, fight = false): boolean {
      const letter = saveSlotLetter(name);
      const slot = letter && slots.get(letter);
      if (!letter || !slot) return false;
      const kept = [...slot.copies ?? []];
      const autos = kept.flatMap((copy, at) => copy.auto ? [at] : []);
      if (autos.length >= autosavesPerSlot || (autos.length && kept.length >= copiesPerSlot)) kept.splice(autos[0]!, 1);
      else if (kept.length >= copiesPerSlot) return false;
      const made = record(name, letter, data, leads, tracked, party, automap, enhancements, place, Date.now());
      const next: Slot = { ...slot, copies: [...kept, { ...made, keptAt: made.savedAt!, auto: true, ...(fight ? { fight: true as const } : {}) }] };
      writeRecord(store, letter, next);
      slots.set(letter, next);
      return true;
    },
    save(name: string, data: Uint8Array, leads: JournalLead[], tracked: string | undefined, party: DosFile[],
      automap?: AutomapData, enhancements?: SaveEnhancements, place?: { area: number; mapId?: number }, savedAt = Date.now()) {
      const letter = saveSlotLetter(name);
      if (!letter) throw new Error(`Invalid Pool of Radiance save filename ${name}`);
      const slot: Slot = record(name, letter, data, leads, tracked, party, automap, enhancements, place, savedAt);
      // The save it replaces is kept as the slot's backup until the next overwrite (#402).
      const previous = slots.get(letter);
      if (previous) {
        const { backup: _older, copies: kept, unreadable: kept0, ...replaced } = previous;
        slot.backup = replaced;
        if (kept) slot.copies = kept;
        if (kept0) slot.unreadable = kept0;
      }
      const bad = unreadable.get(letter);
      if (bad) slot.unreadable = { text: bad.text, reason: bad.reason, replacedAt: savedAt };
      writeRecord(store, letter, slot);
      slots.set(letter, slot);
      unreadable.delete(letter);
    },
  };
}
