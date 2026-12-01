import type { Cpu } from "../src/cpu/machine.js";
import { code, data, segment, type Where } from "../src/runtime/bindings.js";
import { loadedSlices } from "../src/runtime/overlay.js";
import { callOriginal } from "./original-call.js";
import { engineHost } from "./engine-host.js";

/**
 * Quick-mode bandaging (#403), Enhanced only. In the original, a party member on Quick never uses the
 * Done menu's Bandage, so an ally left dying bleeds on while the computer fights for the party. Here,
 * when the computer is about to run such a member's turn (slice 9 000f, the turn monsters also take)
 * and a party member is dying, the member does what the player could have chosen: the game's own
 * Bandage (slice 8 0fff in 1.3, 0fe9 in the first release), then the turn ends as Done's Bandage ends
 * it (START.EXE 31d7; slice 25 266d in the first release). Monsters, Classic, and turns with no one dying are the game's own.
 * Idea: Talonius / Brazen Crows (AiMoveAttack's BandageDying), after Curse of the Azure Bonds.
 */
let enabled = false;
/** The page's presentation: Enhanced turns Quick-mode bandaging on, Classic off. */
export function setQuickBandage(on: boolean): void { enabled = on; }

const team = 0x10e, status = 0x10c, quick = 0x10f;

export function installQuickBandage(cpu: Cpu): void {
  const where = code.combatAiTurn as Where & { slice: number };
  const slice = loadedSlices.find(({ index }) => index === where.slice);
  const original = slice?.procs.get(where.at);
  if (!slice || !original || (original as { bandage?: boolean }).bandage) return;
  const wrapped = Object.assign((m: Cpu) => {
    if (m !== cpu || !enabled || !quickBandage(m)) return original(m);
    m.retf(4);
  }, { bandage: true });
  slice.procs = new Map(slice.procs);
  slice.procs.set(where.at, wrapped);
}

/** At the start of the computer's turn for `actor` (the far pointer on the stack): bandage, if due. */
function quickBandage(m: Cpu): boolean {
  const actor = { offset: m.read16(m.ss, (m.sp + 4) & 0xffff), segment: m.read16(m.ss, (m.sp + 6) & 0xffff) };
  const field = (at: number) => m.read8(actor.segment, (actor.offset + at) & 0xffff);
  if (m.read8(segment.data, data.gameState) !== 5 || field(team) !== 0 || !field(quick) || field(status) !== 0) return false;
  if (!(callOriginal(m, code.bandageDying, [0]) & 0xff)) return false;
  callOriginal(m, code.bandageDying, [1]);
  callOriginal(m, code.endCombatTurn, [actor.segment, actor.offset]);
  if (process.env.POR_TRACE_BANDAGE === "1") console.error("POR_QUICK_BANDAGE");
  // The game's Bandage says nothing on Quick, so the engine notes it for checks (the page ignores the line).
  engineHost().print(`POR_QUICK_BANDAGE ${actor.segment.toString(16)}:${actor.offset.toString(16)}`);
  return true;
}
