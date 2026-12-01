import assert from "node:assert/strict";
import { Cpu } from "../src/cpu/machine.js";
import {
  code,
  data,
  far,
  isAt,
  isFar,
  loadTranslation,
  segment,
} from "../src/runtime/bindings.js";
import { attachDos } from "../src/runtime/dos.js";
import { farCall, farCallObservers } from "../src/runtime/far.js";
import { installImage } from "../src/runtime/overlay.js";
import {
  affectTypes,
  installClassRules,
  keepClassAffects,
} from "./class-rules.js";
import {
  gameFiles,
  gameProgram,
  readGameFile,
  requireBrowserGameRoot,
  usePortPaths,
} from "./gamedata.js";
import { cureDisease, layOnHands, paladinPowers } from "./paladin-powers.js";
import { callOriginal } from "./original-call.js";

import { readFileSync } from "node:fs";
import { WeaponSets } from "./weapon-sets.js";
const root = requireBrowserGameRoot();
const overlays = readGameFile(root, "GAME.OVR");
const version = await loadTranslation(overlays);
const cpu = new Cpu();
const boot = installImage(cpu, gameProgram(root), overlays);
attachDos(cpu, usePortPaths(gameFiles(root)));
installClassRules(cpu);
cpu.ss = boot.ss;
cpu.sp = boot.sp || 0xfffe;
cpu.ds = 0x2000;
cpu.es = 0x9ff0;
cpu.write16(cpu.es, 2, 0x9ff0);
cpu.stepBudget = 50_000_000;
// Let Turbo Pascal initialize the real heap and system unit before adding and freeing effect nodes.
const reachedTitle = new Error("title");
farCallObservers.set(cpu, (seg, off) => {
  if (
    isAt(cpu, cpu.ip, code.titlePublisher) &&
    isFar(seg, off, far.showPicture)
  )
    throw reachedTitle;
});
assert.throws(
  () => farCall(cpu, boot.cs, boot.ip),
  (error) => error === reachedTitle,
);
farCallObservers.delete(cpu);

const ds = segment.data,
  who = { segment: 0x9300, offset: 0 };
const fixture = JSON.parse(
  readFileSync("qa/fixtures/guide-party-slums-first-training/H.json", "utf8"),
);
cpu.mem.set(
  Buffer.from(fixture.party["SAVE\\CHRDATH1.SAV"], "base64"),
  cpu.linear(who.segment, 0),
);
cpu.write16(who.segment, 0x7f, 0);
cpu.write16(who.segment, 0x81, 0);
const raw = Buffer.from(fixture.party["SAVE\\CHRDATH1.ITM"], "base64");
const items = [
  { segment: 0x9320, offset: 0 },
  { segment: 0x9340, offset: 0 },
  { segment: 0x9360, offset: 0 },
  { segment: 0x9380, offset: 0 },
];
for (let i = 0; i < 3; i++)
  cpu.mem.set(
    raw.subarray(i * 63, i * 63 + 63),
    cpu.linear(items[i]!.segment, 0),
  );
cpu.mem.set(raw.subarray(0, 63), cpu.linear(items[3]!.segment, 0));
cpu.write8(items[3]!.segment, 0, 8);
cpu.mem.set(Buffer.from("Long Bow"), cpu.linear(items[3]!.segment, 1));
cpu.write8(items[3]!.segment, 0x2e, 41);
cpu.write8(items[3]!.segment, 0x34, 0);
for (let i = 0; i < items.length; i++) {
  const next = items[i + 1];
  cpu.write16(items[i]!.segment, 0x2a, next?.offset ?? 0);
  cpu.write16(items[i]!.segment, 0x2c, next?.segment ?? 0);
}
cpu.write16(who.segment, 0xc8, 0);
cpu.write16(who.segment, 0xca, items[0]!.segment);
cpu.write16(ds, data.actor, 0);
cpu.write16(ds, data.actor + 2, who.segment);
callOriginal(cpu, code.rebuildEquipment, [who.segment, 0]);
const store = new WeaponSets();
const choices = store.choices(cpu, who);
console.log(choices.map(({ name, mode }) => ({ name, mode })));
assert.equal(choices.length, 2);
for (const choice of choices) assert.ok(store.designate(cpu, who, choice.id));
const copied = new WeaponSets();
copied.restore(store.snapshot());
assert.deepEqual(copied.snapshot(), store.snapshot());
assert.ok(store.activate(cpu, who, "missile"));
assert.equal(cpu.read8(items[3]!.segment, 0x34), 1, "bow active");
assert.equal(cpu.read8(items[0]!.segment, 0x34), 0, "sword put away");
assert.equal(cpu.read8(items[1]!.segment, 0x34), 0, "shield put away");
assert.ok(store.activate(cpu, who, "melee"));
assert.equal(cpu.read8(items[0]!.segment, 0x34), 1);
assert.equal(cpu.read8(items[3]!.segment, 0x34), 0);
assert.equal(
  cpu.read8(items[1]!.segment, 0x34),
  1,
  "melee restores the previously held shield",
);
console.log(
  "Native weapon switch keeps sword and bow mutually exclusive and un readies the shield for a two-handed bow.",
);

const before = cpu.mem.slice(
  cpu.linear(who.segment, 0),
  cpu.linear(who.segment, 0) + 285,
);
cpu.write8(items[0]!.segment, 0x36, 1);
assert.equal(
  store.activate(cpu, who, "missile"),
  false,
  "cursed sword prevents switching",
);
assert.deepEqual(
  cpu.mem.slice(cpu.linear(who.segment, 0), cpu.linear(who.segment, 0) + 285),
  before,
  "failed switch preserves character",
);
cpu.write8(items[0]!.segment, 0x36, 0);

const remembered = store.selected(cpu, who).melee;
cpu.write8(items[0]!.segment, 0x35, 0xff);
cpu.write8(items[0]!.segment, 0x36, 0);
cpu.write8(items[0]!.segment, 0x3c, 5);
assert.equal(
  store.selected(cpu, who).melee,
  remembered,
  "identification, curse knowledge and charge changes preserve the weapon",
);

// A legal sword plus a hand-held nonweapon blocks a two-handed bow. The native
// Ready refusal must restore the old sword and the exact character/effect state.
callOriginal(cpu, code.readyItem, [items[1]!.segment, 0]);
const wand = { segment: 0x93a0, offset: 0 };
cpu.mem.set(raw.subarray(0, 63), cpu.linear(wand.segment, 0));
cpu.write8(wand.segment, 0x2e, 78);
cpu.write8(wand.segment, 0x34, 1);
cpu.write16(wand.segment, 0x2a, 0);
cpu.write16(wand.segment, 0x2c, 0);
cpu.write16(items[3]!.segment, 0x2a, 0);
cpu.write16(items[3]!.segment, 0x2c, wand.segment);
callOriginal(cpu, code.rebuildEquipment, [who.segment, 0]);
const blocked = cpu.mem.slice(
  cpu.linear(who.segment, 0),
  cpu.linear(who.segment, 0) + 285,
);
assert.equal(store.activate(cpu, who, "missile"), false);
assert.deepEqual(
  cpu.mem.slice(cpu.linear(who.segment, 0), cpu.linear(who.segment, 0) + 285),
  blocked,
  "failed native Ready rolls equipment back",
);
assert.equal(
  cpu.read8(items[0]!.segment, 0x34),
  1,
  "sword remains ready after refusal",
);
assert.equal(cpu.read8(wand.segment, 0x34), 1, "other hand item remains ready");
cpu.write16(items[2]!.segment, 0x2a, 0);
cpu.write16(items[2]!.segment, 0x2c, 0);
assert.equal(
  store.selected(cpu, who).missile,
  undefined,
  "dropped bow is forgotten",
);
assert.equal(store.activate(cpu, who, "missile"), false);

const fighterMask = cpu.read8(who.segment, 0xb0);
cpu.write8(who.segment, 0xb0, 2);
cpu.write8(who.segment, 0x9a, 0);
assert.equal(
  store.choices(cpu, who).length,
  0,
  "a cleric cannot designate the carried sword or bow",
);
assert.equal(store.designate(cpu, who, choices[0]!.id), false);
assert.equal(
  store.selected(cpu, who).melee,
  undefined,
  "illegal old designation is cleared",
);
cpu.write8(items[0]!.segment, 0x2e, 12);
assert.equal(
  store.choices(cpu, who).length,
  1,
  "cleric may designate a carried flail",
);
cpu.write8(who.segment, 0xb0, fighterMask);
