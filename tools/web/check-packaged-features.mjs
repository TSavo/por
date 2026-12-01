// POR_PACKAGED_APP=<staged Electron executable> xvfb-run node tools/web/check-packaged-features.mjs
//
// The newer Enhanced features in the packaged game (the actual staged Electron app, its own por:// page
// and engine worker, a private profile). From the guide party's slot A at the New Phlan inn:
//   - Settings: Autosave No until chosen, then Yes;
//   - the map's Picture command saves a PNG of the Local map;
//   - walking into the Slums keeps an autosave, and the game's Save prompt lists it on A's row.
// Evidence (screenshots, runtime.json, the map picture) goes to POR_QA_OUTPUT (out/packaged-features).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { exploring } from "../acceptance/harness.mjs";
import { campMenu } from "../acceptance/party-care.mjs";
import { gamePage, openChrome } from "./chrome-check.mjs";

const binary = process.env.POR_PACKAGED_APP;
if (!binary) throw new Error("POR_PACKAGED_APP must name the actual staged Electron executable");
const profile = process.env.POR_QA_PROFILE ?? mkdtempSync(join(tmpdir(), "por-electron-features-profile-"));
mkdirSync(profile, { recursive: true });
const output = resolve(process.env.POR_QA_OUTPUT ?? "out/packaged-features");
mkdirSync(output, { recursive: true });
const report = { binary, profile, passed: [] };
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
  await chrome.command("DOM.setFileInputFiles", { nodeId, files: [resolve("qa/fixtures/guide-party-new-phlan")] });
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

  let text = await page.text();
  for (let i = 0; !text.includes("Load Saved Game") && i < 12; i++) text = await page.press("enter");
  await page.press("l", /Load Which Game/);
  await page.press("a", exploring);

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
