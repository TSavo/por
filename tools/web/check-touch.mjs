// node tools/web/check-touch.mjs
//
// Touch play (#529) in headless Chrome's phone emulation (a coarse pointer, touch) with the runner: the key strip
// shows under the game in Enhanced, the page has no sideways scroll in portrait or landscape, the strip's
// Enter and arrows reach the game, and the strip is hidden on a desktop pointer.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gamePage, openChrome } from "./chrome-check.mjs";

const pass = (what) => console.log(`ok   ${what}`);
const saves = mkdtempSync(join(tmpdir(), "por-touch-"));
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
const phone = async (width, height) => {
  await chrome.command("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: true });
  await chrome.command("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
};
/** Tap a strip button with a real touch at its centre. */
async function tap(key) {
  const { x, y } = await chrome.evaluate(`(() => { const r = document.querySelector("#touch-keys button[data-key='${key}']").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await chrome.command("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  await chrome.command("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}
try {
  await phone(412, 915);
  await chrome.command("Page.reload");
  await chrome.until("first frame", "typeof state === 'object' && state.sequence > 0 && state.ready", 240);
  await chrome.until("coarse pointer", "matchMedia('(pointer: coarse)').matches", 10);
  await chrome.until("the strip", "!document.querySelector('#touch-keys').hidden", 30);
  pass("the key strip shows on a touch screen in Enhanced");
  for (const [width, height] of [[412, 915], [915, 412]]) {
    await phone(width, height);
    await delay(400);
    const wide = await chrome.evaluate("document.documentElement.scrollWidth - innerWidth");
    assert.ok(wide <= 1, `no sideways scroll at ${width}x${height} (${wide}px)`);
    const box = await chrome.evaluate("(() => { const r = document.querySelector('#touch-keys').getBoundingClientRect(); return { right: r.right, height: r.height, bottom: r.bottom }; })()");
    assert.ok(box.right <= width + 1 && box.height >= 40, `strip fits at ${width}x${height}: ${JSON.stringify(box)}`);
  }
  await phone(412, 915);
  pass("no sideways scroll in portrait or landscape");
  const page = gamePage(chrome);
  await chrome.until("publisher finishes", "typeof publisherSplashUp !== 'function' || !publisherSplashUp()", 40);
  let text = await page.text();
  for (let taps = 0; !/Load Saved Game/.test(text) && taps < 14; taps++) { await tap("Enter"); await delay(1500); text = await page.text(); }
  assert.match(text, /Load Saved Game/, "Enter taps reach the main menu");
  pass("Enter on the strip advances the title to the menu");
  const before = keys().length;
  await tap("ArrowDown");
  await delay(800);
  assert.ok(keys().slice(before).includes("down"), `↓ reaches the game (${keys().slice(before)})`);
  pass("an arrow on the strip reaches the game");
  await chrome.screenshot(join(tmpdir(), "por-touch.png"));
  await chrome.command("Emulation.setTouchEmulationEnabled", { enabled: false });
  await chrome.command("Emulation.clearDeviceMetricsOverride");
  await chrome.command("Page.reload");
  await chrome.until("first frame", "typeof state === 'object' && state.sequence > 0", 240);
  await delay(1000);
  assert.equal(await chrome.evaluate("matchMedia('(pointer: coarse)').matches || !document.querySelector('#touch-keys').hidden"), false, "hidden on a desktop pointer");
  pass("the strip stays hidden on a desktop");
} finally {
  await chrome.close().catch(() => {});
  server.kill();
  rmSync(saves, { recursive: true, force: true });
}
console.log("Verified touch play.");
