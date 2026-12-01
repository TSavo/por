// node tools/web/check-map-notes.mjs [--shots DIR]   (npm run verify:map-notes)
//
// The Local map's note editor (#396) on the page, in headless Chrome with the runner, from the party of
// qa/fixtures/walk-grishnak-inn/after (slot H), exploring. Requires:
//   - a click on an explored square opens the editor; an unexplored square opens nothing;
//   - typing M or J in the editor neither closes the map nor reaches the game; Escape cancels unchanged;
//   - Save writes a label and a multi-line note on that square, not the party's, and the map shows them;
//   - with the map focused the arrows select squares without walking, and Enter edits the selection;
//   - Mark location edits the party's own square; Remove clears the note and keeps discovered markers;
//   - none of it moves the party or changes the game's screen;
//   - F10 to Classic closes the map and the editor, and the notes survive the round trip;
//   - the note is saved with the slot and a second game loads it back.
// With POR_GAMEDATA on the 1.3 files the F10 step runs too; on the shipped data it is skipped.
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
const fixture = new URL("../../qa/fixtures/walk-grishnak-inn/after/H.json", import.meta.url);
const work = mkdtempSync(join(tmpdir(), "por-check-map-notes-"));
const saves = join(work, "saves");
mkdirSync(saves);
cpSync(fixture, join(saves, "H.json"));
const log = (line) => console.log(line);

async function freePort() {
  const probe = createServer();
  await new Promise((done) => probe.listen(0, "127.0.0.1", done));
  const { port } = probe.address();
  await new Promise((done) => probe.close(done));
  return port;
}

async function session(name, slot, body) {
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
    await page.press(slot, exploring);
    await chrome.until("the note editor module", "Boolean(mapNotes)", 30);
    await body(chrome, page);
    log(`ok   ${name}`);
  } catch (error) {
    log(`  runner: ${output.split("\n").filter((line) => /POR_KEY|rror/.test(line)).slice(-20).join("\n  runner: ")}`);
    throw error;
  } finally {
    await chrome?.close().catch(() => {});
    server.kill();
  }
}

// The page's view of the party's current map, once it has fetched the runner's latest revision.
const floor = (chrome) => chrome.until("the latest map", `automapRevision === state.automapRevision && JSON.stringify(discoveredLocalMap(state.exploration) ?? { cells: {} })`, 30).then(JSON.parse);
const editorOpen = (chrome) => chrome.evaluate(`!document.querySelector("#map-note-editor").hidden`);
const where = (chrome) => chrome.evaluate(`JSON.stringify([state.exploration.area, state.exploration.mapId, state.exploration.x, state.exploration.y, state.exploration.facing])`);

async function clickSquare(chrome, { x, y }) {
  const point = JSON.parse(await chrome.evaluate(`(() => {
    const m = automapSvg.getScreenCTM(); const p = new DOMPoint(${x} + .5, ${y} + .5).matrixTransform(m);
    return JSON.stringify({ x: p.x, y: p.y }); })()`));
  for (const type of ["mousePressed", "mouseReleased"]) {
    await chrome.command("Input.dispatchMouseEvent", { type, x: point.x, y: point.y, button: "left", clickCount: 1 });
  }
}

async function typeInto(chrome, selector, text) {
  await chrome.evaluate(`(() => { const f = document.querySelector(${JSON.stringify(selector)}); f.focus(); f.select?.(); return true; })()`);
  await chrome.command("Input.insertText", { text });
}

async function openMap(chrome, page) {
  await page.settle();
  await chrome.key("m");
  await chrome.until("the automap", `!automap.hidden && mapMode === "local"`, 10);
}

let noted;
await session("notes are written on explored squares without moving the party", "h", async (chrome, page) => {
  await openMap(chrome, page);
  const party = JSON.parse(await chrome.evaluate("JSON.stringify(state.exploration)"));
  const start = await where(chrome);
  const screen = await page.text();
  let map = await floor(chrome);
  const explored = Object.values(map.cells);
  const other = explored.find((cell) => cell.x !== party.x || cell.y !== party.y);
  assert.ok(other, `the fixture's map has a second explored square: ${explored.length} squares`);
  let unknown;
  for (let n = 0; n < 256 && !unknown; n++) if (!map.cells[`${n % 16},${n >> 4}`]) unknown = { x: n % 16, y: n >> 4 };
  assert.ok(unknown, "the fixture's map has an unexplored square");

  // An unexplored square opens nothing.
  await clickSquare(chrome, unknown);
  assert.equal(await editorOpen(chrome), false, "An unexplored square takes no note");

  // A click on another explored square opens the editor on that square.
  await clickSquare(chrome, other);
  await chrome.until("the editor", `!document.querySelector("#map-note-editor").hidden`, 5);
  assert.equal(await chrome.evaluate(`document.querySelector("#map-note-heading").textContent`), `Square ${other.x}, ${other.y}`);
  assert.equal(await chrome.evaluate(`document.activeElement.id`), "map-note-label");
  assert.ok(await chrome.evaluate(`Boolean(automapSvg.querySelector(".map-selection"))`), "The selection is drawn");

  // Typing stays in the editor: M does not close the map, and nothing reaches the game.
  const sequence = await chrome.evaluate("state.sequence");
  await chrome.key("m");
  await chrome.key("j");
  assert.equal(await chrome.evaluate("automap.hidden"), false, "M typed into the label leaves the map open");
  assert.equal(await chrome.evaluate("document.querySelector('#map-note-label').value"), "mj");
  assert.equal(await chrome.evaluate("state.sequence"), sequence, "Typing sends the game nothing");
  // Escape cancels: the square is unchanged.
  await chrome.key("escape");
  assert.equal(await editorOpen(chrome), false);
  assert.equal(await chrome.evaluate("automap.hidden"), false, "Escape in the editor closes only the editor");
  assert.deepEqual((await floor(chrome)).cells[`${other.x},${other.y}`], other, "Cancel writes nothing");

  // Save writes the label and a multi-line note on the selected square.
  await clickSquare(chrome, other);
  await chrome.until("the editor", `!document.querySelector("#map-note-editor").hidden`, 5);
  await typeInto(chrome, "#map-note-label", "Secret door?");
  await typeInto(chrome, "#map-note-text", "Knock twice.\nThe innkeeper knows more.");
  if (shots) await chrome.screenshot(join(shots, "map-edit.png"));
  await chrome.evaluate(`document.querySelector("#map-note-editor button[type=submit]").click()`);
  await chrome.until("the editor to close", `document.querySelector("#map-note-editor").hidden`, 10);
  await chrome.until("the saved note", `discoveredLocalMap(state.exploration)?.cells["${other.x},${other.y}"]?.note`, 10);
  map = await floor(chrome);
  assert.equal(map.cells[`${other.x},${other.y}`].label, "Secret door?");
  assert.equal(map.cells[`${other.x},${other.y}`].note, "Knock twice.\nThe innkeeper knows more.");
  assert.equal(map.cells[`${party.x},${party.y}`].label, undefined, "The party's own square is untouched");
  await chrome.until("the note on the map", `automapSvg.querySelector(".map-note title")?.textContent.includes("innkeeper")`, 10);
  if (shots) await chrome.screenshot(join(shots, "map-saved.png"));

  // Focused, the map takes the arrows as a selection and does not walk.
  await chrome.evaluate("automapSvg.focus()");
  const before = await chrome.evaluate("state.sequence");
  const from = JSON.parse(await chrome.evaluate("JSON.stringify(shownMapSelection() ?? state.exploration)"));
  await chrome.key("right");
  await chrome.key("down");
  assert.equal(await where(chrome), start, "The arrows on the focused map do not move the party");
  assert.equal(await chrome.evaluate("state.sequence"), before, "The arrows on the focused map send the game nothing");
  const selected = JSON.parse(await chrome.evaluate("JSON.stringify(shownMapSelection())"));
  assert.deepEqual([selected.x, selected.y], [Math.min(15, from.x + 1), Math.min(15, from.y + 1)]);
  await chrome.key("escape");
  assert.equal(await chrome.evaluate("shownMapSelection()"), undefined, "Escape clears the selection first");
  assert.equal(await chrome.evaluate("automap.hidden"), false);

  // Mark location edits the party's own square; Remove clears a note and leaves the markers.
  await chrome.evaluate(`document.querySelector("#mark-map").click()`);
  assert.equal(await chrome.evaluate(`document.querySelector("#map-note-heading").textContent`), `Square ${party.x}, ${party.y}`);
  await typeInto(chrome, "#map-note-label", "Inn");
  await chrome.key("enter");
  await chrome.until("the editor to close", `document.querySelector("#map-note-editor").hidden`, 10)
    .catch(async (error) => { throw new Error(`${error.message}: ${await chrome.evaluate("document.querySelector('#map-note-status').textContent + ' / ' + document.activeElement.id")}`); });
  await chrome.until("the label", `discoveredLocalMap(state.exploration).cells["${party.x},${party.y}"]?.label === "Inn"`, 10)
    .catch(async (error) => { throw new Error(`${error.message}: ${await chrome.evaluate(`JSON.stringify([state.exploration, discoveredLocalMap(state.exploration).cells["${party.x},${party.y}"], document.querySelector('#map-note-status').textContent])`)}`); });
  const markers = JSON.stringify((await floor(chrome)).markers ?? []);
  await chrome.evaluate(`document.querySelector("#mark-map").click()`);
  assert.equal(await chrome.evaluate(`document.querySelector("#map-note-label").value`), "Inn");
  await chrome.evaluate(`document.querySelector("#map-note-remove").click()`);
  await chrome.until("the label removed", `automapRevision === state.automapRevision && !discoveredLocalMap(state.exploration).cells["${party.x},${party.y}"]?.label`, 10);
  map = await floor(chrome);
  assert.equal(JSON.stringify(map.markers ?? []), markers, "Removing a note keeps discovered markers");
  assert.ok(map.cells[`${party.x},${party.y}`], "Removing a note keeps the square");

  assert.equal(await where(chrome), start, "Writing notes never moved the party");
  assert.equal(await page.text(), screen, "Writing notes never changed the game's screen");

  // Classic: F10 closes the map and the editor; Enhanced again keeps the notes.
  if (await chrome.evaluate("Boolean(state.classicAvailable)")) {
    await clickSquare(chrome, other);
    await chrome.until("the editor", `!document.querySelector("#map-note-editor").hidden`, 5);
    await chrome.key("f10");
    await chrome.until("Classic", `!enhanced && automap.hidden && document.querySelector("#map-note-editor").hidden`, 10);
    await chrome.key("f10");
    await chrome.until("Enhanced", "enhanced", 10);
    await openMap(chrome, page);
    assert.equal((await floor(chrome)).cells[`${other.x},${other.y}`].note, "Knock twice.\nThe innkeeper knows more.");
    log("ok   F10 to Classic closes the editor and keeps the notes");
  } else log("skip F10 (Classic needs the original files in POR_GAMEDATA)");

  // Save the game in slot E.
  // Exit closes the map whether or not a square is still selected (Escape would clear the selection first).
  await chrome.evaluate(`document.querySelector("#close-map").click()`);
  await chrome.until("the map closed", "automap.hidden", 5);
  await page.press("e", /Camp: Save View Magic Rest Alter Exit/);
  await page.press("s", /Save Which Game/);
  await page.press("e", /Quit TO DOS Yes No/i);
  const slot = JSON.parse(readFileSync(join(saves, "E.json"), "utf8"));
  const area = party.mapId === undefined ? slot.automap[party.area] : slot.automap[party.area].floors[party.mapId];
  assert.equal(area.cells[`${other.x},${other.y}`].note, "Knock twice.\nThe innkeeper knows more.", "The slot stores the note");
  noted = { ...other, area: party.area, mapId: party.mapId };
});

await session("a second game loads the note back from the slot", "e", async (chrome, page) => {
  await openMap(chrome, page);
  const map = await floor(chrome);
  assert.equal(map.cells[`${noted.x},${noted.y}`].label, "Secret door?");
  assert.equal(map.cells[`${noted.x},${noted.y}`].note, "Knock twice.\nThe innkeeper knows more.");
  if (shots) await chrome.screenshot(join(shots, "map-note-reloaded.png"));
});

rmSync(work, { recursive: true, force: true });
console.log("Verified the Local map note editor: explored squares only, no game input or movement, Classic, save and reload.");
