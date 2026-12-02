// node tools/web/check-update-notice.mjs
//
// The update notice (#532) in headless Chrome with the runner. The desktop app's bridge
// (window.porElectron, tools/electron/preload.ts) is stood in for before the page loads, answering a newer
// release. The notice shows at the title in the frame, its keys stay out of the game, Open asks the app to
// open the release page, Ignore keeps it away for that version, and it never shows once a game has begun.
// The app's side (no request in a dev build, any failure means no notice) is tools/update-check.mjs plus
// tools/electron/main.ts; the version order is checked here too.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isNewer, newerRelease } from "../update-check.mjs";
import { gamePage, openChrome } from "./chrome-check.mjs";

const pass = (what) => console.log(`ok   ${what}`);
assert.ok(isNewer("v0.1.0-beta.5", "0.1.0-beta.4") && isNewer("v0.1.0", "0.1.0-beta.9") && isNewer("v0.1.0-beta.10", "0.1.0-beta.9"));
assert.ok(!isNewer("v0.1.0-beta.4", "0.1.0-beta.4") && !isNewer("v0.1.0-beta.9", "0.1.0"));
assert.equal(newerRelease({ message: "API rate limit exceeded" }, "0.1.0-beta.4"), undefined);
assert.equal(newerRelease([{ tag_name: "v9.0.0", draft: true }], "0.1.0-beta.4"), undefined);
pass("version order and API answers");

const saves = mkdtempSync(join(tmpdir(), "por-update-"));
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
const keyCount = () => (output.match(/^POR_KEY /gm) ?? []).length;
const chrome = await openChrome("about:blank");
await chrome.command("Page.addScriptToEvaluateOnNewDocument", { source: `window.opened = [];
  window.porElectron = { checkUpdate: () => Promise.resolve({ version: "9.9.9", notes: ["Touch play", "Art packs"], url: "https://github.com/TSavo/por/releases/tag/v9.9.9" }),
    openUpdate: (url) => { window.opened.push(url); return Promise.resolve(); } };` });
const page = gamePage(chrome);
const visible = () => chrome.evaluate("!document.querySelector('#update-notice').hidden");
async function toTitle() {
  await chrome.command("Page.navigate", { url });
  await chrome.until("first frame", "typeof state === 'object' && state.sequence > 0 && state.ready", 240);
  await chrome.until("publisher finishes", "typeof publisherSplashUp !== 'function' || !publisherSplashUp()", 60);
  let text = await page.text();
  for (let presses = 0; !/Load Saved Game/.test(text) && presses < 12; presses++) {
    if (await visible()) break;
    text = await page.press("enter");
  }
}
try {
  await toTitle();
  await chrome.until("the notice", "!document.querySelector('#update-notice').hidden", 20);
  const shown = await chrome.evaluate("document.querySelector('#update-notice').textContent.replace(/\\s+/g, ' ').trim()");
  assert.match(shown, /Version 9\.9\.9 is out\. Touch play ?Art packs Update: Open Later Ignore/);
  pass(`at the title: ${shown}`);
  await chrome.screenshot(join(tmpdir(), "por-update-notice.png"));
  const keys = keyCount();
  await chrome.key("o");
  await chrome.until("closed", "document.querySelector('#update-notice').hidden", 10);
  assert.deepEqual(await chrome.evaluate("window.opened"), ["https://github.com/TSavo/por/releases/tag/v9.9.9"]);
  assert.equal(keyCount(), keys, "O did not reach the game");
  pass("O opens the release page through the app and stays out of the game");

  // Later, it comes back next start; Ignore keeps it away for this version.
  await toTitle();
  await chrome.until("the notice again", "!document.querySelector('#update-notice').hidden", 20);
  await new Promise((done) => setTimeout(done, 1000));
  await chrome.key("i");
  if (process.env.DEBUG_UPDATE) console.log(await chrome.evaluate("JSON.stringify({ hidden: document.querySelector('#update-notice').hidden, active: document.activeElement?.id, focus: document.hasFocus(), ignored: localStorage.getItem('por.update-ignored.v1') })"));
  await chrome.until("closed", "document.querySelector('#update-notice').hidden", 10);
  await toTitle();
  await page.settle();
  await new Promise((done) => setTimeout(done, 2000));
  assert.equal(await visible(), false, "ignored version stays away");
  pass("Ignore keeps this version's notice away");

  // A game in progress is never interrupted: a fresh notice waits while playing.
  await chrome.evaluate("localStorage.removeItem('por.update-ignored.v1')");
  await page.press("l", /Load Which Game/);
  await page.press("h", /Cast View Encamp Search Look/);
  await chrome.evaluate("updateDismissed = false; renderUpdateNotice()");
  assert.equal(await visible(), false, "no notice in a game");
  pass("no notice once a game has begun");
} finally {
  await chrome.close().catch(() => {});
  server.kill();
  rmSync(saves, { recursive: true, force: true });
}
console.log("Verified the update notice.");
