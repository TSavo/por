// node tools/web/check-roster-library.mjs [--shots DIR]   (npm run verify:roster-library)
//
// The character library (#404, first part) in headless Chrome: at the game's own "Add a character"
// list the panel lists the roster's characters (here the ready-made party) with their classes, and a
// row's Export hands over that character's native files exactly as the roster holds them. The game's
// list still works beside it. Import (#404) refuses a character already here and takes a new one, which
// the game's own Add list then shows. The panel also stands beside the party menu that offers Add.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
  await chrome.until("the library beside the party menu", "!rosterLibraryPanel.hidden && !document.querySelector('#roster-import').hidden", 20);
  await page.press("a", /Add a character: Add Exit/);
  // The panel follows the game's own highlight, one fact a line in the game's font, as a sheet.
  const library = JSON.parse(await chrome.evaluate("JSON.stringify(state.rosterLibrary)"));
  const sheet = () => chrome.evaluate(`JSON.stringify([...document.querySelectorAll("#roster-characters p")].map((p) => p.textContent.trim()))`).then(JSON.parse);
  for (const [index, entry] of library.slice(0, 2).entries()) {
    if (index) await page.press("end");
    await chrome.until(`${entry.name}'s sheet`, `document.querySelector("#roster-characters p")?.textContent === ${JSON.stringify(entry.name)}`, 10);
    const lines = await sheet();
    assert.match(lines[1], /(Cleric|Druid|Fighter|Paladin|Ranger|Magic-User|Thief|Monk) \d+/, lines.join(" | "));
    // What the character carries (#400), from its own .ITM: one line per 63-byte record.
    const itm = Object.keys(entry.files).find((name) => name.endsWith(".ITM"));
    const records = itm ? Buffer.from(entry.files[itm], "base64").length / 63 : 0;
    if (records) assert.equal(lines.length - lines.indexOf("Carries:") - 1, records, lines.join(" | "));
    else assert.ok(lines.includes("Carries nothing"), lines.join(" | "));
    console.log(`ok   highlighted in the game's list, ${entry.name}: ${lines.slice(1).join(" | ")}`);
  }
  assert.equal(await chrome.evaluate("document.querySelector('#roster-export').hidden"), false, "Export is offered for the highlighted character");
  if (shots) await chrome.screenshot(join(shots, "roster-library.png"));
  await chrome.evaluate(`saveTextFile = (name, text) => { window.exported = { name, text }; }`);
  await page.press("home");
  await chrome.until("the first again", `document.querySelector("#roster-characters p")?.textContent === ${JSON.stringify(library[0].name)}`, 10);
  await chrome.key("x");
  const exported = JSON.parse(await chrome.evaluate("JSON.stringify(window.exported)"));
  const file = JSON.parse(exported.text);
  assert.equal(exported.name, `${library[0].file}.por-character.json`);
  assert.equal(file.format, "por-character");
  assert.deepEqual(file.files, library[0].files, "the export holds the roster's native files exactly");
  assert.ok(file.files[`${library[0].file}.CHA`], "including the character record");
  console.log(`ok   Export gives ${exported.name} with ${Object.keys(file.files).join(", ")}`);
  // Curse of the Azure Bonds (#404): U previews what Curse's own import does; S saves the character's own
  // Pool files under the name Curse looks for (CHA and SPC, byte for byte); the panel then goes back.
  await chrome.key("u");
  await chrome.until("Curse's preview", `document.querySelector("#roster-characters p:nth-child(2)")?.textContent === "For Curse:"`, 10);
  const preview = await sheet();
  assert.ok(preview.includes("Money: 300 platinum") && preview.some((line) => /stays? behind|Nothing to leave/.test(line)), preview.join(" | "));
  assert.equal(await chrome.evaluate("document.querySelector('#roster-curse-save').hidden"), false, "Save is offered");
  if (shots) await chrome.screenshot(join(shots, "roster-curse.png"));
  await chrome.evaluate(`window.curseSaved = {}; saveBinaryFile = (name, bytes) => { window.curseSaved[name] = btoa(String.fromCharCode(...bytes)); }`);
  await chrome.key("s");
  const curse = JSON.parse(await chrome.evaluate("JSON.stringify(window.curseSaved)"));
  const stem = library[0].name.replace(/[ .*,?/\\:;|]/g, "").slice(0, 8).toUpperCase();
  assert.equal(curse[`${stem}.CHA`], library[0].files[`${library[0].file}.CHA`], "the Pool record, byte for byte, as Curse looks for it");
  const spc = library[0].files[`${library[0].file}.SPC`];
  if (spc) assert.equal(curse[`${stem}.SPC`], spc, "and its effects");
  assert.deepEqual(Object.keys(curse).sort(), [`${stem}.CHA`, ...(spc ? [`${stem}.SPC`] : [])].sort());
  await chrome.until("the sheet again", `document.querySelector("#roster-characters p:nth-child(2)")?.textContent !== "For Curse:"`, 10);
  console.log(`ok   cUrse previews ${preview.length - 1} lines and saves ${Object.keys(curse).join(", ")}`);
  // Import: the file just exported is refused (that character is on this roster); a new character joins,
  // and the page reopens the game's own list, which then shows it.
  const importFile = async (name, text) => {
    const path = join(saves, "..", name);
    writeFileSync(path, text);
    const { root } = await chrome.command("DOM.getDocument");
    const { nodeId } = await chrome.command("DOM.querySelector", { nodeId: root.nodeId, selector: "#roster-import-file" });
    await chrome.command("DOM.setFileInputFiles", { nodeId, files: [path] });
  };
  const said = async (pattern) => chrome.until(`the library says ${pattern}`, `${pattern}.test(document.querySelector("#roster-import-status").textContent) && !document.querySelector("#roster-import-status").hidden`, 20);
  await importFile(exported.name, exported.text);
  await said(/did not join the roster: .* is already on the roster\.$/);
  console.log(`ok   Import of ${exported.name} here: "${await chrome.evaluate("document.querySelector('#roster-import-status').textContent")}"`);
  const record = Buffer.from(file.files[`${library[0].file}.CHA`], "base64");
  record.fill(0x20, 1, 16);
  record[0] = 8;
  record.write("NEWCOMER", 1, "latin1");
  const newcomer = { ...file, name: "NEWCOMER", file: "NEWCOMER", files: Object.fromEntries(Object.entries(file.files)
    .map(([name, data]) => [name.replace(library[0].file, "NEWCOMER"), name.endsWith(".CHA") ? record.toString("base64") : data])) };
  await importFile("NEWCOMER.por-character.json", JSON.stringify(newcomer));
  await said(/^NEWCOMER joined the roster\.$/);
  await chrome.until("the game's list reopened", "/Add a character: Add Exit/.test(gameMenuText()) && state.ready", 20);
  // The game's list shows a window of names; End moves down it to the last.
  let listed = await page.text();
  for (let presses = 0; presses < 8 && !/NEWCOMER/.test(listed); presses++) listed = await page.press("end");
  assert.match(listed, /NEWCOMER/, "the game's own Add list shows the newcomer");
  assert.ok(JSON.parse(await chrome.evaluate("JSON.stringify(state.rosterLibrary.map((entry) => entry.name))")).includes("NEWCOMER"), "and the library lists it");
  if (shots) await chrome.screenshot(join(shots, "roster-import.png"));
  console.log("ok   NEWCOMER joins the roster, and the game's own Add list shows it");
  // The game's own list still works beside the panel.
  await page.press("a");
  assert.match(await page.text(), /\* /, "the game's Add still adds the highlighted character");
  await page.press("e", /Add Character to Party/);
  await chrome.until("the library beside the party menu", "!rosterLibraryPanel.hidden", 20);
  console.log("ok   the game's Add works beside it, and the panel stays beside the party menu");
} finally {
  await chrome?.close().catch(() => {});
  server.kill();
  rmSync(saves, { recursive: true, force: true });
}
console.log("Verified the character library in Chrome.");
