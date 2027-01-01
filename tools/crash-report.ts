/**
 * An error report a player can attach to a GitHub issue: the stack, the build, and the engine's
 * recent state. Written when an uncaught error stops the live game.
 */
import type { Cpu } from "../src/cpu/machine.js";
import { data, eclGlobalOffset, gameVersion, segment as unit } from "../src/runtime/bindings.js";

export interface CrashEngineState {
  gameVersion?: string;
  gameState?: number;
  area?: number;
  x?: number;
  y?: number;
  facing?: number;
  eclArchive?: number;
  eclBlock?: number;
  steps?: number;
  cs?: string;
  ip?: string;
  combatants?: { row: number; x: number; y: number; team: number; active: number }[];
}

export interface CrashReportInput {
  error: unknown;
  build: string;
  commit?: string;
  recentLines?: string[];
  trail?: string[];
  engine?: CrashEngineState;
  recovery?: string;
  reportPath?: string;
}

export function crashStamp(now = new Date()): string {
  return now.toISOString().replace(/[:.]/g, "-");
}

export function crashReportName(now = new Date()): string {
  return `por-crash-${crashStamp(now)}.txt`;
}

export function engineStateFromCpu(cpu: Cpu): CrashEngineState {
  const state: CrashEngineState = {
    gameVersion: gameVersion(),
    gameState: cpu.read8(unit.data, data.gameState),
    facing: cpu.read8(unit.data, data.facing) & 7,
    eclArchive: cpu.read8(unit.data, data.eclArchive),
    eclBlock: cpu.read8(unit.data, data.eclBlock),
    steps: cpu.steps,
    cs: cpu.cs.toString(16),
    ip: cpu.ip.toString(16),
  };
  const globals = cpu.read16(unit.data, data.eclGlobals);
  const globalsSegment = cpu.read16(unit.data, data.eclGlobals + 2);
  if (globals || globalsSegment) {
    state.area = cpu.read16(globalsSegment, globals + eclGlobalOffset(0x49f2));
    state.x = cpu.read16(globalsSegment, globals + eclGlobalOffset(0x49f0));
    state.y = cpu.read16(globalsSegment, globals + eclGlobalOffset(0x49f1));
  }
  if (state.gameState === 5) {
    const combatants: CrashEngineState["combatants"] = [];
    for (let row = 1; row <= 72; row++) {
      const offset = cpu.read16(unit.data, data.combatCreatures + row * 4);
      const segment = cpu.read16(unit.data, data.combatCreatures + row * 4 + 2);
      if (!offset && !segment) continue;
      combatants.push({
        row,
        x: cpu.read8(unit.data, data.combatLocations + row * 4),
        y: cpu.read8(unit.data, data.combatLocations + row * 4 + 1),
        team: cpu.read8(segment, (offset + 0x10e) & 0xffff),
        active: cpu.read8(segment, (offset + 0x10d) & 0xffff),
      });
    }
    state.combatants = combatants;
  }
  return state;
}

export function formatCrashReport(input: CrashReportInput): string {
  const error = input.error;
  const message = error instanceof Error ? error.message : String(error);
  const stack = error instanceof Error ? error.stack ?? message : message;
  const lines = [
    "Pool of Radiance error report",
    "Attach this file to a GitHub issue: https://github.com/TSavo/por/issues",
    "",
    `Time: ${new Date().toISOString()}`,
    `Build: ${input.build}`,
    ...(input.commit ? [`Commit: ${input.commit}`] : []),
    ...(input.reportPath ? [`Report file: ${input.reportPath}`] : []),
    ...(input.recovery ? [`Recovery: ${input.recovery}`] : []),
    "",
    "Error:",
    message,
    "",
    "Stack:",
    stack,
    "",
    "Engine state:",
    JSON.stringify(input.engine ?? {}, null, 2),
  ];
  if (input.trail?.length) {
    lines.push("", "Call trail:", input.trail.join(" -> "));
  }
  if (input.recentLines?.length) {
    lines.push("", "Recent engine lines:", ...input.recentLines);
  }
  lines.push("");
  return lines.join("\n");
}

export function crashNotice(input: { reportPath?: string; recovery?: string; canSave?: boolean }): string {
  const where = input.reportPath
    ? `An error report is at ${input.reportPath}. Attach that file to a GitHub issue.`
    : "An error report was saved. Attach that file to a GitHub issue.";
  const save = input.recovery
    ? input.recovery
    : input.canSave
      ? "You can save the last safe moment of this game."
      : "Your last completed save was not changed.";
  return `The game stopped because of an error. ${save} ${where}`;
}
