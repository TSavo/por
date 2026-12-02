import type { Cpu } from "../src/cpu/machine.js";
import { data, segment as unit } from "../src/runtime/bindings.js";
import { ECL_BASE, readInstruction, Script } from "../src/lib/ecl.js";

/**
 * Typed-answer reminders (#528), an Enhanced setting, off until chosen. About twenty places in the
 * scripts stop at INPUT STRING (ECL opcode 0x10) for a word the game gave the party much earlier. While
 * the game waits there, the instructions right after the prompt name the words it checks (a SAVE or a
 * COMPARE of a string); a word is shown only when the journal holds the event in which the party was
 * told it. Words the party works out for itself (the dwarvish runes, the parchment's word for the
 * ghosts) are never shown. The player still types the answer, and the game's own check decides.
 * Idea: wicanr2's Pool-of-Radiance-cht (password hints for the typed prompts).
 */
export interface TypedAnswer { word: string; told: string }

/** Each word the game checks, and the journal entries that mean the party was told it. */
const told: Record<string, { leads: string[]; told: string }> = {
  OHLO: { leads: ["commission-ohlo"], told: "Ohlo told you to speak his name" },
  SAMOSUD: { leads: ["sokal-departure"], told: "Ferran's word for his guards" },
  SHESTNI: { leads: ["sokal-parchment"], told: "from the parchment at Sokal Keep" },
  HARASH: { leads: ["valjevo-password-list"], told: "today's password on the giants' list" },
  RHODIA: { leads: ["valjevo-password-list", "castle-hedge-gate-password"], told: "the gate password" },
  TYRANTHRAXUS: { leads: ["tyranthraxus-signature"], told: "the name signed on the letter you found" },
  SAVIOR: { leads: ["river-pump-prisoners-freed"], told: "the friend-word the freed prisoners taught (journal entry 35)" },
};
const inputString = 0x10;
/** Instructions that end the check after a prompt: what follows is the game's answer to the word. */
const stops = new Set([0x00, 0x01, 0x02, 0x10, 0x11, 0x12, 0x0f]);

/** The words the script checks right after the prompt at `address` (or after the one before it). */
export function wordsAfter(script: Script, address: number): string[] {
  let at = address;
  try {
    if (script.byte(at) === inputString) at = readInstruction(script, at).next;
    const words: string[] = [];
    for (let count = 0; count < 8 && script.inRange(at); count++) {
      const instruction = readInstruction(script, at);
      if (stops.has(instruction.opcode)) break;
      for (const { text } of instruction.operands) if (text) words.push(text.trim());
      at = instruction.next;
    }
    return words;
  } catch {
    return [];
  }
}

/** The running script, from the script buffer: address a is the byte at a + 0x6700 from its pointer. */
export function runningScript(cpu: Cpu): Script {
  const offset = cpu.read16(unit.data, data.eclCode), segment = cpu.read16(unit.data, data.eclCode + 2);
  const bytes = new Uint8Array(0x10000 - ECL_BASE);
  for (let i = 0; i < bytes.length; i++) bytes[i] = cpu.read8(segment, (offset + ECL_BASE + 0x6700 + i) & 0xffff);
  return new Script(bytes, ECL_BASE);
}

/** At a typed prompt: the words the party has been told that the game checks here. */
export function typedAnswers(cpu: Cpu, leads: Iterable<string>): TypedAnswer[] | undefined {
  if (cpu.read8(unit.data, data.eclOpcode) !== inputString) return;
  const known = new Set(leads);
  const words = wordsAfter(runningScript(cpu), cpu.read16(unit.data, data.eclCursor));
  return [...new Set(words)].filter((word) => told[word]?.leads.some((id) => known.has(id)))
    .map((word) => ({ word, told: told[word]!.told }));
}
