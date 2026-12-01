// POR_PACKAGED_APP=<staged Electron executable> xvfb-run node tools/web/check-packaged-shop-saves.mjs
//
// The shop and save-list features in the packaged game (the staged Electron app, its por:// page and
// engine worker). A new party is walked with the runner to New Phlan's silver shop door and saved to
// slot A, and that save is imported through Settings. Requires:
//   - #402: at "Load Which Game" the list shows A; Copy keeps a copy beside it, Restore on the copy
//     swaps it in, and Forget lets it go;
//   - #407: from A, one step into the shop and Buy: the highlighted goods have the buyer's line in the
//     game font ("<buyer> looks at ..."), the buyer is named over the list, and U (next bUyer) hands the
//     purchase to the next character through the game's own shop menu.
// Evidence (screenshots) goes to POR_QA_OUTPUT (out/packaged-shop-saves).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { addReadyMadeParty, beginAdventuring, exploring, startGame } from "../acceptance/harness.mjs";
import { openPackagedGame } from "./packaged-game.mjs";

const output = resolve(process.env.POR_QA_OUTPUT ?? "out/packaged-shop-saves");
mkdirSync(output, { recursive: true });
const saves = mkdtempSync(join(tmpdir(), "por-packaged-shop-saves-"));
const shopMenu = /Buy View Pool Appraise Exit\s*$/;
const buyMenu = /Items: Buy (?:Next |Prev )*Exit\s*$/;
const pass = (what) => console.log(`ok   ${what}`);

// The runner: a new party at the silver shop's door, saved to A (the route check-shop-equipment walks).
const runner = await startGame({ seconds: 420, saves });
try {
  await addReadyMadeParty(runner);
  await beginAdventuring(runner);
  await runner.walk("EENNEEESEESSSSSSSSSEEENN");
  await runner.walk("NE");
  await runner.press("e", /Camp:/);
  await runner.press("s", /Save Which Game/);
  await runner.press("a", /Quit TO DOS Yes No/i);
} finally {
  runner.close();
}

const game = await openPackagedGame({ saves });
const { chrome, page } = game;
try {
  // #402: the Load list, Copy, Restore on the copy, Forget.
  let text = await page.text();
  for (let i = 0; !text.includes("Load Saved Game") && i < 12; i++) text = await page.press("enter");
  await page.press("l", /Load Which Game/);
  await chrome.until("the catalog", "!saveCatalogPanel.hidden && Boolean(document.querySelector('#save-slots button[data-copy=\"A\"]'))", 20);
  await chrome.evaluate(`document.querySelector('#save-slots button[data-copy="A"]').click()`);
  await chrome.until("the copy", `state.saveCatalog?.find((slot) => slot.letter === "A")?.copies?.length === 1`, 20);
  const copyLine = await chrome.evaluate(`document.querySelector('#save-slots .slot-copy')?.textContent ?? ""`);
  assert.match(copyLine, /^Copy kept .*Restore Forget$/, copyLine);
  await chrome.screenshot(join(output, "load-copy.png"));
  await chrome.evaluate(`document.querySelector('#save-slots button[data-restore-copy="A 0"]').click()`);
  await chrome.until("the copy restored", `state.saveCatalog?.find((slot) => slot.letter === "A")?.copies?.length === 1`, 20);
  await chrome.evaluate(`document.querySelector('#save-slots button[data-forget-copy="A 0"]').click()`);
  await chrome.until("the copy forgotten", `!state.saveCatalog?.find((slot) => slot.letter === "A")?.copies?.length`, 20);
  pass(`Load list: Copy keeps "${copyLine}", Restore swaps it in, Forget lets it go`);

  // #407: into the shop from A, Buy, the buyer's line and next bUyer.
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
  const before = JSON.parse(await chrome.evaluate("JSON.stringify(state.shopBuy)"));
  assert.equal(await chrome.evaluate("shopBuyerLine.hidden"), false, "the buyer line shows at Buy");
  assert.equal(await chrome.evaluate("document.querySelector('#shop-buyer-name').textContent"), before.buyer);
  await chrome.screenshot(join(output, "shop-buy.png"));
  pass(`Buy: ${line}`);
  await chrome.key("u");
  await chrome.until("the next buyer", `!switchingBuyer && state.shopBuy && state.shopBuy.buyer !== ${JSON.stringify(before.buyer)}`, 60);
  const after = JSON.parse(await chrome.evaluate("JSON.stringify(state.shopBuy)"));
  assert.equal(after.index, before.index, "back on the same row");
  assert.match(await chrome.evaluate("spellSummary.textContent"), new RegExp(`^${after.buyer} looks at `));
  await chrome.screenshot(join(output, "shop-next-buyer.png"));
  pass(`next bUyer: ${before.buyer} to ${after.buyer} on row ${after.index}`);
} finally {
  await game.close().catch(() => {});
}
console.log("Verified the shop buyer and the save list's copies in the packaged game.");
