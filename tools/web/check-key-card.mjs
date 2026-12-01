// node tools/web/check-key-card.mjs [--shots DIR]   (npm run verify:key-card)
//
// The key card (#516) in headless Chrome with the runner, from qa/fixtures/walk-grishnak-inn (slot H):
// F1 while exploring lists the Everywhere and Exploring tables; at Camp, Camp's. While it is open the
// game gets no key and no new frame; Escape closes it.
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
const saves = mkdtempSync(join(tmpdir(), "por-keys-"));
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
const keyCount = () => (output.match(/^POR_KEY .*$/gm) ?? []).length;
const headings = () => chrome.evaluate(`JSON.stringify([...document.querySelectorAll("#key-card h3")].map((h) => h.textContent))`).then(JSON.parse);
try {
  await chrome.until("first frame", "typeof state === 'object' && state.sequence > 0 && state.ready", 240);
  const page = gamePage(chrome);
  await page.settle(240);
  await chrome.until("publisher finishes", "!publisherSplashUp()", 40);
  let text = await page.text();
  for (let presses = 0; !/Load Saved Game/.test(text) && presses < 12; presses++) text = await page.press("enter");
  await page.press("l", /Load Which Game/);
  await page.press("h", /Cast View Encamp Search Look/);
  await page.settle();
  await chrome.until("the key card module", "Boolean(keyCardModule)", 20);

  const before = { keys: keyCount(), sequence: await chrome.evaluate("state.sequence") };
  await chrome.key("f1");
  await chrome.until("the key card", "!keyCardPanel.hidden", 10);
  const exploring = await headings();
  assert.ok(exploring.includes("Everywhere") && exploring.includes("Exploring"), exploring.join(", "));
  assert.ok(!exploring.includes("Camp"), "no Camp table while exploring");
  if (shots) await chrome.screenshot(join(shots, "key-card.png"));
  for (const key of ["up", "left", "pagedown", "m", "j"]) await chrome.key(key);
  await new Promise((done) => setTimeout(done, 1500));
  assert.equal(keyCount(), before.keys, "no key reached the game");
  assert.equal(await chrome.evaluate("state.sequence"), before.sequence, "the game waited");
  await chrome.key("escape");
  await chrome.until("closed", "keyCardPanel.hidden", 10);
  pass(`exploring: F1 lists ${exploring.join(", ")}; keys while open reach nothing; Escape closes`);

  await page.press("e", /Camp:/);
  await chrome.key("f1");
  await chrome.until("the key card", "!keyCardPanel.hidden", 10);
  const camp = await headings();
  assert.ok(camp.includes("Camp") && !camp.includes("Exploring"), camp.join(", "));
  await chrome.key("escape");
  pass(`Camp: F1 lists ${camp.join(", ")}`);
} finally {
  await chrome.close().catch(() => {});
  server.kill();
  rmSync(saves, { recursive: true, force: true });
}
console.log("Verified the key card.");
