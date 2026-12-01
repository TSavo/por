// node tools/web/check-battlefield.mjs [--shots DIR]   (npm run verify:battlefield)
//
// The whole battlefield (#517) in headless Chrome, from the spell-aim fixture's fight. At the first party
// member's Move, F6 shows the arena: the combatant whose turn it is stands where the game's own Move
// starts (the Move preview's square), and the Move preview stays as it was. F6 sends nothing to the game
// and changes no frame; the Settings row remembers the choice across a reload of the panel state.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { makeSpellAimFixture } from "../acceptance/spell-info-fixture.mjs";
import { gamePage, openChrome } from "./chrome-check.mjs";

const args = process.argv.slice(2);
const shots = args.includes("--shots") ? resolve(args[args.indexOf("--shots") + 1]) : undefined;
if (shots) mkdirSync(shots, { recursive: true });
const pass = (what) => console.log(`ok   ${what}`);
const saves = makeSpellAimFixture();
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
  await page.pressUntil("enter", /Load Saved Game/);
  await page.press("l", /Load Which Game/);
  await page.press("b", /Area Cast View/);
  assert.equal(await chrome.evaluate("state.battlefield === undefined"), true, "no battlefield outside a fight");
  await page.press("up");
  if (/Locked/.test(await page.text())) await page.press("b");
  await page.pressUntil("enter", /Move View Aim Use Cast Quick Done/);
  await page.press("m");
  await chrome.until("the Move preview", "Boolean(state.movePreview) && !spellPreviewCanvas.hidden", 20);
  await chrome.until("the module", "Boolean(battlefieldModule)", 20);

  const before = { keys: keyCount(), sequence: await chrome.evaluate("state.sequence") };
  assert.equal(await chrome.evaluate("battlefieldPanel.hidden"), true, "off until chosen");
  await chrome.key("f6");
  await chrome.until("the battlefield", "!battlefieldPanel.hidden", 10);
  const field = JSON.parse(await chrome.evaluate("JSON.stringify(state.battlefield)"));
  const from = JSON.parse(await chrome.evaluate("JSON.stringify(state.movePreview.from)"));
  const current = field.combatants.filter(([, , , , , turn]) => turn);
  assert.equal(current.length, 1, "one combatant's turn");
  assert.deepEqual(current[0].slice(0, 2), from, "the current combatant stands where the game's Move starts");
  assert.equal(current[0][3], 1, "and is the party's");
  assert.ok(field.combatants.some(([, , , party]) => !party), "enemies are shown");
  assert.equal(field.map.length, field.width * field.height);
  assert.equal(await chrome.evaluate("spellPreviewCanvas.hidden"), false, "the Move preview stays");
  if (shots) await chrome.screenshot(join(shots, "battlefield.png"));
  assert.equal(await chrome.evaluate("localStorage.getItem('por.battlefield.v1')"), "on", "Settings remembers it");
  assert.equal(await chrome.evaluate("battlefieldSetting.checked"), true);
  await chrome.key("f6");
  await chrome.until("hidden", "battlefieldPanel.hidden", 10);
  assert.equal(keyCount(), before.keys, "F6 sent nothing to the game");
  assert.equal(await chrome.evaluate("state.sequence"), before.sequence, "and changed no frame");
  pass(`F6 shows ${field.combatants.length} combatants on the ${field.width} by ${field.height} arena; the turn's combatant is at the Move's square ${from}; nothing reached the game`);
} finally {
  await chrome.close().catch(() => {});
  server.kill();
  rmSync(saves, { recursive: true, force: true });
}
console.log("Verified the whole battlefield.");
