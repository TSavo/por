// npx tsx tools/qa-combat-route-steps.ts
//
// AI route-search steps for every combat the area scripts set up. Each fight is placed on an open
// arena with a six-person party; every hostile asks for a route to the first party member, and the
// peak steps of those searches are recorded. A search that comes within half the old shared
// 5,000,000-step budget, or that throws, is flagged.
import { Cpu } from "../src/cpu/machine.js";
import { data, loadTranslation, segment } from "../src/runtime/bindings.js";
import { installImage } from "../src/runtime/overlay.js";
import { parseDax } from "../src/lib/dax.js";
import { disassemble, scriptFromBlock, type Instruction, type Operand } from "../src/lib/ecl.js";
import { installAiRouting, routeDecision, setAiRouting } from "./ai-routing.js";
import { lastQuerySteps, peakQuerySteps, peakQuestionSteps, resetQuerySteps } from "./combat-step-query.js";
import { gameProgram, listGameFiles, readGameFile, requireBrowserGameRoot } from "./gamedata.js";

const immediate = (operand: Operand | undefined): number | undefined =>
  operand && operand.code === 0 ? operand.low : operand && operand.code === 2 && operand.word !== null ? operand.word : undefined;
const variable = (operand: Operand | undefined): number | undefined =>
  operand && operand.code !== 0 && operand.code !== 2 && operand.code !== 0x80 ? operand.word ?? undefined : undefined;

const root = requireBrowserGameRoot();
const overlays = readGameFile(root, "GAME.OVR");
await loadTranslation(overlays);
const cpu = new Cpu();
installImage(cpu, gameProgram(root), overlays);
cpu.ss = 0x8000; cpu.sp = 0xfffe; cpu.ds = segment.data;
installAiRouting(cpu);
setAiRouting(true);

const monsters = new Map<string, { name: string; size: number }>();
for (const name of listGameFiles(root).filter((file) => /^MON\dCHA\.DAX$/i.test(file))) {
  const archive = Number(/\d/.exec(name)![0]);
  for (const entry of parseDax(name, readGameFile(root, name)).entries) {
    const bytes = entry.data;
    const label = String.fromCharCode(...bytes.subarray(1, 1 + (bytes[0] ?? 0))).trim();
    const large = /DRAGON|TYRAN|WYVERN/i.test(label) ? 4 : /GIANT|TROLL|ETTIN|OGRE/i.test(label) ? 2 : 1;
    monsters.set(`${archive}:${entry.id}`, { name: label || `#${entry.id}`, size: large });
  }
}

function savedValues(instructions: Instruction[]): Map<number, Set<number>> {
  const saved = new Map<number, Set<number>>();
  for (const { name, operands } of instructions) {
    if (name !== "SAVE") continue;
    const value = immediate(operands[0]), into = variable(operands[1]);
    if (value === undefined || into === undefined) continue;
    (saved.get(into) ?? saved.set(into, new Set()).get(into)!).add(value);
  }
  return saved;
}

function loadValue(operand: Operand | undefined, saved: Map<number, Set<number>>): number | undefined {
  const direct = immediate(operand);
  if (direct !== undefined) return direct;
  const name = variable(operand);
  const values = name === undefined ? undefined : saved.get(name);
  if (!values?.size) return;
  return Math.max(...values);
}

type Group = { id: number; count: number; name: string; size: number };
type Setup = { file: string; block: number; at: string; groups: Group[]; unresolved: boolean };
const setups: Setup[] = [];
for (const name of listGameFiles(root).filter((file) => /^ECL\d\.DAX$/i.test(file))) {
  const archive = Number(/\d/.exec(name)![0]);
  for (const entry of parseDax(name, readGameFile(root, name)).entries) {
    let dump;
    try { dump = disassemble(scriptFromBlock(entry.data)); } catch { continue; }
    const saved = savedValues(dump.instructions);
    let pending: Group[] = [];
    let unresolved = false;
    for (const ins of dump.instructions) {
      if (ins.name === "CLEAR MONSTERS") { pending = []; unresolved = false; }
      if (ins.name === "LOAD MONSTER") {
        const id = loadValue(ins.operands[0], saved);
        const count = loadValue(ins.operands[1], saved);
        if (id === undefined || count === undefined) unresolved = true;
        else {
          const info = monsters.get(`${archive}:${id}`) ?? { name: `#${id}`, size: 1 };
          pending.push({ id, count: Math.min(count, 66), name: info.name, size: info.size });
        }
      }
      if (ins.name === "COMBAT") {
        let groups = pending.slice();
        let unknown = unresolved;
        // Sokal Keep's courtyard loads its orcs from a table (#589). The fight the party meets is
        // 4 ORC LEADER, 15 HOBGOBLIN and 31 ORC.
        if (name === "ECL4.DAX" && entry.id === 21 && ins.address === 0xaed3) {
          groups = [
            { id: 5, count: 4, name: "ORC LEADER", size: 1 },
            { id: 6, count: 15, name: "HOBGOBLIN", size: 1 },
            { id: 4, count: 31, name: "ORC", size: 1 },
          ];
          unknown = false;
        }
        setups.push({ file: name, block: entry.id, at: ins.address.toString(16), groups, unresolved: unknown });
        pending = [];
        unresolved = false;
      }
    }
  }
}

const arena = 0x6000, floor = 5;
const who = (row: number) => ({ segment: 0x7000 + row * 0x20, offset: 0 });
const budget = 5_000_000;
const closeAt = budget / 2;

function place(setup: Setup, sealTarget: boolean) {
  cpu.write8(segment.data, data.gameState, 5);
  cpu.write16(segment.data, data.combatArena, 0);
  cpu.write16(segment.data, data.combatArena + 2, arena);
  cpu.mem.fill(floor, cpu.linear(arena, 7), cpu.linear(arena, 7) + 1250);
  cpu.mem.fill(0, cpu.linear(segment.data, data.combatOccupancy), cpu.linear(segment.data, data.combatOccupancy) + 1250);
  for (let row = 1; row <= 72; row++) {
    cpu.write16(segment.data, data.combatCreatures + row * 4, 0);
    cpu.write16(segment.data, data.combatCreatures + row * 4 + 2, 0);
  }
  const put = (row: number, x: number, y: number, size: number, team: number) => {
    const record = who(row);
    cpu.write16(segment.data, data.combatCreatures + row * 4, 0);
    cpu.write16(segment.data, data.combatCreatures + row * 4 + 2, record.segment);
    cpu.write8(segment.data, data.combatLocations + row * 4, x);
    cpu.write8(segment.data, data.combatLocations + row * 4 + 1, y);
    cpu.write8(segment.data, data.combatLocations + row * 4 + 3, size);
    cpu.write16(record.segment, 0x7f, 0); cpu.write16(record.segment, 0x81, 0);
    cpu.write8(record.segment, 0x10e, team);
    cpu.write8(record.segment, 0x10d, 1);
    for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) {
      if (x + dx < 50 && y + dy < 25) cpu.write8(segment.data, data.combatOccupancy + (y + dy) * 50 + x + dx, row);
    }
  };
  for (let i = 0; i < 6; i++) put(i + 1, 4 + i, 20, 1, 0);
  if (sealTarget) {
    for (let x = 3; x <= 6; x++) for (let y = 19; y <= 21; y++) {
      if (x === 4 && y === 20) continue;
      cpu.write8(arena, 7 + y * 50 + x, 1);
    }
  }
  let row = 7, x = 30, y = 4;
  const hostiles: number[] = [];
  const groups = setup.groups.length ? setup.groups : [{ id: 0, count: 8, name: "unresolved", size: 1 }];
  for (const group of groups) {
    for (let n = 0; n < group.count && row <= 72; n++, row++) {
      put(row, x, y, group.size, 1);
      hostiles.push(row);
      x += Math.max(1, group.size) + 1;
      if (x > 46) { x = 30; y += Math.max(1, group.size) + 1; }
    }
  }
  return hostiles;
}

type Result = {
  fight: string; monsters: string; peak: number; question: number; searches: number; error?: string; close: boolean; unresolved: boolean;
};
const results: Result[] = [];
for (const setup of setups) {
  if (!setup.groups.length && !setup.unresolved) continue;
  const label = `${setup.file} block ${setup.block} @${setup.at}`;
  const monstersLabel = setup.groups.map((g) => `${g.count} ${g.name}`).join(", ") || "unresolved loads";
  let peak = 0, question = 0, searches = 0, error: string | undefined;
  const measure = (seal: boolean) => {
    const hostiles = place(setup, seal);
    for (const row of hostiles) {
      resetQuerySteps();
      try { routeDecision(cpu, who(row), who(1)); }
      catch (thrown) { error = thrown instanceof Error ? thrown.message : String(thrown); }
      peak = Math.max(peak, peakQuerySteps, lastQuerySteps);
      question = Math.max(question, peakQuestionSteps);
      searches++;
    }
  };
  measure(false);
  if (setup.groups.some((g) => g.size >= 2)) measure(true);
  results.push({
    fight: label, monsters: monstersLabel, peak, question, searches, error, unresolved: setup.unresolved,
    close: question >= closeAt || Boolean(error),
  });
}

results.sort((a, b) => b.peak - a.peak);
const flagged = results.filter((row) => row.close);
console.log("fight\tmonsters\tpeak steps\tpeak question\tsearches");
for (const row of results) {
  console.log(`${row.fight}\t${row.monsters}\t${row.peak}\t${row.question}\t${row.searches}${row.error ? `\t${row.error}` : ""}`);
}
console.log(JSON.stringify({
  setups: setups.length,
  measured: results.length,
  budget,
  closeAt,
  worst: results.slice(0, 15),
  flagged,
}, null, 2));
if (flagged.length) {
  console.error(`${flagged.length} fight(s) come close to or exceed the step budget`);
  process.exitCode = 1;
} else {
  console.error(`Measured ${results.length} combat setups; no question came within half the ${budget}-step budget.`);
}
