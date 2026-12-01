// node tools/web/check-auto-join.mjs [--shots DIR]   (npm run verify:auto-join)
//
// Auto Join (#405) in headless Chrome with the runner, from qa/fixtures/walk-grishnak-inn/after (slot H)
// with AELAR's quiver split into two stacks of arrows, 12 and 8. Requires:
//   - the exploring prompt after loading joins them with the game's own Join (any member could be
//     picked there, then View, Items, Join): Items lists one stack of 20 Arrows;
//   - the party has not moved, and Save and Load keep the joined stack.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { exploring } from "../acceptance/harness.mjs";
import { gamePage, openChrome } from "./chrome-check.mjs";

const args = process.argv.slice(2);
const shots = args.includes("--shots") ? resolve(args[args.indexOf("--shots") + 1]) : undefined;
if (shots) mkdirSync(shots, { recursive: true });
const work = mkdtempSync(join(tmpdir(), "por-check-join-"));
const saves = join(work, "saves");
mkdirSync(saves);
const fixture = JSON.parse(readFileSync(new URL("../../qa/fixtures/walk-grishnak-inn/after/H.json", import.meta.url), "utf8"));
// DORIAN's 20 arrows (record 3 of CHRDATH5.ITM), as two stacks of 12 and 8 at the end of AELAR's items.
const arrows = Buffer.from(fixture.party["SAVE\\CHRDATH5.ITM"], "base64").subarray(3 * 63, 4 * 63);
const stack = (count) => { const copy = Buffer.from(arrows); copy[0x39] = count; return copy; };
const items = Buffer.concat([Buffer.from(fixture.party["SAVE\\CHRDATH1.ITM"], "base64"), stack(12), stack(8)]);
fixture.party["SAVE\\CHRDATH1.ITM"] = items.toString("base64");
writeFileSync(join(saves, "H.json"), JSON.stringify(fixture));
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
const arrowStacks = (text) => text.match(/\b\d+ Arrows\b/g) ?? [];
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
  for (let wait = 0; wait < 50 && !/POR_AUTO_JOIN/.test(output); wait++) await new Promise((done) => setTimeout(done, 100));
  assert.match(output, /POR_AUTO_JOIN 1\b/, "the exploring prompt joined AELAR's arrows once");

  await page.press("v", /VIEW:/i);
  assert.equal(output.match(/POR_AUTO_JOIN/g).length, 1, "and View found nothing more to join");
  const list = await page.press("i", /Ready Use Trade Drop/i);
  assert.deepEqual(arrowStacks(list), ["20 Arrows"], list);
  log("ok   Items lists one stack of 20 Arrows");
  if (shots) await chrome.screenshot(join(shots, "items-joined.png"));
  await page.press("escape");
  await page.press("e", exploring);
  assert.equal(await chrome.evaluate("JSON.stringify(state.exploration)"), where, "Viewing never moved the party");
  log("ok   the party has not moved");

  // Save to H and reload: the slot holds the one stack.
  await page.press("e", /Camp:/);
  await page.press("s", /Save Which Game/);
  await page.press("h", /Quit TO DOS Yes No/i);
  const saved = JSON.parse(readFileSync(join(saves, "H.json"), "utf8"));
  const records = Buffer.from(saved.party["SAVE\\CHRDATH1.ITM"], "base64");
  const counts = [];
  for (let at = 0; at + 63 <= records.length; at += 63) if (records[at + 0x2e] === 73) counts.push(records[at + 0x39]);
  assert.deepEqual(counts, [20], "the saved items hold one stack of 20 arrows");
  log("ok   the save holds one stack of 20 arrows");
} catch (error) {
  log(`  runner: ${output.split("\n").filter((line) => /POR_KEY|POR_AUTO|rror/.test(line)).slice(-20).join("\n  runner: ")}`);
  throw error;
} finally {
  await chrome?.close().catch(() => {});
  server.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log("Verified Auto Join of identical stacks through the native Join, in Chrome.");
