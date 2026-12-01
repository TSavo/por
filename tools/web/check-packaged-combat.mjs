// POR_PACKAGED_APP=<staged Electron executable> xvfb-run node tools/web/check-packaged-combat.mjs
//
// Combat's newer Enhanced features in the packaged game (the staged Electron app, its por:// page and
// engine worker), from the spell-aim fight imported as slot B, with the engine's route trace on
// (POR_TRACE_ROUTE=1, POR_TRACE_KEYS=1, added to the worker's settings). Requires:
//   - F10 there and back at a combat menu sends the game no key and leaves the same screen (#403);
//   - Move: selecting a square three or more steps away starts a walk, Escape stops it after whole
//     native steps on the previewed route, and the game never receives the Escape (#408);
//   - with every member on Quick, the computer-run combatants' steps follow routes: POR_AI_ROUTE lines,
//     each step along one route spending 2 half-moves straight and 3 diagonal (#403).
// Evidence (screenshots, the trace) goes to POR_QA_OUTPUT (out/packaged-combat).
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { makeSpellAimFixture } from "../acceptance/spell-info-fixture.mjs";
import { openPackagedGame } from "./packaged-game.mjs";

const output = resolve(process.env.POR_QA_OUTPUT ?? "out/packaged-combat");
mkdirSync(output, { recursive: true });
const saves = mkdtempSync(join(tmpdir(), "por-packaged-combat-"));
copyFileSync(join(makeSpellAimFixture(), "B.json"), join(saves, "B.json"));
const combatMenu = /Move View Aim Use Cast Quick Done/;
const offsets = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];

const game = await openPackagedGame({ saves, env: { POR_TRACE_ROUTE: "1", POR_TRACE_KEYS: "1" } });
const { chrome, page } = game;
const keys = () => game.lines(/^POR_KEY /);
try {
  await game.loadSlot("b", /Area Cast View/);
  await page.press("up");
  if (/Locked/.test(await page.text())) await page.press("b");
  await page.pressUntil("enter", combatMenu);

  // F10 there and back at a combat menu.
  const before = { screen: await page.text(), keys: (await keys()).length };
  await chrome.key("f10");
  await page.settle();
  await chrome.key("f10");
  await page.settle();
  assert.deepEqual({ screen: await page.text(), keys: (await keys()).length }, before, "F10 there and back changes nothing and sends no key");
  console.log("ok   F10 there and back at a combat menu changes nothing and sends no key");

  // Move, a walk, and Escape partway.
  await page.press("m");
  await chrome.until("the reachable squares", "Boolean(state.movePreview) && !spellPreviewCanvas.hidden", 20);
  const field = JSON.parse(await chrome.evaluate("JSON.stringify(state.movePreview)"));
  const via = new Map(field.cells.map(([x, y], index) => [`${x},${y}`, field.via[index]]));
  const routeOf = (square) => { const route = [square]; while (`${route[0]}` !== `${field.from}`) route.unshift(via.get(`${route[0]}`)); return route; };
  const inView = ([x, y]) => x >= field.viewportOrigin[0] && y >= field.viewportOrigin[1] && x < field.viewportOrigin[0] + 7 && y < field.viewportOrigin[1] + 7;
  const longest = field.cells.filter(inView).map(routeOf).sort((a, b) => b.length - a.length)[0];
  assert.ok(longest.length >= 4, `a walk of three or more steps in view: ${longest.join(" ")}`);
  const start = (await keys()).length;
  await chrome.evaluate(`(() => {
    const canvas = document.querySelector("#spell-preview-cells"), box = canvas.getBoundingClientRect();
    const column = ${longest.at(-1)[0] - field.viewportOrigin[0]} + .5, row = ${longest.at(-1)[1] - field.viewportOrigin[1]} + .5;
    canvas.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: box.left + column * 24 / 176 * box.width, clientY: box.top + row * 24 / 176 * box.height }));
  })()`);
  for (let i = 0; i < 400 && (await keys()).length === start; i++) await new Promise((done) => setTimeout(done, 25));
  await chrome.key("escape");
  await chrome.until("the walk stops", "!walking", 30);
  await page.settle();
  const walked = (await keys()).slice(start);
  assert.ok(walked.length >= 1 && walked.length < longest.length - 1, `Escape stopped the walk partway: ${walked.join(" ")}`);
  assert.ok(walked.every((line) => !/"escape"/.test(line)), `Escape never reached the game: ${walked.join(" ")}`);
  await chrome.until("the preview after Escape", "Boolean(state.movePreview) && !spellPreviewCanvas.hidden", 20);
  assert.deepEqual(JSON.parse(await chrome.evaluate("JSON.stringify(state.movePreview.from)")), longest[walked.length], "one square of the route per key");
  await chrome.screenshot(join(output, "move-escape.png"));
  console.log(`ok   Move: Escape stopped a walk after ${walked.length} of ${longest.length - 1} native steps, still at Move`);

  // Everyone on Quick: the fight runs by itself, and the AI's steps follow routes.
  await chrome.key("escape");
  for (let polls = 0; polls < 600 && (await game.lines(/^POR_AI_ROUTE /)).length < 12; polls++) {
    const shown = await page.text();
    if (combatMenu.test(shown)) await page.press("q");
    else if (/Continue Battle/.test(shown)) await chrome.key("y");
    else if (/Press <?enter/i.test(shown)) await chrome.key("enter");
    await new Promise((done) => setTimeout(done, 250));
  }
  await chrome.screenshot(join(output, "quick-fight.png"));
  const trace = await game.lines(/^POR_(?:AI_|KEY )/);
  writeFileSync(join(output, "trace.txt"), trace.join("\n") + "\n");
  const routes = trace.filter((line) => line.startsWith("POR_AI_ROUTE ")).map((line) => JSON.parse(line.slice(13)));
  assert.ok(routes.length > 0, "the AI's steps follow routes");
  let followed = 0;
  for (const [index, route] of routes.entries()) {
    const next = routes[index + 1];
    if (!next || next.actor !== route.actor || next.cost === undefined || route.cost === undefined || `${next.to}` !== `${route.to}`) continue;
    const [dx, dy] = offsets[route.direction];
    if (`${next.from}` !== `${[route.from[0] + dx, route.from[1] + dy]}`) continue;
    assert.equal(route.cost - next.cost, dx && dy ? 3 : 2, `a step costs the game's half-moves: ${JSON.stringify([route, next])}`);
    followed++;
  }
  console.log(`ok   Quick: ${routes.length} AI steps took a route's first step; ${followed} steps along a route cost the game's half-moves`);
  console.log("Verified combat's Enhanced features in the packaged game.");
} finally {
  await game.close();
}
