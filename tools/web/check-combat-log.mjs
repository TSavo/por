// node tools/web/check-combat-log.mjs [--shots DIR]   (npm run verify:combat-log)
//
// The combat log (#512) in headless Chrome, from the spell-aim fixture's fight with the whole party on
// Quick, so the fight runs by itself. F7 opens the log: every report so far, grouped by round. While it
// is open the fight waits: no key and no poll reaches the game, and the game's state is unchanged.
// Escape closes it and the fight goes on. With the Settings row off, F7 opens nothing.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { makeSpellAimFixture } from "../acceptance/spell-info-fixture.mjs";
import { gamePage, openChrome } from "./chrome-check.mjs";

const args = process.argv.slice(2);
const shots = args.includes("--shots") ? resolve(args[args.indexOf("--shots") + 1]) : undefined;
if (shots) mkdirSync(shots, { recursive: true });
const pass = (what) => console.log(`ok   ${what}`);
const delay = (ms) => new Promise((done) => setTimeout(done, ms));

const saves = makeSpellAimFixture(21);
const save = JSON.parse(readFileSync(join(saves, "B.json"), "utf8"));
for (const key of Object.keys(save.party).filter((key) => key.endsWith(".SAV"))) {
  const record = Buffer.from(save.party[key], "base64");
  record[0x10f] = 1; // Quick: the computer runs every party member's turn
  save.party[key] = record.toString("base64");
}
writeFileSync(join(saves, "B.json"), JSON.stringify(save));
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
const keysSent = () => output.match(/^POR_KEY .*$/gm)?.length ?? 0;
try {
  await chrome.until("first frame", "typeof state === 'object' && state.sequence > 0 && state.ready", 240);
  const page = gamePage(chrome);
  await page.settle(240);
  await chrome.until("publisher finishes", "!publisherSplashUp()", 40);
  await page.pressUntil("enter", /Load Saved Game/);
  await page.press("l", /Load Which Game/);
  await page.press("b", /Area Cast View/);
  assert.equal(await chrome.evaluate("state.combatLog === undefined"), true, "no log outside a fight");
  await page.press("up");
  if (/Locked/.test(await page.text())) await page.press("b");
  await chrome.key("enter");
  await chrome.until("three reports in the log", "state.combatLog?.length >= 3", 180);

  // F7: the log, grouped by round, every report the frame carries.
  await chrome.key("f7");
  await chrome.until("the log open", "!combatLogPanel.hidden", 10);
  const entries = JSON.parse(await chrome.evaluate("JSON.stringify(state.combatLog)"));
  const shown = JSON.parse(await chrome.evaluate(`JSON.stringify([...combatLogLines.children].map((li) => li.textContent))`));
  assert.equal(shown[0], "Round 1");
  for (const [, text] of entries) assert.ok(shown.includes(text), `the log shows "${text}"`);
  assert.ok(entries.every(([, text]) => / Attacks | is | goes | Guarding|bandaged|casts|Misses/i.test(text)), JSON.stringify(entries));
  assert.equal(await chrome.evaluate("getComputedStyle(combatLogPanel).fontFamily.includes('Game Web Font')"), true, "the game's font");
  if (shots) await chrome.screenshot(join(shots, "combat-log.png"));
  pass(`F7 shows ${entries.length} reports from ${new Set(entries.map(([round]) => round)).size} round(s): "${entries[0][1]}"`);

  // The fight waits: nothing reaches the game while the log is open, and its state stays as it was.
  await chrome.evaluate("window.sentLog = []; const original = send; send = (key, ...rest) => { sentLog.push(key); return original(key, ...rest); }");
  await delay(1500); // a poll already on its way when F7 was pressed comes back
  const before = { keys: keysSent(), sequence: await chrome.evaluate("state.sequence"), log: entries.length };
  for (const key of ["up", "pageup", "home", "end", "down", "pagedown", "space", "m"]) await chrome.key(key);
  await delay(3000);
  assert.equal(keysSent(), before.keys, "no key reached the game");
  assert.equal(await chrome.evaluate("sentLog.length"), 0, "the page sent nothing, not even a poll");
  assert.equal(await chrome.evaluate("state.sequence"), before.sequence, "no new frame: the fight waited");
  pass("scrolling and waiting 3 s with the log open sent no key and the fight waited");

  await chrome.key("escape");
  await chrome.until("the log closed", "combatLogPanel.hidden", 10);
  await chrome.until("the fight goes on", `state.sequence > ${before.sequence}`, 60);
  pass("Escape closes the log and the fight goes on");

  // The Settings row turns it off.
  await chrome.evaluate("combatLogSetting.checked = false; combatLogSetting.dispatchEvent(new Event('input'))");
  await chrome.key("f7");
  await delay(500);
  assert.equal(await chrome.evaluate("combatLogPanel.hidden"), true, "off in Settings: F7 opens nothing");
  pass("with Combat log off in Settings, F7 opens nothing");
} finally {
  await chrome.close().catch(() => {});
  server.kill();
  rmSync(saves, { recursive: true, force: true });
}
console.log("Verified the combat log in Chrome.");
