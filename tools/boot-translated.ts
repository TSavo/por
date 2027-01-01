import { openSpellPlans, readSpellPlans } from "./spell-plans.js";
import { openBestiary } from "./bestiary.js";
import { weaponSets } from "./weapon-sets.js";
/**
 * Run translated START.EXE from its real entry, and the ECL/DAX loader
 * procedure, against the game files in POR_GAMEDATA. Prints the first
 * place the translation still stops.
 */
// First: the artwork keys the server hands over in a file (#146), before any module reads them.
import { installClassRules, useCharacterFiles } from "./class-rules.js";
import { characterStatistics, installCharacterStatistics } from "./character-stats.js";
import { installQuickBandage } from "./quick-bandage.js";
import { parseRosterImport, rosterImportFiles, rosterImportRefusal } from "./roster-import.js";
import { installAiRouting } from "./ai-routing.js";
import { installAimOrder } from "./aim-order.js";
import { installSpellCounts } from "./spell-counts.js";
import { installShopFilter } from "./shop-filter.js";
import "./enhanced-art-env.js";
import { diagnosticFiles, engineHost } from "./engine-host.js";
import { Cpu } from "../src/cpu/machine.js";
import { locationKindFromText, openAutomap, type AutomapMarkerKind } from "./automap.js";
import { DosExit, attachDos, mountDosFiles, consoleText, dosLog, noon, timeOfDay, type BiosKey, type DosFile, type DosFileClosed } from "../src/runtime/dos.js";
import { intrCounts } from "../src/runtime/intr.js";
import { journalFrame, paletteObservers, screen, stampPanelFrame, videoSummary, visibleGameText, type PanelFrameStamp } from "../src/runtime/video.js";
import { encodePng } from "./png.js";
import { gameFiles as readGameFiles, isPortGameRoot, mountValjevoWallPieces, portGame, usePortPaths } from "./gamedata.js";
import { currentObjective, journalInventoryLeads, observeAdventureLog, questProgress, type JournalLead } from "../src/runtime/adventure-log.js";
import { arrivalArea, liveInput } from "./live-input.js";
import { openJournalProfile } from "./journal-profile.js";
import { stagePregenParty } from "./pregen-party.js";
import { isPartyFile, openSaveSlots, saveSlotLetter, type SaveEnhancements } from "./save-slots.js";
import { callTrace, exeByImage, farCall, farCallObservers, resetFarBudget, spMax, spMin, type FarFn } from "../src/runtime/far.js";
import { installImage, installProgram, loadedSlices, overlayCallObservers } from "../src/runtime/overlay.js";
import { authoredScriptPosition, behaviour, code, codeSegment, data, eclGlobalOffset, far, gameVersion, previousRandomSeed, isAt, isFar, isTitleClockRead, loadTranslation, procedure, returnsTo, segment as unit, panelFrameDraw, startupInput } from "../src/runtime/bindings.js";
import { OriginalSoundTraceRecorder } from "../src/runtime/sound-trace.js";
import { EclNarrationObserver, eclTextOpcodes, type ObserverManifest } from "../src/runtime/ecl-narration-observer.js";
import { standaloneTrace } from "./standalone-trace.js";
import { narrationLedger } from "./narration-ledger.js";
import { nodeGame } from "./resources/node-play.js";
import { readJsonNow } from "../src/resources/provider.js";
import { reclaimedAreas } from "./reclaimed-places.js";
import { createHash } from "node:crypto";
import { snapshotSave } from "./save-snapshot.js";
import { crashNotice, crashReportName, engineStateFromCpu, formatCrashReport } from "./crash-report.js";

// Where the engine runs (#225): this Node process, or a Web Worker in the page with its resources.
const host = engineHost();
const env = host.env;
const recentLines: string[] = [];
const print = (line: string) => {
  host.print(line);
  recentLines.push(line);
  if (recentLines.length > 40) recentLines.shift();
};
// Every file the game reads comes through the resource layer (#224): the directory's files become
// `game:` or `original:` ids, the saves `save:` ids.
const { root, resources: gameResources, directory: gameDirectory } = host.game
  ? { ...host.game, directory: host.game.root } : nodeGame(env);
// With no original files supplied the game runs from the port's own data, which holds no program file:
// the memory image comes from it directly.
const port = isPortGameRoot(root) ? portGame(root) : undefined;
// Says which game data was chosen, so a launch can be checked from its log.
console.error(`POR_GAME_DATA ${port ? "port" : "original"} ${gameDirectory}`);
const portProgram = port?.program;
const fixedClockStart = Number(env.POR_FIXED_CLOCK_START ?? noon);
/** Passes of the title loop a DOS clock hundredth under DOSBox (#152); see attachDos below. */
const titleReadsPerHundredth = 205;
if (!Number.isInteger(fixedClockStart) || fixedClockStart < 0 || fixedClockStart >= 24 * 60 * 60 * 100) {
  throw new Error("POR_FIXED_CLOCK_START must be an integer in centiseconds since midnight");
}
const gameFiles = usePortPaths(mountValjevoWallPieces(readGameFiles(root)));
const files = env.POR_PREGEN_PARTY === "1" ? stagePregenParty(gameFiles) : gameFiles;

const overlayFile = files.find((f) => f.name.toUpperCase() === "GAME.OVR");
if (!overlayFile) throw new Error("GAME.OVR is required");
await loadTranslation(overlayFile.data);
if (env.POR_CLOCK !== "real" && behaviour.extraStartupDraws > 0) {
  // A replay starts every build on the same dice. This build draws extra numbers before play
  // begins, so its seed starts that many steps earlier and play begins where the first release's does.
  const randomize = procedure(code.randomize);
  exeByImage.set(code.randomize.at, (m) => {
    randomize(m);
    let seed = (m.read16(m.ds, data.randSeed + 2) << 16 | m.read16(m.ds, data.randSeed)) >>> 0;
    for (let draw = 0; draw < behaviour.extraStartupDraws; draw++) seed = previousRandomSeed(seed);
    m.write16(m.ds, data.randSeed, seed & 0xffff);
    m.write16(m.ds, data.randSeed + 2, seed >>> 16);
  });
}

const replayPath = env.POR_BOOT_KEY_FILE;
const replayKeys = replayPath ? diagnosticFiles().read(replayPath).trim() : "";
const scheduledKeys = [replayKeys, env.POR_BOOT_KEYS ?? ""].join("\n")
  .split(/[,\s]+/).filter(Boolean).map((key) => {
    const match = /^(?:(\d+):)?([0-9a-f]{4})$/i.exec(key);
    if (!match || !Number.isSafeInteger(Number(match[1] ?? 0))) {
      throw new Error("Replay expects [step:]hex BIOS key words separated by commas or whitespace");
    }
    return { step: Number(match[1] ?? 0), word: Number.parseInt(match[2]!, 16) };
  }).sort((a, b) => a.step - b.step);

function fresh(requestKey?: (cpu: Cpu, keys: BiosKey[], blocking: boolean) => void,
  fileClosed?: DosFileClosed, mountedFiles = files, fileDeleted?: (name: string) => void,
  readCompanions?: (name: string) => DosFile[] | undefined): Cpu {
  const cpu = new Cpu();
  const exe = files.find((f) => f.name.toUpperCase() === "START.EXE");
  const ovr = files.find((f) => f.name.toUpperCase() === "GAME.OVR");
  if (!ovr || (!exe && !portProgram)) throw new Error("START.EXE and GAME.OVR are required");
  const boot = portProgram ? installImage(cpu, portProgram, ovr.data) : installProgram(cpu, exe!.data, ovr.data);
  // POR_TRACE_STANDALONE: record which bytes of the loaded program the game reads. Observes only.
  standaloneTrace?.traceMemory(cpu, boot, unit.data, loadedSlices);
  const capturePresentationDelay = input?.capturePresentationDelay;
  const capturePerspective = input?.capturePerspective;
  const captureEncounterDraw = input?.captureEncounterDraw;
  const captureCombatEffectUnderlay = input?.captureCombatEffectUnderlay;
  const captureCombatStrike = input?.captureCombatStrike;
  const nativeEffects = input?.nativeEffects;
  const traceBattleDraw = env.POR_TRACE_BATTLE_DRAW === "1";
  const captureBattleTerrain = input?.captureBattleTerrain;
  const captureOverlandTerrain = input?.captureOverlandTerrain;
  const nativeCombat = input?.nativeCombat;
  const nativePicture = input?.nativePicture;
  const picturePresentation = nativePicture ? code.pictureMemberPresented : undefined;
  const traceHeldPortrait = input?.traceHeldPortrait;
  const heldPortraitClock = traceHeldPortrait ? code.heldPortraitClock : undefined;
  const headLoaded = nativePicture ? code.portraitHeadLoaded : undefined;
  const bodyLoaded = nativePicture ? code.portraitBodyLoaded : undefined;
  const portraitPresentation = nativePicture ? code.composedPortraitPresented : undefined;
  const nativeBattleTerrain = input?.nativeBattleTerrain;
  const nativeSelection = input?.nativeSelection;
  const selectionReturn = code.combatSelectionDrawResumes;
  const panelStamp = portProgram && input && env.POR_BROWSER_PLAY === "1" ? panelFrameDraw.stamp : undefined;
  let pendingPanelStamp: { resume: number; x: number; y: number; kind: PanelFrameStamp[2] } | undefined;
  const codeWheel = input && env.POR_BROWSER_PLAY === "1" ? startupInput.codeWheel : undefined;
  // The page server asks for the frames of the castle ending's animation as they are drawn (#121).
  const pictureLoop = input?.presentPictureLoop && env.POR_PICTURE_LOOP_FRAMES === "1" ? code.pictureLoopResumes : undefined;
  if (capturePresentationDelay || captureCombatStrike || capturePerspective || traceBattleDraw || captureBattleTerrain ||
      codeWheel || nativeCombat || nativeSelection || nativeBattleTerrain || nativePicture || nativeEffects || panelStamp || pictureLoop) {
    const tick = cpu.tick;
    const terrainDraws = new Set<string>();
    const terrainSources = new Map<number, { sourceArchive: string; sourceFrame: number }>();
    // Above the pause routine's return address sit its argument, its saved BP and its own return address.
    const deathReturnDepth = 8;
    const tracePauses = env.POR_TRACE_PAUSES === "1";
    cpu.tick = function (at) {
      if (panelStamp && this.cs === panelStamp.callerSegment) {
        if (pendingPanelStamp && at === pendingPanelStamp.resume) {
          stampPanelFrame(pendingPanelStamp.x, pendingPanelStamp.y, pendingPanelStamp.kind);
          pendingPanelStamp = undefined;
        }
        if (panelStamp.sites.includes(at)) {
          // The five glyph arguments are on the stack just before the far call pushes its return address.
          const arg = (displacement: number) => this.read16(this.ss, (this.sp + displacement) & 0xffff);
          const kind = (["stud", "rail-y", "rail-x"] as const)[arg(4) - 0x114];
          if (kind && (arg(0) & 0xff) === 0 && (arg(2) & 0xff) === 0) {
            pendingPanelStamp = { resume: at + 5, x: arg(8) & 0xff, y: arg(6) & 0xff, kind };
          }
        }
      }
      if (picturePresentation && at === picturePresentation.at && isAt(this, at, picturePresentation)) {
        input?.captureNativePicture?.(this);
      }
      if (heldPortraitClock && at === heldPortraitClock.at && isAt(this, at, heldPortraitClock)) traceHeldPortrait?.(this);
      // The helper's own frame is still up here: its return address is the caller's.
      if (pictureLoop && at === code.pictureMemberPresented.at && isAt(this, at, code.pictureMemberPresented) &&
          this.read16(this.ss, (this.bp + 2) & 0xffff) === pictureLoop.at &&
          this.read16(this.ss, (this.bp + 4) & 0xffff) === codeSegment(pictureLoop)) input?.presentPictureLoop?.(this);
      if (pictureLoop && code.pictureLoopEnds && at === code.pictureLoopEnds.at && isAt(this, at, code.pictureLoopEnds)) {
        input?.presentPictureLoopEnd?.(this);
      }
      if (headLoaded && at === headLoaded.at && isAt(this, at, headLoaded)) nativePicture?.partLoaded(this, true);
      if (bodyLoaded && at === bodyLoaded.at && isAt(this, at, bodyLoaded)) nativePicture?.partLoaded(this, false);
      if (portraitPresentation && at === portraitPresentation.at && isAt(this, at, portraitPresentation)) {
        nativePicture?.composed(this, screen);
      }
      if (codeWheel && isAt(this, at, codeWheel.beforeRead)) {
        input?.setCodeWheelQuestion(
          this.read8(this.ss, (this.bp + codeWheel.questionOffset) & 0xffff),
          this.read8(this.ss, (this.bp + codeWheel.attemptOffset) & 0xffff),
        );
      }
      if (codeWheel && isAt(this, at, codeWheel.afterRead)) input?.setCodeWheelQuestion(undefined);
      if (nativeCombat && this.steps >= liveStep) {
        if (isAt(this, at, code.combatPictureLoad)) nativeCombat.load(this);
        if (isAt(this, at, code.combatPictureDraw)) nativeCombat.draw(this);
        if (isAt(this, at, code.partyIconCompose)) nativeCombat.compose(this);
        if (isAt(this, at, code.iconEditorCopy)) nativeCombat.copy(this);
      }
      if (nativeEffects) {
        if (isAt(this, at, code.combatPictureLoad)) nativeEffects.load(this);
        if (this.steps >= liveStep && isAt(this, at, code.combatEffectCompose)) nativeEffects.compose(this);
      }
      if (nativeSelection && selectionReturn && this.steps >= liveStep && isAt(this, at, code.combatPictureDraw) &&
          returnsTo(this, 0, selectionReturn)) nativeSelection.draw(this);
      if ((nativeBattleTerrain || traceBattleDraw) && isAt(this, at, code.battleTerrainSheetCopied)) {
        nativeBattleTerrain?.copySheet(this);
        if (traceBattleDraw) {
          const word = (displacement: number) => this.read16(this.ss, (this.bp + displacement) & 0xffff);
          const offset = word(0xa), segment = word(0xc);
          const length = this.read8(segment, offset);
          const archive = String.fromCharCode(...Array.from({ length }, (_, index) => this.read8(segment, offset + index + 1)));
          const count = this.read8(word(-0x102), (word(-0x104) + 8) & 0xffff);
          const start = word(8) & 0xff;
          for (let frame = 0; frame < count && start + frame < 128; frame++) {
            terrainSources.set(start + frame, { sourceArchive: archive, sourceFrame: frame });
          }
          console.error(`POR_BATTLE_SHEET ${JSON.stringify({ archive, start, count, caller: word(2) })}`);
        }
      }
      // The first-person draw has finished writing the viewport.
      if (capturePerspective && isAt(this, at, code.viewportDrawn)) {
        capturePerspective(this, returnsTo(this, 0, code.localSceneryResumes));
      }
      // The second-to-last argument selects the strike pose for this visible actor draw.
      if (captureCombatStrike && at === code.combatActorShown.at && isAt(this, at, code.combatActorShown) &&
          this.steps >= liveStep && this.read8(this.ss, (this.bp + 8) & 0xffff) === 1) captureCombatStrike(this);
      // The combat effect code draws projectiles and impacts into the offscreen
      // picture, flips the visible buffer, and then enters the original EGA delay.
      if (captureCombatEffectUnderlay && this.steps >= liveStep) {
        if (isAt(this, at, code.effectShownA) || isAt(this, at, code.effectShownB) || isAt(this, at, code.effectShownC)) {
          captureCombatEffectUnderlay(this, true);
        } else if (isAt(this, at, code.deathShown)) captureCombatEffectUnderlay(this, false);
      }
      if (isAt(this, at, code.delayLoop) && this.steps >= liveStep) {
        const projectileDelay = captureCombatEffectUnderlay !== undefined &&
          (returnsTo(this, 0, code.effectPausedA) || returnsTo(this, 0, code.effectPausedB) || returnsTo(this, 0, code.effectPausedC));
        // The death routine displays the defeated unit's marker and pauses through the pause routine.
        const deathDelay = captureCombatEffectUnderlay !== undefined &&
          returnsTo(this, 0, code.pauseResumes) && returnsTo(this, deathReturnDepth, code.deathResumes);
        const effectDelay = projectileDelay || deathDelay;
        // The two message routines print on the bottom line and pause through the pause routine, then
        // clear the line. The pause's length is Delay's argument, just above its return address.
        const messageMs = returnsTo(this, 0, code.pauseResumes) &&
          (returnsTo(this, deathReturnDepth, code.messageResumes) || returnsTo(this, deathReturnDepth, code.colouredMessageResumes))
          ? this.read16(this.ss, (this.sp + 4) & 0xffff) : undefined;
        // Any other pause through the pause routine (the script's DELAY, speed x 225 ms): its length,
        // so the picture before it is held that long (#129).
        const pauseMs = messageMs === undefined && !deathDelay && returnsTo(this, 0, code.pauseResumes)
          ? this.read16(this.ss, (this.sp + 4) & 0xffff) : undefined;
        // POR_TRACE_PAUSES=1: each pause through the pause routine, once (Delay's count is still its
        // argument), with where the call that led to it returns to and the text on screen, so the
        // acceptance harness can tell whether that text reached the page (#81, npm run qa:pause-callers).
        let traced: Record<string, unknown> | undefined;
        if (tracePauses && returnsTo(this, 0, code.pauseResumes) && this.dx === this.read16(this.ss, (this.sp + 4) & 0xffff)) {
          const via = returnsTo(this, deathReturnDepth, code.messageResumes) ? "message"
            : returnsTo(this, deathReturnDepth, code.colouredMessageResumes) ? "coloured message"
              : code.panelMessageResumes && returnsTo(this, deathReturnDepth, code.panelMessageResumes) ? "panel message" : "pause";
          // A message routine's own caller returns above the BP the pause routine saved.
          const frame = via === "pause" ? (this.sp + deathReturnDepth) & 0xffff : (this.read16(this.ss, (this.sp + 6) & 0xffff) + 2) & 0xffff;
          const offset = this.read16(this.ss, frame), segment = this.read16(this.ss, (frame + 2) & 0xffff);
          const slice = loadedSlices.find(({ loadPara }) => loadPara === segment);
          traced = {
            step: this.steps, via, returns: slice ? `slice ${slice.index} +${offset.toString(16)}` : `exe ${offset.toString(16)}`,
            ms: this.dx, text: visibleGameText().map(([cell, character]) => [cell, character]),
          };
        }
        capturePresentationDelay?.(this, effectDelay, messageMs, pauseMs);
        // With what the host made of the pause: a picture for the page, a held one, or nothing.
        if (traced) print(`POR_PAUSE ${JSON.stringify({ ...traced, host: input?.pauseOutcome?.() })}`);
        // A pause in colours the page has not shown yet (the title's flash): Delay's argument is its length.
        input?.capturePaletteHold?.(this, this.read16(this.ss, (this.sp + 4) & 0xffff));
      }
      // Some approach sequences refresh several native distances between inputs.
      if (captureEncounterDraw && isAt(this, at, code.encounterDrawn) && this.steps >= liveStep) captureEncounterDraw(this);
      // The terrain routine writes to the guest's offscreen EGA surface.
      if ((captureBattleTerrain || nativeCombat || nativeSelection || nativeBattleTerrain) && isAt(this, at, code.terrainDrawn) &&
          this.steps >= liveStep && this.read8(this.ds, data.offscreenDraw) === 1) {
        const column = this.read8(this.ss, (this.sp + 10) & 0xffff);
        const row = this.read8(this.ss, (this.sp + 8) & 0xffff);
        const picture = this.read8(this.ss, (this.sp + 6) & 0xffff);
        nativeCombat?.overwriteTile(column, row);
        nativeSelection?.overwriteTile(column, row);
        const prop = nativeBattleTerrain?.draw(column, row, picture);
        // RANDCOM props can follow the first terrain pass. The actor matcher needs that completed
        // backdrop when a standing party member shares the square with a fallen combatant.
        if (captureBattleTerrain && (prop || this.read8(this.ss, (this.sp + 4) & 0xffff) === 1)) {
          const overland = traceBattleDraw && returnsTo(this, 0, code.overlandTerrainDrawResumes);
          captureBattleTerrain(this, column, row, picture, overland ? "overland" : "combat");
        }
      }
      // The same blitter receives local wilderness and battlefield terrain from different callers.
      if ((traceBattleDraw || captureOverlandTerrain) && isAt(this, at, code.terrainEntry) && this.steps >= liveStep) {
        const argument = (offset: number) => this.read8(this.ss, (this.sp + offset) & 0xffff);
        const signed = (value: number) => (value << 24) >> 24;
        const x = signed(argument(10)), y = signed(argument(8)), picture = argument(6), flags = argument(4);
        const overland = returnsTo(this, 0, code.overlandTerrainDrawResumes);
        if (overland && flags === 1) captureOverlandTerrain?.(this, x, y, picture);
        if (traceBattleDraw) {
          const block = picture & 0x80 ? 2 : 1, frame = picture & 0x7f;
          const surface = overland ? "overland" : "combat";
          const draw = JSON.stringify({
            x, y, picture, flags, archive: "SQRPACI.DAX", block, frame, surface, ...terrainSources.get(picture),
          });
          if (!terrainDraws.has(draw)) {
            terrainDraws.add(draw);
            console.error(`POR_BATTLE_DRAW ${draw}`);
          }
        }
      }
      tick.call(this, at);
    };
  }
  if (env.POR_TRACE_DICE === "1") {
    // One line for every random number the game draws: who asked, the range, and the number drawn.
    // The caller is named by overlay slice and offset, or by resident segment and offset.
    // The number is read from AX after the game's own Random has returned; nothing is written.
    const tick = cpu.tick;
    let pending: string | undefined;
    const report = (value?: number) => {
      if (pending !== undefined) console.error(value === undefined ? pending : `${pending} value ${value}`);
      pending = undefined;
    };
    cpu.tick = function (at) {
      if (isAt(this, at, code.nextRandom)) {
        // A draw that did not come through Random(n) is reported without a value, before the next one.
        report();
        const offset = this.read16(this.ss, (this.sp + 2) & 0xffff), segment = this.read16(this.ss, (this.sp + 4) & 0xffff);
        const slice = loadedSlices.find(({ loadPara }) => loadPara === segment);
        const caller = slice ? `slice ${slice.index}+${offset.toString(16)}` : `${segment.toString(16)}:${offset.toString(16)}`;
        pending = `POR_DICE ${this.steps} ${caller} range ${this.read16(this.ss, (this.sp + 6) & 0xffff)}`;
      }
      tick.call(this, at);
    };
    const random = procedure(code.random);
    exeByImage.set(code.random.at, (m) => {
      random(m);
      report(m.ax);
    });
  }
  const paletteTrace = env.POR_TRACE_PALETTE;
  if (paletteTrace) {
    // POR_TRACE_PALETTE=<file>: one line for every change the game makes to its palette registers
    // through int 10h AH=10h: the step, the sixteen registers after it, and the three callers above
    // the palette routine, by overlay slice and offset or by resident segment and offset. Observes only.
    paletteObservers.add((registers, m) => {
      const callers: string[] = [];
      for (let bp = m.bp, depth = 0; depth < 3 && bp; depth++, bp = m.read16(m.ss, bp)) {
        const offset = m.read16(m.ss, (bp + 2) & 0xffff), segment = m.read16(m.ss, (bp + 4) & 0xffff);
        const slice = loadedSlices.find(({ loadPara }) => loadPara === segment);
        callers.push(slice ? `slice ${slice.index}+${offset.toString(16)}` : `${segment.toString(16)}:${offset.toString(16)}`);
      }
      diagnosticFiles().append(paletteTrace, JSON.stringify({ step: m.steps, registers, callers }) + "\n");
    });
  }
  const keys = [...scheduledKeys];
  attachDos(cpu, mountedFiles, keys, requestKey && ((blocking) => requestKey(cpu, keys, blocking)),
    fileClosed, fileDeleted, readCompanions,
    env.POR_CLOCK === "real" ? timeOfDay() : fixedClockStart,
    // From the live step on the player answers every blocking read (tools/live-input.ts).
    requestKey ? liveStep : undefined,
    // The title loop (#152) runs five seconds by the DOS clock and flashes its lightning after some
    // 33,000 passes. Under DOSBox (GOG's cycles=auto, 3,000 instructions a millisecond) one pass of
    // some 146 instructions is about 1/205 of a hundredth, so the loop makes some 102,500 passes and
    // flashes every second or two. A played game reads the title's clock at that pace. Replays
    // (POR_CLOCK=fixed) keep one hundredth a reading there too: the title ends after 500 passes, each
    // drawing one Random(4), so every recorded replay's dice after the title stay as recorded.
    env.POR_CLOCK === "real" ? (m) => isTitleClockRead(m) ? titleReadsPerHundredth : 1 : undefined);
  // Classes the data names but the game does not offer (#380): their rules, in both presentations.
  // POR_CLASS_RULES=off leaves them out, to show a Classic replay runs the same without them.
  if (env.POR_CLASS_RULES !== "off") installClassRules(cpu);
  // Each character's kills and damage (#399): counted around the native damage routine, which runs unchanged.
  installCharacterStatistics(cpu);
  // Enhanced: a party member on Quick bandages a dying ally with the game's own Bandage (#403).
  installQuickBandage(cpu);
  // Enhanced: computer-run combatants route around walls and occupied squares to their target (#403).
  installAiRouting(cpu);
  // Enhanced: Aim's Next and Prev step through the enemies first, or the party for a helpful spell (#518).
  installAimOrder(cpu);
  // Enhanced: a spell listed again shows once, "Bless (x3)" (#523).
  installSpellCounts(cpu);
  installShopFilter(cpu);
  cpu.ss = boot.ss;
  cpu.sp = boot.sp || 0xfffe;
  cpu.ds = 0x2000;
  // DOS passes the PSP in ES. Word at PSP:2 is the top of conventional memory.
  cpu.es = 0x9ff0;
  cpu.write16(cpu.es, 2, 0x9ff0);
  return Object.assign(cpu, { boot });
}

function report(label: string, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  print(`\n${label}: ${message}`);
  print(`  trail: ${callTrace.slice(-12).join(" -> ")}`);
  if (dosLog.length) {
    const names = [...new Set(dosLog)];
    print(`  dos (${dosLog.length}): ${names.join(" | ")}`);
  }
  if (consoleText.trim()) print(`  console: ${consoleText.trim()}`);
  if (intrCounts.size) {
    const ranked = [...intrCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
    print(`  intr ${ranked.map(([k, v]) => `${k} x${v}`).join(" | ")}`);
  }
  const picture = videoSummary();
  if (picture.trim()) print(picture);
  // The screen as it stopped, for whoever reads the report on disk.
  if (host.files && label.startsWith("entry")) {
    host.files.mkdir("out");
    host.files.write(host.files.join("out", "por-boot.png"), encodePng(screen));
  }
  if (writes.length) print(`  writes of 9a50:\n    ${writes.join("\n    ")}`);
  print(`  sp range ${spMin.toString(16)}..${spMax.toString(16)}`);
  if (cpu.spJumps.length) print(`  sp jumps:\n    ${cpu.spJumps.join("\n    ")}`);
  if (cpu.driveWrites.length) print(`  drive byte writes: ${cpu.driveWrites.join(" | ")}`);
}

let adventureLog: (() => string) | undefined;
/** How many messages the adventure log has taken: the journal can only change when this does. */
let adventureMessages = 0;
let transcriptStart = 0;
const profilePath = env.POR_JOURNAL_PROFILE;
const updateJournal = openJournalProfile(profilePath ? gameResources : undefined);
const readJournal = (transcript = adventureLog?.() ?? ""): JournalLead[] =>
  updateJournal(transcript.slice(transcriptStart), (known) => questProgress(cpu, known, unit.data));
const liveAt = env.POR_LIVE_AT;
const liveStep = Number(liveAt);
if (liveAt !== undefined && (!Number.isSafeInteger(liveStep) || liveStep < 0)) {
  throw new Error("POR_LIVE_AT must be a nonnegative integer");
}
if (liveAt !== undefined) host.files?.mkdir("out");
const recording = liveAt === undefined ? undefined : env.POR_RECORD_KEYS;
if (recording) {
  const prefix = scheduledKeys.map(({ step, word }) => `${step}:${word.toString(16).padStart(4, "0")}\n`).join("");
  diagnosticFiles().write(recording, prefix, true);
}
const automap = liveAt === undefined ? undefined : openAutomap(root);
const seenLeadIds = new Set<string>();
let seedJournalMarks = false;
function stampAutomap(kind: AutomapMarkerKind, leadId?: string): void {
  if (!automap) return;
  const segment = cpu.read16(unit.data, data.eclGlobals + 2);
  const offset = cpu.read16(unit.data, data.eclGlobals);
  const cameraX = cpu.read8(cpu.ds, data.cameraX);
  const cameraY = cpu.read8(cpu.ds, data.cameraY);
  const useCamera = cameraX <= 15 && cameraY <= 15;
  const position = segment || offset ? automap.locate({
    area: cpu.read16(segment, offset + eclGlobalOffset(0x49f2)),
    x: useCamera ? cameraX : cpu.read16(segment, offset + eclGlobalOffset(0x49f0)),
    y: useCamera ? cameraY : cpu.read16(segment, offset + eclGlobalOffset(0x49f1)),
    facing: cpu.read8(cpu.ds, data.facing) & 7,
  }) : undefined;
  automap.mark(kind, position, leadId);
}
/** The area and floor the party is in, for the save catalog (#402): the script's area variable. */
function savedPlace(): { area: number } | undefined {
  const segment = cpu.read16(unit.data, data.eclGlobals + 2);
  const offset = cpu.read16(unit.data, data.eclGlobals);
  if (!segment && !offset) return;
  return { area: arrivalArea(cpu.read16(segment, offset + eclGlobalOffset(0x49f2)), cpu.read8(unit.data, data.eclBlock)) };
}
/** The Enhanced state a save keeps beside the game's own files. */
function enhancementsNow(m: Cpu): SaveEnhancements {
  return {
    spellPlans: openSpellPlans(m).snapshot(),
    bestiary: openBestiary(m).snapshot(),
    weapons: weaponSets(m).snapshot(),
    statistics: characterStatistics(m).snapshot(),
  };
}
/** The slot autosaves go to, and the script block of the last safe prompt (#402 stage 3). */
let homeSlot: string | undefined;
let autosaveArea: number | undefined;
function noteNewJournalLeads(leads: JournalLead[]): void {
  if (seedJournalMarks) {
    for (const lead of leads) seenLeadIds.add(lead.id);
    return;
  }
  if (!automap) return;
  for (const lead of leads) {
    if (seenLeadIds.has(lead.id)) continue;
    seenLeadIds.add(lead.id);
    stampAutomap("journal", lead.id);
  }
}
const journal = (transcript = adventureLog?.() ?? ""): JournalLead[] => {
  const leads = readJournal(transcript);
  noteNewJournalLeads(leads);
  return leads;
};
// POR_NARRATION_LEDGER: opened before the display reads its artwork list. Observes only.
if (env.POR_BROWSER_PLAY === "1") narrationLedger?.open();
const browserSound = env.POR_BROWSER_PLAY === "1";
const narrationManifest = browserSound
  ? readJsonNow<ObserverManifest>(gameResources, "manifest:src/audio/voice-master-manifest.json")! : undefined;
const input = liveAt === undefined ? undefined : liveInput(liveStep, () => {
  const known = journal();
  const leads = [...known, ...journalInventoryLeads(cpu, known, unit.data)];
  noteNewJournalLeads(leads);
  if (seedJournalMarks) seedJournalMarks = false;
  return leads;
}, recording, automap, Boolean(port), port?.data.pictures, narrationManifest?.units);
const saves = input && openSaveSlots(gameResources);
/** Filled once the live save overlay is ready, so a crash can write a recovery save. */
const crashHold: {
  lastSafe?: Cpu;
  nativeSave?: FarFn;
  saves?: NonNullable<typeof saves>;
} = {};
let crashSafeReady = false;
for (const { letter, reason } of saves ? saves.unreadable() : []) console.error(`POR_SAVE_UNREADABLE ${letter} ${reason}`);
input?.setJournalStamp(() => adventureMessages);
input?.setReclaimed(() => reclaimedAreas(cpu, unit.data));
if (saves) input.setRosterLibrary(() => saves.rosterLibrary(files), (command) => {
  // An exported character joins the roster unless it is already here (#404).
  const entry = parseRosterImport(command);
  if (typeof entry === "string") return `That file cannot join the roster: ${entry}.`;
  const roster = saves.mountRoster(files);
  const refused = rosterImportRefusal(entry, roster, saves.savedPartyRecords());
  if (refused) { console.error(`POR_ROSTER_IMPORT refused ${entry.file}`); return `${entry.name} did not join the roster: ${refused}.`; }
  const added = rosterImportFiles(entry, roster);
  try { saves.addRosterFiles(added, entry.release ?? gameVersion()); }
  catch (error) { console.error(`POR_ROSTER_IMPORT failed ${entry.file} ${error instanceof Error ? error.message : error}`); return `${entry.name} could not be written to the roster. Free some space and try again.`; }
  // The game reads the roster from its disk: the files go there too, as its own Remove leaves them.
  mountDosFiles([...added].map(([name, data]) => ({ name, data })));
  console.error(`POR_ROSTER_IMPORT added ${entry.file}`);
  return `${entry.name} joined the roster.`;
});
if (saves) input.setSaveCopies(saves);
if (saves) input.setSaveCatalog(() => saves.catalog(), (letter) => saves.restore(letter), (letter, text) => saves.describe(letter, text));
const rosterClosed: DosFileClosed = (name, data, written) => {
  if (written) {
    saves?.saveRoster(name, data, gameVersion());
    if (/\.CHA$/i.test(name)) {
      openSpellPlans(cpu).publishRosterRecord(data);
      // The character's Record goes to the roster with it (#399).
      const kept = characterStatistics(cpu).recordOfRosterFile(data);
      if (kept && saves) {
        const roster = saves.rosterEnhancements();
        const statistics = roster?.statistics && typeof roster.statistics === "object" ? roster.statistics : {};
        saves.saveRosterEnhancements({ ...roster, statistics: { ...statistics, [kept.key]: kept.record } });
      }
    }
  }
  else if (/\.CHA$/i.test(name)) {
    openSpellPlans(cpu).adoptRosterRecord(data, saves?.rosterEnhancements()?.spellPlans);
    characterStatistics(cpu).adoptRosterFile(data, saves?.rosterEnhancements()?.statistics);
  }
};
let slotClosed = rosterClosed;
let finishBrowserSave: (() => void) | undefined;
let loadingSlot = false;
const mountedFiles = saves ? [...saves.mountRoster(files), ...saves.files] : files;
// Add reads the current roster, including characters just created or modified during this session.
useCharacterFiles(() => saves?.mountRoster(files) ?? files);
// POR_TRACE_VISITS=<file>: the area the party is in and the commissions the journal knows, one line
// each time either changes, for npm run qa:visits (#130). Observes only.
const visitTrace = input && env.POR_TRACE_VISITS;
let lastVisit = "";
// The journal is read again only when the game has printed something since: reading it at every key
// read made a long walk (the parity check's sokal walk) outrun its time limit.
let visitTranscript = -1;
let commissions: string[] = [];
const requestKey = input && visitTrace ? (machine: Cpu, keys: BiosKey[], blocking: boolean) => {
  if (machine.steps >= liveStep && blocking) {
    // The script in memory names the area: its archive (ECLn.DAX) and block. The area record
    // (script variable 0x49f2) follows only once the new area's script has run.
    const archive = machine.read8(unit.data, data.eclArchive), block = machine.read8(unit.data, data.eclBlock);
    const transcript = adventureLog?.() ?? "";
    if (transcript.length !== visitTranscript) {
      visitTranscript = transcript.length;
      commissions = journal(transcript).filter(({ id }) => id.startsWith("commission-"))
        .map(({ id, status }) => `${id}:${status ?? ""}`).sort();
    }
    const visit = JSON.stringify({ archive, block, state: machine.read8(unit.data, data.gameState), commissions });
    if (visit !== lastVisit) {
      diagnosticFiles().append(visitTrace, visit + "\n");
      lastVisit = visit;
    }
  }
  input.requestKey(machine, keys, blocking);
} : input?.requestKey;
const cpu = fresh(requestKey && ((machine, keys, blocking) => {
  if (blocking) finishBrowserSave?.();
  requestKey(machine, keys, blocking);
}), (name, data, written) => slotClosed(name, data, written), mountedFiles,
  (name) => { if (slotClosed === rosterClosed) saves?.saveRoster(name); },
  (name) => loadingSlot && saveSlotLetter(name) ? saves?.partyFiles(name) ?? [] : undefined);
const spellPlans = openSpellPlans(cpu);
spellPlans.restore(saves?.rosterEnhancements()?.spellPlans);
spellPlans.onChange(identity => saves?.saveRosterEnhancements({
  ...saves.rosterEnhancements(),
  spellPlans: {
    ...readSpellPlans(saves.rosterEnhancements()?.spellPlans),
    [identity]: spellPlans.snapshot()[identity]!,
  },
}));
const soundTracePath = env.POR_SOUND_TRACE;
let narrationObserver: EclNarrationObserver | undefined;
const eclTextStarts: ({ step: number; sourceId?: string } | undefined)[] = [];
const tracePictureProducer = input?.traceHeldPortrait !== undefined ||
  browserSound && Boolean(env.POR_PORTRAIT_DRAW_TRACE);
const eclPictureProducers: (string | undefined)[] = [];
if (narrationManifest) {
  const narration = new EclNarrationObserver(narrationManifest);
  // POR_NARRATION_LEDGER: record every narration decision. Observes only.
  narrationLedger?.observe(narration, narrationManifest);
  narrationObserver = narration;
}
if (narrationObserver || tracePictureProducer || automap) {
  cpu.onEclInstruction = entering => {
    if (!entering) {
      const start = eclTextStarts.pop();
      if (start !== undefined) input?.captureCompletedScriptText?.(cpu, start.step, start.sourceId);
      eclPictureProducers.pop();
      return;
    }
    const opcode = cpu.read8(cpu.ds, data.eclOpcode);
    // DAMAGE and ROB are scripted hazards and thefts, not combat blows.
    if (automap && opcode === 0x2e) stampAutomap("hazard");
    if (automap && opcode === 0x28) stampAutomap("theft");
    if (tracePictureProducer) {
      let producer: string | undefined;
      // SETUP MONSTER, PICTURE and ENCOUNTER MENU can supply the held portrait.
      if (opcode === 0x0c || opcode === 0x0e || opcode === 0x29) {
        const archive = cpu.read8(cpu.ds, data.eclArchive);
        const block = cpu.read8(cpu.ds, data.eclBlock);
        const cursor = authoredScriptPosition(cpu, cpu.read16(cpu.ds, data.eclCursor), cpu.ds);
        producer = `ECL${archive}.DAX:${block}:${cursor.toString(16).padStart(4, "0")}`;
      }
      eclPictureProducers.push(producer);
    }
    if (!narrationObserver) return;
    const event = narrationObserver.observe(cpu);
    eclTextStarts.push(eclTextOpcodes.has(opcode) ? { step: cpu.steps, sourceId: event?.sourceId } : undefined);
    if (event) print(`POR_NARRATION ${JSON.stringify(event)}`);
  };
}
const soundRecorder = soundTracePath || browserSound ? new OriginalSoundTraceRecorder(cpu, browserSound
  ? (call) => {
    standaloneTrace?.sound(call.index);
    print(`POR_SOUND ${JSON.stringify(call)}`);
  } : undefined) : undefined;
let soundTraceWritten = false;
function writeSoundTrace(): void {
  if (!soundTracePath || !soundRecorder || soundTraceWritten) return;
  soundTraceWritten = true;
  diagnosticFiles().mkdir(diagnosticFiles().dirname(soundTracePath));
  diagnosticFiles().write(soundTracePath, JSON.stringify(soundRecorder.snapshot(), null, 2) + "\n");
}
if (soundRecorder) host.onExit(writeSoundTrace);
if (input && saves) {
  const diskSlice = code.loadGame.slice;
  const disk = loadedSlices.find(({ index }) => index === diskSlice);
  if (!disk) throw new Error("Missing translated save overlay");
  disk.procs = new Map(disk.procs);
  const nativeSave = disk.procs.get(code.saveGame.at);
  const snapshotOut = env.POR_SNAPSHOT_OUT;
  // The live game's memory and registers, to show a snapshot leaves them as they were (#402): RAM holds the
  // dice, the clock and the game's own dispatch state.
  const registers = ["ax", "bx", "cx", "dx", "si", "di", "bp", "sp", "cs", "ds", "ss", "es", "ip"] as const;
  const liveState = (from: Cpu) => createHash("sha256").update(from.mem)
    .update(new Uint8Array(Uint16Array.from(registers.map((key) => from[key])).buffer)).digest("hex");
  if (nativeSave && snapshotOut) input.setSaveSnapshot((letter) => {
    let files;
    const state = liveState(cpu);
    try { files = snapshotSave(cpu, nativeSave, letter); } catch (error) {
      console.error(`POR_SNAPSHOT_FAILED ${letter} ${error instanceof Error ? error.message : error}`);
      return;
    }
    diagnosticFiles().mkdir(snapshotOut);
    for (const file of files) diagnosticFiles().write(diagnosticFiles().join(snapshotOut, file.name.replace(/^.*\\/, "")), file.data);
    console.error(`POR_SNAPSHOT ${letter} ${files.map((file) => `${file.name}:${file.data.length}`).join(" ")}`);
    console.error(`POR_SNAPSHOT_STATE ${liveState(cpu) === state ? "unchanged" : "CHANGED"}`);
  });
  // Autosaves (#402 stage 3): at the first safe exploring prompt in a new area, and as a fight starts,
  // the game's own Save runs in a copy of memory for the slot the party last loaded or saved, and the
  // result is kept among that slot's copies. The first prompt after a load or a save only notes the
  // area. A fight's autosave is made from the last safe prompt before it, once per such prompt.
  const lastSafe = new Cpu();
  let lastSafeBlock: number | undefined;
  const autosave = (from: Cpu, block: number, reason: string) => {
    if (!homeSlot) return;
    const place = savedPlace();
    const state = env.POR_TRACE_AUTOSAVE ? liveState(cpu) : "";
    try {
      const files = snapshotSave(from, nativeSave!, homeSlot);
      if (state) console.error(`POR_AUTOSAVE_STATE ${liveState(cpu) === state ? "unchanged" : "CHANGED"}`);
      const game = files.find((file) => saveSlotLetter(file.name) === homeSlot);
      if (!game) throw new Error("no game file");
      const kept = saves.autosave(game.name, game.data, journal(), input.tracked(), files.filter((file) => file !== game),
        automap?.snapshot(), enhancementsNow(cpu), place, reason !== "");
      console.error(`POR_AUTOSAVE ${kept ? "kept" : "refused"} ${homeSlot} block ${block}${reason}`);
    } catch (error) {
      console.error(`POR_AUTOSAVE failed ${homeSlot} ${error instanceof Error ? error.message : error}`);
    }
  };
  if (nativeSave) input.setAutosave(() => {
    // The running script block names the place: New Phlan's quarters and the Slums share the area
    // variable, not the block.
    const block = cpu.read8(unit.data, data.eclBlock);
    if (!savedPlace()) return;
    lastSafe.mem.set(cpu.mem);
    for (const key of ["ax", "bx", "cx", "dx", "si", "di", "bp", "sp", "cs", "ds", "ss", "es", "ip"] as const) lastSafe[key] = cpu[key];
    lastSafeBlock = block;
    if (autosaveArea === undefined || autosaveArea === block) { autosaveArea = block; return; }
    autosaveArea = block;
    autosave(cpu, block, "");
  }, () => {
    if (lastSafeBlock === undefined) return;
    const block = lastSafeBlock;
    lastSafeBlock = undefined;
    autosave(lastSafe, block, " before a fight");
  });
  // Quick save and quick load (#513): the game's own Save in a copy of memory, kept beside the slots, and
  // the game's own Load of its letter, handed the quick save's files. A failed write keeps the earlier one.
  if (nativeSave) input.setQuickSave(() => {
    const letter = homeSlot ?? "A";
    try {
      const files = snapshotSave(cpu, nativeSave, letter);
      const game = files.find((file) => saveSlotLetter(file.name) === letter);
      if (!game) throw new Error("no game file");
      saves.quickSave(game.name, game.data, journal(), input.tracked(), files.filter((file) => file !== game),
        automap?.snapshot(), enhancementsNow(cpu), savedPlace());
      console.error(`POR_QUICK_SAVE ${letter}`);
      return "Quick saved.";
    } catch (error) {
      console.error(`POR_QUICK_SAVE failed ${error instanceof Error ? error.message : error}`);
      return "The quick save could not be written, so the earlier one is kept.";
    }
  }, () => saves.armQuickLoad(mountedFiles), () => saves.quickSummary());
  input.setRememberSafe(() => {
    lastSafe.mem.set(cpu.mem);
    for (const key of registers) lastSafe[key] = cpu[key];
    lastSafeBlock = cpu.read8(unit.data, data.eclBlock);
    crashSafeReady = true;
  });
  if (nativeSave) input.setCrashSave(() => saves.armCrashLoad(mountedFiles), () => saves.crashSummary());
  crashHold.lastSafe = lastSafe;
  crashHold.nativeSave = nativeSave;
  crashHold.saves = saves;
  // Load, save, and save-and-exit entry points in the original disk overlay.
  for (const entry of [code.loadGame, code.saveGame, code.saveAndLeave]) {
    const offset = entry.at;
    const original = disk.procs.get(offset);
    if (!original) throw new Error(`Missing translated save procedure ${offset.toString(16)}`);
    disk.procs.set(offset, (m) => {
      const loading = entry === code.loadGame;
      const start = adventureLog?.().length ?? 0;
      let slot: { name: string; data: Uint8Array } | undefined;
      const party = new Map<string, DosFile>();
      const previous = slotClosed;
      const wasLoading = loadingSlot;
      const previousFinish = finishBrowserSave;
      let committed = false;
      loadingSlot = loading;
      slotClosed = (name, data, written) => {
        if (saveSlotLetter(name) && data.length && written !== loading) slot = { name, data };
        if (!loading && written && isPartyFile(name)) party.set(name, { name, data });
      };
      const finish = () => {
        if (!slot || committed) return;
        const letter = saveSlotLetter(slot.name);
        if (loading) {
          const saved = saves.get(slot.name);
          transcriptStart = start;
          updateJournal.restore(saved?.leads ?? []);
          seenLeadIds.clear();
          for (const lead of saved?.leads ?? []) seenLeadIds.add(lead.id);
          seedJournalMarks = true;
          input.restoreTracked(saved?.tracked);
          automap?.restore(saved?.automap);
          openSpellPlans(m).restore(saved?.enhancements?.spellPlans);
          openBestiary(m).restore(saved?.enhancements?.bestiary);
          weaponSets(m).restore(saved?.enhancements?.weapons);
          characterStatistics(m).restore(saved?.enhancements?.statistics);
          saves.quickLoaded();
          saves.crashLoaded();
        } else {
          committed = true;
          // A save the store cannot write (a full or read-only disk) leaves the slot's earlier save as it
          // was and says so on the status line; the game goes on (#402).
          try {
            saves.save(slot.name, slot.data, journal(), input.tracked(), [...party.values()], automap?.snapshot(), enhancementsNow(m), savedPlace());
          } catch (error) {
            const reason = error instanceof Error ? error.message : String(error);
            console.error(`POR_SAVE_FAILED ${letter} ${reason}`);
            print(`POR_NOTICE Slot ${letter} could not be saved, so it still holds its earlier save. Free some space and save again.`);
            return;
          }
        }
        // Autosaves belong to the slot the party last loaded or saved, and start from where it is now.
        if (letter) homeSlot = letter;
        autosaveArea = undefined;
        lastSafeBlock = undefined;
        if (letter) print(`POR_SAVE_SLOT ${loading ? "load" : "save"} ${letter}`);
      };
      // Save can wait inside the overlay at its Quit to DOS prompt. Commit before that prompt
      // reaches the browser. The Node runner retains its original save timing.
      if (!loading && host.game) finishBrowserSave = finish;
      input.enterDiskMenu();
      try {
        original(m);
        finish();
      } catch (error) {
        if (entry === code.saveAndLeave && error instanceof Error && /^dos exit \d+$/.test(error.message)) finish();
        throw error;
      } finally {
        input.leaveDiskMenu();
        slotClosed = previous;
        loadingSlot = wasLoading;
        finishBrowserSave = previousFinish;
      }
    });
  }
}
if (input) {
  // The frame state names the code-wheel question while the game asks it. The game picks the
  // question with Random(13) inside its code-wheel routine, and the number Random returns is the
  // question's place in the game's table. Nothing here writes to the game's memory.
  const wheel = readJsonNow<{ questions: { number: number; espruar: string; dethek: string; path: string }[] }>(
    gameResources, "manifest:src/codewheel/wheel.json")!;
  const wheelSlice = loadedSlices.find(({ index }) => index === code.codeWheel.slice);
  const ask = wheelSlice?.procs.get(code.codeWheel.at);
  if (wheelSlice && ask) {
    wheelSlice.procs = new Map(wheelSlice.procs);
    wheelSlice.procs.set(code.codeWheel.at, (m) => {
      try { ask(m); } finally { input.setCodeWheel(undefined); }
    });
    const random = procedure(code.random);
    exeByImage.set(code.random.at, (m) => {
      const forWheel = returnsTo(m, 0, code.codeWheelQuestionDrawn);
      random(m);
      if (!forWheel) return;
      const question = wheel.questions.find(({ number }) => number === m.ax);
      input.setCodeWheel(question && { number: question.number, espruar: question.espruar, dethek: question.dethek, path: question.path });
    });
  }
}
if (automap) {
  overlayCallObservers.set(cpu, (call) => {
    // Slice 4 is the temple overlay, slice 6 the shop. Training shares slice 16
    // with character creation, so it is stamped from the trainer's own text.
    if (call.sliceIndex === 4) stampAutomap("temple");
    else if (call.sliceIndex === 6) stampAutomap("shop");
  });
}
const journalSlice = loadedSlices.find(({ index }) => index === code.eclLoop.slice);
adventureLog = (env.POR_ADVENTURE_LOG === "1" || browserSound || liveAt !== undefined || profilePath) && journalSlice
  ? observeAdventureLog(cpu, journalSlice, loadedSlices.find(({ index }) => index === code.trainerRefusedA.slice),
    (message) => {
      adventureMessages++;
      const place = locationKindFromText(message);
      if (place) stampAutomap(place);
      // Capture the seal's state before the original menu can resolve the offer.
      if (message.includes("WE CAN DUPLICATE THE SEAL ON THAT CHEST")) journal();
      if (!browserSound) return;
      const fromEclText = eclTextStarts.at(-1) !== undefined;
      print(`POR_TEXT ${JSON.stringify({ step: cpu.steps, message, fromEclText })}`);
      narrationLedger?.text(cpu.steps, message, fromEclText);
      const event = fromEclText ? narrationObserver?.observeRenderedText(cpu, message) : undefined;
      if (event) print(`POR_NARRATION ${JSON.stringify(event)}`);
    })
  : undefined;
if (input && env.POR_BROWSER_PLAY === "1") {
  const observe = farCallObservers.get(cpu);
  farCallObservers.set(cpu, (segment, offset) => {
    observe?.(segment, offset);
    if ((input.nativePicture || input.nativeEncounter) && isAt(cpu, cpu.ip, code.pictureMember)) {
      input.nativePicture?.load(cpu, eclPictureProducers.at(-1));
      input.nativeEncounter?.load(cpu);
    }
    if (input.nativeEncounter && isAt(cpu, cpu.ip, code.encounterPictureDraw)) input.nativeEncounter.draw(cpu);
    if ((input.nativePicture || input.nativeEncounter) && isAt(cpu, cpu.ip, code.pictureMemberRelease)) {
      input.nativePicture?.release(cpu);
      input.nativeEncounter?.release(cpu);
    }
    // The clear before the battle music branch runs in every hardware mode.
    // Where the game itself asks for event 14, on Tandy in the first release, it is not sent twice.
    if (isAt(cpu, cpu.ip, code.battleBegins) && isFar(segment, offset, far.clearText)) {
      input.nativeCombat?.reset();
      input.nativeSelection?.reset();
      input.nativeBattleTerrain?.reset();
      input.resetBattleTerrain();
      input.nativeEffects?.reset();
      input.combatBegins();
      const mode = cpu.read8(cpu.ds, data.soundMode);
      if (mode !== 0 || !behaviour.startsBattleMusicOnTandy) print(`POR_SOUND ${JSON.stringify({ index: 14, mode, step: cpu.steps, enhancedOnly: true })}`);
    }
    if (isAt(cpu, cpu.ip, code.combatRound)) input.combatRound();
    if (isFar(segment, offset, far.showPicture)) {
      if (isAt(cpu, cpu.ip, code.titlePublisher)) input.setScene("scene:publisher");
      if (isAt(cpu, cpu.ip, code.titleTitle)) input.setScene("scene:title");
    }
    if (isFar(segment, offset, far.flushKeys) && isAt(cpu, cpu.ip, code.titleDone)) input.setScene(undefined);
  });
}
if (input && !behaviour.flushKeysDiscardsTypeAhead) {
  const observe = farCallObservers.get(cpu);
  farCallObservers.set(cpu, (segment, offset) => {
    observe?.(segment, offset);
    if (isFar(segment, offset, far.flushKeys)) input.legacyFlush(cpu);
  });
}
const boot = (cpu as Cpu & { boot: { cs: number; ip: number; ss: number; sp: number } }).boot;
print(
  `image entry ${boot.cs.toString(16)}:${boot.ip.toString(16)} ss ${boot.ss.toString(16)} sp ${boot.sp.toString(16)} slices ${loadedSlices.length}`,
);
const writes: string[] = [];
cpu.onWrite16 = (seg, off, value) => {
  if (value === 0x9a50 || (value === 0x5c && writes.length && writes[writes.length - 1].includes("9a50"))) {
    writes.push(`${seg.toString(16)}:${off.toString(16)}=${value.toString(16)} ip ${cpu.cs.toString(16)}:${cpu.ip.toString(16)}`);
    if (writes.length > 12) writes.shift();
  }
};
cpu.stepBudget = Number(env.POR_BOOT_STEPS ?? 30_000_000);
if (!Number.isSafeInteger(cpu.stepBudget) || cpu.stepBudget <= 0) {
  throw new Error("POR_BOOT_STEPS must be a positive integer");
}
resetFarBudget(0);
try {
  farCall(cpu, boot.cs, boot.ip);
  print(`entry returned ax=${cpu.ax.toString(16)} ds=${cpu.ds.toString(16)} steps=${cpu.steps}`);
  report("entry state", new Error("returned"));
  const text: string[] = [];
  for (let i = 0; i < 80 * 25 * 2; i += 2) {
    const ch = cpu.mem[0xb8000 + i] ?? 0;
    text.push(ch >= 32 && ch < 127 ? String.fromCharCode(ch) : " ");
  }
  const rows = text.join("");
  print(String(rows.replace(/ +$/gm, "").split(" ").length ? rows.match(/.{80}/g)?.filter((r) => r.trim()).join("\n") : "(blank text)"));
} catch (error) {
  if (error instanceof DosExit) throw error;
  if (error instanceof Error && error.message === "Live session closed") throw error;
  report("entry", error);
  print(
    `  regs bx:cx ${cpu.bx.toString(16)}:${cpu.cx.toString(16)} dx:ax ${cpu.dx.toString(16)}:${cpu.ax.toString(16)} es:di ${cpu.es.toString(16)}:${cpu.di.toString(16)}`,
  );
  if (liveAt !== undefined) writeLiveCrash(error);
}

/** Write the crash report and, when the last safe exploring moment is known, a recovery save. */
function writeLiveCrash(error: unknown): void {
  const build = env.POR_BUILD_VERSION || "unknown";
  let recovery: string | undefined;
  const saves = crashHold.saves;
  const nativeSave = crashHold.nativeSave;
  const lastSafe = crashHold.lastSafe;
  if (crashSafeReady && lastSafe && nativeSave && saves && input) {
    try {
      const letter = homeSlot ?? "A";
      const files = snapshotSave(lastSafe, nativeSave, letter);
      const game = files.find((file) => saveSlotLetter(file.name) === letter);
      if (!game) throw new Error("no game file");
      saves.crashSave(game.name, game.data, journal(), input.tracked(), files.filter((file) => file !== game),
        automap?.snapshot(), enhancementsNow(lastSafe), savedPlaceFrom(lastSafe));
      recovery = "A recovery save of the last safe moment was written. After restart, Continue or Load can open it. Your slot saves were not changed.";
    } catch (saveError) {
      recovery = `The recovery save could not be written (${saveError instanceof Error ? saveError.message : saveError}). Your slot saves were not changed.`;
    }
  } else {
    recovery = "Your last completed save was not changed.";
  }
  const name = crashReportName();
  let reportPath: string | undefined;
  const report = formatCrashReport({
    error, build, recentLines, trail: callTrace.slice(-12),
    engine: engineStateFromCpu(cpu), recovery,
  });
  if (host.files) {
    const directory = env.POR_CRASH_DIR
      || (env.POR_SAVE_DIR ? host.files.join(host.files.dirname(env.POR_SAVE_DIR), "crash-reports") : "out/crash-reports");
    try {
      host.files.mkdir(directory);
      reportPath = host.files.join(directory, name);
      host.files.write(reportPath, report);
    } catch (writeError) {
      console.error(`POR_CRASH_WRITE failed ${writeError instanceof Error ? writeError.message : writeError}`);
    }
  }
  const notice = crashNotice({ reportPath, recovery, canSave: crashSafeReady });
  print(`POR_CRASH ${JSON.stringify({ message: error instanceof Error ? error.message : String(error),
    stack: error instanceof Error ? error.stack : undefined, build, report, reportPath, recovery, notice, name })}`);
}

function savedPlaceFrom(from: Cpu): { area: number } | undefined {
  const segment = from.read16(unit.data, data.eclGlobals + 2);
  const offset = from.read16(unit.data, data.eclGlobals);
  if (!segment && !offset) return;
  return { area: arrivalArea(from.read16(segment, offset + eclGlobalOffset(0x49f2)), from.read8(unit.data, data.eclBlock)) };
}

if (adventureLog && host.files) {
  const { mkdir, write, join } = host.files;
  mkdir("out");
  const transcript = adventureLog();
  const leads = journal(transcript);
  write(join("out", "adventure-log.txt"), transcript + "\n");
  write(join("out", "adventure-journal.json"), JSON.stringify({ objective: currentObjective(leads), leads }, null, 2) + "\n");
  write(join("out", "adventure-journal.png"), encodePng(journalFrame(leads)));
}
if (liveAt !== undefined) host.exit(recentLines.some((line) => line.startsWith("POR_CRASH ")) ? 1 : 0);
// Without a live session, also run the script loader on a fresh machine.
const loaderSegment = codeSegment(code.eclLoad);
if (loaderSegment === undefined) throw new Error("the script overlay was not loaded");
const loader = fresh();
loader.ds = 0x2000;
loader.ss = 0x2000;
loader.sp = 0xff00;
loader.cs = loaderSegment;
loader.stepBudget = 2_000_000;
resetFarBudget(8000);
try {
  loader.push(0);
  procedure(code.eclLoad)(loader);
  print("the script loader returned");
} catch (error) {
  report("script loader", error);
}
