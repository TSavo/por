// node tools/web/check-continue.mjs
//
// Continue (#533) in headless Chrome with the runner. From qa/fixtures/walk-grishnak-inn (slot H) the menu
// after the title shows "cOntinue: Slot H ..."; O loads it with the game's own Load, to the same screen as
// pressing L and H; with no saves at all the line is not there. Which save is the most recent is
// tools/verify-continue-save.ts.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gamePage, openChrome } from "./chrome-check.mjs";

const pass = (what) => console.log(`ok   ${what}`);
async function play(withSave, work) {
  const saves = mkdtempSync(join(tmpdir(), "por-continue-"));
  if (withSave) cpSync(new URL("../../qa/fixtures/walk-grishnak-inn/after/H.json", import.meta.url), join(saves, "H.json"));
  const probe = createServer();
  await new Promise((done) => probe.listen(0, "127.0.0.1", done));
  const port = probe.address().port;
  await new Promise((done) => probe.close(done));
  let output = "";
  const server = spawn(process.execPath, ["--import", "tsx", "tools/browser-play.ts"], {
    env: { ...process.env, POR_PLAY_PORT: String(port), POR_SAVE_DIR: saves, POR_CLOCK: "fixed" }, stdio: ["ignore", "pipe", "pipe"],
  });
  const url = await new Promise((found, failed) => {
    server.stdout.on("data", (chunk) => { output += chunk; const match = output.match(/http:\/\/127\.0\.0\.1:\d+/); if (match) found(match[0]); });
    server.stderr.on("data", (chunk) => { output += chunk; });
    server.on("exit", (code) => failed(new Error(`Server exited ${code}: ${output}`)));
  });
  const chrome = await openChrome(url);
  try {
    const page = gamePage(chrome);
    await chrome.until("first frame", "typeof state === 'object' && state.sequence > 0 && state.ready", 240);
    await page.settle(240);
    await chrome.until("publisher finishes", "typeof publisherSplashUp !== 'function' || !publisherSplashUp()", 60);
    let text = await page.text();
    for (let presses = 0; !/Load Saved Game/.test(text) && presses < 12; presses++) text = await page.press("enter");
    await new Promise((done) => setTimeout(done, 1500));
    return await work(chrome, page);
  } finally {
    await chrome.close().catch(() => {});
    server.kill();
    rmSync(saves, { recursive: true, force: true });
  }
}

const byLetters = await play(true, async (chrome, page) => {
  await page.press("l", /Load Which Game/);
  await page.press("h", /Cast View Encamp Search Look/);
  await page.settle();
  return { text: await page.text(), position: await chrome.evaluate("JSON.stringify(state.exploration ?? null)") };
});
const byContinue = await play(true, async (chrome, page) => {
  await chrome.until("Continue line", "!document.querySelector('#continue-line').hidden", 20);
  const line = await chrome.evaluate("document.querySelector('#continue-line').textContent.replace(/\\s+/g, ' ').trim()");
  assert.match(line, /^cOntinue: Slot H/, line);
  pass(`the menu shows: ${line}`);
  await chrome.screenshot(join(tmpdir(), "por-continue.png"));
  await chrome.key("o");
  await chrome.until("loaded", "/CastViewEncampSearchLook/.test((state.text ?? []).filter(([c]) => c >= 960).sort(([a], [b]) => a - b).map(([, g]) => String.fromCharCode(g)).join(''))", 60);
  await page.settle();
  assert.equal(await chrome.evaluate("document.querySelector('#continue-line').hidden"), true, "the line is gone in the game");
  return { text: await page.text(), position: await chrome.evaluate("JSON.stringify(state.exploration ?? null)") };
});
assert.deepEqual(byContinue, byLetters, "Continue loads what L, H loads");
pass("O loads the same game as L then H");
await play(false, async (chrome) => {
  assert.equal(await chrome.evaluate("document.querySelector('#continue-line').hidden"), true, "no line without saves");
  pass("no Continue without a save");
});
console.log("Verified Continue.");
