import assert from "node:assert/strict";
import { Cpu } from "../src/cpu/machine.js";
import { code, data, far, isAt, isFar, loadTranslation, segment } from "../src/runtime/bindings.js";
import { attachDos } from "../src/runtime/dos.js";
import { farCall, farCallObservers } from "../src/runtime/far.js";
import { installImage } from "../src/runtime/overlay.js";
import { affectTypes, installClassRules, keepClassAffects } from "./class-rules.js";
import { gameFiles, gameProgram, readGameFile, requireBrowserGameRoot, usePortPaths } from "./gamedata.js";
import { cureDisease, layOnHands, paladinPowers } from "./paladin-powers.js";
import { callOriginal } from "./original-call.js";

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
  if (isAt(cpu, cpu.ip, code.titlePublisher) && isFar(seg, off, far.showPicture)) throw reachedTitle;
});
assert.throws(() => farCall(cpu, boot.cs, boot.ip), error => error === reachedTitle);
farCallObservers.delete(cpu);
const ds = segment.data;
const paladin = { segment: 0x9300, offset: 0 }, fighter = { segment: 0x9320, offset: 0 };
const nodeSegment = 0x9340;
cpu.mem.fill(0, cpu.linear(paladin.segment, 0), cpu.linear(nodeSegment, 64));
cpu.write8(paladin.segment, 0x99, 4);
cpu.write8(fighter.segment, 0x98, 4);
const hit = (target: typeof paladin, type: number, duration: number) =>
  callOriginal(cpu, code.addAffect, [target.segment, target.offset, type, duration, 0, 0]);
for (const type of [0x22, 0x2c]) {
  hit(fighter, type, 10);
  assert.ok(affectTypes(cpu, fighter).includes(type));
  hit(paladin, type, 10);
  assert.ok(!affectTypes(cpu, paladin).includes(type), `disease ${type} took hold before another input`);
  for (const target of [paladin, fighter]) {
    cpu.write8(ds, data.incomingAffect, type);
    callOriginal(cpu, code.checkAffects, [9, target.segment, 0]);
    assert.equal(cpu.read8(ds, data.incomingAffect), target === paladin ? 0 : type);
  }
}
callOriginal(cpu, code.initializeAffects, []);
// A pre-existing disease dispatches two handlers: one drains Strength, the other HP.
// Neither may run when curing imported records or during combat before the player next has control.
cpu.write8(fighter.segment, 0x10, 16);
cpu.write8(fighter.segment, 0x11b, 10);
cpu.write8(ds, data.gameState, 5);
callOriginal(cpu, code.dispatchAffect, [0x22, fighter.segment, 0, nodeSegment, 0, 1]);
assert.equal(cpu.read8(fighter.segment, 0x10), 15);
assert.equal(cpu.read8(fighter.segment, 0x11b), 9);
cpu.write8(paladin.segment, 0x10, 16);
cpu.write8(paladin.segment, 0x11b, 10);
callOriginal(cpu, code.dispatchAffect, [0x22, paladin.segment, 0, nodeSegment, 0, 1]);
assert.equal(cpu.read8(paladin.segment, 0x10), 16);
assert.equal(cpu.read8(paladin.segment, 0x11b), 10);
assert.deepEqual(affectTypes(cpu, paladin), []);
// An imported paladin with a temporary Protection spell acquires an unlimited aura on the same node.
cpu.write16(ds, data.combatRoster, 0);
cpu.write16(ds, data.combatRoster + 2, paladin.segment);
hit(paladin, 8, 10);
keepClassAffects(cpu);
const duration = () => cpu.read16(cpu.read16(paladin.segment, 0x81), cpu.read16(paladin.segment, 0x7f) + 1);
assert.equal(duration(), 0);
assert.deepEqual(affectTypes(cpu, paladin), [8]);
callOriginal(cpu, code.removeAffect, [paladin.segment, 0, 8, 0, 0]);
assert.deepEqual(affectTypes(cpu, paladin), []);
// A dispel between turns must not leave an opening in the innate protection. The game's
// own handler changes the attack and save adjustments by two only against an evil actor.
cpu.write16(ds, data.actor, 0);
cpu.write16(ds, data.actor + 2, fighter.segment);

for (const alignment of [2, 0]) {
  cpu.write8(fighter.segment, 0xa0, alignment);
  cpu.write8(ds, data.saveAdjustment, 10);
  cpu.write8(ds, data.attackAdjustment, 10);
  callOriginal(cpu, code.activeAffect, [paladin.segment, 0, 8]);
  assert.equal(cpu.read8(ds, data.saveAdjustment), alignment === 2 ? 12 : 10);
  assert.equal(cpu.read8(ds, data.attackAdjustment), alignment === 2 ? 8 : 10);
}
assert.equal(duration(), 0);
assert.deepEqual(affectTypes(cpu, paladin), [8]);
console.log(`${version}: both disease applications rejected before input; imported disease causes no STR or HP loss. Innate Protection adjusts the native evil attack by two after a dispel; good attacks unchanged.`);

// A large enough wound exposes the exact healing amount. The saved-game replay also covers
// clamping a smaller wound and keeping the daily and weekly uses across a restart.
cpu.write16(ds, data.actor + 2, paladin.segment);
cpu.write8(paladin.segment, 0x99, 7);
cpu.write8(paladin.segment, 0x32, 42);
cpu.write8(paladin.segment, 0x11b, 10);
assert.equal(paladinPowers(cpu), undefined, "no powers during combat");
cpu.write8(ds, data.gameState, 0);
assert.equal(paladinPowers(cpu)?.curesLeft, 2);
layOnHands(cpu, 0);
assert.equal(cpu.read8(paladin.segment, 0x11b), 24);
assert.equal(layOnHands(cpu, 0), undefined);
assert.equal(cpu.read8(paladin.segment, 0x11b), 24);
console.log("Level-seven Lay on Hands restored exactly 14 HP once; unavailable during combat.");
cpu.write8(paladin.segment, 0x99, 1);
cpu.write8(ds, data.gameState, 5);
// Naturally applied disease with real end handlers. A terminal pulse also causes helplessness.
const patient = { segment: 0x9350, offset: 0 };
cpu.mem.fill(0, cpu.linear(patient.segment, 0), cpu.linear(patient.segment, 285));
cpu.write8(patient.segment, 0, 5);
cpu.mem.set(Buffer.from("BAIRD"), cpu.linear(patient.segment, 1));
cpu.write8(patient.segment, 0x10, 3);
cpu.write8(patient.segment, 0x11b, 1);
cpu.write8(paladin.segment, 0x11b, 12);
cpu.write16(paladin.segment, 0x104, patient.offset);
cpu.write16(paladin.segment, 0x106, patient.segment);
cpu.write16(ds, data.actor, 0);
cpu.write16(ds, data.actor + 2, paladin.segment);
callOriginal(cpu, code.applyAffect, [patient.segment, 0, 0x22, 10, 0, 1, 0, 0, nodeSegment, 0]);
assert.deepEqual(affectTypes(cpu, patient), [0x22]);
callOriginal(cpu, code.removeAffect, [patient.segment, 0, 0x22, 0, 0]);
assert.deepEqual(affectTypes(cpu, patient).sort(), [0x1f, 0x2b, 0x2c].sort(), "native disease expiration leaves its secondary conditions");
cpu.write16(ds, data.spellTarget, 0x4321);
cpu.write16(ds, data.spellTarget + 2, fighter.segment);
cpu.write8(ds, data.gameState, 0);
assert.equal(cureDisease(cpu, 1), "BAIRD is cured of disease.");
assert.deepEqual(affectTypes(cpu, patient), [], "Cure must clear disease, weakening, and associated helplessness");
assert.equal(cpu.read8(patient.segment, 0x11b), 1, "curing must not run another HP drain");
assert.equal(paladinPowers(cpu)?.curesLeft, 0);
assert.equal(cpu.read16(ds, data.spellTarget), 0x4321);
assert.equal(cpu.read16(ds, data.spellTarget + 2), fighter.segment);
assert.equal(cpu.read8(ds, data.curingDisease), 0);
console.log("Native Cure clears active disease, weakness, and helplessness without further damage; one charge spent.");
