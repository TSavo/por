// node tools/web/check-restoration-art.mjs [--shots DIR]   (npm run verify:reclaimed-places)
//
// Restoring Phlan's art (#401, R3 to R6) on the page, in headless Chrome with the runner. Requires:
//   - a new party walking to New Phlan's river square (1,0) sees "YOU WALK NEAR THE POISONOUS BARREN
//     RIVER." with the poisoned river's illustration (the river is clean only once Yarash falls, the
//     original's own test, 0x4ab3 >= 245);
//   - from the full campaign's slots F (before the castle falls) and I (after), each Atlas plate with a
//     variant shows the variant exactly when the city has reclaimed its place (the Slums for Phlan, the castle for New Phlan, the Temple of
//     Bane for its interior), and the plate itself otherwise.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { exploring } from "../acceptance/harness.mjs";
import { gamePage, openChrome } from "./chrome-check.mjs";

const args = process.argv.slice(2);
const shots = args.includes("--shots") ? resolve(args[args.indexOf("--shots") + 1]) : undefined;
if (shots) mkdirSync(shots, { recursive: true });
const atlas = JSON.parse(readFileSync("src/maps/atlas.json", "utf8"));

async function session(saves, env, body) {
  const probe = createServer();
  await new Promise((done) => probe.listen(0, "127.0.0.1", done));
  const port = probe.address().port;
  await new Promise((done) => probe.close(done));
  let output = "";
  const server = spawn(process.execPath, ["--import", "tsx", "tools/browser-play.ts"], {
    env: { ...process.env, POR_PLAY_PORT: String(port), POR_SAVE_DIR: saves, POR_CLOCK: "fixed", ...env }, stdio: ["ignore", "pipe", "pipe"],
  });
  let chrome;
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
    await body(chrome, page);
  } finally {
    await chrome?.close().catch(() => {});
    server.kill();
    rmSync(saves, { recursive: true, force: true });
  }
}

// R3: the poisoned river, from a new party at New Phlan's start (0,4), north to (0,0) and east.
await session(mkdtempSync(join(tmpdir(), "por-restoration-river-")), { POR_PREGEN_PARTY: "1" }, async (chrome, page) => {
  let text = await page.text();
  for (let i = 0; !/Add Character to Party/.test(text) && i < 12; i++) text = await page.press("enter");
  text = await page.press("a", /Add a character: Add Exit/);
  for (let picks = 0; picks < 12 && (text.match(/\* \w+/g) ?? []).length < 6; picks++) {
    text = await page.press("a");
    if ((text.match(/\* \w+/g) ?? []).length < 6) text = await page.press("end");
  }
  if (/Add a character: Add Exit/.test(await page.text())) await page.press("e", /BEGIN Adventuring/);
  await page.press("b");
  for (let i = 0; i < 30 && !exploring.test(await page.text()); i++) await page.press("enter");
  const facing = async () => /\d+,\d+ ([NESW]) \d\d:\d\d/.exec(await page.text())?.[1];
  const step = async (heading) => {
    for (let turns = 0; await facing() !== heading; turns++) { assert.ok(turns < 4, `facing ${await facing()} for ${heading}: ${await page.text()}`); await page.press("right"); }
    await page.press("up");
  };
  for (const heading of "NNNNE") await step(heading);
  assert.match(await page.text(), /YOU WALK NEAR THE POISONOUS BARREN RIVER\./);
  const shown = await chrome.evaluate("state.portrait ?? ''");
  assert.match(shown, /^scene-illustration:area:0:ecl:a1(13|28|29):cue:river-barren$/, `the poisoned river's picture: ${shown}`);
  if (shots) await chrome.screenshot(join(shots, "river-barren.png"));
  console.log(`ok   at New Phlan's river the poisoned river is shown (${shown})`);
});

// R4 to R6: the Atlas plates as the city stands, before the castle falls (slot F) and after (slot I):
// old saves already past a trigger show the variant at once.
for (const letter of ["F", "I"]) {
  const folder = mkdtempSync(join(tmpdir(), "por-restoration-atlas-"));
  cpSync(`qa/fixtures/campaign-full/${letter}.json`, join(folder, `${letter}.json`));
  await session(folder, {}, async (chrome, page) => {
    let text = await page.text();
    for (let i = 0; !/Load Saved Game/.test(text) && i < 12; i++) text = await page.press("enter");
    await page.press("l", /Load Which Game/);
    await page.press(letter.toLowerCase(), exploring);
    await chrome.until("the reclaimed places", "automapRevision === state.automapRevision && reclaimedAreas instanceof Set", 30);
    const reclaimed = JSON.parse(await chrome.evaluate("JSON.stringify([...reclaimedAreas])"));
    console.log(`     slot ${letter} has reclaimed areas ${reclaimed.join(", ") || "none"}`);
    for (const sheet of atlas.filter((entry) => entry.variants)) {
      const expected = sheet.variants.find((variant) => reclaimed.includes(variant.reclaimed))?.file ?? sheet.file;
      assert.equal(await chrome.evaluate(`atlasFile(${JSON.stringify(sheet)})`), expected, `${sheet.title}: ${expected}`);
      assert.equal(await chrome.evaluate(`fetch("/atlas/${expected}").then((r) => r.status)`), 200, `${expected} is served`);
      console.log(`ok   slot ${letter}, ${sheet.title}: ${expected}`);
    }
  });
}
console.log("Verified the restoration art: the river's picture and the Atlas plates as the city stands.");
