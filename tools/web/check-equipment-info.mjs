// node tools/web/check-equipment-info.mjs [--shots DIR]   (npm run verify:equipment-info)
//
// Equipment information at Items (#406), in headless Chrome with the runner, from the party of
// qa/fixtures/walk-grishnak-inn/after (slot H). Requires:
//   - a weapon shows the game's own damage dice against man-sized and large, hands and weight;
//   - armor and a shield show the armor class the game's armor rule gives;
//   - a weapon the character's classes may not use says so (the cleric's short bow);
//   - an unidentified magic item says nothing of its bonus (the cleric's readied Chain Mail is +1);
//   - looking moves nothing and spends no time.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, cpSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { exploring } from "../acceptance/harness.mjs";
import { gamePage, openChrome } from "./chrome-check.mjs";

const args = process.argv.slice(2);
const shots = args.includes("--shots") ? resolve(args[args.indexOf("--shots") + 1]) : undefined;
if (shots) mkdirSync(shots, { recursive: true });
const work = mkdtempSync(join(tmpdir(), "por-check-equipment-"));
const saves = join(work, "saves");
mkdirSync(saves);
const fixtureFile = new URL("../../qa/fixtures/walk-grishnak-inn/after/H.json", import.meta.url);
const fixture = JSON.parse(readFileSync(fixtureFile, "utf8"));
cpSync(fixtureFile, join(saves, "H.json"));
const cleric = (() => { const bytes = Buffer.from(fixture.party["SAVE\\CHRDATH4.SAV"], "base64"); return bytes.subarray(1, 1 + bytes[0]).toString("latin1"); })();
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
const summary = () => chrome.evaluate("spellInformationPanel.hidden ? '' : spellSummary.textContent");
async function selectedLine(page, name) {
  // Move the Items selection down to the named item; End moves it, as the game.s own lists do, and wraps.
  for (let presses = 0; presses < 12; presses++) {
    const line = await summary();
    if (line.startsWith(`${name} ·`)) return line;
    await page.press("end");
  }
  throw new Error(`no line for ${name}: ${await summary()}`);
}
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
  const clock = await chrome.evaluate("JSON.stringify(state.time ?? null)");

  await page.press("v", /VIEW:/i);
  await page.press("i", /Ready Use Trade Drop/i);
  await chrome.until("the information line", "!spellInformationPanel.hidden", 10);
  assert.equal(await selectedLine(page, "Long Sword"), "Long Sword · Damage 1d8 man-sized, 1d12 large · One hand · Weight 60");
  assert.equal(await selectedLine(page, "Shield"), "Shield · Improves armor class by 1 · One hand · Weight 100");
  const banded = await selectedLine(page, "Banded Mail");
  assert.match(banded, /^Banded Mail · Armor class 4 · Weight \d+$/, banded);
  log(`ok   ${banded}`);
  if (shots) await chrome.screenshot(join(shots, "items-long-sword.png"));
  await page.press("e", /VIEW:/i);
  await page.press("e", exploring);

  // The cleric: a short bow is not for clerics, and the readied +1 Chain Mail is not identified.
  await page.press("e", /Camp:/);
  for (let tries = 0; tries < 8; tries++) {
    text = await page.press("v", /VIEW:/i);
    if (new RegExp(`^\\s*${cleric}\\b`, "m").test(text)) break;
    await page.press("e", /Camp:/);
    await page.press("end");
  }
  await page.press("i", /Ready Use Trade Drop/i);
  const bow = await selectedLine(page, "Short Bow");
  assert.equal(bow, "Short Bow · Damage 1d6 man-sized, 1d6 large · Range 16, 2 per round · Two hands · Weight 50 · Not usable by this class");
  log(`ok   ${bow}`);
  if (shots) await chrome.screenshot(join(shots, "items-short-bow.png"));
  // Every Chain Mail line is the same: the hidden +1 shows in neither text nor any other way.
  const mail = new Set();
  for (let presses = 0; presses < 12; presses++) {
    const line = await summary();
    if (line.startsWith("Chain Mail ·")) mail.add(line);
    await page.press("end");
  }
  assert.deepEqual([...mail], ["Chain Mail · Armor class 5 · Weight 300"]);
  log(`ok   ${[...mail][0]} for each of the four, the +1 one too`);
  await page.press("e", /VIEW:/i);
  await page.press("e", /Camp:/);
  await page.press("e", exploring);
  assert.equal(await chrome.evaluate("JSON.stringify(state.exploration)"), where, "looking never moved the party");
  assert.equal(await chrome.evaluate("JSON.stringify(state.time ?? null)"), clock, "looking spent no time");
  log("ok   the party has not moved");
} catch (error) {
  log(`  runner: ${output.split("\n").filter((line) => /POR_KEY|rror/.test(line)).slice(-20).join("\n  runner: ")}`);
  throw error;
} finally {
  await chrome?.close().catch(() => {});
  server.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log("Verified the equipment line at Items against the game's own tables.");
