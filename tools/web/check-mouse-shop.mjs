// node tools/web/check-mouse-shop.mjs [--shots DIR]   (npm run verify:mouse-shop)
//
// A shop by mouse alone (#514), in headless Chrome. The runner walks a new party to New Phlan's silver
// shop door and saves to slot A (the route check-shop-equipment.mjs walks). From the start menu every
// step is then a click: Load Saved Game, A, the 3D view's thirds to face the shop and step in, the
// greeting, Pool, Buy, the Silver Dagger's row of the stock list (a click highlights it with the game's own End
// or Home), Buy for that row; Exit, View and Items show the buyer carries it; Exit and No back out. Each click must send exactly the key it stands for (the
// runner's POR_KEY trace), and no other key reaches the game.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { addReadyMadeParty, beginAdventuring, exploring, startGame } from "../acceptance/harness.mjs";
import { gamePage, openChrome } from "./chrome-check.mjs";
import { mouseClicks } from "./mouse-clicks.mjs";

const args = process.argv.slice(2);
const shots = args.includes("--shots") ? resolve(args[args.indexOf("--shots") + 1]) : undefined;
if (shots) mkdirSync(shots, { recursive: true });
const pass = (what) => console.log(`ok   ${what}`);
const work = mkdtempSync(join(tmpdir(), "por-mouse-shop-"));
const saves = join(work, "saves");
mkdirSync(saves);
const game = await startGame({ seconds: 420, saves });
try {
  await addReadyMadeParty(game);
  await beginAdventuring(game);
  await game.walk("EENNEEESEESSSSSSSSSEEENN");
  await game.walk("NE");
  await game.press("e", /Camp:/);
  await game.press("s", /Save Which Game/);
  await game.press("a", /Quit TO DOS Yes No/i);
} finally { game.close(); }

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
const { keys, click, clickWord, word, rowOf, sent } = mouseClicks(chrome, () => output);
const commandRow = () => chrome.evaluate("commandRow()");
const shopMenu = /^Buy View .*Appraise Exit\s*$/;
try {
  await chrome.until("first frame", "typeof state === 'object' && state.sequence > 0 && state.ready", 240);
  const page = gamePage(chrome);
  await page.settle(240);
  await chrome.until("publisher finishes", "!publisherSplashUp()", 40);
  await chrome.until("the mouse module", "Boolean(mousePlay)", 20);
  let text = await page.text();
  for (let presses = 0; !/Load Saved Game/.test(text) && presses < 12; presses++) text = await page.press("enter");
  const start = keys().length;
  const [loadColumn, loadRow] = await rowOf("/Load Saved Game/");
  await click(loadColumn + 3, loadRow, ["l"]);
  await chrome.until("Load Which Game", "/Load Which Game/.test(commandRow())", 20);
  await clickWord("A");
  await chrome.until("exploring", "/Cast View Encamp Search Look$/.test(commandRow())", 60);
  await page.settle();
  // Face south (facing 4) with the right third of the 3D view, then step in with its middle.
  for (let turns = 0; turns < 4 && (await chrome.evaluate("state.exploration?.facing")) !== 4; turns++) await click(13, 8, ["right"]);
  assert.equal(await chrome.evaluate("state.exploration?.facing"), 4, "the party faces the shop");
  await click(8, 8, ["up"]);
  for (let steps = 0; steps < 8 && !shopMenu.test(await commandRow()); steps++) {
    await page.settle();
    const row = await commandRow();
    if (/to continue\s*$/i.test(row)) await click(20, 10, ["enter"]);
    else if (await word("Yes")) await clickWord("Yes");
    else throw new Error(`a screen with nothing to click: ${row}`);
  }
  assert.match(await commandRow(), shopMenu, "the shop's menu");
  pass("Load, A, the turns and the step into the shop, and its greeting, each by a click");
  // Pool the party's money first (the game's own Pool), so the buyer can pay.
  await clickWord("Pool");
  await page.settle();
  await chrome.until("the shop's menu", `${shopMenu}.test(commandRow())`, 20);
  await clickWord("Buy");
  await chrome.until("the stock", "Boolean(mousePlay.highlightedList(state.text))", 20);
  const list = JSON.parse(await chrome.evaluate("JSON.stringify(mousePlay.highlightedList(state.text))"));
  const rowText = (row) => chrome.evaluate(`(() => { const chars = Array(40).fill(" "); for (const [cell, c] of state.text) if (Math.floor(cell / 40) === ${row}) chars[cell % 40] = String.fromCharCode(c); return chars.join("").trim(); })()`);
  // A row the buyer can pay for: the Silver Dagger (20), highlighted with the game's own End or Home.
  let target = list.top;
  while (target < list.bottom && !/Silver Dagger/.test(await rowText(target))) target++;
  const steps = target - list.selected;
  await click(list.column + 2, target, Array(Math.abs(steps)).fill(steps > 0 ? "end" : "home"));
  const picked = await rowText(target);
  assert.equal(JSON.parse(await chrome.evaluate("JSON.stringify(mousePlay.highlightedList(state.text))")).selected, target, "the clicked row is highlighted");
  if (shots) await chrome.screenshot(join(shots, "mouse-shop-buy.png"));
  await clickWord("Buy");
  await page.settle();
  pass(`Buy, a click on "${picked}" (${Math.abs(steps)} steps), and Buy`);
  // The buyer now carries it: Exit to the shop's menu, View, Items, all by clicks.
  await clickWord("Exit");
  await chrome.until("the shop's menu", `${shopMenu}.test(commandRow())`, 20);
  await clickWord("View");
  await page.settle();
  await clickWord("Items");
  await page.settle();
  assert.match(await page.text(), /Silver Dagger/, "the buyer's Items list the Silver Dagger");
  if (shots) await chrome.screenshot(join(shots, "mouse-shop-items.png"));
  pass("Exit, View and Items by clicks: the buyer carries the Silver Dagger");
  for (let exits = 0; exits < 6 && !/Cast View Encamp Search Look$/.test(await commandRow()); exits++) {
    await page.settle();
    if (/to continue\s*$/i.test(await commandRow())) await click(20, 10, ["enter"]);
    // Out of the shop the greeting asks again; No leaves.
    else if (await word("No")) await clickWord("No");
    else await clickWord("Exit");
  }
  assert.match(await commandRow(), /Cast View Encamp Search Look$/, "Exit leads back out to the street");
  assert.deepEqual(keys().slice(start), sent, "every key the game took was a click's");
  pass(`${sent.length} keys from clicks, and no other key`);
  console.log("Verified a shop visited by mouse alone.");
} finally {
  await chrome.close().catch(() => {});
  server.kill();
  rmSync(work, { recursive: true, force: true });
}
