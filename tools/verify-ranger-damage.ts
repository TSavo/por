import assert from "node:assert/strict";
import { Cpu } from "../src/cpu/machine.js";
import { parseDax } from "../src/lib/dax.js";
import { data, loadTranslation, segment } from "../src/runtime/bindings.js";
import { installImage } from "../src/runtime/overlay.js";
import { gameProgram, listGameFiles, readGameFile, requireBrowserGameRoot } from "./gamedata.js";
import { callOriginal } from "./original-call.js";
import { installRangerDamage } from "./ranger-damage.js";

const root = requireBrowserGameRoot();
const overlays = readGameFile(root, "GAME.OVR");
const version = await loadTranslation(overlays);
const cpu = new Cpu();
installImage(cpu, gameProgram(root), overlays);
cpu.ss = 0x8000;
cpu.sp = 0xfffe;
cpu.ds = segment.data;
const attacker = 0x7000, target = 0x7100;
// The first attack slot does 1d1 + 2. This exercises the real weapon roll and both effect passes.
cpu.write8(attacker, 0x115, 1);
cpu.write8(attacker, 0x117, 1);
cpu.write8(attacker, 0x119, 2);
function damage(level: number) {
  cpu.write8(attacker, 0x9a, level);
  callOriginal(cpu, { slice: 13, at: 0x191 }, [attacker, 0, target, 0, 1]);
  return cpu.read8(segment.data, data.weaponDamage);
}

const targets = new Map<string, Uint8Array>();
for (const file of listGameFiles(root).filter(name => /^MON\dCHA\.DAX$/i.test(name))) {
  for (const entry of parseDax(file, readGameFile(root, file)).entries) {
    const row = entry.data;
    if (row.length !== 285 || !row[0]) continue;
    const name = Buffer.from(row.subarray(1, 1 + row[0])).toString("ascii");
    targets.set(name, row);
  }
}
assert.ok(targets.size >= 90);
installRangerDamage(cpu);
let bonusTargets = 0;
for (const [name, row] of targets) {
  cpu.mem.set(row, cpu.linear(target, 0));
  // A file record's far links are fixed up when the encounter loads. Start without active effects.
  cpu.write16(target, 0x7f, 0);
  cpu.write16(target, 0x81, 0);
  const base = damage(0);
  const giant = /^(BUGBEAR|ETTIN|(?:FIRE|HILL) GIANT|GNOLL|GOBLIN (?:GUARD|LEADER)|GRISHNAK|HOBGOBLIN(?: LDR)?|(?:KOBOLD|OGRE|ORC)(?: LEADER)?|TROLL)$/.test(name);
  assert.equal(base, 3, name);
  for (const level of [1, 8]) assert.equal(damage(level), base + (giant ? level : 0), `${name}, ranger level ${level}`);
  if (giant) bonusTargets++;
}
assert.equal(bonusTargets, 17);
// A player may choose a monster's name. Human characters named ORC take normal damage.
cpu.mem.set(targets.get("ORC")!, cpu.linear(target, 0));
cpu.write8(target, 0x2e, 7);
assert.equal(damage(8), 3);
console.log(`${version} weapon roll against ${targets.size} distinct monster names: ${bonusTargets} giant-class targets at +1/+8. Namesake PC takes normal damage.`);
