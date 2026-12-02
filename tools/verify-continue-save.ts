// npx tsx tools/verify-continue-save.ts
// Continue (#533): which save is the most recent. Slots by savedAt, autosaves by keptAt, the quick save by
// savedAt; unreadable slots, empty slots and copies kept by hand are never offered.
import assert from "node:assert/strict";
import { latestSave } from "./continue-save.js";

const party = ["AELAR"];
assert.equal(latestSave([]), undefined);
assert.equal(latestSave([{ letter: "A", party: [] }]), undefined);
assert.deepEqual(latestSave([{ letter: "A", party, savedAt: 10 }, { letter: "B", party, savedAt: 20, place: { area: 1 } }]),
  { kind: "slot", letter: "B", savedAt: 20, place: { area: 1 }, party, description: undefined });
assert.equal(latestSave([{ letter: "A", party, savedAt: 10 }, { letter: "B", party, savedAt: 99, unreadable: "bad" }])?.letter, "A");
const copies = [{ keptAt: 30, party, auto: true as const }, { keptAt: 40, party }];
assert.deepEqual(latestSave([{ letter: "C", party, savedAt: 10, copies }]),
  { kind: "autosave", letter: "C", index: 0, savedAt: 30, place: undefined, party, description: undefined });
assert.equal(latestSave([{ letter: "C", party, savedAt: 10, copies }], { letter: "J", party, savedAt: 50 })?.kind, "quick");
assert.equal(latestSave([{ letter: "C", party, savedAt: 60 }], { letter: "J", party, savedAt: 50 })?.kind, "slot");
console.log("Verified which save Continue offers.");
// A slot from before dates were kept: offered when it is all there is, never over a dated save.
assert.equal(latestSave([{ letter: "H", party }])?.letter, "H");
assert.equal(latestSave([{ letter: "H", party }, { letter: "A", party, savedAt: 5 }])?.letter, "A");
console.log("Verified undated slots.");
