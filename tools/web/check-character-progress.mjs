// node tools/web/check-character-progress.mjs [--shots DIR]   (npm run verify:character-progress)
//
// Character More Info, first part (#398): the Enhanced View sheet's "Next level" line, in headless
// Chrome with the runner, from the party of qa/fixtures/walk-grishnak-inn/after (slot H). Requires:
//   - View shows the line for the viewed character, naming each of its classes with the game's
//     experience for the next level, and "ready to train" exactly when its experience has reached it;
//   - the sheet's own EXP is the figure the line counts from; the line goes away when View is left;
//   - opening it moves nothing and sends the game nothing.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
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
cpSync(new URL("../../qa/fixtures/walk-grishnak-inn/after/H.json", import.meta.url), join(saves, "H.json"));
const log = (line) => console.log(line);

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
