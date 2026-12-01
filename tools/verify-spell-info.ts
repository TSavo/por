import { callOriginal } from "./original-call.js";
import assert from "node:assert/strict";
import { Cpu } from "../src/cpu/machine.js";
import { code, codeSegment, data, loadTranslation, segment } from "../src/runtime/bindings.js";
import { installImage } from "../src/runtime/overlay.js";
import { gameProgram, readGameFile, requireBrowserGameRoot } from "./gamedata.js";
import { spellInfo, spellCatalog, knownSpells, spellSlots, spellCasterLevel, spellRange, selectedSpellInformation } from "./spell-info.js";
const root = requireBrowserGameRoot();
const overlays = readGameFile(root, "GAME.OVR");
const version = await loadTranslation(overlays);
const cpu = new Cpu();
installImage(cpu, gameProgram(root), overlays);
const before = cpu.mem.slice();
const catalog = spellCatalog(cpu);
assert.equal(catalog.length, 56);
assert.ok(catalog.every(spell => spell.description.length > 15));
assert.equal(catalog[0]!.name, "Bless");
assert.equal(catalog[2]!.name, "Cure Light Wounds");
assert.equal(catalog[50]!.name, "Lightning Bolt");
assert.equal(catalog[55]!.name, "Restoration");
assert.ok(catalog.every(row => row.name.length > 0 && row.level > 0 && row.castingClass <= 1));
const bless = spellInfo(cpu, 1)!;
assert.equal(bless.rangeFixed, 6);
assert.equal(bless.durationFixed, 6);
assert.equal(spellRange(bless, 8), 6);
const member = { segment: 0x7000, offset: 0 };
cpu.write8(member.segment, 0x33, 1);
cpu.write8(member.segment, 0x96, 7);
cpu.write8(member.segment, 0xb2, 3);
assert.deepEqual(knownSpells(cpu, member).map(row => row.id), [1]);
assert.equal(spellSlots(cpu, member, bless), 3);
assert.equal(spellCasterLevel(cpu, member, bless), 7);
assert.equal(spellCasterLevel(cpu, member, bless, true), 6);
cpu.write8(member.segment,0xb8,2);
assert.equal(spellSlots(cpu,member,{castingClass:1,level:4}),0,"b8 is an XP-award field, not a fourth spell capacity");
assert.equal(spellSlots(cpu,member,{castingClass:0,level:4}),0);
assert.equal(spellInfo(cpu, 0), undefined);
assert.equal(spellInfo(cpu, 68), undefined);
// Catalog lookup must not change guest memory, including RNG or transient targeting state.
const installed = cpu.mem.slice(cpu.linear(segment.data, 0), cpu.linear(segment.data, 0) + 0x10000);
assert.deepEqual(installed, before.subarray(cpu.linear(segment.data, 0), cpu.linear(segment.data, 0) + 0x10000));
console.log(`${version}: all 56 spell names/rows read, known spell and slot eligibility verified, no guest mutation.`);

cpu.ss=0x8000;cpu.sp=0xfffe;cpu.ds=segment.data;
cpu.write8(segment.data,data.usingSpellItem,1);
const nativeItemRange=callOriginal(cpu,code.calculateSpellRange,[60]) & 255;
assert.equal(nativeItemRange,28);
assert.equal(nativeItemRange,spellRange(spellInfo(cpu,60)!,6));
console.log("Native item targeting confirms Javelin range uses six, independently of its special caster level.");

// A multiclass book can contain two differently cast spells with the same printed name.
// The native list index, including its heading, must determine which ID is highlighted.
const selectorSegment=codeSegment(code.spellSelector);
assert.ok(selectorSegment!==undefined);
cpu.cs=selectorSegment;cpu.ip=code.spellSelector.at;cpu.bp=0x200;
cpu.write16(cpu.ss,cpu.bp+6,0x300);cpu.write16(cpu.ss,cpu.bp+8,cpu.ss);
cpu.write16(segment.data,data.actor,member.offset);cpu.write16(segment.data,data.actor+2,member.segment);
cpu.write8(member.segment,0x96,2);cpu.write8(member.segment,0x9b,5);
cpu.write16(segment.data,data.activeSpellList,0);cpu.write16(segment.data,data.activeSpellList+2,0x7200);
for(const index of [0,1,2]) {
 cpu.write8(0x7200,index*100+0x29,index===0?1:0);
 cpu.write16(0x7200,index*100+0x2a,index<2?(index+1)*100:0);
 cpu.write16(0x7200,index*100+0x2c,index<2?0x7200:0);
}
cpu.write8(segment.data,data.activeSpellIds,5);cpu.write8(segment.data,data.activeSpellIds+1,11);
cpu.write16(cpu.ss,0x300,1);
assert.equal(selectedSpellInformation(cpu,[],"CHOOSESPELL:MEMORIZEEXIT")?.casterLevel,2);
cpu.write16(cpu.ss,0x300,2);
const mageDetection=selectedSpellInformation(cpu,[],"CHOOSESPELL:MEMORIZEEXIT");
assert.equal(mageDetection?.spell.id,11);
assert.equal(mageDetection?.casterLevel,5);
console.log("Duplicate printed names retain their distinct native class, spell ID and caster level.");
