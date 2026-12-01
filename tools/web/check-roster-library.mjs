// node tools/web/check-roster-library.mjs [--shots DIR]   (npm run verify:roster-library)
//
// The character library (#404, first part) in headless Chrome: at the game's own "Add a character"
// list the panel lists the roster's characters (here the ready-made party) with their classes, and a
// row's Export hands over that character's native files exactly as the roster holds them. The game's
// list still works beside it, and the panel is gone once the list is.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { gamePage, openChrome } from "./chrome-check.mjs";

const args = process.argv.slice(2);
const shots = args.includes("--shots") ? resolve(args[args.indexOf("--shots") + 1]) : undefined;
if (shots) mkdirSync(shots, { recursive: true });
const saves = mkdtempSync(join(tmpdir(), "por-check-roster-"));
const probe = createServer();
await new Promise((done) => probe.listen(0, "127.0.0.1", done));
const port = probe.address().port;
await new Promise((done) => probe.close(done));
const server = spawn(process.execPath, ["--import", "tsx", "tools/browser-play.ts"], {
  env: { ...process.env, POR_PLAY_PORT: String(port), POR_SAVE_DIR: saves, POR_CLOCK: "fixed", POR_PREGEN_PARTY: "1" },
  stdio: ["ignore", "pipe", "pipe"],
});
let output = "";
const url = await new Promise((found, failed) => {
  server.stdout.on("data", (chunk) => { output += chunk; const match = output.match(/http:\/\/127\.0\.0\.1:\d+/); if (match) found(match[0]); });
  server.stderr.on("data", (chunk) => { output += chunk; });
  server.on("exit", (code) => failed(new Error(`Server exited ${code}: ${output}`)));
});
let chrome;
try {
  chrome = await openChrome(url);
  await chrome.until("first frame", "typeof state === 'object' && state.sequence > 0 && state.ready", 240);
  const page = gamePage(chrome);
  await page.settle(240);
  await chrome.until("publisher finishes", "!publisherSplashUp()", 40);
  await page.pressUntil("enter", /Add Character to Party/);
  assert.equal(await chrome.evaluate("rosterLibraryPanel.hidden"), true, "no library at the first menu");
  await page.press("a", /Add a character: Add Exit/);
  await chrome.until("the library", "!rosterLibraryPanel.hidden && document.querySelectorAll('#roster-characters li').length > 0", 20);
  const rows = JSON.parse(await chrome.evaluate(`JSON.stringify([...document.querySelectorAll("#roster-characters li")].map((li) => li.innerText.replace(/\\s+/g, " ").trim()))`));
  const library = JSON.parse(await chrome.evaluate("JSON.stringify(state.rosterLibrary)"));
  assert.equal(rows.length, library.length);
  for (const [index, row] of rows.entries()) {
    assert.ok(row.startsWith(library[index].name), row);
    assert.match(row, /(Cleric|Druid|Fighter|Paladin|Ranger|Magic-User|Thief|Monk) \d+/, row);
    assert.match(row, /Export/);
    // What the character carries (#400), from its own .ITM: one name per 63-byte record.
    const itm = Object.keys(library[index].files).find((name) => name.endsWith(".ITM"));
    const records = itm ? Buffer.from(library[index].files[itm], "base64").length / 63 : 0;
    if (records) assert.equal(row.match(/Carries: (.*)$/)?.[1].split(", ").length, records, row);
    else assert.match(row, /Carries nothing$/, row);
  }
  console.log(`ok   the library lists ${rows.length} roster characters: ${rows[0]}`);
  if (shots) await chrome.screenshot(join(shots, "roster-library.png"));
  await chrome.evaluate(`saveTextFile = (name, text) => { window.exported = { name, text }; }`);
  await chrome.evaluate(`document.querySelector("#roster-characters button[data-export]").click()`);
  const exported = JSON.parse(await chrome.evaluate("JSON.stringify(window.exported)"));
  const file = JSON.parse(exported.text);
  assert.equal(exported.name, `${library[0].file}.por-character.json`);
  assert.equal(file.format, "por-character");
  assert.deepEqual(file.files, library[0].files, "the export holds the roster's native files exactly");
  assert.ok(file.files[`${library[0].file}.CHA`], "including the character record");
  console.log(`ok   Export gives ${exported.name} with ${Object.keys(file.files).join(", ")}`);
  // The game's own list still works beside the panel.
  await page.press("a");
  assert.match(await page.text(), /\* /, "the game's Add still adds the highlighted character");
  await page.press("e");
  await chrome.until("the library put away", "rosterLibraryPanel.hidden", 20);
  console.log("ok   the game's Add works beside it, and the panel goes with the list");
} finally {
  await chrome?.close().catch(() => {});
  server.kill();
  rmSync(saves, { recursive: true, force: true });
}
console.log("Verified the character library in Chrome.");
