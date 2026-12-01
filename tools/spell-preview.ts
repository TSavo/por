import { nativeFrame } from "./native-stack.js";
import { Cpu } from "../src/cpu/machine.js";
import { code, codeSegment, data, far, segment } from "../src/runtime/bindings.js";
import { farKey, farTable, withFarStatePreserved } from "../src/runtime/far.js";
import { spellInfo, type SpellInfo } from "./spell-info.js";
import { callOriginal } from "./original-call.js";

export interface AreaPreviewTarget { index: number; x: number; y: number; size: number; ally: boolean; name: string }

/** Query the game's exact target builder in an isolated memory image. Its terrain walk,
 * footprint tests and native distance/facing sort run without touching the live actor or RNG.
 * The returned list describes creatures in the area, before saves and immunity. */
export function nativeAreaPreview(cpu: Cpu, x: number, y: number, radius: number): AreaPreviewTarget[] {
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x >= 50 || y < 0 || y >= 25 ||
      !Number.isInteger(radius) || radius < 0 || radius > 7) return [];
  const query = new Cpu();
  query.mem.set(cpu.mem);
  for (const key of ["ax", "bx", "cx", "dx", "si", "di", "bp", "sp", "cs", "ds", "ss", "es", "ip"] as const) query[key] = cpu[key];
  query.stepBudget = 1_000_000;
  const arenaOffset = query.read16(segment.data, data.combatArena);
  const arenaSegment = query.read16(segment.data, data.combatArena + 2);
  if (!arenaSegment && !arenaOffset) return [];
  withFarStatePreserved(() => callOriginal(query, code.spellAreaTargets, [x, y, radius, 255, 1, arenaSegment, arenaOffset]));
  const actorOffset = query.read16(segment.data, data.actor);
  const actorSegment = query.read16(segment.data, data.actor + 2);
  const team = query.read8(actorSegment, actorOffset + 0x10e);
  const result: AreaPreviewTarget[] = [];
  for (let row = 1; row <= Math.min(72, query.read8(segment.data, data.areaTargetCount)); row++) {
    const index = query.read8(segment.data, data.areaTargetRows + row * 3);
    const offset = query.read16(segment.data, data.combatCreatures + index * 4);
    const recordSegment = query.read16(segment.data, data.combatCreatures + index * 4 + 2);
    const name = Array.from({ length: Math.min(15, query.read8(recordSegment, offset)) },
      (_, column) => String.fromCharCode(query.read8(recordSegment, offset + column + 1))).join("");
    result.push({ index, x: query.read8(segment.data, data.combatLocations + index * 4),
      y: query.read8(segment.data, data.combatLocations + index * 4 + 1),
      size: query.read8(segment.data, data.combatLocations + index * 4 + 3),
      ally: query.read8(recordSegment, offset + 0x10e) === team, name });
  }
  return result;
}

export interface BoltPreview { cells: [number, number][] }

/** Execute only the original beam geometry on a snapshot. The damage target read is
 * suppressed in that snapshot, retaining the native wall/reflection decisions. */
export function nativeBoltPreview(cpu: Cpu, length: 3 | 8, aim?: [number, number]): BoltPreview {
  const query = new Cpu();
  query.mem.set(cpu.mem);
  for (const key of ["ax", "bx", "cx", "dx", "si", "di", "bp", "sp", "cs", "ds", "ss", "es", "ip"] as const) query[key] = cpu[key];
  query.stepBudget = 10_000_000;
  query.onIntr = () => {};
  if (aim) { query.write8(segment.data, data.spellAimX, aim[0]); query.write8(segment.data, data.spellAimY, aim[1]); }
  const target = code.lightningCell;
  const cells: [number, number][] = [[query.read8(segment.data, data.spellAimX), query.read8(segment.data, data.spellAimY)]];
  const beamRequest = (query.sp - 2 - 0x1a - 4 * 2 - 4) & 0xffff;
  query.tick = at => {
    Cpu.prototype.tick.call(query, at);
    if (query.cs === codeSegment(code.pathStepReturn) && at === code.pathStepReturn.at &&
        query.read16(query.ss, query.sp + 4) === beamRequest &&
        query.read16(query.ss, query.sp + 6) === cpu.ss && query.al) {
      const x=query.read16(query.ss,beamRequest+20), y=query.read16(query.ss,beamRequest+22);
      if (x<50 && y<25) cells.push([x,y]);
    }
  };
  query.onMemoryRead = address => {
    if (query.cs === codeSegment(target) && query.ip === code.lightningDamageTargetRead.at &&
        address === query.linear(query.ss, query.bp - 5)) return 0;
  };
  const quiet = [
    { at: far.buildCombatIconFacings, bytes: 2 },
    { at: far.animateCombatIcon, bytes: 12 },
  ].map(({at, bytes}) => {
    const key = farKey(at.segment, at.at);
    const original = farTable.get(key);
    farTable.set(key, m => { m.retf(bytes); });
    return { key, original };
  });
  try {
    withFarStatePreserved(() => callOriginal(query, code.lightningPath, [length, 0, 4, Number(length === 8)]));
  } finally {
    for (const { key, original } of quiet) {
      if (original) farTable.set(key, original);
      else farTable.delete(key);
    }
  }
  return { cells };
}

/** Enumerate the same native line-of-effect queries the target builder uses for a one-cell footprint. */
export function nativeAreaCells(cpu: Cpu, x: number, y: number, radius: number): [number, number][] {
  const query = new Cpu();
  query.mem.set(cpu.mem);
  query.ds = cpu.ds; query.ss = cpu.ss; query.sp = cpu.sp;
  query.stepBudget = 10_000_000;
  const scratch = (query.sp - 1024) & 0xffff;
  const arenaOffset = query.read16(segment.data, data.combatArena), arenaSegment = query.read16(segment.data, data.combatArena + 2);
  const cells: [number, number][] = [];
  for (let row = Math.max(0,y-radius); row <= Math.min(24,y+radius); row++) {
    for (let column = Math.max(0,x-radius); column <= Math.min(49,x+radius); column++) {
      query.write16(query.ss,scratch,column);
      query.write16(query.ss,scratch+2,row);
      query.write16(query.ss,scratch+4,radius);
      if (withFarStatePreserved(() => callOriginal(query,code.spellAreaLine,[x,y,query.ss,scratch,query.ss,scratch+2,query.ss,scratch+4,arenaSegment,arenaOffset])) & 255) cells.push([column,row]);
    }
  }
  return cells;
}


export interface SpellPreviewView { spell: SpellInfo; aim: [number, number]; cells: [number, number][]; targets: AreaPreviewTarget[]; viewportOrigin: [number, number] }
/** True without executing a preview query, so F10 can request an observational redraw. */
export function canInspectSpellAim(cpu: Cpu): boolean {
  return cpu.read8(segment.data,data.gameState) === 5 && nativeFrame(cpu,code.castingSpell) !== undefined &&
    nativeFrame(cpu,code.aimingSpell) !== undefined;
}
export function currentSpellPreview(cpu: Cpu): SpellPreviewView | undefined {
  if (cpu.read8(segment.data, data.gameState) !== 5) return;
  const cast = nativeFrame(cpu, code.castingSpell);
  const aiming = nativeFrame(cpu, code.aimingSpell);
  if (cast === undefined || aiming === undefined) return;
  const spell = spellInfo(cpu, cpu.read8(cpu.ss, cast + 14));
  if (!spell) return;
  const manual = nativeFrame(cpu, code.manualSpellAim);
  let aim: [number, number] | undefined;
  if (manual !== undefined) aim = [cpu.read8(cpu.ss, manual - 0x33), cpu.read8(cpu.ss, manual - 0x34)];
  else {
    const offset = cpu.read16(cpu.ss, aiming - 0xe5), recordSegment = cpu.read16(cpu.ss, aiming - 0xe3);
    for (let index = 1; index <= 72; index++) {
      if (cpu.read16(segment.data, data.combatCreatures + index * 4) === offset &&
          cpu.read16(segment.data, data.combatCreatures + index * 4 + 2) === recordSegment) {
        aim = [cpu.read8(segment.data, data.combatLocations + index * 4), cpu.read8(segment.data, data.combatLocations + index * 4 + 1)];
        break;
      }
    }
  }
  if (!aim) return;
  const arenaOffset = cpu.read16(segment.data,data.combatArena), arenaSegment = cpu.read16(segment.data,data.combatArena+2);
  const viewportOrigin: [number,number] = [cpu.read8(arenaSegment,arenaOffset+2),cpu.read8(arenaSegment,arenaOffset+3)];
  if (spell.id === 34) {
    const cells: [number,number][] = [];
    for (const [dx,dy] of [[0,0],[1,0],[1,1],[0,1]]) {
      const x=aim[0]+dx!, y=aim[1]+dy!;
      if (x>=50 || y>=25) continue;
      const terrain=cpu.read8(arenaSegment,arenaOffset+7+y*50+x);
      if (cpu.read8(segment.data,data.terrainCost+terrain*4) !== 255) cells.push([x,y]);
    }
    const candidates=cells.flatMap(([x,y])=>nativeAreaPreview(cpu,x,y,0));
    return { spell, aim, cells, viewportOrigin, targets:[...new Map(candidates.map(target=>[target.index,target])).values()] };
  }
  const mode = spell.area & 15;
  if (spell.id === 51 || spell.id === 60) {
    const { cells } = nativeBoltPreview(cpu, spell.id === 51 ? 8 : 3, aim);
    const targets = cells.flatMap(([x,y]) => nativeAreaPreview(cpu,x,y,0));
    return { spell, aim, cells, viewportOrigin, targets: [...new Map(targets.map(target => [target.index,target])).values()] };
  }
  if (mode < 8 || mode > 14) return;
  const radius = spell.id === 47 || spell.id === 64 ? 2 : spell.area & 7;
  const targets = nativeAreaPreview(cpu, aim[0], aim[1], radius);
  return { spell, aim, viewportOrigin, cells: nativeAreaCells(cpu,aim[0],aim[1],radius), targets };
}
