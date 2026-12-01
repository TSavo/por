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
  for (const letter of "ABCDEFGHIJ") {
    const raw = readRecord(store, letter);
    if (raw === undefined) continue;
    const slot = JSON.parse(raw) as Slot;
    if (slot.version !== 1 || saveSlotLetter(slot.name) !== letter ||
        typeof slot.data !== "string" || !Array.isArray(slot.leads) ||
        (slot.party !== undefined && (!slot.party || typeof slot.party !== "object" ||
          Object.entries(slot.party).some(([name, bytes]) => !isPartyFile(name, letter) || typeof bytes !== "string")))) {
      throw new Error(`Invalid Pool of Radiance save slot ${letter}`);
    }
    const backup = slot.backup;
    if (backup && (backup.version !== 1 || saveSlotLetter(backup.name) !== letter || typeof backup.data !== "string")) {
      delete slot.backup; // An unreadable backup is not offered; the slot itself still loads.
    }
    slots.set(letter, slot);
    files.push({ name: savePath(slot.name), data: Buffer.from(slot.data, "base64") });
  }
  const roster = new Map<string, string | null>();
  let rosterEnhancements: SaveEnhancements | undefined;
  const savedRoster = readRecord(store, "roster");
  if (savedRoster !== undefined) {
    const data = JSON.parse(savedRoster);
    if (data.version !== 1 || !data.files || typeof data.files !== "object") throw new Error("Invalid saved character roster");
    rosterEnhancements = data.enhancements;
    for (const [name, bytes] of Object.entries(data.files)) {
      if (!rosterName.test(name) || (bytes !== null && typeof bytes !== "string")) throw new Error("Invalid saved roster file");
      roster.set(name, bytes);
    }
  }
  return {
    files,
    rosterEnhancements: () => rosterEnhancements,
    saveRosterEnhancements(enhancements: SaveEnhancements) {
      rosterEnhancements = structuredClone(enhancements);
      writeRecord(store, "roster", {version:1, files:Object.fromEntries(roster), enhancements:rosterEnhancements});
    },
    mountRoster(base: DosFile[]): DosFile[] {
      const mounted = new Map(base.map((file) => [canonicalName(file.name), file]));
      for (const [name, data] of roster) {
        if (data === null) mounted.delete(name);
        else mounted.set(name, { name, data: Buffer.from(data, "base64") });
      }
      return [...mounted.values()];
    },
    saveRoster(name: string, bytes?: Uint8Array) {
      if (!rosterName.test(name)) return;
      const data = bytes === undefined ? null : Buffer.from(bytes).toString("base64");
      if (roster.get(name) === data) return;
      const next = new Map(roster).set(name, data);
      writeRecord(store, "roster", { version: 1, files: Object.fromEntries(next), ...(rosterEnhancements ? {enhancements:rosterEnhancements} : {}) });
      roster.set(name, data);
    },
    get(name: string) {
      return slots.get(saveSlotLetter(name) ?? "");
    },
    /**
     * What a Load reads with the slot's game file: the slot's own game file (so a restored backup is
     * what loads, never the game's older copy in memory) and its party files.
     */
    partyFiles(name: string): DosFile[] | undefined {
      const slot = slots.get(saveSlotLetter(name) ?? "");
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
      const { backup: earlier, ...now } = current;
      const restored: Slot = { ...earlier, backup: now };
      writeRecord(store, letter, restored);
      slots.set(letter, restored);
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
    catalog(): SlotSummary[] {
      return [..."ABCDEFGHIJ"].map((letter) => {
        const slot = slots.get(letter);
        const summary = (record: Omit<Slot, "backup">) => ({ party: partyNames(record.party),
          ...(record.savedAt ? { savedAt: record.savedAt } : {}), ...(record.place ? { place: record.place } : {}),
          ...(record.description ? { description: record.description } : {}) });
        if (!slot) return { letter, party: [] };
        const backup = slot.backup;
        return { letter, ...summary(slot), ...(backup ? { backup: summary(backup) } : {}) };
      });
    },
    save(name: string, data: Uint8Array, leads: JournalLead[], tracked: string | undefined, party: DosFile[],
      automap?: AutomapData, enhancements?: SaveEnhancements, place?: { area: number; mapId?: number }, savedAt = Date.now()) {
      const letter = saveSlotLetter(name);
      if (!letter) throw new Error(`Invalid Pool of Radiance save filename ${name}`);
      const slot: Slot = {
        version: 1, name, data: Buffer.from(data).toString("base64"), leads,
        tracked: trackedJournalObjective(leads, tracked),
        party: Object.fromEntries(party.filter((file) => isPartyFile(file.name, letter))
          .map((file) => [file.name, Buffer.from(file.data).toString("base64")])),
        ...(automap ? { automap } : {}),
        ...(enhancements ? { enhancements: structuredClone(enhancements) } : {}),
        savedAt,
        ...(place ? { place } : {}),
      };
      // The save it replaces is kept as the slot's backup until the next overwrite (#402).
      const previous = slots.get(letter);
      if (previous) {
        const { backup: _older, ...kept } = previous;
        slot.backup = kept;
      }
      writeRecord(store, letter, slot);
      slots.set(letter, slot);
    },
  };
}
