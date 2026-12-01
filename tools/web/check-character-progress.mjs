// node tools/web/check-character-progress.mjs [--shots DIR]   (npm run verify:character-progress)
//
// Character More Info, first part (#398): the Enhanced View sheet's "Next level" line, in headless
// Chrome with the runner, from the party of qa/fixtures/walk-grishnak-inn/after (slot H). Requires:
//   - View shows the line for the viewed character, naming each of its classes with the game's
//     experience for the next level, and "ready to train" exactly when its experience has reached it;
//   - the sheet's own EXP is the figure the line counts from; the line goes away when View is left;
//   - a cleric's sheet, and only a cleric's, has a Turn line from the game's table at the cleric's level;
//   - a thief's sheet, and only a thief's, has a line with the skills the game keeps on the record;
//   - opening it moves nothing.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { exploring } from "../acceptance/harness.mjs";
import { gamePage, openChrome } from "./chrome-check.mjs";

const args = process.argv.slice(2);
const shots = args.includes("--shots") ? resolve(args[args.indexOf("--shots") + 1]) : undefined;
if (shots) mkdirSync(shots, { recursive: true });
const work = mkdtempSync(join(tmpdir(), "por-check-progress-"));
const saves = join(work, "saves");
mkdirSync(saves);
const fixtureFile = new URL("../../qa/fixtures/walk-grishnak-inn/after/H.json", import.meta.url);
const fixture = JSON.parse(readFileSync(fixtureFile, "utf8"));
cpSync(fixtureFile, join(saves, "H.json"));
const log = (line) => console.log(line);
// The Turn Undead table as the game data holds it: types 1-10 by cleric column 1-10.
const turnTable = [
  [10, 7, 4, 1, 1, 0, 0, -1, -1, -1], [13, 10, 7, 1, 1, 0, 0, 0, -1, -1], [16, 13, 10, 4, 1, 1, 0, 0, 0, -1],
  [19, 16, 13, 7, 4, 1, 1, 0, 0, 0], [20, 19, 16, 10, 7, 4, 1, 1, 0, 0], [99, 20, 19, 13, 10, 7, 4, 1, 1, 0],
  [99, 99, 20, 16, 13, 10, 7, 4, 1, 1], [99, 99, 99, 20, 16, 13, 10, 7, 4, 1], [99, 99, 99, 99, 20, 16, 13, 10, 7, 1],
  [99, 99, 99, 99, 99, 20, 16, 13, 10, 4],
];

async function freePort() {
  const probe = createServer();
  await new Promise((done) => probe.listen(0, "127.0.0.1", done));
  const { port } = probe.address();
  await new Promise((done) => probe.close(done));
  return port;
}

const env = { ...process.env, POR_TRACE_KEYS: "1", POR_PLAY_PORT: String(await freePort()), POR_CLOCK: "fixed", POR_SAVE_DIR: saves };
const server = spawn(process.execPath, ["--import", "tsx", "tools/browser-play.ts"], { env, stdio: ["ignore", "pipe", "pipe"] });
let output = "";
const url = await new Promise((found, failed) => {
  const read = (chunk) => { output += chunk; const match = /(http:\/\/127\.0\.0\.1:\d+\/?\S*)/.exec(output); if (match) found(match[1]); };
  server.stdout.on("data", read);
  server.stderr.on("data", (chunk) => { output += chunk; });
  server.on("exit", (code) => failed(new Error(`the server exited (${code}):\n${output}`)));
});
let chrome;
try {
  chrome = await openChrome(url, { log: (line) => /exception/i.test(line) && log(`  page ${line}`) });
  await chrome.until("the game's first frame", "typeof state === 'object' && state.sequence > 0 && state.ready", 240);
  const page = gamePage(chrome);
  await page.settle(240);
  let text = await page.text();
  for (let presses = 0; !/Load Saved Game/.test(text) && presses < 12; presses++) text = await page.press("enter");
  await page.press("l", /Load Which Game:/);
  await page.press("h", exploring);
  const where = await chrome.evaluate("JSON.stringify(state.exploration)");
  assert.equal(await chrome.evaluate("characterProgressLine.hidden"), true, "No line while exploring");

  await page.press("v", /VIEW:/i);
  await chrome.until("the progress line", "!characterProgressLine.hidden", 10);
  const progress = JSON.parse(await chrome.evaluate("JSON.stringify(state.characterProgress)"));
  const line = await chrome.evaluate("characterProgressLine.textContent");
  const sheet = await page.text();
  // The sheet's own experience figure is the one the line counts from.
  const shown = /EXP\s+([\d,]+)/i.exec(sheet);
  assert.ok(shown, `the sheet shows EXP: ${sheet}`);
  assert.equal(Number(shown[1].replaceAll(",", "")), progress.experience);
  for (const c of progress.classes) {
    if (c.closed) continue;
    assert.equal(c.ready, progress.experience >= c.next, `${c.name}: ready exactly when experience reaches the next level`);
  }
  // AELAR, an elf fighter/magic-user of level 1/1 with 2,225 experience: the game's tables give 2,001
  // for a level 2 fighter and 2,501 for a level 2 magic-user.
  assert.equal(line, "Next level: Fighter 2 at 2,001, ready to train; Magic-User 2 at 2,501, 276 to go");
  log(`ok   ${line}`);
  if (shots) await chrome.screenshot(join(shots, "view-next-level.png"));
  await page.press("e", exploring);
  await chrome.until("the line hidden", "characterProgressLine.hidden", 10);

  // A thief's skills: from Camp, each member's sheet in turn. Only thieves get the line, with the
  // percentages the game keeps on the record (+0x77) and tests.
  await page.press("e", /Camp:/);
  const thieves = {}, clerics = {}, recordOf = {};
  for (const [file, value] of Object.entries(fixture.party)) {
    if (!file.endsWith(".SAV")) continue;
    const bytes = Buffer.from(typeof value === "string" ? value : value.data, "base64");
    const name = bytes.subarray(1, 1 + bytes[0]).toString("latin1");
    thieves[name] = bytes[0x9c] > 0 ? [...bytes.subarray(0x77, 0x7f)] : undefined;
    clerics[name] = bytes[0x96];
    recordOf[name] = bytes;
  }
  const viewed = new Set();
  const effectLines = {};
  for (let views = 0; views < 7; views++) {
    await page.press("v", /VIEW:/i);
    await chrome.until("the progress line", "!characterProgressLine.hidden", 10);
    text = await page.text();
    const name = Object.keys(thieves).find((member) => new RegExp(`^\\s*${member}\\b`, "m").test(text));
    assert.ok(name, `a party member's sheet: ${text}`);
    const line = await chrome.evaluate("thiefSkillsLine.hidden ? '' : thiefSkillsLine.textContent");
    const names = ["Pick Pockets", "Open Locks", "Traps", "Move Silently", "Hide", "Hear", "Climb", "Read"];
    const expected = thieves[name] ? `Thief: ${thieves[name].map((v, i) => `${names[i]} ${v}%`).join("  ")}` : "";
    assert.equal(line, expected, `${name}'s thief line`);
    if (expected) {
      log(`ok   ${name}: ${line}`);
      if (shots) await chrome.screenshot(join(shots, "view-thief-skills.png"));
    }
    // Turn Undead: the game's table (ds:0x45b in 1.0, 0x447 in 1.3, the same bytes), undead types
    // skeleton to vampire by row, the cleric's level column; the line names the types the game has.
    const level = clerics[name];
    const column = level <= 8 ? level : level <= 13 ? 9 : 10;
    const turn = await chrome.evaluate("turnUndeadLine.hidden ? '' : turnUndeadLine.textContent");
    if (level > 0) {
      const scores = turnTable.map((row) => row[column - 1]);
      const shown = [[0, "Skeleton"], [1, "Zombie"], [2, "Ghoul"], [4, "Wight"], [6, "Wraith"], [7, "Mummy"], [8, "Spectre"], [9, "Vampire"]];
      const chance = (n) => n <= 0 ? "Destroy" : n > 20 ? "No" : `${(21 - n) * 5}%`;
      assert.equal(turn, `Turn: ${shown.map(([type, label]) => `${label} ${chance(scores[type])}`).join("  ")}`, `${name}'s Turn line (cleric ${level})`);
      log(`ok   ${name}: ${turn}`);
      if (shots && level === 4) await chrome.screenshot(join(shots, "view-turn-undead.png"));
    } else assert.equal(turn, "", `${name} is no cleric`);
    // Saving throws and attacks (#521): the record's +0x6d numbers less +0x101 (the fixture's members have
    // no effect that adds to a save; tools/verify-character-saves.ts checks the game's routine itself).
    const saves = await chrome.evaluate("savesLine.hidden ? '' : savesLine.textContent");
    const bytes = recordOf[name];
    const rolls = [0, 1, 2, 3, 4].map((kind) => Math.min(20, Math.max(2, bytes[0x6d + kind] - (bytes[0x101] << 24 >> 24))));
    const halves = bytes[0xa1];
    assert.equal(saves, `Saves: ${["Paralyze", "Petrify", "Wand", "Breath", "Spell"].map((n, i) => `${n} ${rolls[i]}`).join("  ")}  Attacks ${halves % 2 ? `${halves}/2` : halves / 2}`, `${name}'s saves`);
    if (views === 0) {
      log(`ok   ${name}: ${saves}`);
      if (shots) await chrome.screenshot(join(shots, "view-saves.png"));
    }
    const effects = await chrome.evaluate("effectsLine.hidden ? '' : effectsLine.textContent");
    effectLines[name] = effects;
    viewed.add(name);
    await page.press("e", /Camp:/);
    await page.press("end");
  }
  assert.ok(Object.entries(thieves).some(([name, skills]) => skills && viewed.has(name)), "a thief's sheet was seen");
  log(`ok   only thieves show the thief line (${viewed.size} sheets)`);
  // The fixture's elves carry only innate effects no spell names, so no sheet has an Effects line.
  assert.deepEqual(Object.values(effectLines).filter(Boolean), [], "only effects the game's tables name");
  if (shots) {
    // Where the line sits, shown with the text a blessed, protected character would get.
    await page.press("v", /VIEW:/i);
    await chrome.evaluate(`effectsLine.hidden = false; effectsLine.textContent = "Effects: Protection From Evil (lasting), Bless (6 min)"`);
    await chrome.screenshot(join(shots, "view-effects-placement.png"));
    await page.press("e", /Camp:/);
  }
  await page.press("e", exploring);
  assert.equal(await chrome.evaluate("JSON.stringify(state.exploration)"), where, "Viewing never moved the party");
  log("ok   the line goes away when View is left");
} catch (error) {
  log(`  runner: ${output.split("\n").filter((line) => /POR_KEY|rror/.test(line)).slice(-20).join("\n  runner: ")}`);
  throw error;
} finally {
  await chrome?.close().catch(() => {});
  server.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log("Verified the View sheet's next-level line against the game's experience and tables.");
