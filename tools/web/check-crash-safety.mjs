// node tools/web/check-crash-safety.mjs
// An uncaught engine error must not freeze the game silently: the page shows a message, the last
// save stays, a recovery save is written from the last safe exploring prompt, and an error report
// is written for a GitHub issue.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gamePage, openChrome } from "./chrome-check.mjs";

const work = mkdtempSync(join(tmpdir(), "por-crash-"));
const saves = join(work, "saves");
mkdirSync(saves);
copyFileSync(new URL("../../qa/fixtures/guide-party-new-phlan/A.json", import.meta.url), join(saves, "A.json"));
const before = readFileSync(join(saves, "A.json"));

async function freePort() {
  const probe = createServer();
  await new Promise((done) => probe.listen(0, "127.0.0.1", done));
  const port = probe.address().port;
  await new Promise((done) => probe.close(done));
  return port;
}

const port = await freePort();
let output = "";
const server = spawn(process.execPath, ["--import", "tsx", "tools/browser-play.ts"], {
  env: {
    ...process.env, POR_PLAY_PORT: String(port), POR_SAVE_DIR: saves, POR_CLOCK: "fixed",
    POR_TEST_CRASH: "1", POR_CRASH_DIR: join(work, "crash-reports"),
  },
  stdio: ["ignore", "pipe", "pipe"],
});
server.stdout.on("data", (chunk) => { output += chunk; });
server.stderr.on("data", (chunk) => { output += chunk; });

let chrome;
try {
  const url = await new Promise((found, failed) => {
    const timer = setTimeout(() => failed(new Error(`Server did not start: ${output}`)), 60_000);
    const look = () => {
      const match = output.match(/http:\/\/127\.0\.0\.1:\d+/);
      if (match) { clearTimeout(timer); found(match[0]); }
    };
    server.stdout.on("data", look);
    server.stderr.on("data", look);
    look();
  });
  chrome = await openChrome(url);
  await chrome.until("first frame", "typeof state === 'object' && state.sequence > 0 && state.ready", 240);
  const page = gamePage(chrome);
  await page.settle(240);
  await chrome.until("publisher finishes", "!publisherSplashUp()", 40);
  await page.pressUntil("enter", /Load Saved Game|Choose a function/i);
  await page.press("l", /Load Which Game/i);
  await page.press("a", /Area Cast View Encamp|Cast View Encamp/i);
  await chrome.key("up");
  await chrome.until("crash message", "Boolean(state.crash) && !document.querySelector('#crash-error').hidden", 80);
  const shown = await chrome.evaluate(`({
    notice: state.crash.notice,
    path: document.querySelector('#crash-path').textContent,
    message: document.querySelector('#crash-message').textContent,
    hidden: document.querySelector('#crash-error').hidden,
    recovery: state.crash.recovery,
  })`);
  assert.equal(shown.hidden, false, "the crash message is on screen");
  assert.match(shown.message, /stopped because of an error/i);
  assert.match(shown.recovery, /recovery save/i);
  const reports = readdirSync(join(work, "crash-reports")).filter((name) => name.startsWith("por-crash-"));
  assert.equal(reports.length, 1, `one crash report, got ${reports}`);
  const report = readFileSync(join(work, "crash-reports", reports[0]), "utf8");
  assert.match(report, /Pool of Radiance error report/);
  assert.match(report, /Test crash/);
  assert.match(report, /Stack:/);
  assert.match(report, /Engine state:/);
  assert.deepEqual(readFileSync(join(saves, "A.json")), before, "the last save was not changed");
  const crashSave = JSON.parse(readFileSync(join(saves, "crash.json"), "utf8"));
  assert.equal(crashSave.version, 1, "the recovery save was written");
  console.log(`Crash safety: message shown, report at ${join(work, "crash-reports", reports[0])}, slot A unchanged, recovery save written`);
} finally {
  await chrome?.close().catch(() => {});
  server.kill();
  rmSync(work, { recursive: true, force: true });
}
