// node tools/web/check-ai-routing-fight.mjs [--evidence DIR]   (npm run verify:ai-routing)
//
// Routing for computer-run combatants (#403) in a real fight, in headless Chrome, through the game's own
// combat entry: the spell-aim fixture's fight loaded from its save, every party member put on Quick, with
// a fixed clock and POR_TRACE_ROUTE=1. In Enhanced the AI's steps follow routes (POR_AI_ROUTE lines, each
// a legal first step and its cost); in Classic the same fight runs with none, the game's own way. F10 at a
// combat menu changes no state and sends the game no key. With --evidence the traces and a screenshot of
// each run are written there.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { makeSpellAimFixture } from "../acceptance/spell-info-fixture.mjs";
import { gamePage, openChrome } from "./chrome-check.mjs";

const args = process.argv.slice(2);
const evidence = args.includes("--evidence") ? resolve(args[args.indexOf("--evidence") + 1]) : undefined;
if (evidence) mkdirSync(evidence, { recursive: true });
const combatMenu = /Move View Aim Use Cast Quick Done/;

/** One fight from the fixture's save in the given presentation, every member on Quick, until `rounds` menus or its end. */
async function fight(label, presentation, env = {}, limit = 400) {
  const saves = makeSpellAimFixture();
  const probe = createServer();
  await new Promise((done) => probe.listen(0, "127.0.0.1", done));
  const port = probe.address().port;
  await new Promise((done) => probe.close(done));
  let output = "", chrome;
  const server = spawn(process.execPath, ["--import", "tsx", "tools/browser-play.ts"], {
    env: { ...process.env, POR_PLAY_PORT: String(port), POR_SAVE_DIR: saves, POR_CLOCK: "fixed", POR_TRACE_KEYS: "1", POR_TRACE_ROUTE: "1", ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const keys = () => output.match(/^POR_KEY .*$/gm) ?? [];
  try {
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
    if (presentation === "classic") await chrome.key("f10");
    assert.equal(await chrome.evaluate("enhanced"), presentation === "enhanced", `the fight runs in ${presentation}`);
    await page.pressUntil("enter", /Load Saved Game/);
    await page.press("l", /Load Which Game/);
    await page.press("b", /Area Cast View/);
    await page.press("up");
    if (/Locked/.test(await page.text())) await page.press("b");
    await page.pressUntil("enter", combatMenu);
    let f10;
    if (presentation === "enhanced" && !env.POR_AI_ROUTING) {
      // F10 at a combat menu, there and back: the same screen, the same combatant, and no key sent.
      const before = { screen: await page.text(), keys: keys().length };
      await chrome.key("f10");
      await page.settle();
      await chrome.key("f10");
      await page.settle();
      f10 = { screen: await page.text(), keys: keys().length };
      assert.deepEqual(f10, before, "F10 there and back changes nothing and sends no key");
    }
    let quick = 0;
    for (let presses = 0; presses < limit; presses++) {
      const screen = await page.text();
      if (combatMenu.test(screen)) { await page.press("q"); quick++; }
      else if (!/Hitpoints|Move Left|AC \d/.test(screen) && quick) break;
      else await page.press("space");
      if ((output.match(/^POR_AI_ROUTE /gm) ?? []).length >= 12) break;
    }
    if (evidence) await chrome.screenshot(join(evidence, `fight-${label}.png`));
    const routes = (output.match(/^POR_AI_ROUTE .*$/gm) ?? []).map((line) => JSON.parse(line.slice(13)));
    return { routes, quick, keys: keys(), trace: output.split("\n").filter((line) => /^POR_(?:KEY|AI_)/.test(line)) };
  } finally {
    await chrome?.close().catch(() => {});
    server.kill();
    rmSync(saves, { recursive: true, force: true });
  }
}

const enhanced = await fight("enhanced", "enhanced");
for (const line of enhanced.trace.filter((line) => line.startsWith("POR_AI_"))) console.log(`     ${line}`);
console.log("ok   F10 there and back at a combat menu changes nothing and sends no key");
assert.ok(enhanced.routes.length > 0, `the AI's steps follow routes in Enhanced: ${enhanced.trace.slice(-10).join(" | ")}`);
for (const route of enhanced.routes) {
  assert.ok(Number.isInteger(route.direction) && route.direction >= 0 && route.direction < 8, JSON.stringify(route));
  if (route.cost !== undefined) assert.ok(route.cost >= 2, `a route costs at least one step's half-moves: ${JSON.stringify(route)}`);
}
// One combatant's steps in a row, along one route: each lands where the route's direction pointed, and
// spends a step's half-moves, 2 straight and 3 diagonal (nothing else moves during its turn).
const offsets = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];
let followed = 0;
for (const [index, route] of enhanced.routes.entries()) {
  const next = enhanced.routes[index + 1];
  if (!next || next.actor !== route.actor || next.cost === undefined || route.cost === undefined || `${next.to}` !== `${route.to}`) continue;
  const [dx, dy] = offsets[route.direction];
  if (`${next.from}` !== `${[route.from[0] + dx, route.from[1] + dy]}`) { console.log(`     the game stepped elsewhere: ${JSON.stringify([route, next])}`); continue; }
  assert.equal(route.cost - next.cost, dx && dy ? 3 : 2, `a step costs the game's half-moves: ${JSON.stringify([route, next])}`);
  followed++;
}
assert.ok(followed > 0, "the trace follows a combatant along its route");
console.log(`ok   ${followed} steps along a route each cost 2 half-moves straight and 3 diagonal`);
console.log(`ok   Enhanced: ${enhanced.routes.length} AI steps took a route's first step (${enhanced.quick} members on Quick)`);
// The baseline: Classic where this installation has the original's data, else routing turned off.
const original = process.env.POR_GAME_SOURCE === "original";
// It gets as many presses as the Enhanced fight took, so the two traces cover the same stretch.
const presses = enhanced.keys.length;
const classic = original ? await fight("classic", "classic", {}, presses) : await fight("routing-off", "enhanced", { POR_AI_ROUTING: "off" }, presses);
assert.equal(classic.routes.length, 0, "the baseline runs the game's own steps");
console.log(`ok   ${original ? "Classic" : "POR_AI_ROUTING=off"}: the same fight's AI steps are the game's own (no route asked, ${classic.keys.length} keys)`);
if (evidence) {
  writeFileSync(join(evidence, "trace-enhanced.txt"), enhanced.trace.join("\n") + "\n");
  writeFileSync(join(evidence, "trace-baseline.txt"), classic.trace.join("\n") + "\n");
}
console.log("Verified AI routing in a real fight in Chrome.");
