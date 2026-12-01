// Character statistics (#399): counted around the game's own damage routine, once per call, by the
// documented rules, without changing what the routine does.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Cpu } from "../src/cpu/machine.js";
import { code, data, far, isAt, isFar, loadTranslation, segment } from "../src/runtime/bindings.js";
import { attachDos } from "../src/runtime/dos.js";
import { farCall, farCallObservers } from "../src/runtime/far.js";
import { installImage, loadedSlices } from "../src/runtime/overlay.js";
import { characterStatistics, installCharacterStatistics, withoutStatistics } from "./character-stats.js";
import { gameFiles, gameProgram, readGameFile, requireBrowserGameRoot, usePortPaths } from "./gamedata.js";
import { callOriginal, type Character } from "./original-call.js";

const root = requireBrowserGameRoot();
const overlays = readGameFile(root, "GAME.OVR");
const version = await loadTranslation(overlays);
const cpu = new Cpu();
const boot = installImage(cpu, gameProgram(root), overlays);
attachDos(cpu, usePortPaths(gameFiles(root)));
cpu.ss = boot.ss; cpu.sp = boot.sp || 0xfffe; cpu.ds = 0x2000; cpu.es = 0x9ff0; cpu.write16(cpu.es, 2, 0x9ff0);
cpu.stepBudget = 50_000_000;
const reachedTitle = new Error("title");
farCallObservers.set(cpu, (seg, off) => { if (isAt(cpu, cpu.ip, code.titlePublisher) && isFar(seg, off, far.showPicture)) throw reachedTitle; });
assert.throws(() => farCall(cpu, boot.cs, boot.ip), (error) => error === reachedTitle);
farCallObservers.delete(cpu);
installCharacterStatistics(cpu);

const fixture = JSON.parse(readFileSync("qa/fixtures/walk-grishnak-inn/after/H.json", "utf8"));
const place = (file: string, at: number): Character => {
  cpu.mem.set(Buffer.from(fixture.party[file], "base64").subarray(0, 0x11d), cpu.linear(at, 0));
  return { segment: at, offset: 0 };
};
const aelar = place("SAVE\\CHRDATH1.SAV", 0x9300), brennan = place("SAVE\\CHRDATH2.SAV", 0x9320);
const boar = place("SAVE\\CHRDATH3.SAV", 0x9340);
const set = (who: Character, at: number, value: number) => cpu.write8(who.segment, at, value);
function fight(hp: number) {
  for (const who of [aelar, brennan, boar]) { set(who, 0x10c, 0); set(who, 0x10d, 1); set(who, 0x11b, hp); set(who, 0x10e, 0); }
  set(boar, 0x10e, 1);
  cpu.write8(segment.data, data.gameState, 5);
}
const turn = (who: Character) => { cpu.write16(segment.data, data.actor, who.offset); cpu.write16(segment.data, data.actor + 2, who.segment); };
const hit = (target: Character, amount: number) => callOriginal(cpu, code.damageCombatant, [target.segment, target.offset, amount]);
const stats = characterStatistics(cpu);
const name = (who: Character) => Buffer.from(cpu.mem.subarray(cpu.linear(who.segment, 1), cpu.linear(who.segment, 1) + cpu.read8(who.segment, 0))).toString("latin1");

fight(20);
turn(aelar); hit(boar, 5);
turn(brennan); hit(boar, 30);
const record = (fields: Partial<Record<"kills" | "dealt" | "taken" | "healed" | "mended", number>>) =>
  ({ kills: 0, dealt: 0, taken: 0, healed: 0, mended: 0, ...fields });
assert.deepEqual(stats.of(cpu, aelar), record({ dealt: 5 }));
assert.deepEqual(stats.of(cpu, brennan), record({ kills: 1, dealt: 30 }), "the blow counts as the game reports it, and the blow that downs it is the kill");
assert.notEqual(cpu.read8(boar.segment, 0x10c), 0, "the native routine still put the target down");
// A blow on a target already down is not another kill (its damage still counts, as reported).
hit(boar, 3);
assert.equal(stats.of(cpu, brennan).kills, 1);
// The enemy's turn: party damage taken, no one credited.
turn(boar); hit(aelar, 4);
assert.deepEqual(stats.of(cpu, aelar), record({ dealt: 5, taken: 4 }));
// Friendly fire (an area spell on one's own side) is taken, never dealt.
turn(brennan); hit(aelar, 2);
assert.deepEqual(stats.of(cpu, aelar), record({ dealt: 5, taken: 6 }));
assert.equal(stats.of(cpu, brennan).dealt, 33);
// Out of battle (a trap): taken only.
cpu.write8(segment.data, data.gameState, 0);
turn(aelar); hit(brennan, 1);
assert.equal(stats.of(cpu, brennan).taken, 1);
assert.equal(stats.of(cpu, aelar).dealt, 5);

// Healing through the native heal routine: BRENNAN's spell on AELAR, never past the maximum.
cpu.write8(segment.data, data.gameState, 0);
set(aelar, 0x10c, 0); set(aelar, 0x11b, 10); set(aelar, 0x32, 14); set(brennan, 0x10c, 0);
turn(brennan);
callOriginal(cpu, code.healCharacter, [aelar.segment, aelar.offset, 8, 0]);
assert.equal(cpu.read8(aelar.segment, 0x11b), 14, "the native routine stops at the maximum");
assert.equal(stats.of(cpu, brennan).healed, 4, "healing given is what the routine added");
assert.equal(stats.of(cpu, aelar).mended, 4);
// Natural healing at Rest (the call comes from slice 20) is received, and no one's gift.
set(aelar, 0x11b, 12);
const host = cpu.cs;
cpu.cs = loadedSlices.find(({ index }) => index === 20)!.loadPara;
try { callOriginal(cpu, code.healCharacter, [aelar.segment, aelar.offset, 1, 0]); } finally { cpu.cs = host; }
assert.equal(stats.of(cpu, aelar).mended, 5);
assert.equal(stats.of(cpu, brennan).healed, 4);

// A developer's win is not counted.
const before = stats.snapshot();
withoutStatistics(() => { cpu.write8(segment.data, data.gameState, 5); fight(20); turn(aelar); hit(boar, 255); });
assert.deepEqual(stats.snapshot(), before);

// A slot restores its counts exactly; a legacy slot (none saved) starts at zero.
const saved = stats.snapshot();
stats.restore(undefined);
assert.deepEqual(stats.of(cpu, aelar), record({}));
stats.restore(JSON.parse(JSON.stringify(saved)));
assert.deepEqual(stats.of(cpu, brennan), record({ kills: 1, dealt: 33, taken: 1, healed: 4 }));
stats.restore({ bogus: { kills: 5 }, [JSON.stringify([name(aelar), 0, 0])]: { kills: -1, dealt: "x", taken: 2 } });
assert.equal(Object.keys(stats.snapshot()).length, 1, "only character keys are kept");
console.log(`Character statistics in ${version}: kills, damage and healing counted once per native damage and heal call.`);
