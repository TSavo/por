import { Cpu } from "../src/cpu/machine.js";
import { code, codeSegment, segment as unit } from "../src/runtime/bindings.js";
import { withFarStatePreserved, type FarFn } from "../src/runtime/far.js";
import { loadedSlices } from "../src/runtime/overlay.js";

/** A file the game's Save wrote, as the slot store names it (`SAVE\SAVGAMA.DAT`). */
export interface SnapshotFile { name: string; data: Uint8Array }

/** The BIOS key word for a letter: scan code high, ASCII low. */
const scanCodes: Record<string, number> = {
  A: 0x1e, B: 0x30, C: 0x2e, D: 0x20, E: 0x12, F: 0x21, G: 0x22, H: 0x23, I: 0x17, J: 0x24, N: 0x31,
};
const keyWord = (letter: string) => (scanCodes[letter]! << 8) | letter.toLowerCase().charCodeAt(0);

/**
 * The files the game's own Save (slice 17, `code.saveGame`) writes for slot `letter`, made in a copy
 * of memory (#402 stage 3). The copy's key reads answer the slot's letter, then No to Quit to DOS; its
 * file calls go to a capture instead of the disk. The live game, its dice, screen and files are
 * untouched. `existing` answers the reads of files already on disk (the slot's own, if any).
 */
export function snapshotSave(cpu: Cpu, save: FarFn, letter: string, existing: (name: string) => Uint8Array | undefined = () => undefined): SnapshotFile[] {
  if (!scanCodes[letter] || letter === "N") throw new Error(`No save slot ${letter}`);
  const copy = new Cpu();
  copy.mem.set(cpu.mem);
  for (const key of ["ax", "bx", "cx", "dx", "si", "di", "bp", "sp", "cs", "ds", "ss", "es", "ip"] as const) copy[key] = cpu[key];
  copy.stepBudget = 50_000_000;
  copy.sp = ((cpu.sp - 0x800) & 0xffff) - 0x10;
  const keys = [keyWord(letter), keyWord("N")];
  const written = new Map<string, Uint8Array>();
  const deleted = new Set<string>();
  const handles = new Map<number, { name: string; data: Uint8Array; pos: number }>();
  let nextHandle = 5;
  let clock = 12 * 360000;
  let justRead = false;
  const asciiz = (seg: number, off: number) => {
    let text = "";
    for (let i = 0; i < 80; i++) {
      const c = copy.read8(seg, off + i);
      if (!c) break;
      text += String.fromCharCode(c);
    }
    return text.toUpperCase();
  };
  const fail = (error: number) => { copy.ax = error; copy.cf = true; };
  // The interrupts asked, with the slice (or segment) that asked: the first 20 and the last 20.
  const calls: string[] = [];
  copy.onIntr = (m, n) => {
    const caller = m.read16(m.ss, m.sp + 2);
    const where = loadedSlices.find((slice) => slice.loadPara === caller)?.index ?? caller.toString(16);
    calls.push(`${n.toString(16)}:${m.ah.toString(16)}@${where}:${m.read16(m.ss, m.sp).toString(16)}`);
    if (calls.length > 40) calls.splice(20, 1);
    if (n === 0x16) {
      const ah = m.ah;
      // A player presses a key once the game asks: right after a read the buffer is empty (the game's
      // read drains any key behind it), and the next key is there from the following poll on.
      if (ah === 1 || ah === 0x11) {
        const ready = !justRead && keys.length > 0;
        justRead = false;
        m.zf = !ready;
        m.ax = ready ? keys[0]! : 0;
        return;
      }
      if (ah === 0 || ah === 0x10) {
        const key = keys.shift();
        if (key === undefined) throw new Error("The save asked for more keys than a slot and No");
        m.ax = key;
        m.zf = false;
        justRead = true;
        return;
      }
      m.al = 0;
      return;
    }
    if (n === 0x10 || n === 0x1a || n === 0x23 || n === 0x24 || n === 0x1b) return;
    if (n !== 0x21) throw new Error(`The save called int ${n.toString(16)}`);
    const ah = m.ah;
    m.cf = false;
    if (ah === 0x3c || ah === 0x3d) {
      const name = asciiz(m.ds, m.dx);
      const before = written.get(name) ?? (deleted.has(name) ? undefined : existing(name));
      if (ah === 0x3d && !before) return fail(2);
      const data = ah === 0x3c ? new Uint8Array() : before!;
      written.set(name, data);
      deleted.delete(name);
      handles.set(nextHandle, { name, data, pos: 0 });
      m.ax = nextHandle++;
      return;
    }
    const file = handles.get(m.bx);
    if (ah === 0x3f || ah === 0x40 || ah === 0x42 || ah === 0x3e) {
      if (!file) return fail(6);
      if (ah === 0x3e) { handles.delete(m.bx); written.set(file.name, file.data); return; }
      if (ah === 0x42) {
        const delta = (m.cx << 16) | m.dx;
        file.pos = Math.max(0, m.al === 0 ? delta : m.al === 1 ? file.pos + delta : file.data.length + delta);
        m.ax = file.pos & 0xffff;
        m.dx = file.pos >>> 16;
        return;
      }
      if (ah === 0x3f) {
        const count = Math.min(m.cx, Math.max(0, file.data.length - file.pos));
        for (let i = 0; i < count; i++) m.write8(m.ds, m.dx + i, file.data[file.pos + i]!);
        file.pos += count;
        m.ax = count;
        return;
      }
      const end = file.pos + m.cx;
      const data = new Uint8Array(m.cx ? Math.max(end, file.data.length) : end);
      data.set(file.data.subarray(0, data.length));
      for (let i = 0; i < m.cx; i++) data[file.pos + i] = m.read8(m.ds, m.dx + i);
      file.data = data;
      file.pos = end;
      m.ax = m.cx;
      return;
    }
    if (ah === 0x41) {
      const name = asciiz(m.ds, m.dx);
      const found = written.delete(name) || (!deleted.has(name) && existing(name) !== undefined);
      deleted.add(name);
      return found ? undefined : fail(2);
    }
    if (ah === 0x2c) {
      // The game's pauses wait for the clock to move: each reading moves it a hundredth.
      const time = clock++;
      m.ch = Math.floor(time / 360000) % 24;
      m.cl = Math.floor(time / 6000) % 60;
      m.dh = Math.floor(time / 100) % 60;
      m.dl = time % 100;
      return;
    }
    // The save folder is already there, as on the disk.
    if (ah === 0x39) return fail(5);
    if (ah === 0x3b) return;
    if (ah === 0x47) { m.write8(m.ds, m.si, 0); return; }
    if (ah === 0x2a || ah === 0x19 || ah === 0x1a || ah === 0x0e || ah === 0x30 || ah === 0x44) {
      if (ah === 0x44) m.dx = 0;
      return;
    }
    throw new Error(`The save called int 21 ah=${ah.toString(16)}`);
  };
  const target = codeSegment(code.saveGame);
  if (target === undefined) throw new Error("The save overlay is not loaded");
  withFarStatePreserved(() => {
    const returnTo = { cs: copy.cs, ip: copy.ip };
    copy.cs = target;
    copy.ds = unit.data;
    copy.push(returnTo.cs);
    copy.push(returnTo.ip);
    try { save(copy); } catch (error) {
      throw new Error(`${error instanceof Error ? error.message : error} wrote [${[...written.keys()].join(",")}] after ${calls.join(" ")}`);
    }
  });
  if (keys.length > 1) throw new Error("The save finished without asking for its slot");
  // Named as the slot store names them: SAVE\ and the file's own name.
  return [...written].filter(([name]) => !deleted.has(name)).map(([name, data]) => ({ name: `SAVE\\${name.replace(/^.*\\/, "")}`, data }));
}
