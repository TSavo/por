// node tools/web/check-item-sort.mjs [--shots DIR]   (npm run verify:item-sort)
//
// Sort (#406) in headless Chrome with the runner, from qa/fixtures/walk-grishnak-inn/after (slot H).
// AELAR carries Long Sword, Shield, Banded Mail (readied) and Quarter Staff (readied). Requires:
//   - View offers Sort ("sOrt": S is the game's Spells); O sorts once, and Sort is no longer offered;
//   - Items lists Banded Mail, Quarter Staff, Long Sword, Shield: readied first, then weapons, shields;
//   - the party has not moved, and the save holds the items in that order with their own bytes.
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
const work = mkdtempSync(join(tmpdir(), "por-check-sort-"));
const saves = join(work, "saves");
mkdirSync(saves);
const fixture = JSON.parse(readFileSync(new URL("../../qa/fixtures/walk-grishnak-inn/after/H.json", import.meta.url), "utf8"));
const records = (base64) => { const bytes = Buffer.from(base64, "base64"), found = [];
  for (let at = 0; at + 63 <= bytes.length; at += 63) found.push(bytes.subarray(at, at + 63));
  return found; };
const named = (record) => record.subarray(1, 1 + record[0]).toString("latin1").trim().replace(/^(?:Yes|No)\s+/, "");
const original = records(fixture.party["SAVE\\CHRDATH1.ITM"]);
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
  assert.equal(await chrome.evaluate("document.querySelector('#sort-command').hidden"), true, "no Sort while exploring");

  await page.press("v", /VIEW:/i);
  await chrome.until("the Sort command", "!document.querySelector('#sort-command').hidden", 10);
  if (shots) await chrome.screenshot(join(shots, "view-sort-command.png"));
  await chrome.evaluate("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'o' }))");
  for (let wait = 0; wait < 50 && !/POR_ITEM_SORT/.test(output); wait++) await new Promise((done) => setTimeout(done, 100));
  assert.match(output, /POR_ITEM_SORT 4\b/, "O sorted AELAR's four items");
  await chrome.until("Sort no longer offered", "document.querySelector('#sort-command').hidden && !state.itemSort", 10);
  log("ok   View offers Sort, and O sorts once");
  const list = await page.press("i", /Ready Use Trade Drop/i);
  const order = ["Banded Mail", "Quarter Staff", "Long Sword", "Shield"];
  const shown = order.map((name) => list.indexOf(name));
  assert.ok(shown.every((at, index) => at >= 0 && (index === 0 || at > shown[index - 1])), `Items lists ${order.join(", ")}:\n${list}`);
  log(`ok   Items lists ${order.join(", ")}`);
  if (shots) await chrome.screenshot(join(shots, "items-sorted.png"));
  await page.press("escape");
  await page.press("e", exploring);
  assert.equal(await chrome.evaluate("JSON.stringify(state.exploration)"), where, "Sorting never moved the party");
  log("ok   the party has not moved");

  // Save to H: the slot holds the same items, in the sorted order.
  await page.press("e", /Camp:/);
  await page.press("s", /Save Which Game/);
  await page.press("h", /Quit TO DOS Yes No/i);
  const saved = records(JSON.parse(readFileSync(join(saves, "H.json"), "utf8")).party["SAVE\\CHRDATH1.ITM"]);
  assert.deepEqual(saved.map(named), order, "the save holds the sorted order");
  // The name (with the "Yes"/"No" the game writes into it for Items) and the links are the game's to
  // rewrite; every field from the kind on is the item's own.
  const sameBytes = (record) => record.subarray(0x2e).toString("hex");
  assert.deepEqual(saved.map(sameBytes).sort(), original.map(sameBytes).sort(), "every item keeps its own bytes");
  log("ok   the save holds the sorted items, each unchanged");
} catch (error) {
  log(`  runner: ${output.split("\n").filter((line) => /POR_KEY|POR_ITEM|rror/.test(line)).slice(-20).join("\n  runner: ")}`);
  throw error;
} finally {
  await chrome?.close().catch(() => {});
  server.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log("Verified Sort of a character's items from View, in Chrome.");
