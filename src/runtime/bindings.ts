import type { Cpu } from "../cpu/machine.js";
import { exeByImage, type FarFn } from "./far.js";
import { loadedSlices } from "./overlay.js";

// Every address in the original program that the host reads, watches or calls.
//
// The port runs two builds of the program: the first release, which shows no
// version number, and version 1.3. The compiler placed code and data
// differently in each, so each name has one address per build. Host code uses
// the names and never a raw address.
//
// The 1.3 column was found with tools/locate-in-version.py, which aligns each
// procedure of the earlier build with its counterpart in 1.3, and by reading
// the disassembly where the two differ.

export type GameVersion = "1.0" | "1.3";
type PerVersion<T> = Record<GameVersion, T>;

let version: GameVersion = "1.0";
export function useGameVersion(next: GameVersion): void { version = next; }
export function gameVersion(): GameVersion { return version; }

/** The overlay file's first four bytes name the overlay manager, which differs between the builds. */
export function detectGameVersion(overlayFile: Uint8Array): GameVersion {
  const magic = String.fromCharCode(...overlayFile.subarray(0, 4));
  if (magic === "TPOV") return "1.0";
  if (magic === "FBOV") return "1.3";
  throw new Error(`GAME.OVR starts with ${JSON.stringify(magic)}; expected TPOV (first release) or FBOV (version 1.3)`);
}

function resolve<T extends Record<string, PerVersion<unknown>>>(table: T): { readonly [K in keyof T]: T[K][GameVersion] } {
  const names = {};
  for (const name of Object.keys(table)) {
    Object.defineProperty(names, name, { enumerable: true, get: () => table[name]![version] });
  }
  return names as { readonly [K in keyof T]: T[K][GameVersion] };
}

/** Segments of the resident program. */
export const segment = resolve({
  /** The program's data segment. */
  data: { "1.0": 0x740, "1.3": 0xc7c },
  /** Turbo Pascal's Crt unit: Delay, KeyPressed, ReadKey. */
  crt: { "1.0": 0x512, "1.3": 0xa40 },
  /** The game's keyboard unit. */
  keyboard: { "1.0": 0x26b, "1.3": 0x899 },
  /** The game's text unit. */
  text: { "1.0": 0x198, "1.3": 0x709 },
  /** The game's picture unit. */
  picture: { "1.0": 0x18e, "1.3": 0x464 },
});

/** Offsets in the data segment. A pointer is an offset word followed by a segment word. */
export const data = resolve({
  usingSpellItem: { "1.0": 0x6cb3, "1.3": 0x6dbf },
  /** The treasure left after a fight or found: the first item's far pointer, items linked at +0x2a. */
  treasureItems: { "1.0": 0x676e, "1.3": 0x6810 },
  /** A temple's Heal list (#526): ten 0x29-byte rows of names, the first at +0x29 (slice 4 09d7 in 1.3). */
  templeServices: { "1.0": 0xef, "1.3": 0xf1 },
  /** The effect types Cure Disease at a temple takes off, at +1 to +6 (slice 4 02ed in 1.3). */
  diseaseEffects: { "1.0": 0x111, "1.3": 0x113 },
  /** The spell being cast (#399): set by castingSpell right before it calls the spell's effect, cleared after. */
  castSpell: { "1.0": 0x6779, "1.3": 0x681b },
  /** The spells' effect procedures, a far pointer each by spell id; castingSpell calls entry 0 to aim. */
  spellEffects: { "1.0": 0x6a78, "1.3": 0x6b84 },
  activeSpellList: { "1.0": 0x46c8, "1.3": 0x4766 },
  activeSpellIds: { "1.0": 0x46cc, "1.3": 0x476a },
  /** A scroll list's item for each spell row, a far pointer each (#523). */
  activeSpellItems: { "1.0": 0x46e1, "1.3": 0x477f },
  spellAimX: { "1.0": 0x6cad, "1.3": 0x6db9 },
  spellAimY: { "1.0": 0x6cae, "1.3": 0x6dba },
  /** A battlefield terrain's cost to enter, every 4 bytes by terrain (1.0 ovl08 0c4a and slice 32 0dde). */
  terrainCost: { "1.0": 0x2758, "1.3": 0x2744 },
  /** The list `code.adjacentEnemies` fills, from index 1. */
  adjacentEnemies: { "1.0": 0x6cd7, "1.3": 0x6de4 },
  /** A combat step's change of column and row by direction 0-7 (north, then clockwise), signed bytes. */
  stepDeltaX: { "1.0": 0x274a, "1.3": 0x2736 },
  stepDeltaY: { "1.0": 0x2753, "1.3": 0x273f },
  itemSlotKinds: { "1.0": 0x54e0, "1.3": 0x5582 },
  /** Native combat area-query inputs and result lists; index zero is unused. */
  combatArena: { "1.0": 0x6674, "1.3": 0x6716 },
  /** Who stands on each arena square (50 by 25, the combat list row, 0 for none), as the step probe reads it. */
  combatOccupancy: { "1.0": 0x6039, "1.3": 0x60db },
  areaTargetCount: { "1.0": 0x6678, "1.3": 0x671a },
  areaTargetRows: { "1.0": 0x6676, "1.3": 0x6718 },
  combatCreatures: { "1.0": 0x6517, "1.3": 0x65b9 },
  combatLocations: { "1.0": 0x5e85, "1.3": 0x5f27 },
  /** Sixteen-byte spell rows indexed by spell ID (row zero is unused). */
  spellTable: { "1.0": 0x3194, "1.3": 0x31fa },
  /** Pascal string[40] spell names indexed by ID. */
  spellNames: { "1.0": 0x2883, "1.3": 0x28e9 },
  /** Pointer to the ECL global variables, which hold the party's position and the quest flags. */
  eclGlobals: { "1.0": 0x4933, "1.3": 0x49d2 },
  /** Pointer to the ECL string variables. */
  eclStrings: { "1.0": 0x4937, "1.3": 0x49d6 },
  /** Pointer to the ECL local variables. */
  eclLocals: { "1.0": 0x493b, "1.3": 0x49da },
  /** Pointer to the loaded ECL script. */
  eclCode: { "1.0": 0x493f, "1.3": 0x49de },
  /** The script address of the ECL instruction being run. */
  eclCursor: { "1.0": 0x494e, "1.3": 0x49ed },
  /** The game state. 5 is combat. */
  gameState: { "1.0": 0x4954, "1.3": 0x49f3 },
  /** The overland sector, plus 2. */
  sector: { "1.0": 0x495b, "1.3": 0x49fa },
  /** 1 while the battlefield is being drawn to the offscreen picture. */
  offscreenDraw: { "1.0": 0x497e, "1.3": 0x4a1e },
  /** Archive number appended when the combat picture loader opens CPIC. */
  combatPictureBank: { "1.0": 0x52d4, "1.3": 0x5376 },
  /** Ready and strike far pointers indexed by combat picture slot. */
  combatPictureSlots: { "1.0": 0x5db8, "1.3": 0x5e5a },
  /** Icon-size suffix and EGA indices for the party icon palette pairs. */
  partyIconSizeSuffix: { "1.0": 0x08d9, "1.3": 0x08c5 },
  partyIconPaletteIndices: { "1.0": 0x3c6e, "1.3": 0x3cf6 },
  /** Pointer to the offscreen picture. */
  offscreen: { "1.0": 0x4980, "1.3": 0x4a20 },
  /** Far pointers to the loaded pieces of a composed portrait. */
  portraitHead: { "1.0": 0x6a5f, "1.3": 0x6b01 },
  portraitBody: { "1.0": 0x6a64, "1.3": 0x6b06 },
  /** Sound hardware: 0 is Tandy, 1 is the PC speaker, 2 is silent. */
  soundMode: { "1.0": 0x52d2, "1.3": 0x5372 },
  /** The number in the name of the loaded ECL archive. */
  eclArchive: { "1.0": 0x52d4, "1.3": 0x5376 },
  /** Modifiers shared by the native save and attack phases, including Protection from Evil. */
  saveAdjustment: { "1.0": 0x6774, "1.3": 0x6816 },
  attackAdjustment: { "1.0": 0x6780, "1.3": 0x6822 },
  /** The current spell target (far pointer) and Cure Disease's suppression of disease end handlers. */
  spellTarget: { "1.0": 0x6b89, "1.3": 0x6c95 },
  curingDisease: { "1.0": 0x677d, "1.3": 0x681f },
  /** Pending effect during the native pre-application immunity check. Zero means immune. */
  incomingAffect: { "1.0": 0x6775, "1.3": 0x6817 },
  /** Pointer to the combatant whose turn it is. */
  /** Sixteen-byte item kind rows: category, hands, weapon dice, range and class mask. */
  itemKinds: { "1.0": 0x54e0, "1.3": 0x5582 },
  actor: { "1.0": 0x5cf0, "1.3": 0x5d92 },
  /** Damage of the current hit, including modifiers before the combat report. */
  weaponDamage: { "1.0": 0x6776, "1.3": 0x6818 },
  /** Pointer to the first combatant. */
  combatRoster: { "1.0": 0x5cf4, "1.3": 0x5d96 },
  /** Four pointers to the wall glyph banks. */
  glyphBanks: { "1.0": 0x5d98, "1.3": 0x5e3a },
  /** The number of hostile combatants still in the fight. */
  hostileCount: { "1.0": 0x6773, "1.3": 0x6815 },
  /** Pointer to the wall definitions of the map being shown. */
  walls: { "1.0": 0x69b6, "1.3": 0x6a58 },
  /** Pointer to the map being shown. */
  geo: { "1.0": 0x69ba, "1.3": 0x6a5c },
  /** The colour drawn above the horizon. */
  skyColor: { "1.0": 0x69be, "1.3": 0x6a60 },
  /** The colour drawn below the horizon. */
  groundColor: { "1.0": 0x69c1, "1.3": 0x6a63 },
  /** Whether the native local Area viewport is active. */
  areaViewActive: { "1.0": 0x6a0a, "1.3": 0x6aac },
  /** The party's column on the map being shown. The row and the facing follow it. */
  cameraX: { "1.0": 0x6a0b, "1.3": 0x6aad },
  cameraY: { "1.0": 0x6a0c, "1.3": 0x6aae },
  facing: { "1.0": 0x6a0d, "1.3": 0x6aaf },
  /** The script address the ECL interpreter returns to after a call. */
  eclReturn: { "1.0": 0x6d36, "1.3": 0x6f70 },
  /** The opcode of the ECL instruction being run. */
  eclOpcode: { "1.0": 0x6d45, "1.3": 0x6f7f },
  /** The block of the loaded ECL archive. */
  eclBlock: { "1.0": 0x82a2, "1.3": 0x84dc },
  /** The EGA plane each of the four bytes of a glyph row belongs to. */
  planeMasks: { "1.0": 0x260a, "1.3": 0x25f6 },
  /** The first symbol of each of the four wall glyph banks. */
  glyphBase: { "1.0": 0x2736, "1.3": 0x2722 },
  /** The overland terrain table, 44 by 36 bytes, initialized in the program file. */
  overlandTerrain: { "1.0": 0x35e2, "1.3": 0x3648 },
  /** The arrays the script interpreter's operand fetch fills: each operand's code, and its low byte. */
  eclOperandCode: { "1.0": 0x6dcb, "1.3": 0x7005 },
  eclOperandLow: { "1.0": 0x6e4b, "1.3": 0x7085 },
  /** Crt's CheckSnow and TextAttr. */
  crtCheckSnow: { "1.0": 0x82bb, "1.3": 0x84f3 },
  crtTextAttr: { "1.0": 0x82be, "1.3": 0x84f6 },
  /** Version 1.3 only: the time, as a 32-bit count, after which an open menu answers by itself. Zero is no limit. */
  menuTimeLimit: { "1.0": undefined, "1.3": 0x6b2e },
  /** The random number seed. Randomize stores the DOS time here. */
  randSeed: { "1.0": 0x438a, "1.3": 0x4428 },
  /** Each race's classes: a count, then class numbers, 12 bytes a race (human is race 7). Pick Class lists them. */
  raceClasses: { "1.0": 0x3d8f, "1.3": 0x3e17 },
  /**
   * Each race's ability range, 16 bytes a race (#524): STR minimum (male, female), maximum (male, female),
   * exceptional maximum (male, female), then the minimum and maximum of INT, WIS, DEX, CON and CHA.
   * Creation holds every roll inside it (slice 16 13c8 on).
   */
  raceAbilities: { "1.0": 0x3d1b, "1.3": 0x3da3 },
  /** Pascal-string names, 27 bytes per creation class. */
  classNames: { "1.0": 0xd4c, "1.3": 0xd38 },
  /** Each class's minimum STR, INT, WIS, DEX, CON, CHA, 6 bytes a class; creation raises rolls to them. */
  classMinimums: { "1.0": 0x3ef9, "1.3": 0x3f81 },
  /** Count and permitted alignment numbers, ten bytes per creation class. */
  classAlignments: { "1.0": 0x3f5f, "1.3": 0x3fe7 },
  /** Bit used to record each component's eligibility during training and its HP roll. */
  classTrainingBits: { "1.0": 0x5f2, "1.3": 0x5de },
  /** Each class's experience to reach each level, 32-bit, 14 a class; -1 is no further. Training reads it. */
  classExperience: { "1.0": 0x4013, "1.3": 0x409b },
  /**
   * Turn Undead: a d20 score by undead type (row, 10 bytes) and cleric column (1-8 by level, 9 for
   * levels 9-13, 10 above), read at table + type * 10 + column (ovl13 116a). 0 or less destroys.
   */
  turnUndead: { "1.0": 0x45b, "1.3": 0x447 },
  /** Nonzero: the trainer (ovl16 2997 in 1.0, 29ae in 1.3) skips its status, fee and experience checks. */
  freeTraining: { "1.0": 0x466e, "1.3": 0x470c },
  /** Each class's saving throws, 45 bytes a class (slice 23 0255). */
  classSaves: { "1.0": 0x41e6, "1.3": 0x426e },
  /** The saving throw's total, d20 plus bonuses, that the effects add to (slice 24 0d63, #521). */
  saveRoll: { "1.0": 0x6774, "1.3": 0x6816 },
  /** The saving throw's kind, 0 to 4, for the effects that add to some kinds only (#521). */
  saveKind: { "1.0": 0x6788, "1.3": 0x682a },
});

/**
 * Where ECL global variable `address` (0x4900 to 0x4cff) sits in the area `data.eclGlobals` points to.
 * The scripts name these variables, and the scripts are the same in both builds.
 */
export function eclGlobalOffset(address: number): number {
  return ((address - 0x4900) * 2) & 0xffff;
}

/** Far entry points the host recognises when the game calls them. */
export const far = resolve({
  buildCombatIconFacings: { "1.0": { segment: 0x10a, at: 0x98 }, "1.3": { segment: 0xba, at: 0x19de } },
  animateCombatIcon: { "1.0": { segment: 0x10a, at: 0x9d }, "1.3": { segment: 0xba, at: 0x1a29 } },
  /** Print a string in the text window. */
  print: { "1.0": [0x198, 0x39], "1.3": [0x709, 0x768] },
  /** Print a string in a given colour. */
  printColoured: { "1.0": [0x198, 0x5c], "1.3": [0x709, 0xd68] },
  /** Clear the text window. */
  clearText: { "1.0": [0x198, 0x2f], "1.3": [0x709, 0x626] },
  /** Show a picture from an archive. */
  showPicture: { "1.0": [0x18e, 0x5c], "1.3": [0x464, 0x1951] },
  /** Empty the keyboard buffer. */
  flushKeys: { "1.0": [0x26b, 0xf6], "1.3": [0x899, 0x104] },
  /** Turbo Pascal's Random(n), which every dice roll goes through. */
  random: { "1.0": [0x5bb, 0xc94], "1.3": [0xaf8, 0x11c0] },
  /** Play a sound event. */
  sound: { "1.0": [0x27f, 0x0], "1.3": [0x8ae, 0xdc] },
});

/**
 * Script positions.
 *
 * Artwork, narration and the journal are keyed by positions in the game's ECL scripts, as the
 * first release numbers them. One script differs in version 1.3: New Phlan (ECL3.DAX block 0)
 * ends its tavern's refused wager with `GOTO a609` where the first release has `EXIT` at a692. The
 * instruction is three bytes longer, so every later instruction of that script sits three
 * bytes further on, and nothing else changed. (The other difference in that script, the
 * number of tavern tales at a429, changes an operand and no position.)
 *
 * The host converts a position it reads from the running game to the first release's
 * numbering once, where it reads it. Everything keyed by script position then works unchanged.
 *
 * Which numbering applies is a fact about the script in memory, not about the program. A saved
 * game holds a copy of the current area's script (the whole block, at offset 0x1401 of SAVGAM),
 * and loading it puts that copy back. So a game saved in New Phlan by the first release and
 * loaded on 1.3 runs the first release's script, in the first release's numbering, and the
 * other way round, until the party next enters that area and the game reads the script from its
 * files again. The host therefore reads the edited instruction in memory to learn which
 * release's script is loaded (`npm run verify:script-positions` plays all three cases).
 *
 * The table below carries, for each script that differs, the byte to compare. Today that is one
 * script, and one byte at its one edit tells the two copies apart. The other 28 scripts are byte
 * for byte the same in both releases, so for them it does not matter which copy is loaded. A
 * further script that differs needs an entry in each column here; `npm run qa:version-1.3` counts
 * the scripts that differ.
 */
const movedScripts: PerVersion<{ archive: number; block: number; from: number; by: number; edit: number; opcode: number }[]> = {
  // `edit` is the instruction the releases disagree on, and `opcode` what this release has there:
  // EXIT in the first release, GOTO in 1.3.
  "1.0": [{ archive: 3, block: 0, from: 0xa693, by: 0, edit: 0xa692, opcode: 0x00 }],
  "1.3": [{ archive: 3, block: 0, from: 0xa693, by: 3, edit: 0xa692, opcode: 0x01 }],
};

/** The first release's number for a script position given in `build`'s numbering. */
export function authoredScriptAddress(archive: number, block: number, address: number, build: GameVersion = version): number {
  const moved = movedScripts[build].find((entry) => entry.archive === archive && entry.block === block);
  return moved && address >= moved.from + moved.by ? address - moved.by : address;
}

/** Where `build`'s script keeps a position given in the first release's numbering. */
export function runningScriptAddress(archive: number, block: number, address: number, build: GameVersion = version): number {
  const moved = movedScripts[build].find((entry) => entry.archive === archive && entry.block === block);
  return moved && address >= moved.from ? address + moved.by : address;
}

/**
 * Which release's copy of the current script is in memory. It is the running build's own, except
 * after loading a game the other release saved in an area whose script differs.
 */
export function loadedScriptRelease(cpu: Cpu, dataSegment: number = segment.data): GameVersion {
  const archive = cpu.read8(dataSegment, data.eclArchive), block = cpu.read8(dataSegment, data.eclBlock);
  const offset = cpu.read16(dataSegment, data.eclCode), codeSegment = cpu.read16(dataSegment, data.eclCode + 2);
  for (const build of Object.keys(movedScripts) as GameVersion[]) {
    const moved = movedScripts[build].find((entry) => entry.archive === archive && entry.block === block);
    // Script address `a` is the byte at a + 0x6700 from the script buffer's pointer.
    if (moved && cpu.read8(codeSegment, (offset + moved.edit + 0x6700) & 0xffff) === moved.opcode) return build;
  }
  return version;
}

/** The first release's number for a position read from the script in memory. */
export function authoredScriptPosition(cpu: Cpu, address: number, dataSegment: number = segment.data): number {
  return authoredScriptAddress(cpu.read8(dataSegment, data.eclArchive), cpu.read8(dataSegment, data.eclBlock), address, loadedScriptRelease(cpu, dataSegment));
}

/** Where the script in memory keeps a position given in the first release's numbering. */
export function runningScriptPosition(cpu: Cpu, address: number, dataSegment: number = segment.data): number {
  return runningScriptAddress(cpu.read8(dataSegment, data.eclArchive), cpu.read8(dataSegment, data.eclBlock), address, loadedScriptRelease(cpu, dataSegment));
}

/** What the game itself does, where the builds differ in behaviour. */
export const behaviour = resolve({
  /**
   * The first release starts battle music (sound event 14) on Tandy hardware.
   * Version 1.3 never asks for it, on any hardware.
   */
  startsBattleMusicOnTandy: { "1.0": true, "1.3": false },
  /**
   * The first release's FlushKeys reads and drops every waiting key before a new screen.
   * In version 1.3 the routine returns at once: its first instruction jumps over the loop.
   */
  flushKeysDiscardsTypeAhead: { "1.0": true, "1.3": false },
  /**
   * Random numbers the program draws at start-up that the first release does not.
   * Version 1.3 draws one, after the title, to pick its code-wheel question.
   * That one draw is the whole difference between the two builds' dice.
   */
  extraStartupDraws: { "1.0": 0, "1.3": 1 },
});

/** The seed that comes before `seed` in Turbo Pascal's generator, whose step is seed * 0x08088405 + 1. */
export function previousRandomSeed(seed: number): number {
  // 0xd94fa8cd is the inverse of 0x08088405 modulo 2^32.
  return Math.imul((seed - 1) | 0, 0xd94fa8cd | 0) >>> 0;
}

/** A position in the program's code: in an overlay slice, or in the resident program by image offset. */
export type Where = { slice: number; at: number } | { segment: number; at: number };

/** Code positions the host watches or calls. */
export const code = resolve({
  /** The first-person draw has finished writing the viewport. */
  viewportDrawn: { "1.0": { slice: 0x24, at: 0x1eb9 }, "1.3": { segment: 0x464, at: 0x649b } },
  /** Where the local-scenery routine resumes after it calls the first-person draw. */
  localSceneryResumes: { "1.0": { slice: 0x1e, at: 0x610 }, "1.3": { slice: 0x1d, at: 0x5fb } },
  /** A projectile or impact is in the offscreen picture and about to be shown. Three places. */
  effectShownA: { "1.0": { slice: 0x19, at: 0x1d27 }, "1.3": { segment: 0xba, at: 0x2874 } },
  effectShownB: { "1.0": { slice: 0x19, at: 0x1fea }, "1.3": { segment: 0xba, at: 0x2b34 } },
  effectShownC: { "1.0": { slice: 0x19, at: 0x2169 }, "1.3": { segment: 0xba, at: 0x2cbd } },
  /** Copies an effect slot and pose into a frame of the projectile scratch picture. */
  combatEffectCompose: { "1.0": { slice: 0x19, at: 0x18e1 }, "1.3": { segment: 0xba, at: 0x2432 } },
  /** An actor's picture has been copied onto the visible battlefield. */
  combatActorShown: { "1.0": { slice: 0x20, at: 0xbe3 }, "1.3": { slice: 0x1f, at: 0xbe1 } },
  /** Where each of those three resumes after the pause that follows. */
  effectPausedA: { "1.0": { slice: 0x19, at: 0x1d3c }, "1.3": { segment: 0xba, at: 0x2889 } },
  effectPausedB: { "1.0": { slice: 0x19, at: 0x2005 }, "1.3": { segment: 0xba, at: 0x2b4f } },
  effectPausedC: { "1.0": { slice: 0x19, at: 0x217c }, "1.3": { segment: 0xba, at: 0x2cd0 } },
  /** A defeated combatant's marker is in the offscreen picture and about to be shown. */
  deathShown: { "1.0": { slice: 0x20, at: 0xf33 }, "1.3": { slice: 0x1f, at: 0xf3f } },
  /** Where the death routine resumes after its pause. */
  deathResumes: { "1.0": { slice: 0x20, at: 0x100b }, "1.3": { slice: 0x1f, at: 0x1018 } },
  /** Where the pause routine resumes after Crt.Delay. */
  pauseResumes: { "1.0": { slice: 0x25, at: 0xc96 }, "1.3": { segment: 0x709, at: 0x7e61 } },
  /**
   * Where the two routines that show a message on the bottom line resume after their pause. Each
   * prints the message, pauses, and clears the line again without asking for a key. The first
   * prints in green ("Must be Readied"); the second, in the text unit, takes the colour from its
   * caller (the trainer's "Training costs 1000 gp.").
   */
  messageResumes: { "1.0": { slice: 0x19, at: 0x1721 }, "1.3": { segment: 0xba, at: 0x2275 } },
  colouredMessageResumes: { "1.0": { slice: 0x25, at: 0xc6d }, "1.3": { segment: 0x709, at: 0x7e38 } },
  /**
   * Where the combat panel's message routine (0xba:0x16ec) resumes after its pause. It prints its
   * caller's text in the right-hand panel and, when its last argument is not 0, pauses and clears
   * it: "Goes Down", the spells' results and the like.
   */
  panelMessageResumes: { "1.0": undefined, "1.3": { segment: 0xba, at: 0x2379 } },
  /** The top of Crt.Delay's loop, once per millisecond asked for. */
  delayLoop: { "1.0": { segment: 0x512, at: 0x53d3 }, "1.3": { segment: 0xa40, at: 0xa6b0 } },
  /** The BIOS keyboard poll inside Crt.KeyPressed. */
  keyPressedPoll: { "1.0": { segment: 0x512, at: 0x5423 }, "1.3": { segment: 0xa40, at: 0xa706 } },
  /**
   * Where the title loop's clock reading returns (GAME.OVR slice 1: 07e0 in the first release, 07e5 in
   * 1.3). The loop runs until a key or until the clock passes its start plus five seconds (#152).
   */
  titleClockResume: { "1.0": { slice: 1, at: 0x7e5 }, "1.3": { slice: 1, at: 0x7ea } },
  /**
   * Where the menu routine resumes after its keyboard poll. The routine loops on this poll,
   * animating the picture beside the menu, until a key arrives: the one place where the game
   * waits for the player with a poll.
   */
  menuPollResumes: { "1.0": { slice: 0x1a, at: 0x2cd }, "1.3": { slice: 0x19, at: 0x56b } },
  /** Where FlushKeys and GetKey resume after a poll whose only purpose is to discard keys. */
  flushPollResumes: { "1.0": { segment: 0x26b, at: 0x27b1 }, "1.3": { segment: 0x899, at: 0x8aa1 } },
  drainPollResumes: { "1.0": { segment: 0x26b, at: 0x278b }, "1.3": { segment: 0x899, at: 0x8a79 } },
  /** Where the battle setup's key-discard helper resumes after calling KeyPressed. */
  battleEntryKeyCheckResume: { "1.0": { segment: 0x26b, at: 0x27cd }, "1.3": { segment: 0x899, at: 0x8abd } },
  /** The key-discard helper returns here after each step of the initial battle setup. */
  battleEntryResumes: {
    "1.0": [{ slice: 0xa, at: 0x1f9b }, { slice: 0xa, at: 0x1fa4 }, { slice: 0xa, at: 0x1fad }],
    "1.3": [{ slice: 0xa, at: 0x1ee6 }, { slice: 0xa, at: 0x1eef }, { slice: 0xa, at: 0x1ef8 }],
  },
  /** Where the party formation loop resumes after checking for a discarded key. */
  battleFormationKeyCheckResume: { "1.0": { slice: 0xa, at: 0x1cce }, "1.3": { slice: 0xa, at: 0x1c20 } },
  /** Where battle setup resumes after placing the party in formation. */
  battleFormationSetupResume: { "1.0": { slice: 0xa, at: 0x1fa8 }, "1.3": { slice: 0xa, at: 0x1ef3 } },
  /** The encounter routine calls the masked blitter for its selected member. */
  encounterPictureDraw: { "1.0": { slice: 0x1d, at: 0x779 }, "1.3": { slice: 0x1c, at: 0x7ac } },
  /** The encounter member has been copied to the displayed viewport. */
  encounterDrawn: { "1.0": { slice: 0x1d, at: 0x78a }, "1.3": { slice: 0x1c, at: 0x7bd } },
  /** The battlefield terrain routine: its entry, and the point where a tile is in the offscreen picture. */
  terrainEntry: { "1.0": { slice: 0x21, at: 0xf1 }, "1.3": { slice: 0x20, at: 0xf1 } },
  /** The overland viewport returns from the same blitter as the battlefield. */
  overlandTerrainDrawResumes: { "1.0": { slice: 0x1c, at: 0x1ee }, "1.3": { slice: 0x1b, at: 0x1e6 } },
  terrainDrawn: { "1.0": { slice: 0x21, at: 0x14d }, "1.3": { slice: 0x20, at: 0x14b } },
  /** The battlefield loader has copied a replacement sheet into SQRPACI block 1. */
  battleTerrainSheetCopied: { "1.0": { slice: 0x21, at: 0xdb }, "1.3": { slice: 0x20, at: 0xdb } },
  /** The animation loader has allocated and initialized a native picture member. */
  pictureMember: { "1.0": { slice: 0x1d, at: 0x3dc }, "1.3": { slice: 0x1c, at: 0x400 } },
  /** The picture animation loader releases one member's native allocation. */
  pictureMemberRelease: { "1.0": { slice: 0x1d, at: 0x495 }, "1.3": { slice: 0x1c, at: 0x4ca } },
  /** The animated picture helper returns after presenting one selected member. */
  pictureMemberPresented: { "1.0": { slice: 0x1d, at: 0x4c }, "1.3": { slice: 0x1c, at: 0x4c } },
  /** The held-menu routine reads the DOS clock after finishing an animation member. */
  heldPortraitClock: { "1.0": undefined, "1.3": { slice: 25, at: 0x52a } },
  /**
   * Where the castle ending's animation loop (slice 18 procedure 6 in 1.3) resumes after the helper
   * above has drawn a frame. The loop plays the FINAL pictures of Tyranthraxus leaving through the
   * pool by the DOS clock, many seconds with no key read, so the host hands its frames to the page
   * as they are drawn (#121). Not located in the first release.
   */
  pictureLoopResumes: { "1.0": undefined, "1.3": { slice: 0x12, at: 0x93 } },
  /** Where that loop has played its last cycle and releases the pictures (#125). */
  pictureLoopEnds: { "1.0": undefined, "1.3": { slice: 0x12, at: 0x104 } },
  /** The composed portrait loader records the loaded piece's block ID. */
  portraitHeadLoaded: { "1.0": { slice: 0x1d, at: 0x60b }, "1.3": { slice: 0x1c, at: 0x640 } },
  portraitBodyLoaded: { "1.0": { slice: 0x1d, at: 0x654 }, "1.3": { slice: 0x1c, at: 0x689 } },
  /** The guest has drawn the head and, when requested, its body. */
  composedPortraitPresented: { "1.0": { slice: 0x1d, at: 0x6b0 }, "1.3": { slice: 0x1c, at: 0x6e5 } },
  /** The loader assigns a ready block and its strike block to a combat picture slot. */
  combatPictureLoad: { "1.0": { slice: 0x21, at: 0x1ca }, "1.3": { slice: 0x20, at: 0x1c8 } },
  /** The compositor draws a selected picture slot and pose into the battlefield. */
  combatPictureDraw: { "1.0": { slice: 0x21, at: 0x4fe }, "1.3": { slice: 0x20, at: 0x4fc } },
  /** The icon composer builds the actor's combat icon in its slot from head, body and size; a set argument recolours it. */
  partyIconCompose: { "1.0": { slice: 0x11, at: 0x477 }, "1.3": { slice: 0x11, at: 0x482 } },
  /** The icon editor copies a composed icon to another slot, recoloured with the actor's palette when asked. */
  iconEditorCopy: { "1.0": { slice: 0x10, at: 0x3580 }, "1.3": { slice: 0x10, at: 0x35be } },
  /** Where the battlefield cursor renderer resumes after drawing the COMSPR selection bevel. */
  combatSelectionDrawResumes: { "1.0": undefined, "1.3": { slice: 0x1f, at: 0x23e } },
  /** The disk overlay: load a game, save a game, save and leave. */
  loadGame: { "1.0": { slice: 0x11, at: 0x159d }, "1.3": { slice: 0x11, at: 0x1602 } },
  saveGame: { "1.0": { slice: 0x11, at: 0x1ced }, "1.3": { slice: 0x11, at: 0x1d58 } },
  saveAndLeave: { "1.0": { slice: 0x11, at: 0x2265 }, "1.3": { slice: 0x11, at: 0x22d5 } },
  /** The title sequence: the calls that show the publisher and title pictures, and the flush after them. */
  titlePublisher: { "1.0": { slice: 0x1, at: 0x675 }, "1.3": { slice: 0x1, at: 0x683 } },
  titleTitle: { "1.0": { slice: 0x1, at: 0x6e9 }, "1.3": { slice: 0x1, at: 0x6ee } },
  titleDone: { "1.0": { slice: 0x1, at: 0x7f7 }, "1.3": { slice: 0x1, at: 0x7fc } },
  /** The call that clears the text window before the battle music starts. */
  battleBegins: { "1.0": { slice: 0xa, at: 0x1f26 }, "1.3": { slice: 0xa, at: 0x1e81 } },
  /** Where the trainer resumes after printing a refusal. Two places. */
  trainerRefusedA: { "1.0": { slice: 0x10, at: 0x2a02 }, "1.3": { slice: 0x10, at: 0x2a19 } },
  trainerRefusedB: { "1.0": { slice: 0x10, at: 0x2ce1 }, "1.3": { slice: 0x10, at: 0x2d05 } },
  /** The two stores in the text routine that put a glyph row on the screen. */
  glyphStoreA: { "1.0": { slice: 0x25, at: 0x2aa }, "1.3": { segment: 0x709, at: 0x74a2 } },
  glyphStoreB: { "1.0": { slice: 0x25, at: 0x2dd }, "1.3": { segment: 0x709, at: 0x74d5 } },
  /**
   * The same two stores repeated for the second display page. The first release keeps that page
   * apart from the visible one. Version 1.3 points both at the visible page, so each row lands twice.
   */
  glyphRepeatA: { "1.0": { slice: 0x25, at: 0x2d0 }, "1.3": { segment: 0x709, at: 0x74c8 } },
  glyphRepeatB: { "1.0": { slice: 0x25, at: 0x2e9 }, "1.3": { segment: 0x709, at: 0x74e1 } },
  /** The script interpreter's loop, and the routines that fetch an operand and store a result. */
  eclLoop: { "1.0": { slice: 0x3, at: 0x35db }, "1.3": { slice: 0x3, at: 0x3171 } },
  eclOperand: { "1.0": { slice: 0x7, at: 0x0 }, "1.3": { slice: 0x7, at: 0x0 } },
  eclStore: { "1.0": { slice: 0x7, at: 0xc93 }, "1.3": { slice: 0x7, at: 0xc77 } },
  eclLoad: { "1.0": { slice: 0x7, at: 0x353 }, "1.3": { slice: 0x7, at: 0x341 } },
  /** Store the weapon damage roll in slice 13, before attacker and defender effects. */
  weaponDamageStore: { "1.0": { slice: 13, at: 0x1cf }, "1.3": { slice: 13, at: 0x1cf } },
  /** Apply damage to a combatant. */
  damageCombatant: { "1.0": { slice: 0x19, at: 0x2266 }, "1.3": { segment: 0xba, at: 0x2dc8 } },
  /**
   * Roll dice: (count, sides) to a total in AX, through the game's Random. Cure Light Wounds (GAME.OVR
   * slice 22, 1.3 106b) rolls its 1d8 here.
   */
  rollDice: { "1.0": { slice: 0x18, at: 0xde5 }, "1.3": { slice: 0x18, at: 0xde3 } },
  /**
   * Heal a character: (record far pointer, amount, 0) adds `amount` to the hit points, never above the
   * maximum, and returns 1 in AL when the character could be healed. Cure Light Wounds heals through it,
   * and so does the rest's natural healing (slice 20, 1.3 08ab).
   */
  healCharacter: { "1.0": { slice: 0x18, at: 0x175d }, "1.3": { slice: 0x18, at: 0x175d } },
  spellAreaLine: { "1.0": { slice: 31, at: 0x419 }, "1.3": { slice: 30, at: 0x422 } },
  pathStepReturn: { "1.0": { slice: 31, at: 0x416 }, "1.3": { slice: 30, at: 0x41f } },
  calculateSpellRange: { "1.0": { slice: 22, at: 0x71d }, "1.3": { slice: 22, at: 0x729 } },
  spellSelector: { "1.0": { slice: 22, at: 0x8a, end: 0x28d }, "1.3": { slice: 22, at: 0x8a, end: 0x28d } },
  spellMenu: { "1.0": { slice: 19, at: 0x297b, end: 0x2af5 }, "1.3": { slice: 19, at: 0x299c, end: 0x2b0d } },
  /** A shop's Buy list: the stock at frame -0x13 (far), the highlighted row's index at frame -0x15 (#407). */
  shopBuy: { "1.0": { slice: 6, at: 0x34f, end: 0x460 }, "1.3": { slice: 6, at: 0x361, end: 0x474 } },
  /** The Buy list's selector (#525): formats the stock in `data.treasureItems`, runs the list menu, returns the chosen item. */
  shopStockMenu: { "1.0": { slice: 6, at: 0x30 }, "1.3": { slice: 6, at: 0x30 } },
  inventorySelector: { "1.0": { slice: 19, at: 0xefb, end: 0x14ca }, "1.3": { slice: 19, at: 0xef8, end: 0x14d0 } },
  /**
   * Treasure's Take Items (#399): picks items from `data.treasureItems` until Exit; each one Take gives
   * to the actor (slice 6 0239 in 1.3) leaves the treasure list. Its list selector is the near
   * procedure `takeItemsSelector`.
   */
  takeTreasureItems: { "1.0": { slice: 5, at: 0xbca }, "1.3": { slice: 5, at: 0xc06 } },
  takeItemsSelector: { "1.0": { slice: 5, at: 0xade }, "1.3": { slice: 5, at: 0xb14 } },
  /** The combat loop starts a round (#512): its call before it walks the combatants (slice 8 007a). */
  combatRound: { "1.0": { slice: 8, at: 0xaa }, "1.3": { slice: 8, at: 0xb3 } },
  /** A computer-run combatant's turn (monsters, and party members on Quick): (combatant far). */
  combatAiTurn: { "1.0": { slice: 9, at: 0xf }, "1.3": { slice: 9, at: 0xf } },
  /**
   * The Done menu's Bandage (#403): (doIt) walks the party and returns 1 when a member is dying
   * (status 5); with doIt it bandages the first one (status 4, "is bandaged").
   */
  bandageDying: { "1.0": { slice: 8, at: 0xfe9 }, "1.3": { slice: 8, at: 0xfff } },
  /** What Done's Bandage, Quit and Guard run after their choice: the combatant's turn ends. (combatant far). */
  endCombatTurn: { "1.0": { slice: 25, at: 0x266d }, "1.3": { segment: 0xba, at: 0x31d7 } },
  /**
   * The enemies next to a combatant: (combatant far, 1) gives their count in AL and their combat
   * indexes at `data.adjacentEnemies` + 1 onward. The step's free attacks (slice 13 08b2) compare this
   * list before and after the step.
   */
  adjacentEnemies: { "1.0": { slice: 25, at: 0x246d }, "1.3": { segment: 0xba, at: 0x2fd3 } },
  /**
   * The direction from a combatant toward another (actor far, target far): AL 0-7. The computer's AI
   * step (slice 9 07f2 in 1.3, 07e8 in the first release) asks it which way its locked target lies.
   */
  aiFacing: { "1.0": { slice: 13, at: 0x261b }, "1.3": { slice: 13, at: 0x263d } },
  /** The AI step, `(combatant far)`, one step toward the locked target (a near call in slice 9; #403). */
  aiStep: { "1.0": { slice: 9, at: 0x7e8 }, "1.3": { slice: 9, at: 0x7f2 } },
  /** Where `aiFacing` returns to inside the AI step: only that call is routed (#403). */
  aiStepFacingReturn: { "1.0": { slice: 9, at: 0x8c0 }, "1.3": { slice: 9, at: 0x8c2 } },
  /** Whether a combatant has an effect: (combatant far, effect, record far out) gives AL nonzero if so. */
  hasEffect: { "1.0": { slice: 25, at: 0x21dc }, "1.3": { segment: 0xba, at: 0x2d39 } },
  /** A combatant's own Move loop: the combatant's far pointer at bp+0xa (#408). */
  combatMoveLoop: { "1.0": { slice: 8, at: 0x9c3, end: 0xd30 }, "1.3": { slice: 8, at: 0x9df, end: 0xd45 } },
  /**
   * What one step in a direction meets: (combatant far, direction, occupant far, terrain far) gives
   * another combatant in the way, and the costliest terrain under the combatant's footprint there.
   */
  combatStepProbe: { "1.0": { slice: 32, at: 0xcb9 }, "1.3": { slice: 31, at: 0xcb9 } },
  castingSpell: { "1.0": { slice: 22, at: 0xc14, end: 0xf06 }, "1.3": { slice: 22, at: 0xc20, end: 0xf20 } },
  aimingSpell: { "1.0": { slice: 13, at: 0x352c, end: 0x37b8 }, "1.3": { slice: 13, at: 0x3558, end: 0x37e4 } },
  /**
   * Aim's target list (#518): (aiming frame, aiming combatant far) asks the game for the combatants it
   * can aim at, nearest first, and copies them into the aiming frame (count at bp-0xda, 3-byte rows from
   * bp-0xd8, the combatant first). Next and Prev step through that list.
   */
  /**
   * The saving throw (#521): (bonus, kind, record far) rolls d20 (1 fails, 20 saves), adds the record's
   * +0x101 and the bonus into data.saveRoll, lets the record's effects add theirs (saveEffects, event
   * 0xc), and saves when the record's +0x6d + kind is no more than the total.
   */
  savingThrow: { "1.0": { slice: 24, at: 0xd61 }, "1.3": { slice: 24, at: 0xd63 } },
  /** A record's effects answering an event: (event, record far); 0xc adds to data.saveRoll for data.saveKind. */
  saveEffects: { "1.0": { slice: 24, at: 0x2e2 }, "1.3": { slice: 24, at: 0x2fa } },
  aimTargetList: { "1.0": { slice: 13, at: 0x32c3 }, "1.3": { slice: 13, at: 0x32e6 } },
  manualSpellAim: { "1.0": { slice: 13, at: 0x2dd3, end: 0x32c3 }, "1.3": { slice: 13, at: 0x2dfa, end: 0x32e6 } },
  lightningPath: { "1.0": { slice: 22, at: 0x2919 }, "1.3": { slice: 22, at: 0x295b } },
  lightningCell: { "1.0": { slice: 22, at: 0x287c }, "1.3": { slice: 22, at: 0x28bc } },
  lightningDamageTargetRead: { "1.0": { slice: 22, at: 0x28bf }, "1.3": { slice: 22, at: 0x28ff } },
  /** Pathing.BuildTargetList, used by spell targeting and Fireball resolution. */
  spellAreaTargets: { "1.0": { slice: 31, at: 0x912 }, "1.3": { slice: 30, at: 0x909 } },
  /** View's native character stat block, including current HP. */
  redrawSheetStats: { "1.0": { slice: 19, at: 0x607 }, "1.3": { slice: 19, at: 0x608 } },
  /** Native inventory Ready toggle; selected character is data.actor. */
  readyItem: { "1.0": { slice: 19, at: 0x14ca }, "1.3": { slice: 19, at: 0x14d0 } },
  /** Native Items Join: every other stack that matches the selected item joins it, up to 255 (#405). */
  joinItems: { "1.0": { slice: 19, at: 0x18a2 }, "1.3": { slice: 19, at: 0x189d } },
  /** Rebuild ready slots and equipment-derived statistics after an inventory change. */
  rebuildEquipment: { "1.0": { slice: 25, at: 0xbbe }, "1.3": { segment: 0xba, at: 0x1758 } },
  /** True in AL when the item at the far pointer argument is a scroll (its type's class is 11 to 13). */
  isScroll: { "1.0": { slice: 0x16, at: 0x31f6 }, "1.3": { slice: 0x16, at: 0x323d } },
  /** Making a character (slice 16 056c): Pick Race and Pick Class run inside it (#524). */
  createCharacter: { "1.0": { slice: 16, at: 0x559, end: 0x1f1e }, "1.3": { slice: 16, at: 0x56c, end: 0x1f37 } },
  /** Pick Class reads a race's count, each label, then the selected ID. CX holds the one-based item index. */
  pickClassReads: {
    "1.0": [{ slice: 16, at: 0xa32 }, { slice: 16, at: 0xab9 }, { slice: 16, at: 0xb80 }],
    "1.3": [{ slice: 16, at: 0xa47 }, { slice: 16, at: 0xace }, { slice: 16, at: 0xb94 }],
  } as PerVersion<Where[]>,
  /** Pick Class tests the selector's result and retries the list for keys other than Enter and Escape. */
  classPickerResult: { "1.0": { slice: 16, at: 0xb52 }, "1.3": { slice: 16, at: 0xb68 } },
  /** Allocate/free the 46-byte linked choices used by the native list selector. */
  allocateChoices: { "1.0": { slice: 26, at: 0xb98 }, "1.3": { slice: 25, at: 0x1140 } },
  freeChoices: { "1.0": { slice: 26, at: 0xc40 }, "1.3": { slice: 25, at: 0x11f3 } },
  /** The class-specific CON adjustment lookup and the number-of-hit-dice lookup. */
  constitutionAdjustment: { "1.0": { slice: 16, at: 0x3f39 }, "1.3": { slice: 16, at: 0x3f69 } },
  hitDiceCount: { "1.0": { slice: 16, at: 0x4244 }, "1.3": { slice: 16, at: 0x4270 } },
  /** The hall's advertised trainer mask, tested against present, eligible, and selected components. */
  trainerMasks: {
    "1.0": [{ slice: 16, at: 0x2c93 }, { slice: 16, at: 0x2cc1 }, { slice: 16, at: 0x2cf4 }],
    "1.3": [{ slice: 16, at: 0x2cb7 }, { slice: 16, at: 0x2ce5 }, { slice: 16, at: 0x2d18 }],
  } as PerVersion<Where[]>,
  /** Return address from the training call that adds Constitution to the selected components' dice. */
  trainingConReturn: { "1.0": { slice: 16, at: 0x2fc7 }, "1.3": { slice: 16, at: 0x2feb } },
  /** These three item permission checks intersect the item mask with the character's saved class mask. */
  itemClassChecks: {
    "1.0": [{ slice: 9, at: 0x1502 }, { slice: 9, at: 0x15b6 }, { slice: 19, at: 0x162b }],
    "1.3": [{ slice: 9, at: 0x14fa }, { slice: 9, at: 0x15b0 }, { slice: 19, at: 0x162a }],
  } as PerVersion<Where[]>,
  /**
   * Where the rules read a character's fighter level (record +0x98) to give fighters something: 18/xx
   * Strength at creation and in the Modify editor, the Constitution hit-point bonus, the Strength spell,
   * and the sweep attacks (#380).
   */
  fighterLevelChecks: {
    "1.0": [{ slice: 0x10, at: 0x14d2 }, { slice: 0x10, at: 0x25bb }, { slice: 0x4, at: 0x6ee }, { slice: 0xc, at: 0x354 },
      { slice: 0x16, at: 0x1f6c }, { slice: 0x16, at: 0x1fa0 }, { slice: 0x19, at: 0x1003 }, { slice: 0x19, at: 0x1018 }],
    "1.3": [{ slice: 0x10, at: 0x14e7 }, { slice: 0x10, at: 0x25d2 }, { slice: 0x4, at: 0x716 }, { slice: 0xc, at: 0x354 },
      { slice: 0x16, at: 0x1f98 }, { slice: 0x16, at: 0x1fcc }, { segment: 0xba, at: 0x1ba6 }, { segment: 0xba, at: 0x1bbb }],
  } as PerVersion<Where[]>,
  /** Apply a spell effect after the native resistance check. */
  applyAffect: { "1.0": { slice: 24, at: 0x1656 }, "1.3": { slice: 24, at: 0x1656 } },
  /** Cure Disease: reads spellTarget, removes the disease and related effects, returns success in AL. */
  cureDisease: { "1.0": { slice: 22, at: 0x225b }, "1.3": { slice: 22, at: 0x228a } },
  /** Populate the game's table of native effect handlers. */
  initializeAffects: { "1.0": { slice: 12, at: 0x31b2 }, "1.3": { slice: 12, at: 0x31a2 } },
  /** Look up and run one active effect; dispatch its handler; check the effects for a given combat phase. */
  activeAffect: { "1.0": { slice: 24, at: 0x014d }, "1.3": { slice: 24, at: 0x0160 } },
  dispatchAffect: { "1.0": { slice: 24, at: 0 }, "1.3": { slice: 24, at: 0 } },
  checkAffects: { "1.0": { slice: 24, at: 0x02e2 }, "1.3": { slice: 24, at: 0x02fa } },
  /**
   * Add an effect to a character: (far pointer, type, time, data, apply-flag), a 9-byte node at the
   * head of the record's list (+0x7f): type, time, data, flag, next. Spells add theirs here.
   */
  addAffect: { "1.0": { slice: 0x18, at: 0xe54 }, "1.3": { slice: 0x18, at: 0xe52 } },
  /**
   * Remove effects from a character: (far pointer, type, effect far pointer or nil). With nil it takes
   * off every effect of that type, through each one's own end (CotAB remove_affect); cures use it.
   */
  removeAffect: { "1.0": { slice: 0x18, at: 0x28 }, "1.3": { slice: 0x18, at: 0x26 } },
  /** Recompute a character (far pointer): levels, THAC0, attacks (+0xa1), spell places; saves through 0255. */
  recomputeCharacter: { "1.0": { slice: 0x17, at: 0x0 }, "1.3": { slice: 0x17, at: 0x0 } },
  /** Draw the party list ("Name AC HP"), the character at the far pointer argument highlighted. The rest redraws it so after natural healing (slice 20, 1.3 08ff). */
  drawPartyList: { "1.0": { slice: 0x19, at: 0x762 }, "1.3": { segment: 0xba, at: 0x1307 } },
  /** Turbo Pascal's FillChar, Val, long division, and Crt's screen write. */
  fillChar: { "1.0": { segment: 0x5bb, at: 0x7265 }, "1.3": { segment: 0xaf8, at: 0xc628 } },
  val: { "1.0": { segment: 0x5bb, at: 0x6a35 }, "1.3": { segment: 0xaf8, at: 0xc331 } },
  longDivide: { "1.0": { segment: 0x5bb, at: 0x5e44 }, "1.3": { segment: 0xaf8, at: 0xb9f6 } },
  crtWrite: { "1.0": { segment: 0x512, at: 0x56c0 }, "1.3": { segment: 0xa40, at: 0xa9a3 } },
  /** The step of Turbo Pascal's random number generator, which Random calls for every number drawn. */
  nextRandom: { "1.0": { segment: 0x5bb, at: 0x6893 }, "1.3": { segment: 0xaf8, at: 0xc18f } },
  /** Turbo Pascal's Randomize. */
  randomize: { "1.0": { segment: 0x5bb, at: 0x68cb }, "1.3": { segment: 0xaf8, at: 0xc1c7 } },
  /** Turbo Pascal's Random(n) as a procedure: the same entry as `far.random`. */
  random: { "1.0": { segment: 0x5bb, at: 0x6844 }, "1.3": { segment: 0xaf8, at: 0xc140 } },
  /**
   * The code-wheel routine, which both builds keep at the same place in overlay slice 2: its
   * entry, and where it resumes after Random(13) with the question's number in AL. A wrong
   * answer in the first release jumps back to before that call, so it draws again.
   */
  codeWheel: { "1.0": { slice: 0x2, at: 0xfd }, "1.3": { slice: 0x2, at: 0xfd } },
  codeWheelQuestionDrawn: { "1.0": { slice: 0x2, at: 0x116 }, "1.3": { slice: 0x2, at: 0x116 } },
});

/** Direct draws from the resident panel rectangle routine using 8X8D1 block 202. */
export const panelFrameDraw = resolve({
  stamp: {
    "1.0": undefined,
    "1.3": { callerSegment: 0x3f1, sites: [0x3f48, 0x3f62, 0x3f7c, 0x3f96, 0x3fc9, 0x3fe2, 0x401c, 0x4034] },
  },
});

/** Version 1.3 passes the selected question into its native line input. */
export const startupInput = resolve({
  codeWheel: {
    "1.0": undefined,
    "1.3": {
      beforeRead: { slice: 2, at: 0x2fd }, afterRead: { slice: 2, at: 0x302 },
      questionOffset: -0x2a, attemptOffset: -0x2b,
    },
  },
});

/** The segment a code position runs in, or undefined while its overlay slice is not loaded. */
export function codeSegment(where: Where): number | undefined {
  return "segment" in where ? where.segment : loadedSlices.find(({ index }) => index === where.slice)?.loadPara;
}

/** True when the CPU is in `where`'s segment and `at` is its position. */
export function isAt(cpu: Cpu, at: number, where: Where): boolean {
  return at === where.at && cpu.cs === codeSegment(where);
}

/** True when the far return address `depth` bytes up the stack is `where`. */
export function returnsTo(cpu: Cpu, depth: number, where: Where): boolean {
  return cpu.read16(cpu.ss, (cpu.sp + depth) & 0xffff) === where.at &&
    cpu.read16(cpu.ss, (cpu.sp + depth + 2) & 0xffff) === codeSegment(where);
}

/** True when the DOS clock is being read for the title loop: its far return is up the stack (#152). */
export function isTitleClockRead(cpu: Cpu): boolean {
  for (let depth = 0; depth <= 64; depth += 2) if (returnsTo(cpu, depth, code.titleClockResume)) return true;
  return false;
}

/** The initial battle setup checks only for keys to discard before its first turn. */
export function isBattleEntryPoll(cpu: Cpu): boolean {
  // Above the battle caller are the helper's saved BP, its two-byte local and the KeyPressed return.
  const battleReturnDepth = 8;
  // If the formation loop is in progress, its 16-byte local frame, saved BP and return are below the helper.
  const formationReturnDepth = 30;
  return isAt(cpu, cpu.ip, code.keyPressedPoll) && returnsTo(cpu, 0, code.battleEntryKeyCheckResume) &&
    (code.battleEntryResumes.some(resume => returnsTo(cpu, battleReturnDepth, resume)) ||
      returnsTo(cpu, battleReturnDepth, code.battleFormationKeyCheckResume) &&
      returnsTo(cpu, formationReturnDepth, code.battleFormationSetupResume));
}

/** True when a far call to `segment`:`offset` is a call to `entry`. */
export function isFar(segment: number, offset: number, entry: readonly number[]): boolean {
  return segment === entry[0] && offset === entry[1];
}

/** The translated procedure that starts at `where`. */
export function procedure(where: Where): FarFn {
  const found = "segment" in where ? exeByImage.get(where.at)
    : loadedSlices.find(({ index }) => index === where.slice)?.procs.get(where.at);
  if (!found) throw new Error(`No translated procedure at ${JSON.stringify(where)} in version ${version}`);
  return found;
}

/** Register the translation of the build that `overlayFile` belongs to, and bind the host to it. */
export async function loadTranslation(overlayFile: Uint8Array): Promise<GameVersion> {
  const found = detectGameVersion(overlayFile);
  const { registerTranslated } = found === "1.3"
    ? await import("../translated-1.3/register.js") : await import("../translated/register.js");
  registerTranslated();
  useGameVersion(found);
  return found;
}
