// node tools/web/check-translation.mjs
//
// Translated game text (#530) in headless Chrome with the runner, from qa/fixtures/walk-grishnak-inn (slot H).
// With Settings' Language set to Español, the main menu and the exploring menu are drawn in Spanish with the
// game's key letters marked, the game's own text (state.text) and its keys are unchanged, switching sends
// the game nothing, and English comes back at once. Classic draws the original screen either way.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gamePage, openChrome } from "./chrome-check.mjs";

const pass = (what) => console.log(`ok   ${what}`);
const saves = mkdtempSync(join(tmpdir(), "por-translation-"));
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
const chrome = await openChrome(url);
const drawn = () => chrome.evaluate("[...document.querySelectorAll('#game-text .translated-run')].map((run) => run.textContent)");
const language = (value) => chrome.evaluate(`(() => { const s = document.querySelector('#language-setting'); s.value = '${value}'; s.dispatchEvent(new Event('change')); })()`);
const delay = (ms) => new Promise((done) => setTimeout(done, ms));
try {
  await chrome.until("first frame", "typeof state === 'object' && state.sequence > 0 && state.ready", 240);
  const page = gamePage(chrome);
  await page.settle(240);
  await chrome.until("publisher finishes", "typeof publisherSplashUp !== 'function' || !publisherSplashUp()", 40);
  let text = await page.text();
  for (let presses = 0; !/Load Saved Game/.test(text) && presses < 12; presses++) text = await page.press("enter");

  const before = { text: await page.text(), sequence: await chrome.evaluate("state.sequence"), keys: keyCount() };
  await language("es");
  await chrome.until("Spanish menu", "[...document.querySelectorAll('#game-text .translated-run')].some((run) => run.textContent.includes('Crear Personaje Nuevo'))", 20);
  assert.equal(await page.text(), before.text, "the game's own text is unchanged");
  assert.equal(await chrome.evaluate("state.sequence"), before.sequence, "switching language sends the game nothing");
  assert.equal(keyCount(), before.keys, "no key reached the game");
  pass(`main menu in Spanish: ${(await drawn()).join(" / ")}`);
  const marked = await chrome.evaluate("[...document.querySelectorAll('#game-text .translated-run b')].map((b) => b.textContent).join('')");
  assert.ok(/C/.test(marked) && /L/.test(marked), `key letters marked (${marked})`);
  pass(`key letters marked: ${marked}`);
  await chrome.screenshot(join(tmpdir(), "por-translation-menu.png"));

  // The keys are the game's: L still loads.
  await page.press("l", /Load Which Game/);
  await page.press("h", /Cast View Encamp Search Look/);
  await page.settle();
  await chrome.until("Spanish command line", "[...document.querySelectorAll('#game-text .translated-run')].some((run) => run.textContent === 'Conjurar')", 20);
  pass(`exploring in Spanish: ${(await drawn()).join(" / ")}`);
  await chrome.screenshot(join(tmpdir(), "por-translation-explore.png"));
  await page.press("v", /Items/);
  await delay(500);
  const view = await drawn();
  assert.ok(view.includes("Inventario") && view.some((word) => /Nivel|Estado|Armadura/.test(word)), `View in Spanish (${view})`);
  pass(`View in Spanish: ${view.join(" / ")}`);
  await chrome.screenshot(join(tmpdir(), "por-translation-view.png"));
  await page.press("escape", /Cast View Encamp Search Look/);

  await language("en");
  await chrome.until("English again", "!document.querySelector('#game-text .translated-run')", 10);
  pass("English comes back at once");
  await language("es");
  await chrome.until("Spanish again", "document.querySelector('#game-text .translated-run')", 10);
  if (await chrome.evaluate("state.classicAvailable !== false")) {
    await chrome.key("f10");
    await chrome.until("Classic", "document.documentElement.dataset.presentation === 'classic'", 20);
    await delay(800);
    assert.equal(await chrome.evaluate("document.querySelector('#game-text').hidden || !document.querySelector('#game-text .translated-run')"), true, "Classic draws the original");
    pass("Classic draws the original screen");
  } else console.log("skip Classic: no original files here");
} finally {
  await chrome.close().catch(() => {});
  server.kill();
  rmSync(saves, { recursive: true, force: true });
}
console.log("Verified translated game text.");
