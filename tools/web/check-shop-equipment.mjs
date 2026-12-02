// node tools/web/check-shop-equipment.mjs [--shots DIR]   (npm run verify:shop-equipment)
//
// Equipment information at a shop's Buy list (#407), first with the runner and a new party, then in
// headless Chrome. The new party walks to New Phlan's silver shop by day; at its door the game is saved
// to slot A. Requires:
//   - at Buy, each highlighted weapon and armor has the line the game's own kind table gives, for the
//     buyer (the character the shop menu has selected), beside what that buyer has readied of its kind;
//   - switching the buyer at the shop menu (the game's own roster choice) switches the line;
//   - shop goods show only their kind's rules, never an identified bonus;
//   - in Chrome, from slot A, the line shows in the game font under the stock list;
//   - the buyer is named over the list, and U (next bUyer) switches it through the game's own shop menu;
//   - a weapon's or shield's line names the buyer's readied things that take hands.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { addReadyMadeParty, beginAdventuring, exploring, startGame } from "../acceptance/harness.mjs";
import { gamePage, openChrome } from "./chrome-check.mjs";

const args = process.argv.slice(2);
const shots = args.includes("--shots") ? resolve(args[args.indexOf("--shots") + 1]) : undefined;
if (shots) mkdirSync(shots, { recursive: true });
const work = mkdtempSync(join(tmpdir(), "por-check-shop-"));
const saves = join(work, "saves");
mkdirSync(saves);
const log = (line) => console.log(line);
const shopMenu = /Buy View Pool Appraise Exit\s*$/;
const buyMenu = /Items: Buy (?:Next |Prev )*Exit\s*$/;

const game = await startGame({ seconds: 420, saves });
const lines = [];
try {
  await addReadyMadeParty(game);
  await beginAdventuring(game);
  // The route acceptance.new-phlan.shops walks: the general store, then the silver shop's door.
  await game.walk("EENNEEESEESSSSSSSSSEEENN");
  await game.walk("NE");
  await game.press("e", /Camp:/);
  await game.press("s", /Save Which Game/);
  await game.press("a", /Quit TO DOS Yes No/i);
  await game.press("n", /Camp:/);
  await game.press("e", exploring);
  const mark = game.printed.length;
  await game.walk("S");
  assert.ok(game.printed.slice(mark).some((said) => /SILVER ITEMS/.test(said)), "The silver shop greets the party.");
  await game.press("y", shopMenu);
  for (const turn of [0, 1]) {
    if (turn) {
      // The game's own roster choice picks the next buyer.
      await game.press("end", shopMenu);
    }
    await game.press("b", buyMenu);
    const seen = new Map();
    for (let presses = 0; presses < 16; presses++) {
      const info = game.frame.equipmentInformation;
      if (info) seen.set(info.name, info);
      await game.press("end", buyMenu);
    }
    assert.ok(seen.size > 0, `the Buy list gave lines for its weapons and armor: ${game.text()}`);
    const buyers = new Set([...seen.values()].map((info) => info.buyer));
    assert.equal(buyers.size, 1, "one buyer for the whole list");
    lines.push([...buyers][0]);
    for (const info of seen.values()) {
      assert.ok(info.kind === "weapon" || info.kind === "armor" || info.kind === "shield" || info.kind === "ammunition", info.kind);
      if (info.kind === "weapon") assert.ok(info.damage && typeof info.usable === "boolean", JSON.stringify(info));
      assert.equal(info.identifiedBonus, undefined, `${info.name}: shop goods show only their kind's rules`);
      // The buyer's readied weapon of the kind takes a hand, so it is among the hands in use (#407).
      if (info.kind === "weapon" && info.readied) assert.ok(info.handsInUse?.some((held) => held.name === info.readied.name && held.hands > 0), JSON.stringify(info));
      if (info.kind === "armor") assert.equal(info.handsInUse, undefined, "armor takes no hands, so no hands line");
    }
    log(`ok   ${[...buyers][0]} at Buy: ${[...seen.keys()].join(", ")}`);
    await game.press("e", shopMenu);
  }
  assert.notEqual(lines[0], lines[1], "switching the buyer switches the line");
  log("ok   switching the buyer switches whose line it is");
  await game.press("e", exploring);
} finally {
  game.close();
}

// Chrome: slot A, one step south into the shop, Buy.
async function freePort() {
  const probe = createServer();
  await new Promise((done) => probe.listen(0, "127.0.0.1", done));
  const { port } = probe.address();
  await new Promise((done) => probe.close(done));
  return port;
}
const env = { ...process.env, POR_TRACE_KEYS: "1", POR_PLAY_PORT: String(await freePort()), POR_CLOCK: "fixed", POR_SAVE_DIR: saves };
const server = spawn(process.execPath, ["--import", "tsx", "tools/browser-play.ts"], { env, stdio: ["ignore", "pipe", "pipe"] });
let output = "";
const url = await new Promise((found, failed) => {
  const read = (chunk) => { output += chunk; const match = /(http:\/\/127\.0\.0\.1:\d+\/?\S*)/.exec(output); if (match) found(match[1]); };
  server.stdout.on("data", read);
  server.stderr.on("data", (chunk) => { output += chunk; });
  server.on("exit", (code) => failed(new Error(`the server exited (${code}):\n${output}`)));
});
let chrome;
try {
  chrome = await openChrome(url, { log: (line) => /exception/i.test(line) && log(`  page ${line}`) });
  await chrome.until("the game's first frame", "typeof state === 'object' && state.sequence > 0 && state.ready", 240);
  const page = gamePage(chrome);
  await page.settle(240);
  let text = await page.text();
  for (let presses = 0; !/Load Saved Game/.test(text) && presses < 12; presses++) text = await page.press("enter");
  await page.press("l", /Load Which Game:/);
  await page.press("a", exploring);
  for (let turns = 0; turns < 4 && (await chrome.evaluate("state.exploration?.facing")) !== 4; turns++) await page.press("right");
  text = await page.press("up");
  for (let presses = 0; presses < 6 && !/SELECTION/.test(text); presses++) text = await page.press("enter");
  await page.press("y", shopMenu);
  await page.press("b", buyMenu);
  let line = "";
  for (let presses = 0; presses < 16 && !line; presses++) {
    line = await chrome.evaluate("spellInformationPanel.hidden ? '' : spellSummary.textContent");
    if (!line) await page.press("end", buyMenu);
  }
  assert.match(line, / looks at .* · /, line);
  log(`ok   ${line}`);
  // A weapon's line also says which readied things take hands.
  let weaponLine = "";
  for (let presses = 0; presses < 16 && !weaponLine; presses++) {
    const shown = await chrome.evaluate("spellInformationPanel.hidden ? '' : spellSummary.textContent");
    if (/ · Damage /.test(shown) && /Readied: /.test(shown)) weaponLine = shown;
    else await page.press("end", buyMenu);
  }
  assert.match(weaponLine, / · Hands in use: \d \([^)]+\)/, weaponLine);
  log(`ok   ${weaponLine}`);
  if (shots) await chrome.screenshot(join(shots, "shop-buy-hands.png"));
  if (shots) await chrome.screenshot(join(shots, "shop-buy.png"));
  // The buyer is named over the list; U hands the purchase to the next character through the game's
  // own shop menu and comes back to the same row.
  const before = JSON.parse(await chrome.evaluate("JSON.stringify(state.shopBuy)"));
  assert.equal(await chrome.evaluate("shopBuyerLine.hidden"), false, "the buyer line shows at Buy");
  assert.equal(await chrome.evaluate("document.querySelector('#shop-buyer-name').textContent"), before.buyer);
  const keysBefore = output.match(/^POR_KEY .*$/gm)?.length ?? 0;
  await chrome.key("u");
  await chrome.until("the next buyer", `!switchingBuyer && state.shopBuy && state.shopBuy.buyer !== ${JSON.stringify(before.buyer)}`, 60);
  const after = JSON.parse(await chrome.evaluate("JSON.stringify(state.shopBuy)"));
  assert.equal(after.index, before.index, "back on the same row");
  const keys = (output.match(/^POR_KEY .*$/gm) ?? []).slice(keysBefore).map((entry) => JSON.parse(entry.slice(8).split(" ")[0])).filter((key) => !key.startsWith(":"));
  assert.deepEqual(keys.slice(0, 3), ["e", "end", "b"], `the game's own keys: ${keys.join(" ")}`);
  assert.ok(keys.slice(3).every((key) => key === "end") && keys.length <= 3 + before.index, `then only row keys back to the row: ${keys.join(" ")}`);
  assert.match(await chrome.evaluate("spellSummary.textContent"), new RegExp(`^${after.buyer} looks at `));
  log(`ok   next bUyer: ${before.buyer} to ${after.buyer} on row ${after.index} with ${keys.join(" ")}`);
  if (shots) await chrome.screenshot(join(shots, "shop-next-buyer.png"));
  // The Buy list filter (#525): F steps to Melee, S keeps what the buyer can use; the list is the game's.
  const total = (await chrome.evaluate("state.shopBuy.filter.total"));
  await chrome.key("f");
  await chrome.until("Melee", `!switchingBuyer && state.shopBuy?.filter?.kind === "melee"`, 60);
  const melee = JSON.parse(await chrome.evaluate("JSON.stringify(state.shopBuy.filter)"));
  assert.ok(melee.shown < total, `Melee shows fewer rows: ${JSON.stringify(melee)}`);
  assert.match(await chrome.evaluate("document.querySelector('#shop-filter-shown').textContent"), new RegExp(`^Melee ${melee.shown} of ${total}$`));
  await chrome.key("s");
  await chrome.until("usable Melee", `!switchingBuyer && state.shopBuy?.filter?.usable === true`, 60);
  log(`ok   Filter and Show Usable: ${await chrome.evaluate("document.querySelector('#shop-filter-shown').textContent")}`);
  if (shots) await chrome.screenshot(join(shots, "shop-filter.png"));
} catch (error) {
  log(`  runner: ${output.split("\n").filter((entry) => /POR_KEY|rror/.test(entry)).slice(-20).join("\n  runner: ")}`);
  throw error;
} finally {
  await chrome?.close().catch(() => {});
  server.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log("Verified the equipment line at a shop's Buy list.");
