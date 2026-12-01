// node tools/web/check-autosave.mjs [--shots DIR]   (npm run verify:autosave)
//
// Autosaves (#402 stage 3) on the page, in headless Chrome with the runner, from the guide party's slot A
// at the inn. Requires:
//   - Settings has "Autosave:" with No until the player chooses Yes, and the choice rides on the keys;
//   - with Yes, walking from the inn into the Slums keeps one autosave beside slot A, and none on the way;
//   - the game's Save prompt lists it on A's row as "Autosave <when>: ..." in the game's own look.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { exploring } from "../acceptance/harness.mjs";
import { campMenu } from "../acceptance/party-care.mjs";
import { gamePage, openChrome } from "./chrome-check.mjs";

const args = process.argv.slice(2);
const shots = args.includes("--shots") ? resolve(args[args.indexOf("--shots") + 1]) : undefined;
if (shots) mkdirSync(shots, { recursive: true });
const work = mkdtempSync(join(tmpdir(), "por-check-autosave-"));
const saves = join(work, "saves");
mkdirSync(saves);
cpSync(new URL("../../qa/fixtures/guide-party-new-phlan/A.json", import.meta.url), join(saves, "A.json"));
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
const autosaves = () => output.split("\n").filter((line) => /^POR_AUTOSAVE /.test(line));

try {
  chrome = await openChrome(url, { log: (line) => /exception/i.test(line) && log(`  page ${line}`) });
  await chrome.until("the game's first frame", "typeof state === 'object' && state.sequence > 0 && state.ready", 240);
  const page = gamePage(chrome);
  const here = async () => {
    const match = /(\d+),(\d+) ([NESW]) \d\d:\d\d/.exec(await page.text());
    return match && { x: +match[1], y: +match[2], facing: match[3] };
  };
  const step = async (heading) => {
    for (let turns = 0; (await here())?.facing !== heading; turns++) {
      assert.ok(turns < 4, `four turns did not face ${heading}`);
      await page.press("right");
    }
    await page.press("up");
  };
  await page.settle(240);
  assert.equal(await chrome.evaluate("document.querySelector('#autosave').checked"), false, "Autosave starts at No");
  assert.equal(await chrome.evaluate("getComputedStyle(document.querySelector('#autosave'), '::after').content"), '"No"');
  await chrome.evaluate("document.querySelector('#settings').hidden = false");
  if (shots) await chrome.screenshot(join(shots, "settings-autosave-no.png"));
  await chrome.evaluate("document.querySelector('#autosave').click(); document.querySelector('#settings').hidden = true");
  assert.equal(await chrome.evaluate("getComputedStyle(document.querySelector('#autosave'), '::after').content"), '"Yes"', "the row reads Yes");
  log("ok   Settings: Autosave No until chosen, then Yes");

  let text = await page.text();
  for (let presses = 0; !/Load Saved Game/.test(text) && presses < 12; presses++) text = await page.press("enter");
  await page.press("l", /Load Which Game:/);
  await page.press("a", exploring);
  // From the inn at (4,12) to the Slums' gate at (0,4), then west into the Slums.
  for (const heading of "NEEENNNNNNNNWWNWWWSSWW") await step(heading);
  assert.deepEqual(autosaves(), [], "no autosave in New Phlan, where the party loaded");
  await step("W");
  for (let presses = 0; presses < 8 && !exploring.test(await page.text()); presses++) await page.press("enter");
  for (let waits = 0; waits < 50 && !autosaves().length; waits++) await page.settle(1);
  assert.deepEqual(autosaves().map((line) => line.replace(/\d+$/, "N")), ["POR_AUTOSAVE kept A block N"], "one autosave, in the Slums");
  const record = JSON.parse(readFileSync(join(saves, "A.json"), "utf8"));
  assert.equal(record.copies?.filter((copy) => copy.auto).length, 1, "kept beside slot A");
  log("ok   walking into the Slums kept one autosave beside slot A, none on the way");

  await page.press("e", campMenu);
  await page.press("s", /Save Which Game/);
  await chrome.until("the save list", "!document.querySelector('#save-catalog').hidden", 10);
  const line = await chrome.evaluate("document.querySelector('#save-catalog .slot-autosave')?.textContent ?? ''");
  assert.match(line, /^Autosave \d{1,2} \w{3} \d{4}, \d\d:\d\d: .+ Forget$/, `A's row lists the autosave: ${line}`);
  if (shots) await chrome.screenshot(join(shots, "save-list-autosave.png"));
  log(`ok   the Save list shows "${line}"`);
} catch (error) {
  log(`  runner: ${output.split("\n").filter((entry) => /rror|AUTOSAVE/.test(entry)).slice(-20).join("\n  runner: ")}`);
  throw error;
} finally {
  await chrome?.close().catch(() => {});
  server.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log("Verified autosaves on the page.");
console.log("done");
