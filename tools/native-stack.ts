import type { Cpu } from "../src/cpu/machine.js";
import { codeSegment } from "../src/runtime/bindings.js";

interface FrameSite { slice: number; at: number; end: number }
export function nativeFrame(cpu: Cpu, where: FrameSite): number | undefined {
  let bp = cpu.bp, cs = cpu.cs, ip = cpu.ip;
  const seen = new Set<number>();
  for (let depth = 0; bp && depth < 64 && !seen.has(bp); depth++) {
    seen.add(bp);
    if (cs === codeSegment(where) && ip >= where.at && ip < where.end) return bp;
    ip = cpu.read16(cpu.ss, bp + 2);
    cs = cpu.read16(cpu.ss, bp + 4);
    bp = cpu.read16(cpu.ss, bp);
  }
}

