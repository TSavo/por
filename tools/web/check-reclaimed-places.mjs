// node tools/web/check-reclaimed-places.mjs [--shots DIR]   (npm run verify:reclaimed-places)
//
// Reclaimed places (#401, R1) on the page, in headless Chrome with the runner, from the full campaign's
// slot F, where the council has accepted the Sokal Keep report (its commission is 255) and the Slums are
// not yet reported. Requires:
//   - the Region map marks Sokal Keep "Reclaimed" and no other place;
//   - the Sokal Keep plate of the Atlas says "Reclaimed for the council: Sokal Keep";
//   - the New Phlan plate says nothing; none of it moves the party or changes the game's screen.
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
const work = mkdtempSync(join(tmpdir(), "por-check-reclaimed-"));
const saves = join(work, "saves");
mkdirSync(saves);
cpSync(new URL("../../qa/fixtures/campaign-full/F.json", import.meta.url), join(saves, "F.json"));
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
const where = () => chrome.evaluate(`JSON.stringify([state.exploration.area, state.exploration.mapId, state.exploration.x, state.exploration.y, state.exploration.facing])`);

try {
  chrome = await openChrome(url, { log: (line) => /exception/i.test(line) && log(`  page ${line}`) });
  await chrome.until("the game's first frame", "typeof state === 'object' && state.sequence > 0 && state.ready", 240);
  const page = gamePage(chrome);
  await page.settle(240);
  let text = await page.text();
  for (let presses = 0; !/Load Saved Game/.test(text) && presses < 12; presses++) text = await page.press("enter");
  await page.press("l", /Load Which Game:/);
  await page.press("f", exploring);
  await chrome.until("the map and its reclaimed places", "automapRevision !== undefined && reclaimedAreas.size > 0", 30);
  assert.deepEqual(JSON.parse(await chrome.evaluate("JSON.stringify([...reclaimedAreas])")), [21], "only Sokal Keep is reclaimed in slot F");
  const start = await where();
  await page.settle();
  const screen = await page.text();

  await chrome.evaluate("toggleAutomap(); mapMode = 'region'; renderAutomap()");
  const marks = JSON.parse(await chrome.evaluate(`JSON.stringify([...automapSvg.querySelectorAll(".region-reclaimed")].map((mark) => mark.textContent))`));
  assert.deepEqual(marks, ["Reclaimed"], "one place is marked on the Region map");
  assert.equal(await chrome.evaluate(`automapSvg.querySelectorAll("rect.region-area.reclaimed").length`), 1);
  if (shots) await chrome.screenshot(join(shots, "region-reclaimed.png"));
  log("ok   the Region map marks Sokal Keep reclaimed, and nothing else");

  await chrome.evaluate(`mapMode = "atlas"; renderAutomap(); atlasSheet.value = "sokal-keep-concept-v1.png"; renderAutomap()`);
  assert.equal(await chrome.evaluate("atlasReclaimed.hidden ? '' : atlasReclaimed.textContent"), "Reclaimed for the council: Sokal Keep");
  if (shots) await chrome.screenshot(join(shots, "atlas-reclaimed.png"));
  await chrome.evaluate(`atlasSheet.value = "new-phlan-concept-v1.png"; renderAutomap()`);
  assert.equal(await chrome.evaluate("atlasReclaimed.hidden"), true, "New Phlan's plate says nothing");
  log("ok   the Sokal Keep plate says it is reclaimed; New Phlan's says nothing");

  await chrome.evaluate(`document.querySelector("#close-map").click()`);
  await chrome.until("the map closed", "automap.hidden", 5);
  assert.equal(await where(), start, "Looking never moved the party");
  await page.settle();
  assert.equal(await page.text(), screen, "Looking leaves the game's screen as it was");
  log("ok   the party never moved");
} catch (error) {
  log(`  runner: ${output.split("\n").filter((line) => /rror/.test(line)).slice(-20).join("\n  runner: ")}`);
  throw error;
} finally {
  await chrome?.close().catch(() => {});
  server.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log("Verified reclaimed places on the Region map and the Atlas.");
