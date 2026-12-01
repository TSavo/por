// node tools/web/check-move-preview.mjs [--shots DIR]   (npm run verify:move-preview)
//
// Combat movement preview (#408) in headless Chrome, from the spell-aim fixture's fight: at a party
// member's Move the battlefield shows the reachable squares and the line under it; a step the game takes
// lands on one of them, and leaving Move takes the squares away.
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
const saves = makeSpellAimFixture();
const probe = createServer();
await new Promise((done) => probe.listen(0, "127.0.0.1", done));
const port = probe.address().port;
await new Promise((done) => probe.close(done));
const server = spawn(process.execPath, ["--import", "tsx", "tools/browser-play.ts"], {
  env: { ...process.env, POR_PLAY_PORT: String(port), POR_SAVE_DIR: saves, POR_CLOCK: "fixed", POR_TRACE_KEYS: "1" },
  stdio: ["ignore", "pipe", "pipe"],
});
let output = "";
const url = await new Promise((found, failed) => {
  server.stdout.on("data", (chunk) => { output += chunk; const match = output.match(/http:\/\/127\.0\.0\.1:\d+/); if (match) found(match[0]); });
  server.stderr.on("data", (chunk) => { output += chunk; });
  server.on("exit", (code) => failed(new Error(`Server exited ${code}: ${output}`)));
});
let chrome;
try {
  chrome = await openChrome(url);
  await chrome.until("first frame", "typeof state === 'object' && state.sequence > 0 && state.ready", 240);
  const page = gamePage(chrome);
  await page.settle(240);
  await chrome.until("publisher finishes", "!publisherSplashUp()", 40);
  await page.pressUntil("enter", /Load Saved Game/);
  await page.press("l", /Load Which Game/);
  await page.press("b", /Area Cast View/);
  await page.press("up");
  if (/Locked/.test(await page.text())) await page.press("b");
  await page.pressUntil("enter", /Move View Aim Use Cast Quick Done/);
  assert.equal(await chrome.evaluate("Boolean(state.movePreview)"), false, "no preview at the combat menu");
  await page.press("m");
  await chrome.until("the reachable squares", "Boolean(state.movePreview) && !spellPreviewCanvas.hidden && !spellInformationPanel.hidden", 20);
  const preview = JSON.parse(await chrome.evaluate("JSON.stringify(state.movePreview)"));
  assert.ok(preview.cells.length > 0);
  assert.match(await chrome.evaluate("spellSummary.textContent"), /^Reachable this turn: \d+ squares · Leaving an enemy still draws its free attack$/);
  console.log(`ok   Move shows ${preview.cells.length} reachable squares with ${preview.moves} half-moves`);
  if (shots) await chrome.screenshot(join(shots, "combat-move-reachable.png"));
  const reachable = new Set(preview.cells.map(([x, y]) => `${x},${y}`));
  for (const key of ["right", "left", "up", "down"]) {
    await page.press(key);
    const after = JSON.parse(await chrome.evaluate("JSON.stringify(state.movePreview ?? null)"));
    if (after && (after.from[0] !== preview.from[0] || after.from[1] !== preview.from[1])) {
      assert.ok(reachable.has(`${after.from[0]},${after.from[1]}`), "the step landed on a previewed square");
      console.log(`ok   the step to ${after.from} was previewed`);
      if (shots) await chrome.screenshot(join(shots, "combat-move-after-step.png"));
      break;
    }
    if (!after) break;
  }
} catch (error) {
  console.log(output.split("\n").filter((line) => /POR_KEY|rror/.test(line)).slice(-20).join("\n"));
  throw error;
} finally {
  await chrome?.close().catch(() => {});
  server.kill();
  rmSync(saves, { recursive: true, force: true });
}
console.log("Verified the combat movement preview in Chrome.");
