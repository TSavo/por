// node tools/web/check-alt-items.mjs [--shots DIR]   (npm run verify:alt-items)
//
// Alt+number (#520) in headless Chrome with the runner, from qa/fixtures/walk-grishnak-inn (slot H):
// while exploring, Alt+3 opens the third member's Items with the game's own keys, Escape comes back to the
// exploring menu, and at Camp Alt+1 opens the first member's.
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
const saves = mkdtempSync(join(tmpdir(), "por-alt-items-"));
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
  await chrome.until("the Alt+number module", "Boolean(altItems)", 20);
  const row = () => chrome.evaluate("commandRow()");
  const exploring = await row();
  for (const [digit, at] of [["3", "exploring"], ["1", "Camp"]]) {
    if (at === "Camp") await page.press("e", /Camp:/);
    const origin = await row();
    await chrome.key(`alt+${digit}`);
    await chrome.until(`the Items menu (${at})`, "/Ready Use Trade Drop/.test(commandRow()) && !altItemsBusy", 30);
    if (shots) await chrome.screenshot(join(shots, `alt-items-${at.toLowerCase()}.png`));
    const sheet = await page.text();
    await chrome.key("escape");
    await chrome.until(`back at ${at}`, `commandRow() === ${JSON.stringify(origin)} && !altItemsBusy`, 30);
    pass(`${at}: Alt+${digit} opened the Items menu (${sheet.split("\n").find((line) => line.trim()) ?? ""}), Escape came back to "${origin}"`);
  }
  assert.ok(exploring.length > 0);
} finally {
  await chrome.close().catch(() => {});
  server.kill();
  rmSync(saves, { recursive: true, force: true });
}
console.log("Verified Alt+number opens a member's Items.");
