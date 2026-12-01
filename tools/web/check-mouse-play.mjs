// node tools/web/check-mouse-play.mjs [--shots DIR]   (npm run verify:mouse-play)
//
// The mouse plays the game's own screens (#514) in headless Chrome with the runner, from
// qa/fixtures/walk-grishnak-inn/after (slot H). Each click must be exactly the key a player would press,
// read from the runner's key trace (POR_KEY): the start menu's list (a click highlights, a second click
// chooses), a letter on the Load prompt's command line, a menu word, the 3D view's turn and step, the
// party list's highlight, the wheel, and right-click for Escape. In Classic a click sends nothing.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { gamePage, openChrome } from "./chrome-check.mjs";

const args = process.argv.slice(2);
const shots = args.includes("--shots") ? resolve(args[args.indexOf("--shots") + 1]) : undefined;
if (shots) mkdirSync(shots, { recursive: true });
const pass = (what) => console.log(`ok   ${what}`);
const saves = mkdtempSync(join(tmpdir(), "por-mouse-"));
cpSync(new URL("../../qa/fixtures/walk-grishnak-inn/after/H.json", import.meta.url), join(saves, "H.json"));
const probe = createServer();
await new Promise((done) => probe.listen(0, "127.0.0.1", done));
const port = probe.address().port;
await new Promise((done) => probe.close(done));
let output = "";
const server = spawn(process.execPath, ["--import", "tsx", "tools/browser-play.ts"], {
  env: { ...process.env, POR_PLAY_PORT: String(port), POR_SAVE_DIR: saves, POR_CLOCK: "fixed", POR_TRACE_KEYS: "1" },
  stdio: ["ignore", "pipe", "pipe"],
});
const url = await new Promise((found, failed) => {
  server.stdout.on("data", (chunk) => { output += chunk; const match = output.match(/http:\/\/127\.0\.0\.1:\d+/); if (match) found(match[0]); });
  server.stderr.on("data", (chunk) => { output += chunk; });
  server.on("exit", (code) => failed(new Error(`Server exited ${code}: ${output}`)));
});
const chrome = await openChrome(url);
const keys = () => (output.match(/^POR_KEY .*$/gm) ?? []).map((line) => { const key = line.slice(8).trim(); try { return JSON.parse(key); } catch { return key; } });
const delay = (ms) => new Promise((done) => setTimeout(done, ms));

/** The page point at the middle of text cell (column, row). */
const point = async (column, row) => JSON.parse(await chrome.evaluate(`(() => {
  const r = (gameText.hidden ? screen : gameText).getBoundingClientRect();
  return JSON.stringify([r.left + (${column} + .5) * r.width / 40, r.top + (${row} + .5) * r.height / 25]);
})()`));
async function mouse(column, row, button = "left", type = "click") {
  const [x, y] = await point(column, row);
  if (type === "wheel") return chrome.command("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY: 120 });
  await chrome.command("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  await chrome.command("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button, clickCount: 1 });
  await chrome.command("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button, clickCount: 1 });
}
/** A click (or right-click, or wheel) and the keys it sent, once the game has taken them. */
async function clickSends(column, row, button, type) {
  const before = keys().length, sequence = await chrome.evaluate("state.sequence");
  await mouse(column, row, button, type);
  await chrome.until("the game's answer", `state.sequence > ${sequence} && state.ready && !mouseSending`, 30).catch(() => {});
  await delay(300);
  return keys().slice(before);
}
/** Where a word is on the command line, from the frame's own text. */
const wordColumn = async (word) => chrome.evaluate(`(() => { const w = mousePlay.menuWords(state.text).find((e) => e.word === ${JSON.stringify(word)}); return w ? w.start : -1; })()`);
const rowOf = async (pattern) => chrome.evaluate(`(() => {
  for (let row = 0; row < 24; row++) {
    const chars = Array(40).fill(" ");
    for (const [cell, c] of state.text) if (Math.floor(cell / 40) === row) chars[cell % 40] = String.fromCharCode(c);
    const line = chars.join("");
    if (${pattern}.test(line)) return JSON.stringify([line.search(/\\S/), row]);
  }
  return "null";
})()`).then(JSON.parse);

try {
  await chrome.until("first frame", "typeof state === 'object' && state.sequence > 0 && state.ready", 240);
  const page = gamePage(chrome);
  await page.settle(240);
  await chrome.until("publisher finishes", "!publisherSplashUp()", 40);
  let text = await page.text();
  for (let presses = 0; !/Load Saved Game/.test(text) && presses < 12; presses++) text = await page.press("enter");
  await chrome.until("the mouse module", "Boolean(mousePlay)", 20);

  // The start menu: a click on Load Saved Game is its key letter, as the game marks it.
  const [loadColumn, loadRow] = await rowOf("/Load Saved Game/");
  let sent = await clickSends(loadColumn + 3, loadRow);
  assert.deepEqual(sent, ["l"], "Load Saved Game's marked letter");
  await chrome.until("Load Which Game", "/Load Which Game/.test(commandRow())", 20);
  pass("start menu: a click on Load Saved Game sends l");

  // A letter on the Load prompt's command line.
  sent = await clickSends(await wordColumn("H"), 24);
  assert.deepEqual(sent, ["h"]);
  await chrome.until("exploring", "/Cast View Encamp Search Look$/.test(commandRow())", 60);
  await page.settle();
  pass("Load Which Game: a click on H sends h, and the game loads H");

  // The 3D view: the left third turns left, the middle steps, the right third turns right.
  const facing = await chrome.evaluate("state.exploration.facing");
  assert.deepEqual(await clickSends(2, 8), ["left"]);
  assert.notEqual(await chrome.evaluate("state.exploration.facing"), facing, "the party turned");
  assert.deepEqual(await clickSends(13, 8), ["right"]);
  assert.equal(await chrome.evaluate("state.exploration.facing"), facing, "and turned back");
  pass("3D view: left third turns left, right third turns right");

  // The party list: the wheel and a click move its highlight with the game's own keys.
  const party = JSON.parse(await chrome.evaluate("JSON.stringify(mousePlay.highlightedList(state.text) ?? null)"));
  if (party && party.bottom > party.selected) {
    sent = await clickSends(party.column + 1, party.selected + 1);
    assert.equal(sent.length, 1, `one key for the next row: ${sent}`);
    assert.equal(JSON.parse(await chrome.evaluate("JSON.stringify(mousePlay.highlightedList(state.text) ?? null)"))?.selected, party.selected + 1);
    sent = await clickSends(party.column + 1, party.selected + 1, "left", "wheel");
    assert.equal(sent.length, 1, `the wheel sends one key: ${sent}`);
    pass(`party list: a click on the next member sends ${sent[0] === "end" ? "End" : sent[0]}, the wheel too`);
  }

  // A menu word: Encamp sends e; right-click is Escape.
  if (shots) {
    const [x, y] = await point(await wordColumn("Encamp"), 24);
    await chrome.command("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await delay(200);
    await chrome.screenshot(join(shots, "mouse-word.png"));
  }
  sent = await clickSends(await wordColumn("Encamp"), 24);
  assert.deepEqual(sent, ["e"]);
  await chrome.until("Camp", "/^Camp:/.test(commandRow())", 20);
  sent = await clickSends(20, 12, "right");
  assert.deepEqual(sent, ["escape"]);
  pass("menu word Encamp sends e; right-click sends Escape");

  // Classic: a click sends nothing (where this build has Classic: the port's own data may not).
  if (await chrome.evaluate("state.classicAvailable !== false")) {
    await page.settle();
    await chrome.key("f10");
    await chrome.until("Classic", "!enhanced", 20);
    const before = keys().length;
    await mouse(10, 24);
    await delay(1000);
    assert.equal(keys().length, before, "Classic: the mouse sends no key");
    pass("Classic keeps its original input: a click sends nothing");
  } else console.log("skip Classic: this build has no Classic screens");
} finally {
  await chrome.close().catch(() => {});
  server.kill();
  rmSync(saves, { recursive: true, force: true });
}
console.log("Verified playing with the mouse.");
