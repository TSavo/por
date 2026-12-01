import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openSaveSlots } from "./save-slots.ts";
const dir = mkdtempSync(join(tmpdir(), "por-plan-saves-"));
try {
  const slot = JSON.parse(
    readFileSync(
      new URL("../qa/fixtures/paladin-at-gate/H.json", import.meta.url),
    ),
  );
  writeFileSync(join(dir, "H.json"), JSON.stringify(slot));
  let saves = openSaveSlots(dir);
  assert.equal(saves.get(slot.name).enhancements, undefined);
  saves.saveRosterEnhancements({ spellPlans: { ELSPETH: [3, 3] } });
  saves.saveRoster("SAVE\\ELSPETH.CHA", new Uint8Array([1, 2, 3]));
  assert.deepEqual(
    openSaveSlots(dir).rosterEnhancements().spellPlans.ELSPETH,
    [3, 3],
  );
  const plans = {
    spellPlans: { ELSPETH: [3, 3] },
    bestiary: { version: 1, entries: [] },
    weapons: {},
  };
  saves.save(
    slot.name,
    Buffer.from(slot.data, "base64"),
    slot.leads,
    slot.tracked,
    saves.partyFiles(slot.name),
    undefined,
    plans,
  );
  plans.spellPlans.ELSPETH.push(1);
  saves = openSaveSlots(dir);
  assert.deepEqual(
    saves.get(slot.name).enhancements.spellPlans.ELSPETH,
    [3, 3],
  );
  assert.equal(saves.get(slot.name).data, slot.data);
  assert.deepEqual(saves.get(slot.name).party, slot.party);
  saves.save(
    slot.name,
    Buffer.from(slot.data, "base64"),
    slot.leads,
    slot.tracked,
    saves.partyFiles(slot.name),
  );
  assert.equal(openSaveSlots(dir).get(slot.name).enhancements, undefined);
  console.log(
    "Save metadata survives reopening, stays independent of caller mutations and native DOS bytes, and clears for saves without enhancements.",
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
