// node tools/web/check-move-cloud.mjs [--shots DIR]   (npm run verify:move-cloud-page)
//
// Clouds in the combat movement preview (#408) in headless Chrome, from the spell-aim fixture with every
// member holding Stinking Cloud: the first caster casts it with the game's own Cast, Aim, Next and Target,
// at an enemy in range whose cloud covers a free square. At a later party member's Move the page tints
// the cloud's reachable squares yellow, all of them squares the cast covered, and the line under the
// battlefield counts them.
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
const saves = makeSpellAimFixture(34);
const probe = createServer();
await new Promise((done) => probe.listen(0, "127.0.0.1", done));
const port = probe.address().port;
await new Promise((done) => probe.close(done));
let output = "";
const server = spawn(process.execPath, ["--import", "tsx", "tools/browser-play.ts"], {
  env: { ...process.env, POR_PLAY_PORT: String(port), POR_SAVE_DIR: saves, POR_CLOCK: "fixed" },
  stdio: ["ignore", "pipe", "pipe"],
});
const url = await new Promise((found, failed) => {
  server.stdout.on("data", (chunk) => { output += chunk; const match = output.match(/http:\/\/127\.0\.0\.1:\d+/); if (match) found(match[0]); });
  server.stderr.on("data", (chunk) => { output += chunk; });
  server.on("exit", (code) => failed(new Error(`Server exited ${code}: ${output}`)));
});
const chrome = await openChrome(url);
try {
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
  const menu = async () => (await page.text()).trim().split("\n").at(-1) ?? "";
  // The highlighted row of the list on screen (the game's own highlight), as text.
  const highlighted = `(() => { const list = mousePlay?.highlightedList(state.text); if (!list) return "";
    const cells = Array(40).fill(" "); for (const [cell, c] of state.text) if (Math.floor(cell / 40) === list.selected) cells[cell % 40] = String.fromCharCode(c);
    return cells.join("").trim(); })()`;
  const freeSquares = `(() => { const field = state.battlefield, cells = state.spellPreview?.cells ?? [];
    if (!field) return 0; return cells.filter(([x, y]) => !"# ".includes(field.map[y * field.width + x]) &&
      !field.combatants.some(([cx, cy]) => cx === x && cy === y)).length; })()`;
  const delayed = new Set();
  let covered, clouds;
  for (let turn = 0; turn < 60 && !clouds; turn++) {
    const line = await menu();
    if (process.env.POR_CHECK_TRACE) console.error(`[${turn}] ${line}`);
    if (/Aim:/.test(line)) {
      // As at the runner (verify-move-cloud-fight.mjs): Next to an enemy in range whose cloud covers a
      // free floor square, since a cloud wholly on combatants' squares leaves nothing to mark.
      const fits = async () => /\bTarget\b/.test(await menu()) && await chrome.evaluate(freeSquares) > 0;
      for (let next = 0; next < 12 && !await fits(); next++) await page.press("n");
      // None fits: the game's Manual aim, its cursor moved square by square with the step keys until the
      // cloud covers a free square within reach of a Target.
      if (!await fits()) {
        for (let next = 0; next < 12 && !/\bTarget\b/.test(await menu()); next++) await page.press("n");
        await page.press("m");
        for (const key of ["down", "down", "left", "down", "left", "up", "up", "up", "up", "right", "right", "right", "right"]) {
          if (await fits()) break;
          await page.press(key);
        }
      }
      if (process.env.POR_CHECK_TRACE) console.error(`  aim: ${await menu()} free ${await chrome.evaluate(freeSquares)}`);
      assert.ok(await fits(), "a Target whose cloud covers a free square");
      covered = JSON.parse(await chrome.evaluate("JSON.stringify(state.spellPreview?.cells ?? [])")).map((cell) => `${cell}`);
      await page.press("t");
    } else if (/Choose Spell: Cast/.test(line)) {
      for (let presses = 0; presses < 12 && !/^Stinking Cloud/.test(await chrome.evaluate(highlighted)); presses++) await page.press("down");
      assert.match(await chrome.evaluate(highlighted), /^Stinking Cloud/, "Stinking Cloud is highlighted");
      await page.press("enter");
    } else if (/Move View Aim/.test(line)) {
      if (!covered) { await page.press("c"); continue; }
      await page.press("m");
      await chrome.until("the reachable squares", "Boolean(state.movePreview)", 20);
      const preview = JSON.parse(await chrome.evaluate("JSON.stringify(state.movePreview)"));
      if (process.env.POR_CHECK_TRACE) console.error(`  reach ${preview.cells.length} from ${preview.from}, clouds ${JSON.stringify(preview.clouds)}, covered ${covered.join(" ")}`);
      if (preview.clouds?.length) { clouds = preview.clouds.map((cell) => `${cell}`); break; }
      await page.press("escape");
      await page.press("d");
      if (/Guard/.test(await menu())) await page.press("g");
    } else if (/Delay Quit Speed Exit$/.test(line)) {
      // No Guard (no melee weapon): Delay once, then let the game play that member (Quick).
      const who = line.split(" Hitpoints")[0];
      if (!delayed.has(who)) { delayed.add(who); await page.press("d"); } else { await page.press("e"); await page.press("q"); }
    }
    else if (/Continue Battle/.test(line)) break;
    else await page.press("enter");
  }
  assert.ok(covered?.length, "a party member cast Stinking Cloud with the game's own Aim");
  assert.ok(clouds, "a later party member's Move marks cloud squares");
  for (const cell of clouds) assert.ok(covered.includes(cell), `${cell} is a square the cast covered (${covered.join(" ")})`);
  await chrome.until("the battlefield's tint", "!spellPreviewCanvas.hidden && !spellInformationPanel.hidden", 10);
  const summary = await chrome.evaluate("spellSummary.textContent");
  assert.match(summary, new RegExp(`· ${clouds.length} in a cloud, marked yellow; routes keep out of clouds where they can ·`));
  // The canvas draws each cloud square's edge in the cloud's yellow (230,215,90), not the reachable green.
  const yellow = await chrome.evaluate(`(() => { const preview = state.movePreview; const [ox, oy] = preview.viewportOrigin;
    const context = spellPreviewCanvas.getContext("2d");
    return preview.clouds.filter(([x, y]) => x >= ox && y >= oy && x < ox + 7 && y < oy + 7).map(([x, y]) => {
      const [r, g, b] = context.getImageData((x - ox) * 24, (y - oy) * 24 + 12, 1, 1).data;
      return r > 180 && r > b + 80; }); })()`);
  assert.ok(yellow.every(Boolean), `every cloud square in view is drawn yellow (${yellow})`);
  console.log(`ok   Move marks ${clouds.length} cloud squares, all from the cast; the line says so: ${summary}`);
  console.log(`     ${yellow.length} of them in view, each drawn yellow on the battlefield`);
  if (shots) await chrome.screenshot(join(shots, "combat-move-cloud.png"));
  console.log("Verified the cloud squares at Move in Chrome.");
} finally {
  await chrome.close().catch(() => {});
  server.kill();
  rmSync(saves, { recursive: true, force: true });
}
