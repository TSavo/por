import type { Cpu } from "../cpu/machine.js";
import { attachPlanarVideo, biosVideo, int10Count, resetVideo } from "./video.js";

/**
 * The DOS calls Turbo Pascal's System unit makes. This is the platform
 * layer: it serves the game's own data files and a bump heap. It does not
 * decide game rules.
 */
export interface DosFile {
  name: string;
  data: Uint8Array;
}

interface OpenFile {
  name: string;
  file: { data: Uint8Array };
  pos: number;
  writable: boolean;
  written: boolean;
  read: boolean;
}

export type DosFileClosed = (name: string, data: Uint8Array, written: boolean) => void;

/**
 * What the game asked DOS to do with a file. `found` is false for an open of a name that is not
 * mounted. A read reports where it started and how many bytes the game got.
 */
export interface DosFileEvent {
  kind: "open" | "create" | "read" | "write" | "delete";
  name: string;
  found?: boolean;
  offset?: number;
  bytes?: number;
}

/** Observers of the game's file calls. They are told what happened and cannot change it. */
export const dosFileObservers = new Set<(event: DosFileEvent) => void>();
function observeFile(event: DosFileEvent): void {
  for (const observer of dosFileObservers) observer(event);
}

export const dosLog: string[] = [];
let mountLive: ((files: DosFile[]) => void) | undefined;
/** Puts files on the running game's disk, as if written there (the roster's imports, #404). */
export function mountDosFiles(files: DosFile[]): void { mountLive?.(files); }
export let consoleText = "";

export interface BiosKey {
  step: number;
  word: number;
}

/** Hundredths of a second since midnight. Replays start the DOS clock at noon. */
export const noon = 12 * 60 * 60 * 100;

/**
 * A DOS or BIOS call this layer does not serve. Reaching one in play stops the game with this error;
 * `npm run verify:dos-calls` fails while any `int 21h` in the translated program can ask for one (#83).
 */
export class DosExit extends Error {
  constructor(readonly code: number) { super(`dos exit ${code}`); }
}

export class UnhandledDosCall extends Error {}

/** The player's local time of day, for a game whose dice should differ from the last one. */
export function timeOfDay(now = new Date()): number {
  return ((now.getHours() * 60 + now.getMinutes()) * 60 + now.getSeconds()) * 100 + Math.floor(now.getMilliseconds() / 10);
}

export function attachDos(m: Cpu, files: DosFile[], keyboard: BiosKey[] = [],
  requestKey?: (blocking: boolean) => void, fileClosed?: DosFileClosed,
  fileDeleted?: (name: string) => void, readCompanions?: (name: string) => DosFile[] | undefined,
  clockStart = noon, everyReadAnsweredFrom = Number.POSITIVE_INFINITY,
  readsPerHundredth: (cpu: Cpu) => number = () => 1): void {
  dosLog.length = 0;
  consoleText = "";
  resetVideo();
  attachPlanarVideo(m);
  let cwd = "";
  const canonical = (name: string, base = cwd): string => {
    const path = name.replaceAll("/", "\\").toUpperCase().replace(/^[A-Z]:/, "");
    const parts = path.startsWith("\\") || !base ? [] : base.split("\\");
    for (const part of path.split("\\")) {
      if (part === "..") parts.pop();
      else if (part && part !== ".") parts.push(part);
    }
    return parts.join("\\");
  };
  const byName = new Map(files.map((f) => [canonical(f.name, ""), { data: f.data }]));
  mountLive = (added) => { for (const file of added) byName.set(canonical(file.name, ""), { data: file.data }); };
  const artBlocks = new Map<string, Map<number, number>>();
  if (process.env.POR_TRACE_ART === "1") {
    for (const [name, { data }] of byName) {
      if (!/^(?:8X8D\d+|PIC\d+|SPRIT\d+|CPIC\d+|MON\d+CHA|TITLE|FINAL\d+|COMSPR|ICON|WALLDEF\d+)\.DAX$/.test(name) || data.length < 2) continue;
      const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
      const end = 2 + view.getUint16(0, true);
      if (end > data.length || (end - 2) % 9 !== 0) continue;
      const blocks = new Map<number, number>();
      for (let at = 2; at < end; at += 9) blocks.set(end + view.getUint32(at + 1, true), data[at]!);
      artBlocks.set(name, blocks);
    }
  }
  const shadowed = new Map<string, { data: Uint8Array } | undefined>();
  const mountCompanions = (files: DosFile[]) => {
    for (const [name, prior] of shadowed) {
      if (prior) byName.set(name, prior);
      else byName.delete(name);
    }
    shadowed.clear();
    for (const file of files) {
      const name = canonical(file.name, "");
      // Keep the pre-load file even if the slot supplies two names for the same path.
      if (!shadowed.has(name)) shadowed.set(name, byName.get(name));
      byName.set(name, { data: file.data });
    }
  };
  const dirs = new Set([""]);
  const parent = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("\\")));
  for (const path of byName.keys()) {
    for (let dir = parent(path); dir; dir = parent(dir)) dirs.add(dir);
  }
  const handles = new Map<number, OpenFile>();
  let nextHandle = 5;
  let heap = 0x5000;
  // The game seeds its dice once from this clock. Each Get Time call advances it by one
  // hundredth, so a run is repeatable from its starting time. A reading `readsPerHundredth` names
  // as one of k a hundredth advances it by 1/k: the title loop's, in a played game (#152).
  let clockHundredths = clockStart % (24 * 60 * 60 * 100);
  let clockReads = 0;
  // The DOS date. Get Date reports it, Set Date changes it.
  let date = { year: 1988, month: 6, day: 1 };

  const readAsciiz = (seg: number, off: number): string => {
    let s = "";
    for (let i = 0; i < 80; i++) {
      const c = m.read8(seg, off + i);
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s;
  };

  m.onIntr = (cpu, n) => {
    if (n === 0x10) {
      if (dosLog.length < 24) dosLog.push(`int10 ah=${cpu.ah.toString(16)} al=${cpu.al.toString(16)} bx=${cpu.bx.toString(16)} cx=${cpu.cx.toString(16)} dx=${cpu.dx.toString(16)}`);
      biosVideo(cpu);
      if (int10Count > 400_000) throw new Error(`video storm ah=${cpu.ah.toString(16)} at ${int10Count}`);
      return;
    }
    if (n === 0x16) {
      const blocking = cpu.ah === 0 || cpu.ah === 0x10;
      if (blocking || cpu.ah === 1 || cpu.ah === 0x11) requestKey?.(blocking);
      const next = keyboard[0];
      const key = next && next.step <= cpu.steps ? next.word : undefined;
      // BIOS keyboard. AH=1 polls; an empty buffer sets ZF.
      if (cpu.ah === 1 || cpu.ah === 0x11) {
        cpu.zf = key === undefined;
        cpu.ax = key ?? 0;
        return;
      }
      if (cpu.ah === 2) {
        cpu.al = 0;
        return;
      }
      if (key !== undefined) keyboard.shift();
      // Before live play a replay's scheduled keys can run out, and the read gets Enter. From
      // `everyReadAnsweredFrom` on the runner answers each read with the player's key, so an
      // empty queue there is a runner fault: stop rather than press a key nobody pressed.
      else if (cpu.steps >= everyReadAnsweredFrom) {
        throw new Error(`A blocking key read at step ${cpu.steps} found no key: in live play every read is answered by the player`);
      }
      cpu.ax = key ?? 0x1c0d;
      cpu.zf = false;
      return;
    }
    if (n === 0x23 || n === 0x24 || n === 0x1b) return;
    if (n !== 0x21) throw new UnhandledDosCall(`int ${n.toString(16)} ah=${cpu.ah.toString(16)}`);
    const ah = cpu.ah;
    if (ah === 0x30) {
      cpu.ax = 5;
      cpu.cf = false;
      return;
    }
    if (ah === 0x25 || ah === 0x35) {
      cpu.cf = false;
      if (ah === 0x35) {
        cpu.es = 0;
        cpu.bx = 0;
      }
      return;
    }
    if (ah === 0x2a) {
      cpu.cx = date.year;
      cpu.dx = (date.month << 8) | date.day;
      cpu.al = new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay();
      cpu.cf = false;
      return;
    }
    // Set Date (CX year, DH month, DL day) and Set Time (CH:CL:DH.DL): AL 0 when taken, FFh when not
    // a date or a time. Nothing in the translated program calls them (Turbo Pascal's Dos.SetDate and
    // Dos.SetTime); they are served so that no DOS call there can stop the game (#83).
    if (ah === 0x2b) {
      const year = cpu.cx, month = cpu.dh, day = cpu.dl;
      const valid = year >= 1980 && year <= 2099 && month >= 1 && month <= 12 && day >= 1 &&
        day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
      if (valid) date = { year, month, day };
      cpu.al = valid ? 0 : 0xff;
      return;
    }
    if (ah === 0x2d) {
      const valid = cpu.ch < 24 && cpu.cl < 60 && cpu.dh < 60 && cpu.dl < 100;
      if (valid) {
        clockHundredths = ((cpu.ch * 60 + cpu.cl) * 60 + cpu.dh) * 100 + cpu.dl;
        clockReads = 0;
      }
      cpu.al = valid ? 0 : 0xff;
      return;
    }
    if (ah === 0x2c) {
      const value = clockHundredths % (24 * 60 * 60 * 100);
      const reads = readsPerHundredth(cpu);
      if (reads <= 1 || ++clockReads >= reads) {
        clockHundredths++;
        clockReads = 0;
      }
      const hours = Math.floor(value / 360000);
      const minutes = Math.floor(value / 6000) % 60;
      const seconds = Math.floor(value / 100) % 60;
      const hundredths = value % 100;
      cpu.cx = (hours << 8) | minutes;
      cpu.dx = (seconds << 8) | hundredths;
      cpu.cf = false;
      return;
    }
    if (ah === 0x19) {
      cpu.al = 2;
      cpu.cf = false;
      return;
    }
    if (ah === 0x0e || ah === 0x1a || ah === 0x33) {
      cpu.cf = false;
      return;
    }
    if (ah === 0x48) {
      const paras = cpu.bx;
      cpu.ax = heap;
      heap += paras;
      cpu.cf = false;
      return;
    }
    if (ah === 0x49 || ah === 0x4a) {
      cpu.cf = false;
      return;
    }
    if (ah === 0x02 || (ah === 0x06 && cpu.dl !== 0xff)) {
      const ch = cpu.dl === 0x0d ? "" : cpu.dl === 0x0a ? "\n" : String.fromCharCode(cpu.dl);
      consoleText += ch;
      cpu.zf = false;
      cpu.cf = false;
      return;
    }
    if (ah === 0x06 && cpu.dl === 0xff) {
      cpu.zf = true;
      cpu.al = 0;
      cpu.cf = false;
      return;
    }
    if (ah === 0x09) {
      let off = cpu.dx;
      for (let i = 0; i < 200; i++) {
        const ch = cpu.read8(cpu.ds, off);
        if (ch === 0x24) break;
        consoleText += ch === 0x0d ? "" : ch === 0x0a ? "\n" : String.fromCharCode(ch);
        off = (off + 1) & 0xffff;
      }
      cpu.cf = false;
      return;
    }
    if (ah === 0x44) {
      cpu.cf = false;
      cpu.dx = 0;
      cpu.ax = 0;
      return;
    }
    if (ah === 0x39 || ah === 0x3b) {
      const path = canonical(readAsciiz(cpu.ds, cpu.dx));
      const exists = dirs.has(path);
      cpu.cf = ah === 0x39 ? exists || byName.has(path) || !dirs.has(parent(path)) : !exists;
      if (cpu.cf) cpu.ax = exists || byName.has(path) ? 5 : 3;
      else if (ah === 0x39) dirs.add(path);
      else cwd = path;
      return;
    }
    // Remove Directory (Turbo Pascal's RmDir; nothing in the translated program calls it, #83):
    // only an empty directory that is not the current one.
    if (ah === 0x3a) {
      const path = canonical(readAsciiz(cpu.ds, cpu.dx));
      const inside = (name: string) => name.startsWith(`${path}\\`);
      const error = !path || !dirs.has(path) ? 3
        : cwd === path || inside(cwd) ? 0x10
          : [...byName.keys(), ...dirs].some(inside) ? 5 : 0;
      cpu.cf = error !== 0;
      if (error) cpu.ax = error;
      else dirs.delete(path);
      return;
    }
    // Rename File (DS:DX to ES:DI; Turbo Pascal's Rename, which nothing in the translated program
    // calls, #83). The file keeps its data under the new name, and is closed under that name and
    // deleted under the old one, so a save renamed this way is kept where the game now looks for it.
    if (ah === 0x56) {
      const from = canonical(readAsciiz(cpu.ds, cpu.dx));
      const to = canonical(readAsciiz(cpu.es, cpu.di));
      const file = byName.get(from);
      const error = !file ? (dirs.has(parent(from)) ? 2 : 3)
        : !dirs.has(parent(to)) ? 3
          : to !== from && (byName.has(to) || dirs.has(to)) ? 5 : 0;
      cpu.cf = error !== 0;
      if (error) {
        cpu.ax = error;
        return;
      }
      if (to === from) return;
      byName.delete(from);
      byName.set(to, file!);
      if (dosFileObservers.size) {
        observeFile({ kind: "delete", name: from, found: true });
        observeFile({ kind: "create", name: to, found: true });
      }
      fileClosed?.(to, file!.data, true);
      fileDeleted?.(from);
      return;
    }
    if (ah === 0x47) {
      for (let i = 0; i < cwd.length; i++) cpu.write8(cpu.ds, cpu.si + i, cwd.charCodeAt(i));
      cpu.write8(cpu.ds, cpu.si + cwd.length, 0);
      cpu.cf = false;
      return;
    }
    if (ah === 0x3d || ah === 0x3c) {
      const name = canonical(readAsciiz(cpu.ds, cpu.dx));
      if (ah === 0x3c && dirs.has(parent(name)) && !dirs.has(name)) {
        byName.set(name, { data: new Uint8Array() });
      }
      const file = byName.get(name);
      if (dosFileObservers.size) observeFile({ kind: ah === 0x3c ? "create" : "open", name, found: file !== undefined });
      const hex = Array.from({ length: 64 }, (_, i) => cpu.read8(cpu.ds, cpu.dx - 0x30 + i).toString(16).padStart(2, "0")).join("");
      dosLog.push(file ? `open ${name}` : `miss ${JSON.stringify(name)} ds ${cpu.ds.toString(16)}:${cpu.dx.toString(16)} at ${cpu.cs.toString(16)}:${cpu.ip.toString(16)} rec ${hex}`);
      if (!file) {
        cpu.ax = 2;
        cpu.cf = true;
        return;
      }
      const handle = nextHandle++;
      handles.set(handle, { name, file, pos: 0, writable: ah === 0x3c || (cpu.al & 3) !== 0, written: ah === 0x3c, read: false });
      cpu.ax = handle;
      cpu.cf = false;
      return;
    }
    if (ah === 0x3f) {
      const file = handles.get(cpu.bx);
      if (!file) {
        cpu.ax = 6;
        cpu.cf = true;
        return;
      }
      let count = Math.min(cpu.cx, Math.max(0, file.file.data.length - file.pos));
      const block = artBlocks.get(file.name)?.get(file.pos);
      if (count > 0 && block !== undefined) dosLog.push(`art ${file.name}#${block}`);
      if (count > 0 && !file.read) {
        const companions = readCompanions?.(file.name);
        if (companions) {
          mountCompanions(companions);
          // A companion of the file being read replaces it from its first byte (a restored save, #402).
          const self = canonical(file.name, "");
          if (companions.some((companion) => canonical(companion.name, "") === self)) {
            file.file = byName.get(self)!;
            count = Math.min(cpu.cx, Math.max(0, file.file.data.length - file.pos));
          }
        }
      }
      file.read ||= count > 0;
      if (dosFileObservers.size) observeFile({ kind: "read", name: file.name, offset: file.pos, bytes: count });
      for (let i = 0; i < count; i++) cpu.write8(cpu.ds, cpu.dx + i, file.file.data[file.pos + i] ?? 0);
      file.pos += count;
      cpu.ax = count;
      cpu.cf = false;
      return;
    }
    if (ah === 0x40) {
      const file = handles.get(cpu.bx);
      if (!file) {
        cpu.ax = 6;
        cpu.cf = true;
        return;
      }
      if (!file.writable) {
        cpu.ax = 5;
        cpu.cf = true;
        return;
      }
      if (dosFileObservers.size) observeFile({ kind: "write", name: file.name, offset: file.pos, bytes: cpu.cx });
      const end = file.pos + cpu.cx;
      const size = cpu.cx ? Math.max(end, file.file.data.length) : end;
      if (size > 0x1000000) {
        cpu.ax = 112;
        cpu.cf = true;
        return;
      }
      const data = new Uint8Array(size);
      data.set(file.file.data.subarray(0, size));
      for (let i = 0; i < cpu.cx; i++) data[file.pos + i] = cpu.read8(cpu.ds, cpu.dx + i);
      file.file.data = data;
      file.written = true;
      file.pos = end;
      cpu.ax = cpu.cx;
      cpu.cf = false;
      return;
    }
    if (ah === 0x41) {
      const name = canonical(readAsciiz(cpu.ds, cpu.dx));
      cpu.cf = !byName.delete(name);
      if (dosFileObservers.size) observeFile({ kind: "delete", name, found: !cpu.cf });
      cpu.ax = cpu.cf ? 2 : 0;
      if (!cpu.cf) fileDeleted?.(name);
      return;
    }
    if (ah === 0x42) {
      const file = handles.get(cpu.bx);
      if (!file) {
        cpu.ax = 6;
        cpu.cf = true;
        return;
      }
      const delta = (cpu.cx << 16) | cpu.dx;
      if (cpu.al === 0) file.pos = delta;
      else if (cpu.al === 1) file.pos += delta;
      else file.pos = file.file.data.length + delta;
      if (file.pos < 0) file.pos = 0;
      cpu.ax = file.pos & 0xffff;
      cpu.dx = (file.pos >>> 16) & 0xffff;
      cpu.cf = false;
      return;
    }
    if (ah === 0x3e) {
      const file = handles.get(cpu.bx);
      handles.delete(cpu.bx);
      cpu.cf = false;
      if (file && (file.written || file.read)) fileClosed?.(file.name, file.file.data, file.written);
      return;
    }
    if (ah === 0x4c) throw new DosExit(cpu.al);
    throw new UnhandledDosCall(`int 21 ah=${ah.toString(16)} al=${cpu.al.toString(16)}`);
  };
}
