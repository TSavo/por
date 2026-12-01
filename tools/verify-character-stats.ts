// Character statistics (#399): counted around the game's own damage routine, once per call, by the
// documented rules, without changing what the routine does.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Cpu } from "../src/cpu/machine.js";
import { code, data, far, isAt, isFar, loadTranslation, segment } from "../src/runtime/bindings.js";
import { attachDos } from "../src/runtime/dos.js";
import { farCall, farCallObservers, registerFar } from "../src/runtime/far.js";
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
const record = (fields: Partial<Record<"kills" | "dealt" | "taken" | "healed" | "mended" | "cast" | "looted", number>>) =>
  ({ kills: 0, dealt: 0, taken: 0, healed: 0, mended: 0, cast: 0, looted: 0, ...fields });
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

// Spells cast: the native casting routine (a spell its table byte 7 lets one cast out of battle), with stand-ins for the aim (entry 0 of the effect table)
// and the spell's effect, so the routine's own path from aim to effect is what is counted.
const spell = [...Array(60).keys()].slice(1).find((id) => cpu.read8(segment.data, data.spellTable + id * 16 + 7) !== 0)!;
const fake = 0xf800, effects: number[] = [];
let aimed = true;
registerFar(fake, 0x10, (m) => {
  const flag = { offset: m.read16(m.ss, m.sp + 4), segment: m.read16(m.ss, m.sp + 6) };
  m.write8(flag.segment, flag.offset, aimed ? 1 : 0);
  m.retf(8);
});
registerFar(fake, 0x20, (m) => { effects.push(m.read8(segment.data, data.castSpell)); m.retf(0); });
const table = (id: number, off: number) => { cpu.write16(segment.data, data.spellEffects + id * 4, off); cpu.write16(segment.data, data.spellEffects + id * 4 + 2, fake); };
const savedTable = [0, spell].map((id) => [cpu.read16(segment.data, data.spellEffects + id * 4), cpu.read16(segment.data, data.spellEffects + id * 4 + 2)]);
table(0, 0x10); table(spell, 0x20);
const cast = (who: Character) => {
  turn(who);
  cpu.write8(segment.data, data.gameState, 0);
  callOriginal(cpu, code.castingSpell, [spell, 0, 0, cpu.ss, 0xff00]);
};
cast(brennan);
assert.deepEqual(effects, [spell], "the routine reached the spell's effect once");
assert.equal(stats.of(cpu, brennan).cast, 1, "a cast that reached its effect is counted");
aimed = false; cast(brennan);
assert.equal(effects.length, 1); assert.equal(stats.of(cpu, brennan).cast, 1, "a cast given up at the aim is not");
aimed = true; cpu.write8(segment.data, data.usingSpellItem, 1); cast(aelar); cpu.write8(segment.data, data.usingSpellItem, 0);
assert.equal(effects.length, 2); assert.equal(stats.of(cpu, aelar).cast, 0, "a wand's or scroll's spell is not the caster's");
[0, spell].forEach((id, index) => { cpu.write16(segment.data, data.spellEffects + id * 4, savedTable[index]![0]!); cpu.write16(segment.data, data.spellEffects + id * 4 + 2, savedTable[index]![1]!); });

// Items looted: the native Take Items, with a stand-in for its list selector (Take on the first item,
// then Exit), so the game's own give and unlink run. Treasure items come from the game's own GetMem.
function getMem(size: number): Character {
  const sp = cpu.sp, result = { segment: 0x9300, offset: 0x1ff0 };
  if (version !== "1.3") { cpu.push(result.segment); cpu.push(result.offset); }
  cpu.push(size);
  cpu.push(cpu.cs);
  cpu.push(cpu.ip);
  if (version === "1.3") farCall(cpu, 0xaf8, 0x23f);
  else farCall(cpu, 0x5bb, 0x329);
  assert.equal(cpu.sp, sp);
  return version === "1.3" ? { segment: cpu.dx, offset: cpu.ax }
    : { segment: cpu.read16(result.segment, result.offset + 2), offset: cpu.read16(result.segment, result.offset) };
}
const template = Buffer.from(fixture.party["SAVE\\CHRDATH1.ITM"], "base64").subarray(0, 63);
const treasure = [getMem(63), getMem(63)];
treasure.forEach((item, index) => {
  cpu.mem.set(template, cpu.linear(item.segment, item.offset));
  const next = treasure[index + 1];
  cpu.write16(item.segment, item.offset + 0x2a, next?.offset ?? 0);
  cpu.write16(item.segment, item.offset + 0x2c, next?.segment ?? 0);
});
cpu.write16(segment.data, data.treasureItems, treasure[0]!.offset);
cpu.write16(segment.data, data.treasureItems + 2, treasure[0]!.segment);
set(aelar, 0x10e, 0); cpu.write16(aelar.segment, 0xc8, 0); cpu.write16(aelar.segment, 0xca, 0); cpu.write8(aelar.segment, 0xc7, 0);
const selectorSlice = loadedSlices.find(({ index }) => index === (code.takeItemsSelector as { slice: number }).slice)!;
const selector = selectorSlice.procs.get(code.takeItemsSelector.at)!;
let picks = 0;
selectorSlice.procs.set(code.takeItemsSelector.at, (m) => {
  // (key var, selected var, list var, row var), each a far pointer, as Take Items pushes them.
  const key = { offset: m.read16(m.ss, m.sp + 0x10), segment: m.read16(m.ss, m.sp + 0x12) };
  const selected = { offset: m.read16(m.ss, m.sp + 0xc), segment: m.read16(m.ss, m.sp + 0xe) };
  const take = picks++ === 0;
  m.write8(key.segment, key.offset, take ? 0x54 : 0x45);
  if (take) {
    m.write16(selected.segment, selected.offset, m.read16(segment.data, data.treasureItems));
    m.write16(selected.segment, selected.offset + 2, m.read16(segment.data, data.treasureItems + 2));
  }
  m.retf(0x10);
});
try {
  cpu.write8(segment.data, data.gameState, 0);
  turn(aelar);
  callOriginal(cpu, code.takeTreasureItems, []);
} finally {
  selectorSlice.procs.set(code.takeItemsSelector.at, selector);
}
assert.equal(cpu.read16(segment.data, data.treasureItems), treasure[1]!.offset, "the game's Take moved the first item off the treasure");
assert.notEqual(cpu.read16(aelar.segment, 0xca), 0, "and gave it to the taker");
assert.equal(stats.of(cpu, aelar).looted, 1, "one item looted");

// A developer's win is not counted.
const before = stats.snapshot();
withoutStatistics(() => { cpu.write8(segment.data, data.gameState, 5); fight(20); turn(aelar); hit(boar, 255); });
assert.deepEqual(stats.snapshot(), before);

// A slot restores its counts exactly; a legacy slot (none saved) starts at zero.
const saved = stats.snapshot();
stats.restore(undefined);
assert.deepEqual(stats.of(cpu, aelar), record({}));
stats.restore(JSON.parse(JSON.stringify(saved)));
assert.deepEqual(stats.of(cpu, brennan), record({ kills: 1, dealt: 33, taken: 1, healed: 4, cast: 1 }));
stats.restore({ bogus: { kills: 5 }, [JSON.stringify([name(aelar), 0, 0])]: { kills: -1, dealt: "x", taken: 2 } });
assert.equal(Object.keys(stats.snapshot()).length, 1, "only character keys are kept");
// The roster: the character file the game writes carries the Record; reading it back brings it to a
// campaign that has none for that character, and never over one it keeps.
stats.restore(JSON.parse(JSON.stringify(saved)));
const file = Uint8Array.from({ length: 0x11d }, (_, index) => cpu.read8(brennan.segment, (brennan.offset + index) & 0xffff));
const carried = stats.recordOfRosterFile(file);
assert.deepEqual(carried?.record, stats.of(cpu, brennan), "the roster file takes the character's Record");
const rosterSaved = { [carried!.key]: carried!.record };
stats.restore(undefined);
stats.adoptRosterFile(file, rosterSaved);
assert.deepEqual(stats.of(cpu, brennan), record({ kills: 1, dealt: 33, taken: 1, healed: 4, cast: 1 }), "an added character brings its Record");
stats.restore({ [carried!.key]: record({ kills: 7 }) });
stats.adoptRosterFile(file, rosterSaved);
assert.equal(stats.of(cpu, brennan).kills, 7, "a campaign's own Record for the character stays");
console.log(`Character statistics in ${version}: kills, damage, healing, spells cast and items looted counted once per native call.`);
