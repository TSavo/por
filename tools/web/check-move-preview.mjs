// node tools/web/check-move-preview.mjs [--shots DIR]   (npm run verify:move-preview)
//
// Combat movement preview (#408) in headless Chrome, from the spell-aim fixture's fight: at a party
// member's Move the battlefield shows the reachable squares and the line under it; selecting a square three
// steps away walks there with one native step key per square of the previewed route. Then, from the same
// save and seed in a fresh game, pressing those same step keys by hand ends in the same place, with the
// same moves left and the same screen: a walk is exactly the player's own keys (#408's acceptance).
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
let saves, server, output = "", chrome;

/** A fresh game from the spell-aim fixture, at the first party member's Move. */
async function toMove() {
  saves = makeSpellAimFixture();
  const probe = createServer();
  await new Promise((done) => probe.listen(0, "127.0.0.1", done));
  const port = probe.address().port;
  await new Promise((done) => probe.close(done));
  output = "";
  server = spawn(process.execPath, ["--import", "tsx", "tools/browser-play.ts"], {
    env: { ...process.env, POR_PLAY_PORT: String(port), POR_SAVE_DIR: saves, POR_CLOCK: "fixed", POR_TRACE_KEYS: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const url = await new Promise((found, failed) => {
    server.stdout.on("data", (chunk) => { output += chunk; const match = output.match(/http:\/\/127\.0\.0\.1:\d+/); if (match) found(match[0]); });
    server.stderr.on("data", (chunk) => { output += chunk; });
    server.on("exit", (code) => failed(new Error(`Server exited ${code}: ${output}`)));
  });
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
  return page;
}

async function closeGame() {
  await chrome?.close().catch(() => {});
  server?.kill();
  if (saves) rmSync(saves, { recursive: true, force: true });
  chrome = undefined;
}

/** Where the walk left the game: the combatant's square, its moves, and the screen's words. */
async function outcome(page) {
  await page.settle();
  return { preview: JSON.parse(await chrome.evaluate("JSON.stringify(state.movePreview ? [state.movePreview.from, state.movePreview.moves] : null)")), screen: await page.text() };
}

try {
  const page = await toMove();
  const atMove = output.match(/^POR_KEY .*$/gm)?.length ?? 0;
  const preview = JSON.parse(await chrome.evaluate("JSON.stringify(state.movePreview)"));
  assert.ok(preview.cells.length > 0);
  assert.match(await chrome.evaluate("spellSummary.textContent"), /^Reachable this turn: \d+ squares · Select one, or G to choose with the keys, to walk there step by step · Leaving an enemy still draws its free attack$/);
  console.log(`ok   Move shows ${preview.cells.length} reachable squares with ${preview.moves} half-moves`);
  if (shots) await chrome.screenshot(join(shots, "combat-move-reachable.png"));
  // From the keyboard: G puts a cursor on the combatant, the step keys move it without moving anyone, and
  // Enter walks to it with one native step key per square of the previewed route.
  {
    const inView = ([x, y]) => x >= preview.viewportOrigin[0] && y >= preview.viewportOrigin[1] && x < preview.viewportOrigin[0] + 7 && y < preview.viewportOrigin[1] + 7;
    const via = new Map(preview.cells.map(([x, y], index) => [`${x},${y}`, preview.via[index]]));
    const routeOf = (square) => { const route = [square]; while (`${route[0]}` !== `${preview.from}`) route.unshift(via.get(`${route[0]}`)); return route; };
    const target = preview.cells.filter(inView).map((square) => ({ square, route: routeOf(square) })).find(({ route }) => route.length === 3);
    assert.ok(target, "a square two steps away is in view");
    const before = output.match(/^POR_KEY .*$/gm)?.length ?? 0;
    await chrome.key("g");
    await chrome.until("the cursor", "Boolean(moveCursor)", 5);
    assert.match(await chrome.evaluate("spellSummary.textContent"), /^Go to: /);
    const [dx, dy] = [target.square[0] - preview.from[0], target.square[1] - preview.from[1]];
    for (let i = 0; i < Math.abs(dx); i++) await chrome.key(dx > 0 ? "right" : "left");
    for (let i = 0; i < Math.abs(dy); i++) await chrome.key(dy > 0 ? "down" : "up");
    assert.equal(await chrome.evaluate("`${moveCursor}`"), `${target.square}`, "the step keys move the cursor");
    assert.equal(output.match(/^POR_KEY .*$/gm)?.length ?? 0, before, "the cursor's keys never reach the game");
    if (shots) await chrome.screenshot(join(shots, "combat-move-go-to.png"));
    await chrome.key("enter");
    await chrome.until("the walk to the cursor", `!walking && !moveCursor && \`\${state.movePreview?.from}\` === "${target.square}"`, 60);
    const keys = (output.match(/^POR_KEY .*$/gm) ?? []).slice(before);
    assert.equal(keys.length, 2, `one key per step: ${keys.join(" ")}`);
    console.log(`ok   G, the step keys and Enter walked to ${target.square} in ${keys.length} native steps`);
  }
  // The battlefield redraws after the walk; select the next square once the preview is back on it.
  await page.settle();
  await chrome.until("the preview after the walk", "Boolean(state.movePreview) && !spellPreviewCanvas.hidden", 20);
  Object.assign(preview, JSON.parse(await chrome.evaluate("JSON.stringify(state.movePreview)")));
  // Select a square three or more steps away inside the battlefield: the page walks there one native step
  // at a time, each step landing on the next square of the previewed route.
  const inView = ([x, y]) => x >= preview.viewportOrigin[0] && y >= preview.viewportOrigin[1] && x < preview.viewportOrigin[0] + 7 && y < preview.viewportOrigin[1] + 7;
  const via = new Map(preview.cells.map(([x, y], index) => [`${x},${y}`, preview.via[index]]));
  const routeOf = (square) => { const route = [square]; while (`${route[0]}` !== `${preview.from}`) route.unshift(via.get(`${route[0]}`)); return route; };
  const target = preview.cells.filter(inView).map((square) => ({ square, route: routeOf(square) }))
    .filter(({ route }) => route.length >= 4).sort((a, b) => a.route.length - b.route.length)[0];
  assert.ok(target, "a square three steps away is in view");
  const steps = output.match(/^POR_KEY .*$/gm)?.length ?? 0;
  await chrome.evaluate(`(() => {
    const canvas = document.querySelector("#spell-preview-cells"), box = canvas.getBoundingClientRect();
    const column = ${target.square[0] - preview.viewportOrigin[0]} + .5, row = ${target.square[1] - preview.viewportOrigin[1]} + .5;
    canvas.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: box.left + column * 24 / 176 * box.width, clientY: box.top + row * 24 / 176 * box.height }));
  })()`);
  await chrome.until("the walk to the square", `!walking && \`\${state.movePreview?.from}\` === "${target.square}" || !walking && !state.movePreview`, 60);
  const keys = (output.match(/^POR_KEY .*$/gm) ?? []).slice(steps);
  assert.equal(keys.length, target.route.length - 1, `one key per step: ${keys.join(" ")}`);
  const after = JSON.parse(await chrome.evaluate("JSON.stringify(state.movePreview ?? null)"));
  if (after) assert.deepEqual(after.from, target.square, "the walk ends on the selected square");
  console.log(`ok   selecting ${target.square} walked ${keys.length} native steps along the previewed route`);
  if (shots) await chrome.screenshot(join(shots, "combat-move-after-walk.png"));

  // The same keys pressed by hand, in a fresh game from the same save and seed, end the same way.
  const walked = (output.match(/^POR_KEY .*$/gm) ?? []).slice(atMove)
    .filter((line) => !/ (?:discarded|dropped|swallowed)/.test(line)).map((line) => JSON.parse(/^POR_KEY (".*?")/.exec(line)[1]));
  const expected = await outcome(page);
  await closeGame();
  const again = await toMove();
  for (const key of walked) {
    await chrome.key(key);
    await again.settle();
  }
  assert.deepEqual(await outcome(again), expected, `pressing ${walked.join(" ")} by hand ends as the walks did`);
  console.log(`ok   pressing the same ${walked.length} keys by hand from the same save ends on the same square, moves and screen`);

  // Beyond the view: the cursor goes on past the 7 by 7 squares to a square the preview lists outside
  // them, rides the view's edge with the line saying how far out it is, and Enter walks there.
  await closeGame();
  const far = await toMove();
  const wide = JSON.parse(await chrome.evaluate("JSON.stringify(state.movePreview)"));
  const outside = ([x, y]) => x < wide.viewportOrigin[0] || y < wide.viewportOrigin[1] || x >= wide.viewportOrigin[0] + 7 || y >= wide.viewportOrigin[1] + 7;
  const beyond = wide.cells.filter(outside).sort((a, b) => Math.max(Math.abs(a[0] - wide.from[0]), Math.abs(a[1] - wide.from[1])) -
    Math.max(Math.abs(b[0] - wide.from[0]), Math.abs(b[1] - wide.from[1])))[0];
  assert.ok(beyond, `the preview lists a reachable square outside the view (${wide.cells.length} squares, view from ${wide.viewportOrigin})`);
  const quiet = output.match(/^POR_KEY .*$/gm)?.length ?? 0;
  await chrome.key("g");
  await chrome.until("the cursor", "Boolean(moveCursor)", 5);
  const [bx, by] = [beyond[0] - wide.from[0], beyond[1] - wide.from[1]];
  for (let i = 0; i < Math.abs(bx); i++) await chrome.key(bx > 0 ? "right" : "left");
  for (let i = 0; i < Math.abs(by); i++) await chrome.key(by > 0 ? "down" : "up");
  assert.equal(await chrome.evaluate("`${moveCursor}`"), `${beyond}`, "the cursor leaves the view");
  assert.match(await chrome.evaluate("spellSummary.textContent"), /^Go to: \d+ (?:north|south|east|west)(?: and \d+ (?:east|west))? beyond the view, the step keys choose a square/);
  assert.equal(output.match(/^POR_KEY .*$/gm)?.length ?? 0, quiet, "no key reached the game");
  if (shots) await chrome.screenshot(join(shots, "combat-move-beyond-view.png"));
  await chrome.key("enter");
  await chrome.until("the walk beyond the view", `!walking && !moveCursor && (\`\${state.movePreview?.from}\` === "${beyond}" || !state.movePreview)`, 60);
  await far.settle();
  const arrived = JSON.parse(await chrome.evaluate("JSON.stringify(state.movePreview?.from ?? null)"));
  if (arrived) assert.deepEqual(arrived, beyond, "the walk ends on the square beyond the first view");
  console.log(`ok   the cursor went ${await chrome.evaluate("JSON.stringify(beyondView(" + JSON.stringify(wide) + ", " + JSON.stringify(beyond) + "))")} beyond the view and Enter walked to ${beyond}`);
} catch (error) {
  console.log(output.split("\n").filter((line) => /POR_KEY|rror/.test(line)).slice(-20).join("\n"));
  console.log(await chrome?.evaluate("JSON.stringify({ preview: state.movePreview, walking: Boolean(walking), hidden: spellPreviewCanvas.hidden, menu: gameMenuText() })").catch(() => ""));
  throw error;
} finally {
  await closeGame();
}
console.log("Verified the combat movement preview in Chrome.");
