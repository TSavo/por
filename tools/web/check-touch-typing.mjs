// node tools/web/check-touch-typing.mjs
//
// Touch play (#529): Type with a phone keyboard, in headless Chrome's phone emulation with the runner. A phone
// keyboard composes a word before it commits it (CDP Input.imeSetComposition, then Input.insertText), and its
// Backspace on an empty field is a "deleteContentBackward" input event, not a key. Each committed character
// must reach the game once, nothing while composing, and that Backspace must reach the game as Backspace.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gamePage, openChrome } from "./chrome-check.mjs";

const pass = (what) => console.log(`ok   ${what}`);
const saves = mkdtempSync(join(tmpdir(), "por-touch-typing-"));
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
const keys = () => (output.match(/^POR_KEY .*$/gm) ?? []).map((line) => { const key = line.slice(8).trim(); try { return JSON.parse(key); } catch { return key; } });
const delay = (ms) => new Promise((done) => setTimeout(done, ms));
const chrome = await openChrome(url);
async function tap(selector) {
  const { x, y } = await chrome.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await chrome.command("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  await chrome.command("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}
/** The keys the game was given after `before`, once they stop coming. */
async function given(before) {
  let seen = -1;
  for (let polls = 0; polls < 20 && seen !== keys().length; polls++) { seen = keys().length; await delay(500); }
  return keys().slice(before);
}
try {
  await chrome.command("Emulation.setDeviceMetricsOverride", { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
  await chrome.command("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await chrome.command("Page.reload");
  await chrome.until("first frame", "typeof state === 'object' && state.sequence > 0 && state.ready", 240);
  await chrome.until("the strip", "!document.querySelector('#touch-keys').hidden", 30);
  const page = gamePage(chrome);
  await chrome.until("publisher finishes", "typeof publisherSplashUp !== 'function' || !publisherSplashUp()", 40);
  let text = await page.text();
  for (let taps = 0; !/Load Saved Game/.test(text) && taps < 14; taps++) { await tap("#touch-keys button[data-key='Enter']"); await delay(1500); text = await page.text(); }
  assert.match(text, /Load Saved Game/, "Enter taps reach the main menu");
  await tap("#touch-keys button[aria-label='Type with the device keyboard']");
  await chrome.until("the typing field has focus", "document.activeElement?.id === 'touch-typing'", 10);
  pass("Type opens the device keyboard's field");

  // Digits do nothing at the main menu, so the screen stays put while the keys are counted.
  let before = keys().length;
  for (const composed of ["1", "12", "123"]) {
    await chrome.command("Input.imeSetComposition", { text: composed, selectionStart: composed.length, selectionEnd: composed.length });
    await delay(150);
  }
  assert.deepEqual(await given(before), [], "nothing reaches the game while the keyboard composes");
  await chrome.command("Input.insertText", { text: "123" });
  assert.deepEqual(await given(before), ["1", "2", "3"], "the committed word reaches the game once");
  assert.equal(await chrome.evaluate("document.querySelector('#touch-typing').value"), "", "the field is emptied");
  pass("a composed word reaches the game once, when it is committed");

  before = keys().length;
  await chrome.command("Input.insertText", { text: "4" });
  assert.deepEqual(await given(before), ["4"], "a plain insert");
  pass("a character the keyboard inserts at once reaches the game");

  before = keys().length;
  const cancelled = await chrome.evaluate(`(() => { const event = new InputEvent("beforeinput", { inputType: "deleteContentBackward", bubbles: true, cancelable: true }); document.querySelector('#touch-typing').dispatchEvent(event); return event.defaultPrevented; })()`);
  assert.ok(cancelled, "the field's own delete is cancelled");
  assert.deepEqual(await given(before), ["backspace"], "the keyboard's delete on an empty field is Backspace");
  pass("the phone keyboard's Backspace reaches the game as Backspace");
  await chrome.screenshot(join(tmpdir(), "por-touch-typing.png"));
} finally {
  await chrome.close().catch(() => {});
  server.kill();
  rmSync(saves, { recursive: true, force: true });
}
console.log("Verified typing with a phone keyboard.");
