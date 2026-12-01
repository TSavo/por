import type { Cpu } from "../src/cpu/machine.js";
import { code, codeSegment, data, segment } from "../src/runtime/bindings.js";

// The names in MON*CHA's race-0 (monster) records. Grishnak is the ancient hobgoblin
// priestess in the Textile House. GIANT LIZARD, GIANT MANTIS, etc. are other creatures.
const giantClass = new Set([
  "BUGBEAR", "ETTIN", "FIRE GIANT", "GNOLL", "GOBLIN GUARD", "GOBLIN LEADER", "GRISHNAK",
  "HILL GIANT", "HOBGOBLIN", "HOBGOBLIN LDR", "KOBOLD", "KOBOLD LEADER",
  "OGRE", "OGRE LEADER", "ORC", "ORC LEADER", "TROLL",
]);

/** At a landed weapon hit, apply the ranger level before the defender's effects and the damage report. */
export function installRangerDamage(cpu: Cpu): void {
  const store = code.weaponDamageStore;
  const damageAddress = cpu.linear(segment.data, data.weaponDamage);
  const previous = cpu.onMemoryWrite;
  cpu.onMemoryWrite = (address, value) => {
    if (address === damageAddress && cpu.ip === store.at && cpu.cs === codeSegment(store)) {
      // Slice 13:0191 takes (attacker, target, attack index). Both pointers are on its Pascal frame.
      const attacker = cpu.read16(cpu.ss, cpu.bp + 12), attackerSeg = cpu.read16(cpu.ss, cpu.bp + 14);
      const level = cpu.read8(attackerSeg, attacker + 0x9a);
      if (level) {
        const target = cpu.read16(cpu.ss, cpu.bp + 8), targetSeg = cpu.read16(cpu.ss, cpu.bp + 10);
        if (cpu.read8(targetSeg, target + 0x2e) === 0) {
          const length = cpu.read8(targetSeg, target);
          let name = "";
          for (let i = 1; i <= length && i <= 15; i++) name += String.fromCharCode(cpu.read8(targetSeg, target + i));
          if (giantClass.has(name)) {
            const adjusted = (value + level) & 0xff;
            if (process.env.POR_TRACE_CLASS_RULES === "1") {
              console.error(`POR_RANGER_DAMAGE ${JSON.stringify({ level, target: name, base: value, adjusted })}`);
            }
            if (!previous?.(address, adjusted)) cpu.mem[address] = adjusted;
            return true;
          }
        }
      }
    }
    return previous?.(address, value) ?? false;
  };
}
