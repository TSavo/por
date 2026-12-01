import { callTrace, gameProgress, resetFarBudget, spMin, spMax } from "../src/runtime/far.js";
import assert from "node:assert/strict";
import { Cpu } from "../src/cpu/machine.js";
import { code, data, loadTranslation, segment } from "../src/runtime/bindings.js";
import { installImage } from "../src/runtime/overlay.js";
import { gameProgram, readGameFile, requireBrowserGameRoot } from "./gamedata.js";
import { callOriginal } from "./original-call.js";
import { nativeAreaPreview, nativeBoltPreview } from "./spell-preview.js";
const root=requireBrowserGameRoot();
const overlays=readGameFile(root,"GAME.OVR");
const version=await loadTranslation(overlays);
const cpu=new Cpu();
installImage(cpu,gameProgram(root),overlays);
cpu.ss=0x8000;cpu.sp=0xfffe;cpu.ds=segment.data;
const arena=0x6000;
cpu.write8(arena,6,0);
cpu.write16(segment.data,data.combatArena,0);
cpu.write16(segment.data,data.combatArena+2,arena);
cpu.mem.fill(5,cpu.linear(arena,7),cpu.linear(arena,7)+1250);
cpu.write8(segment.data,data.combatLocations+3,3);
for(const [index,x,y] of [[1,10,10],[2,11,10],[3,20,20]]) {
 const target=0x7000+index*0x20;
 cpu.write16(segment.data,data.combatCreatures+index*4,0);
 cpu.write16(segment.data,data.combatCreatures+index*4+2,target);
 cpu.write8(segment.data,data.combatLocations+index*4,x!);
 cpu.write8(segment.data,data.combatLocations+index*4+1,y!);
 cpu.write8(segment.data,data.combatLocations+index*4+3,1);
 cpu.write8(target,0,1);cpu.write8(target,1,64+index!);
 cpu.write8(target,0x10e,index===1?0:1);
}
cpu.write16(segment.data,data.actor,0);
cpu.write16(segment.data,data.actor+2,0x7020);
let liveWrites=0, liveReads=0;
cpu.onMemoryWrite=()=>{liveWrites++;return false;};
cpu.onMemoryRead=()=>{liveReads++;return undefined;};
const before=cpu.mem.slice();
const preview=nativeAreaPreview(cpu,10,10,2);
assert.deepEqual(cpu.mem,before,"preview must not touch live guest memory");
assert.equal(liveWrites,0,"preview must not invoke the live knowledge/write observers");
assert.equal(liveReads,0,"preview must not invoke live read observers");
cpu.onMemoryWrite=null;cpu.onMemoryRead=null;

callOriginal(cpu,code.spellAreaTargets,[10,10,2,255,1,arena,0]);
const actual=Array.from({length:cpu.read8(segment.data,data.areaTargetCount)},(_,i)=>cpu.read8(segment.data,data.areaTargetRows+(i+1)*3));
assert.ok(actual.length>0);
assert.deepEqual(preview.map(target=>target.index),actual);
assert.equal(preview.find(target=>target.index===1)?.ally,true);
console.log(`${version}: preview equals native area selection and leaves all live memory unchanged.`);

cpu.write8(segment.data,data.spellAimX,11);
cpu.write8(segment.data,data.spellAimY,10);
const boltBefore=cpu.mem.slice();
const bolt=nativeBoltPreview(cpu,8);
assert.deepEqual(cpu.mem,boltBefore);
assert.deepEqual(bolt.cells,Array.from({length:9},(_,i)=>[11+i,10]));
assert.deepEqual(nativeBoltPreview(cpu,3).cells,Array.from({length:4},(_,i)=>[11+i,10]));
// Blocking terrain reflects the native bolt; the live scene and target are untouched.
cpu.write8(arena,7+10*50+13,1);
const wallBefore=cpu.mem.slice();
const bounced=nativeBoltPreview(cpu,8);
assert.ok(bounced.cells.some(([x,y])=>x===13 && y===10));
assert.ok(bounced.cells.slice(3).some(([x,y])=>x<13 && y===10));
assert.deepEqual(cpu.mem,wallBefore);
console.log(`${version}: full Lightning and Javelin paths, native wall reflection and snapshot isolation passed.`);

resetFarBudget(1);
const diagnosticBefore={ trace:[...callTrace], progress:{...gameProgress}, spMin, spMax };
nativeAreaPreview(cpu,10,10,2);
nativeBoltPreview(cpu,8);
assert.deepEqual({ trace:[...callTrace], progress:{...gameProgress}, spMin, spMax },diagnosticBefore);
resetFarBudget(0);
console.log("Preview preserves dispatcher budget, trace, stack extrema and replay counters.");

assert.ok(nativeBoltPreview(cpu,8,[0,0]).cells.every(([x,y])=>x>=0 && x<50 && y>=0 && y<25),
  "off-board native path sentinel must not be painted as a battlefield cell");
