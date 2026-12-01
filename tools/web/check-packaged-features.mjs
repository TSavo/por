// POR_PACKAGED_APP=<staged Electron executable> xvfb-run node tools/web/check-packaged-features.mjs
//
// The newer Enhanced features in the packaged game (the actual staged Electron app, its own por:// page
// and engine worker, a private profile). The saves are imported through Settings: the guide party's A
// at the New Phlan inn, the Grishnak inn party as H with AELAR's arrows split 12 and 8, and the spell-aim
// fight as B. Requires:
//   - Auto Join: loading H joins the arrows with the native Join, and Items lists 20 Arrows;
//   - Move in B's fight shows the reachable squares;
//   - Settings: Autosave No until chosen, then Yes;
//   - the map's Picture command saves a PNG of the Local map;
//   - walking into the Slums keeps an autosave, and the game's Save prompt lists it on A's row.
// Evidence (screenshots, runtime.json, the map picture) goes to POR_QA_OUTPUT (out/packaged-features).
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { exploring } from "../acceptance/harness.mjs";
import { campMenu } from "../acceptance/party-care.mjs";
import { makeSpellAimFixture } from "../acceptance/spell-info-fixture.mjs";
import { gamePage, openChrome } from "./chrome-check.mjs";

const binary = process.env.POR_PACKAGED_APP;
if (!binary) throw new Error("POR_PACKAGED_APP must name the actual staged Electron executable");
const profile = process.env.POR_QA_PROFILE ?? mkdtempSync(join(tmpdir(), "por-electron-features-profile-"));
mkdirSync(profile, { recursive: true });
const output = resolve(process.env.POR_QA_OUTPUT ?? "out/packaged-features");
mkdirSync(output, { recursive: true });
const report = { binary, profile, passed: [] };

// The saves to import: A (the guide party), H (split arrows, as tools/web/check-auto-join.mjs) and B.
const imports = mkdtempSync(join(tmpdir(), "por-electron-features-saves-"));
copyFileSync("qa/fixtures/guide-party-new-phlan/A.json", join(imports, "A.json"));
copyFileSync("qa/fixtures/guide-party-new-phlan/roster.json", join(imports, "roster.json"));
copyFileSync(join(makeSpellAimFixture(), "B.json"), join(imports, "B.json"));
const inn = JSON.parse(readFileSync("qa/fixtures/walk-grishnak-inn/after/H.json", "utf8"));
const arrows = Buffer.from(inn.party["SAVE\\CHRDATH5.ITM"], "base64").subarray(3 * 63, 4 * 63);
const stack = (count) => { const copy = Buffer.from(arrows); copy[0x39] = count; return copy; };
inn.party["SAVE\\CHRDATH1.ITM"] = Buffer.concat([Buffer.from(inn.party["SAVE\\CHRDATH1.ITM"], "base64"), stack(12), stack(8)]).toString("base64");
writeFileSync(join(imports, "H.json"), JSON.stringify(inn));
const pass = (what) => { report.passed.push(what); console.log(`ok   ${what}`); };

const chrome = await openChrome("por://localhost/", { chromePath: binary, profileDirectory: profile, args: ["--no-sandbox"], log: console.log });
try {
  await chrome.until("packaged game", 'typeof state === "object" && state.ready', 240);
  const page = gamePage(chrome);
  await page.settle(240);
  report.page = await chrome.evaluate('({url:location.href,version:document.querySelector("#build-version").textContent})');

  // The guide party's saves, through Settings' own import, then a restart.
  await chrome.evaluate("window.porShell.settings()");
  await chrome.command("Page.setInterceptFileChooserDialog", { enabled: true });
  await chrome.command("Runtime.evaluate", { expression: 'document.querySelector("#save-import-button").click()', userGesture: true });
  const { root } = await chrome.command("DOM.getDocument");
  const { nodeId } = await chrome.command("DOM.querySelector", { nodeId: root.nodeId, selector: "#save-import-folder" });
  await chrome.command("DOM.setFileInputFiles", { nodeId, files: [imports] });
  await chrome.until("import accepted", 'document.querySelector("#save-import-status").textContent.match(/Restart the game to use these saves|Existing records kept/)');
  await chrome.command("Page.reload");
  await chrome.until("restart", 'typeof state === "object" && state.ready', 240);
  await page.settle(240);
  await chrome.until("splash finished", "!publisherSplashUp()", 30);

  assert.equal(await chrome.evaluate("document.querySelector('#autosave').checked"), false, "Autosave starts at No");
  await chrome.evaluate("window.porShell.settings()");
  await chrome.evaluate("document.querySelector('#autosave').click()");
  assert.equal(await chrome.evaluate("getComputedStyle(document.querySelector('#autosave'), '::after').content"), '"Yes"');
  await chrome.screenshot(join(output, "settings-autosave.png"));
  await chrome.evaluate("window.porShell.settings()");
  pass("Settings: Autosave No until chosen, then Yes");

  const loadSlot = async (slot, until) => {
    let text = await page.text();
    for (let i = 0; !text.includes("Load Saved Game") && i < 12; i++) text = await page.press("enter");
    await page.press("l", /Load Which Game/);
    await page.press(slot, until);
  };
  const restart = async () => {
    await chrome.command("Page.reload");
    await chrome.until("restart", 'typeof state === "object" && state.ready', 240);
    await page.settle(240);
    await chrome.until("splash finished", "!publisherSplashUp()", 30);
  };

  // Auto Join: the exploring prompt after loading H joins AELAR's two stacks of arrows.
  await loadSlot("h", exploring);
  await page.settle(2);
  await page.press("v", /VIEW:/i);
  for (let presses = 0; presses < 6 && !/^AELAR/.test(await page.text()); presses++) {
    await page.press("e", exploring);
    await page.press("down");
    await page.press("v", /VIEW:/i);
  }
  const items = await page.press("i", /Ready Use Trade Drop/i);
  assert.deepEqual(items.match(/\b\d+ Arrows\b/g), ["20 Arrows"], items);
  await chrome.screenshot(join(output, "items-joined.png"));
  pass("Auto Join: AELAR's 12 and 8 arrows are one stack of 20 at Items");

  // The move preview in B's fight.
  await restart();
  await loadSlot("b", /Area Cast View/);
  await page.press("up");
  if (/Locked/.test(await page.text())) await page.press("b");
  await page.pressUntil("enter", /Move View Aim Use Cast Quick Done/);
  await page.press("m");
  await chrome.until("the reachable squares", "Boolean(state.movePreview) && !spellPreviewCanvas.hidden", 20);
  const reach = JSON.parse(await chrome.evaluate("JSON.stringify(state.movePreview)"));
  assert.ok(reach.cells.length > 0);
  await chrome.screenshot(join(output, "move-preview.png"));
  pass(`Move preview: ${reach.cells.length} reachable squares with ${reach.moves} half-moves`);

  await restart();
  await loadSlot("a", exploring);

  // The map's Picture: the page hands the app a PNG to save.
  await chrome.evaluate(`window.__pictures = []; HTMLAnchorElement.prototype.click = function () {
    if (this.download) window.__pictures.push({ href: this.href, download: this.download }); }; true`);
  await chrome.key("m");
  await chrome.until("the automap", `!automap.hidden && mapMode === "local"`, 10);
  await chrome.evaluate(`document.querySelector("#map-picture").click(); true`);
  await chrome.until("the picture", "window.__pictures.length === 1", 20);
  const picture = JSON.parse(await chrome.evaluate("JSON.stringify(window.__pictures[0])"));
  assert.match(picture.href, /^data:image\/png;base64,/);
  writeFileSync(join(output, picture.download), Buffer.from(picture.href.slice(22), "base64"));
  await chrome.screenshot(join(output, "map-picture-command.png"));
  await chrome.key("escape");
  pass(`map Picture saved ${picture.download}`);

  // From the inn at (4,12) to the Slums' gate at (0,4), then west into the Slums.
  const here = async () => {
    const match = /(\d+),(\d+) ([NESW]) \d\d:\d\d/.exec(await page.text());
    return match && { x: +match[1], y: +match[2], facing: match[3] };
  };
  const step = async (heading) => {
    for (let turns = 0; (await here())?.facing !== heading; turns++) {
      assert.ok(turns < 4, `four turns did not face ${heading}`);
      await page.press("right");
    }
    await page.press("up");
  };
  for (const heading of "NEEENNNNNNNNWWNWWWSSWWW") await step(heading);
  for (let presses = 0; presses < 8 && !exploring.test(await page.text()); presses++) await page.press("enter");
  await page.settle(2);
  await page.press("e", campMenu);
  await page.press("s", /Save Which Game/);
  await chrome.until("the save list", "!document.querySelector('#save-catalog').hidden", 10);
  await chrome.until("the autosave", "document.querySelector('#save-catalog .slot-autosave')", 20);
  const line = await chrome.evaluate("document.querySelector('#save-catalog .slot-autosave').textContent");
  assert.match(line, /^Autosave .+ Forget$/, line);
  await chrome.screenshot(join(output, "save-list-autosave.png"));
  pass(`walking into the Slums kept an autosave: "${line}"`);
  writeFileSync(join(output, "runtime.json"), JSON.stringify(report, null, 2) + "\n");
  console.log("Verified the newer Enhanced features in the packaged game.");
} finally {
  await chrome.close();
}
