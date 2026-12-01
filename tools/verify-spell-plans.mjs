import assert from "node:assert/strict";
import { Cpu } from "../src/cpu/machine.ts";
import {
  openSpellPlans,
  readSpellPlans,
  replenishSpellPlan,
} from "./spell-plans.ts";
const spells = [
  { id: 1, pool: "cleric:1" },
  { id: 3, pool: "cleric:1" },
  { id: 30, pool: "mage:1" },
];
const current = [1, 0x83, ...Array(19).fill(0)];
const planned = [3, 3, 3];
const next = replenishSpellPlan(current, planned, spells, { "cleric:1": 3 });
assert.deepEqual(next.slice(0, 4), [1, 0x83, 0x83, 0]);
assert.deepEqual(
  current.slice(0, 3),
  [1, 0x83, 0],
  "the input record is unchanged",
);
assert.deepEqual(
  replenishSpellPlan(next, planned, spells, { "cleric:1": 3 }),
  next,
);
assert.deepEqual(
  replenishSpellPlan(current, [30, 3, 3], spells, {
    "cleric:1": 3,
    "mage:1": 0,
  }),
  next,
);
assert.deepEqual(
  replenishSpellPlan(current, [99], spells, { "cleric:1": 3 }),
  current,
);
const full = Array(21).fill(1);
assert.deepEqual(
  replenishSpellPlan(full, [3], spells, { "cleric:1": 30 }),
  full,
);
const saved = readSpellPlans(
  JSON.parse('{"ELSPETH":[3,3],"BROKEN":[128],"TOO_LONG":[],"__proto__":[3]}'),
);
assert.deepEqual(saved.ELSPETH, [3, 3]);
assert.equal(saved.BROKEN, undefined);
assert.equal(Object.getPrototypeOf(saved), null);
saved.ELSPETH.push(1);
assert.deepEqual(readSpellPlans({ ELSPETH: [3, 3] }).ELSPETH, [3, 3]);
console.log(
  "Spell plans preserve exceptions, count pending copies, enforce slot pools, reject unavailable spells and validate saved metadata.",
);

const book = openSpellPlans(new Cpu());
const rosterKey = JSON.stringify(["ELSPETH", 7, 1]);
const rosterRecord = new Uint8Array(0x11d);
rosterRecord[0] = 7;
rosterRecord.set(Buffer.from("ELSPETH"), 1);
rosterRecord[0x2e] = 7;
rosterRecord[0x9e] = 1;
book.restore(undefined);
assert.deepEqual(
  Object.keys(book.snapshot()),
  [],
  "an old slot starts without plans",
);
book.adoptRosterRecord(rosterRecord, { [rosterKey]: [3, 3] });
assert.deepEqual(
  book.snapshot()[rosterKey],
  [3, 3],
  "adding a roster caster imports that caster's saved plan",
);
book.restore({ [rosterKey]: [] });
book.adoptRosterRecord(rosterRecord, { [rosterKey]: [3, 3] });
assert.deepEqual(
  book.snapshot()[rosterKey],
  [],
  "an intentionally empty plan wins over a roster default",
);

let changedIdentity;
book.onChange((identity) => {
  changedIdentity = identity;
});
book.restore(undefined);
book.publishRosterRecord(rosterRecord);
assert.equal(changedIdentity, rosterKey);
assert.deepEqual(
  book.snapshot()[rosterKey],
  [],
  "an old-slot character saved to the roster publishes an empty plan",
);
