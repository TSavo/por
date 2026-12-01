import type { Cpu } from "../src/cpu/machine.js";
import { code, data, segment, type Where } from "../src/runtime/bindings.js";
import { loadedSlices } from "../src/runtime/overlay.js";
import { nativeFrame } from "./native-stack.js";
import { spellInfo } from "./spell-info.js";

/**
 * Aim at enemies first (#518), Enhanced. The game's Aim (slice 13 3558 in 1.3, 352c in the first
 * release) asks 32e6 (32c3) for the combatants it can aim at, nearest first, and Next and Prev step
 * through that list from its first row. Here only that list is reordered after the game builds it:
 * the side the attack or spell is for comes first, nearest first, starting at the combatant's own
 * target when it is one of them, and Next and Prev stay on that side. An attack or a harmful spell is
 * for the other side; a spell the game's own table marks for one person or a group (Cure Light
 * Wounds, Bless) is for the combatant's own side. When that side has nobody in the list, the game's
 * list stands. Manual aim, the cursor keys and Target are the game's own; nothing the list chooses is
 * rolled or spent until the game's own Target confirms it.
 * Idea: Talonius / Brazen Crows (Next and Prev aim at enemies, as in Pools of Darkness).
 */
let enabled = false;
/** Enhanced with the Settings row on: enemies first. Classic, or the row off, is the original order. */
export function setAimOrder(on: boolean): void { enabled = on; }

interface Far { offset: number; segment: number }
const far = (cpu: Cpu, seg: number, off: number): Far =>
  ({ offset: cpu.read16(seg, off & 0xffff), segment: cpu.read16(seg, (off + 2) & 0xffff) });
const same = (a: Far, b: Far) => a.offset === b.offset && a.segment === b.segment;
const team = (cpu: Cpu, who: Far) => cpu.read8(who.segment, (who.offset + 0x10e) & 0xffff);
const creature = (cpu: Cpu, row: number) => far(cpu, segment.data, data.combatCreatures + row * 4);

/** Whose side the aim is for: the combatant's own (a helpful spell), the other, or either (no change). */
export function aimSide(cpu: Cpu): "own" | "other" | undefined {
  const cast = nativeFrame(cpu, code.castingSpell);
  if (cast === undefined) return "other";
  const spell = spellInfo(cpu, cpu.read8(cpu.ss, (cast + 14) & 0xffff));
  if (!spell) return;
  // The game's spell table: 0 another, 2 one person, 4 a group, 1 the caster alone.
  return spell.target === 0 ? "other" : spell.target === 2 || spell.target === 4 ? "own" : undefined;
}

/** Reorder the aiming frame's list for `actor`; true when it changed. The rows are the game's own. */
export function orderAimList(cpu: Cpu, frame: number, actor: Far, side: "own" | "other"): boolean {
  const count = cpu.read8(cpu.ss, (frame - 0xda) & 0xffff);
  const at = (index: number) => (frame - 0xdb + index * 3) & 0xffff;
  const rows = Array.from({ length: count }, (_, i) => [0, 1, 2].map((b) => cpu.read8(cpu.ss, (at(i + 1) + b) & 0xffff)));
  const mine = team(cpu, actor);
  let wanted = rows.filter(([row]) => (team(cpu, creature(cpu, row!)) === mine) === (side === "own"));
  if (!wanted.length) return false;
  // Start at the combatant's own target (combat record +0xa) when it is on the wanted side.
  const combat = far(cpu, actor.segment, actor.offset + 0x108);
  const target = combat.segment ? far(cpu, combat.segment, combat.offset + 0xa) : undefined;
  const first = target?.segment ? wanted.findIndex(([row]) => same(creature(cpu, row!), target)) : -1;
  if (first > 0) wanted = [...wanted.slice(first), ...wanted.slice(0, first)];
  const ordered = [...wanted, ...rows.filter((entry) => !wanted.includes(entry))];
  ordered.forEach((entry, i) => entry.forEach((value, b) => cpu.write8(cpu.ss, (at(i + 1) + b) & 0xffff, value)));
  cpu.write8(cpu.ss, (frame - 0xda) & 0xffff, wanted.length);
  return true;
}

/** Wrap the list builder in slice 13's near table: the game builds the list, then it is reordered. */
export function installAimOrder(cpu: Cpu): void {
  const where = code.aimTargetList as Where & { slice: number };
  const slice = loadedSlices.find(({ index }) => index === where.slice);
  const original = slice?.near.get(where.at);
  if (!slice || !original || (original as { aimOrder?: boolean }).aimOrder) return;
  slice.near.set(where.at, Object.assign((m: Cpu) => {
    if (m !== cpu || !enabled) return original(m);
    // push actor (segment, offset); push bp; push cs; call: the frame and the combatant above the return.
    const frame = m.read16(m.ss, (m.sp + 4) & 0xffff);
    const actor = { offset: m.read16(m.ss, (m.sp + 6) & 0xffff), segment: m.read16(m.ss, (m.sp + 8) & 0xffff) };
    const side = m.bp === frame ? aimSide(m) : undefined;
    original(m);
    if (side) orderAimList(m, frame, actor, side);
  }, { aimOrder: true }));
}
