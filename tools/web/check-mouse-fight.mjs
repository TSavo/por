// node tools/web/check-mouse-fight.mjs [--shots DIR]   (npm run verify:mouse-fight)
//
// A whole fight by mouse alone (#514), in headless Chrome. From the start menu every step is a click:
// Load Saved Game and the slot's letter, the party's step into the kobolds (the 3D view's middle third),
// each member's Quick on the command line, No at "Continue Battle", a click to go on at "Press
// <enter>/<return> to continue" (on the line or anywhere on the game), and Exit at the treasure. Each
// click must send exactly the key the word it hit stands for (the runner's POR_KEY trace), and no key
// is sent any other way. The fight is the thrown-axe fixture's kobolds.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { axeFixture } from "../acceptance/thrown-axe-fixture.mjs";
import { gamePage, openChrome } from "./chrome-check.mjs";

const args = process.argv.slice(2);
const shots = args.includes("--shots") ? resolve(args[args.indexOf("--shots") + 1]) : undefined;
if (shots) mkdirSync(shots, { recursive: true });
const pass = (what) => console.log(`ok   ${what}`);
const saves = axeFixture();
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
const point = async (column, row) => JSON.parse(await chrome.evaluate(`(() => {
  const r = (gameText.hidden ? screen : gameText).getBoundingClientRect();
  return JSON.stringify([r.left + (${column} + .5) * r.width / 40, r.top + (${row} + .5) * r.height / 25]);
})()`));
let clicks = 0;
const expected = [];
/** Click text cell (column, row); the game must take exactly `want` (the keys the click stands for). */
async function click(column, row, want, seconds = 60) {
  const before = keys().length, sequence = await chrome.evaluate("state.sequence");
  const [x, y] = await point(column, row);
  await chrome.command("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  await chrome.command("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
  await chrome.command("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
  await chrome.until("the game's answer", `state.sequence > ${sequence} && state.ready && !mouseSending`, seconds).catch(() => {});
  await delay(200);
  const sent = keys().slice(before);
  assert.deepEqual(sent, want, `the click at ${column},${row} sends ${want}`);
  clicks++; expected.push(...want);
}
const commandRow = () => chrome.evaluate("commandRow()");
const word = async (name) => JSON.parse(await chrome.evaluate(`JSON.stringify(mousePlay.menuWords(state.text).find((e) => e.word === ${JSON.stringify(name)}) ?? null)`));
async function clickWord(name, seconds) {
  const found = await word(name);
  assert.ok(found, `${name} is on the command line: ${await commandRow()}`);
  await click(found.start, 24, [found.key], seconds);
}

try {
  await chrome.until("first frame", "typeof state === 'object' && state.sequence > 0 && state.ready", 240);
  const page = gamePage(chrome);
  await page.settle(240);
  await chrome.until("publisher finishes", "!publisherSplashUp()", 40);
  await chrome.until("the mouse module", "Boolean(mousePlay)", 20);
  // The page's own thrown-weapon return (#534) presses keys at the treasure; off, so every key is a click's.
  await chrome.evaluate(`(() => { const box = document.querySelector("#return-thrown-setting"); if (box?.checked) box.click(); return true; })()`);
  // The title's "press a key" screens take a click on nothing as nothing, so the first screens are let
  // pass with Enter, which the check does not count as mouse play; from the start menu on it is all mouse.
  let text = await page.text();
  for (let presses = 0; !/Load Saved Game/.test(text) && presses < 12; presses++) text = await page.press("enter");
  const start = keys().length;
  const [loadColumn, loadRow] = JSON.parse(await chrome.evaluate(`(() => { for (let row = 0; row < 24; row++) {
    const chars = Array(40).fill(" "); for (const [cell, c] of state.text) if (Math.floor(cell / 40) === row) chars[cell % 40] = String.fromCharCode(c);
    const line = chars.join(""); if (/Load Saved Game/.test(line)) return JSON.stringify([line.search(/\\S/), row]); } return "null"; })()`));
  await click(loadColumn + 3, loadRow, ["l"]);
  await chrome.until("Load Which Game", "/Load Which Game/.test(commandRow())", 20);
  await clickWord("B");
  await chrome.until("exploring", "/Cast View Encamp Search Look$/.test(commandRow())", 60);
  await page.settle();
  await click(8, 8, ["up"]);
  pass("start menu, Load, B and a step forward, each by a click");
  if (/Locked/.test(await page.text())) await clickWord("Bash");
  let quick = 0, continued = 0, pressed = 0;
  for (let steps = 0; steps < 300; steps++) {
    await page.settle(600);
    const row = await commandRow();
    if (/View (?:Take )?Pool (?:Share )?Exit\s*$/.test(row)) break;
    // "Press <enter>/<return> to continue": a click anywhere on the game goes on (first the line itself).
    if (/to continue\s*$/i.test(row)) { if (pressed++ % 2) await click(20, 10, ["enter"], 600); else await click(10, 24, ["enter"], 600); continue; }
    if (/Continue Battle/.test(row)) { await clickWord("No", 600); continued++; continue; }
    if (/Quick Done$/.test(row)) { await clickWord("Quick", 600); quick++; if (quick === 1 && shots) await chrome.screenshot(join(shots, "mouse-fight-quick.png")); continue; }
    if (await word("Exit")) { await clickWord("Exit", 600); continue; }
    throw new Error(`a screen with nothing to click: ${row}`);
  }
  assert.match(await commandRow(), /View (?:Take )?Pool (?:Share )?Exit\s*$/, "the fight is won and the treasure is up");
  if (shots) await chrome.screenshot(join(shots, "mouse-fight-treasure.png"));
  pass(`the fight by clicks: Quick ${quick} times, No ${continued} times at Continue Battle, ${pressed} clicks to continue`);
  await clickWord("Exit");
  await page.settle(60);
  assert.deepEqual(keys().slice(start), expected, "every key the game took was a click's");
  pass(`${clicks} clicks sent ${expected.length} keys, and the game took no other key (${await commandRow()})`);
  console.log("Verified a fight played by mouse alone.");
} finally {
  await chrome.close().catch(() => {});
  server.kill();
  rmSync(saves, { recursive: true, force: true });
}
