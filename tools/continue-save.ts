/**
 * Continue (#533), Enhanced: the most recent save the game can load, offered at the menu after the title.
 * A slot (its savedAt), an autosave kept beside a slot (its keptAt) or the quick save (its savedAt); a slot
 * that could not be read, a slot with no save and a copy the player kept by hand are left out. A slot saved
 * before dates were kept counts as the oldest, so it is offered only when nothing dated is there. The page
 * loads it with the game's own Load: `l` and the letter, after `:restore-copy` for an autosave (which swaps
 * it with the slot's save, keeping both) or `:quick-load` for the quick save.
 * Idea: tomtombombadil's APK Gold Box Game Engine (Continue from Last Save on the game chooser).
 */
import type { SlotSummary } from "./save-slots.js";

export interface ContinueSave {
  kind: "slot" | "autosave" | "quick" | "crash";
  letter: string;
  /** The autosave's place in the slot's copies. */
  index?: number;
  /** 0 for a slot saved before dates were kept. */
  savedAt: number;
  place?: { area: number; mapId?: number };
  party: string[];
  description?: string;
}

export function latestSave(slots: readonly SlotSummary[], quick?: SlotSummary, crash?: SlotSummary): ContinueSave | undefined {
  const found: ContinueSave[] = [];
  for (const slot of slots) {
    if (slot.unreadable) continue;
    if (slot.party.length) {
      found.push({ kind: "slot", letter: slot.letter, savedAt: slot.savedAt ?? 0, place: slot.place, party: slot.party, description: slot.description });
    }
    (slot.copies ?? []).forEach((copy, index) => {
      if (copy.auto && copy.party.length) {
        found.push({ kind: "autosave", letter: slot.letter, index, savedAt: copy.keptAt, place: copy.place, party: copy.party, description: copy.description });
      }
    });
  }
  if (quick?.savedAt && quick.party.length) found.push({ kind: "quick", letter: quick.letter, savedAt: quick.savedAt, place: quick.place, party: quick.party });
  if (crash?.savedAt && crash.party.length) found.push({ kind: "crash", letter: crash.letter, savedAt: crash.savedAt, place: crash.place, party: crash.party });
  return found.reduce<ContinueSave | undefined>((best, save) => !best || save.savedAt > best.savedAt ? save : best, undefined);
}
