// node tools/web/check-gamepad.mjs   (npm run verify:gamepad)
//
// A gamepad plays the game (#515) in headless Chrome with the runner, from qa/fixtures/walk-grishnak-inn
// (slot H). Chrome has no pad here, so navigator.getGamepads answers with a stand-in pad whose buttons the
// check presses. Each press must reach the game as the key a player would type (the runner's POR_KEY
// trace): the d-pad's turns, RB as End on the party, B as Escape at Camp
// Start opens Settings and B closes it. Unplugging the pad leaves the keyboard working.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gamePage, openChrome } from "./chrome-check.mjs";

const pass = (what) => console.log(`ok   ${what}`);
const saves = mkdtempSync(join(tmpdir(), "por-gamepad-"));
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

/** Press and let go of one button of the stand-in pad; the keys the game took. */
async function button(index) {
  const before = keys().length, sequence = await chrome.evaluate("state.sequence");
  await chrome.evaluate(`window.padButtons[${index}] = true`);
  await delay(120);
  await chrome.evaluate(`window.padButtons[${index}] = false`);
  await chrome.until("the game's answer", `state.sequence > ${sequence} && state.ready`, 20).catch(() => {});
  await delay(300);
  return keys().slice(before);
}

try {
  await chrome.evaluate(`window.padButtons = Array(17).fill(false); window.padConnected = true;
    navigator.getGamepads = () => [window.padConnected ? { connected: true, axes: [0, 0, 0, 0], buttons: window.padButtons.map((pressed) => ({ pressed })) } : null];`);
  await chrome.until("first frame", "typeof state === 'object' && state.sequence > 0 && state.ready", 240);
  // The page's own script is loaded by now: install the stand-in pad again in case it was replaced.
  await chrome.evaluate(`window.padButtons ??= Array(17).fill(false); window.padConnected = true;
    navigator.getGamepads = () => [window.padConnected ? { connected: true, axes: [0, 0, 0, 0], buttons: window.padButtons.map((pressed) => ({ pressed })) } : null];`);
  const page = gamePage(chrome);
  await page.settle(240);
  await chrome.until("publisher finishes", "!publisherSplashUp()", 40);
  let text = await page.text();
  for (let presses = 0; !/Load Saved Game/.test(text) && presses < 12; presses++) text = await page.press("enter");
  await page.press("l", /Load Which Game/);
  await page.press("h", /Cast View Encamp Search Look/);
  await page.settle();

  const facing = await chrome.evaluate("state.exploration.facing");
  assert.deepEqual(await button(14), ["left"], "d-pad left turns left");
  assert.notEqual(await chrome.evaluate("state.exploration.facing"), facing);
  assert.deepEqual(await button(15), ["right"], "d-pad right turns right");
  pass("d-pad left and right turn the party");

  const lb = await button(5);
  assert.equal(lb.length, 1, `RB: one key (${lb})`);
  pass(`RB steps the party highlight: ${lb[0]}`);

  // Start: Settings, inside the frame; B closes it.
  await chrome.evaluate("window.padButtons[9] = true"); await delay(120); await chrome.evaluate("window.padButtons[9] = false");
  await chrome.until("Settings open", "!document.querySelector('#settings').hidden", 10);
  await chrome.evaluate("window.padButtons[1] = true"); await delay(120); await chrome.evaluate("window.padButtons[1] = false");
  await chrome.until("Settings closed", "document.querySelector('#settings').hidden", 10);
  pass("Start opens Settings and B closes it");

  // A as Enter at the game: Encamp first (the keyboard), then B is Escape out of Camp.
  await page.press("e", /Camp:/);
  assert.deepEqual(await button(1), ["escape"], "B is Escape");
  pass("B sends Escape at Camp");

  // Unplugged: nothing more from the pad, and the keyboard still plays.
  await chrome.evaluate("window.padConnected = false");
  const before = keys().length;
  await chrome.evaluate("window.padButtons[14] = true"); await delay(300); await chrome.evaluate("window.padButtons[14] = false");
  assert.equal(keys().length, before, "an unplugged pad sends nothing");
  await page.press("left");
  assert.equal(keys().at(-1), "left", "the keyboard still plays");
  pass("unplugging the pad leaves the keyboard working");
} finally {
  await chrome.close().catch(() => {});
  server.kill();
  rmSync(saves, { recursive: true, force: true });
}
console.log("Verified the gamepad.");
