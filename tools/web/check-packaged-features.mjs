// POR_PACKAGED_APP=<staged Electron executable> xvfb-run node tools/web/check-packaged-features.mjs
//
// The newer Enhanced features in the packaged game (the actual staged Electron app, its own por:// page
// and engine worker, a private profile). The saves are imported through Settings: the guide party's A
// at the New Phlan inn, the Grishnak inn party as H with AELAR's arrows split 12 and 8, and the spell-aim
// fight as B. Requires:
//   - Auto Join: loading H joins the arrows with the native Join, and Items lists 20 Arrows;
//   - View shows AELAR's Next level line (More Info); at Items the Long Sword has its rules line, and View offers the character's Record;
//   - Move in B's fight shows the reachable squares, and G, the step keys and Enter walk to one;
//   - C, the same fight with everyone on Quick and one member dying: a party member bandages them
//     with the game's own Bandage ("is bandaged");
//   - Settings: Autosave No until chosen, then Yes;
//   - the roster library's Export saves the character's file, the same native files as the roster's;
//   - the map's Picture command saves a PNG of the Local map;
//   - walking into the Slums keeps an autosave, and File > Load Game's prompt lists it on A's row.
// Evidence (screenshots, runtime.json, the map picture) goes to POR_QA_OUTPUT (out/packaged-features).
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { exploring } from "../acceptance/harness.mjs";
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
// The guide party's roster files, listed in CHARLIST.TXT so the game's Add shows them (the fixture's list
// is empty: the six are in A's party). A test roster only: nothing here loads A's party twice.
const roster = JSON.parse(readFileSync("qa/fixtures/guide-party-new-phlan/roster.json", "utf8"));
const listed = Object.keys(roster.files).filter((name) => name.endsWith(".CHA")).map((name) => name.slice(5, -4));
roster.files["SAVE\\CHARLIST.TXT"] = Buffer.from(listed.join("\r\n") + "\r\n").toString("base64");
writeFileSync(join(imports, "roster.json"), JSON.stringify(roster));
copyFileSync(join(makeSpellAimFixture(), "B.json"), join(imports, "B.json"));
// C: B's fight with every member on Quick (+0x10f) and the second one dying (status 5, 0 hit points),
// as tools/verify-quick-bandage.mjs builds it.
const quick = JSON.parse(readFileSync(join(imports, "B.json"), "utf8"));
quick.name = quick.name.replace(/SAVGAMB/i, "SAVGAMC");
// The save names its party's files inside (Pascal strings at its end): those follow the letter too.
quick.data = Buffer.from(Buffer.from(quick.data, "base64").toString("latin1").replaceAll("CHRDATB", "CHRDATC"), "latin1").toString("base64");
const members = Object.keys(quick.party).filter((key) => key.endsWith(".SAV")).sort();
const dyingName = (() => { const record = Buffer.from(quick.party[members[1]], "base64"); return record.subarray(1, 1 + record[0]).toString("latin1"); })();
quick.party = Object.fromEntries(Object.entries(quick.party).map(([key, data]) => {
  const record = Buffer.from(data, "base64");
  if (key.endsWith(".SAV")) { record[0x10f] = 1; if (key === members[1]) { record[0x10c] = 5; record[0x11b] = 0; } }
  return [key.replace(/CHRDATB/i, "CHRDATC"), record.toString("base64")];
}));
writeFileSync(join(imports, "C.json"), JSON.stringify(quick));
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
  await chrome.evaluate("screen.focus({ preventScroll: true }); true");
  pass("Settings: Autosave No until chosen, then Yes");

  // Downloads land in the evidence folder (the app's save dialog is not driven here).
  const downloads = join(output, "downloads");
  mkdirSync(downloads, { recursive: true });
  await chrome.command("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
  const download = async (what, click) => {
    const name = await chrome.evaluate(`(() => { const names = []; const click = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () { names.push(this.download); HTMLAnchorElement.prototype.click = click; return click.call(this); };
      ${click}; return new Promise((done) => setTimeout(() => done(names[0] ?? ""), 200)); })()`);
    assert.ok(name, `${what} asked for a download`);
    const path = join(downloads, name);
    for (let wait = 0; wait < 100 && !existsSync(path); wait++) await new Promise((done) => setTimeout(done, 100));
    assert.ok(existsSync(path), `${what} was saved as ${name}`);
    return { name, path, size: readFileSync(path).length };
  };

  // The roster library beside the game's Add list: Export saves the native files.
  let opening = await page.text();
  for (let i = 0; !/Add Character to Party/.test(opening) && i < 12; i++) opening = await page.press("enter");
  await page.press("a", /Add a character: Add Exit/);
  await chrome.until("the library", "!rosterLibraryPanel.hidden && document.querySelectorAll('#roster-characters p').length > 0 && !document.querySelector('#roster-export').hidden", 20);
  const first = JSON.parse(await chrome.evaluate("JSON.stringify(state.rosterLibrary[0])"));
  await chrome.screenshot(join(output, "roster-library.png"));
  const exported = await download("the roster export", `document.querySelector("#roster-export").click()`);
  const file = JSON.parse(readFileSync(exported.path, "utf8"));
  assert.equal(exported.name, `${first.file}.por-character.json`);
  assert.deepEqual(file.files, first.files, "the export holds the roster's native files exactly");
  await page.press("e");
  pass(`roster Export downloaded ${exported.name} with ${Object.keys(file.files).join(", ")}`);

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
  // More Info (#398): the View sheet's Next level line, from the game's experience tables.
  await chrome.until("the Next level line", "!characterProgressLine.hidden", 10);
  const nextLevel = await chrome.evaluate("characterProgressLine.textContent");
  assert.equal(nextLevel, "Next level: Fighter 2 at 2,001, ready to train; Magic-User 2 at 2,501, 276 to go");
  await chrome.screenshot(join(output, "view-next-level.png"));
  pass(`View: "${nextLevel}"`);
  const items = await page.press("i", /Ready Use Trade Drop/i);
  assert.deepEqual(items.match(/\b\d+ Arrows\b/g), ["20 Arrows"], items);
  await chrome.screenshot(join(output, "items-joined.png"));
  pass("Auto Join: AELAR's 12 and 8 arrows are one stack of 20 at Items");

  // The equipment line at Items (#406), and the Record from View (#399).
  await chrome.until("the information line", "!spellInformationPanel.hidden", 10);
  let rules = "";
  for (let presses = 0; presses < 12 && !rules.startsWith("Long Sword ·"); presses++) {
    rules = await chrome.evaluate("spellInformationPanel.hidden ? '' : spellSummary.textContent");
    if (!rules.startsWith("Long Sword ·")) await page.press("end");
  }
  assert.equal(rules, "Long Sword · Damage 1d8 man-sized, 1d12 large · One hand · Weight 60");
  await chrome.screenshot(join(output, "items-long-sword.png"));
  pass(`Items: "${rules}"`);
  await page.press("e", /VIEW:/i);
  assert.equal(await chrome.evaluate("document.querySelector('#record-command').hidden"), false, "View offers Record");
  await chrome.evaluate("document.querySelector('#record-command').click()");
  await chrome.until("the Record", "!document.querySelector('#character-record').hidden", 10);
  const record = await chrome.evaluate("document.querySelector('#character-record').innerText");
  assert.match(record, /AELAR/, record);
  await chrome.screenshot(join(output, "view-record.png"));
  pass(`View's Record opens: ${record.replace(/\s+/g, " ").slice(0, 80)}`);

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
  // Following a route: G puts a cursor on the combatant, the step keys move it, and Enter walks there
  // one native step at a time.
  {
    const [ox, oy] = reach.viewportOrigin;
    const inView = ([x, y]) => x >= ox && y >= oy && x < ox + 7 && y < oy + 7;
    const via = new Map(reach.cells.map(([x, y], index) => [`${x},${y}`, reach.via[index]]));
    const routeOf = (square) => { const route = [square]; while (`${route[0]}` !== `${reach.from}`) route.unshift(via.get(`${route[0]}`)); return route; };
    const target = reach.cells.filter(inView).map((square) => ({ square, route: routeOf(square) })).find(({ route }) => route.length === 3);
    assert.ok(target, "a square two steps away is in view");
    await chrome.key("g");
    await chrome.until("the cursor", "Boolean(moveCursor)", 5);
    const [dx, dy] = [target.square[0] - reach.from[0], target.square[1] - reach.from[1]];
    for (let i = 0; i < Math.abs(dx); i++) await chrome.key(dx > 0 ? "right" : "left");
    for (let i = 0; i < Math.abs(dy); i++) await chrome.key(dy > 0 ? "down" : "up");
    assert.equal(await chrome.evaluate("`${moveCursor}`"), `${target.square}`, "the step keys move the cursor");
    await chrome.key("enter");
    await chrome.until("the walk to the cursor", `!walking && !moveCursor && \`\${state.movePreview?.from}\` === "${target.square}"`, 60);
    await chrome.screenshot(join(output, "move-walked.png"));
    pass(`Move: G, the step keys and Enter walked ${reach.from} to ${target.square} along the previewed route`);
  }

  // Quick bandaging (#403) in C's fight. The game's Bandage says nothing on Quick, so the engine's
  // POR_QUICK_BANDAGE line, read from the worker as it arrives, shows it ran.
  await chrome.command("Page.addScriptToEvaluateOnNewDocument", { source: `window.__bandaged = "";
    const EngineWorker = Worker;
    window.Worker = class extends EngineWorker { constructor(...args) { super(...args); this.addEventListener("message", ({ data }) => {
      if (data?.type !== "lines" || window.__bandaged) return;
      window.__bandaged = data.lines.find((line) => line.startsWith("POR_QUICK_BANDAGE")) ?? "";
    }); } };` });
  await restart();
  await loadSlot("c", /Area Cast View/);
  await page.press("up");
  if (/Locked/.test(await page.text())) await page.press("b");
  // Everyone is on Quick, so the fight runs by itself; a key pressed meanwhile stops it at "Continue
  // Battle", and Yes carries on.
  for (let polls = 0; polls < 400 && !await chrome.evaluate("window.__bandaged"); polls++) {
    const shown = await page.text();
    if (/Continue Battle/.test(shown)) await chrome.key("y");
    else if (/Press <?enter|Move View Aim/i.test(shown)) await chrome.key("enter");
    await new Promise((done) => setTimeout(done, 250));
  }
  const bandaged = await chrome.evaluate("window.__bandaged");
  assert.ok(bandaged, `a Quick party member bandages ${dyingName}`);
  await chrome.screenshot(join(output, "quick-bandage.png"));
  pass(`Quick: ${dyingName} was dying, and a Quick party member bandaged them (${bandaged})`);

  await restart();
  await loadSlot("a", exploring);

  // The map's Picture: the app saves the PNG as a download.
  await chrome.key("m");
  await chrome.until("the automap", `!automap.hidden && mapMode === "local"`, 10);
  const picture = await download("the map picture", `document.querySelector("#map-picture").click()`);
  assert.deepEqual([...readFileSync(picture.path).subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], "a PNG");
  await chrome.key("escape");
  pass(`map Picture downloaded ${picture.name} (${picture.size} bytes)`);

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
  // The autosave is kept on entering the Slums. The menu's File > Load Game (what the app's menu runs)
  // leaves the Slums' encounters behind (they vary on the desktop's real clock), after its question,
  // and brings up the game's own Load prompt, which lists the autosave.
  await page.settle(5);
  const asked = [];
  chrome.listeners.push((message) => {
    if (message.method !== "Page.javascriptDialogOpening") return;
    asked.push(message.params.message);
    void chrome.command("Page.handleJavaScriptDialog", { accept: true });
  });
  await chrome.evaluate("window.porShell.loadGame(); true");
  assert.match(asked.join(" "), /Leave this game and load a save\?/, "Load Game asks first, as the game is under way");
  await chrome.until("the reload", 'typeof state === "object" && state.ready', 240);
  await chrome.until("the game's Load prompt", "/Load Which Game:/.test(gameMenuText())", 120);
  await chrome.until("the save list", "!document.querySelector('#save-catalog').hidden", 10);
  await chrome.until("the autosave", "document.querySelector('#save-catalog .slot-autosave')", 20);
  const line = await chrome.evaluate("document.querySelector('#save-catalog .slot-autosave').textContent");
  assert.match(line, /^Autosave \d/, line);
  await chrome.screenshot(join(output, "save-list-autosave.png"));
  pass(`walking into the Slums kept an autosave, listed at File > Load Game: "${line}"`);
  writeFileSync(join(output, "runtime.json"), JSON.stringify(report, null, 2) + "\n");
  console.log("Verified the newer Enhanced features in the packaged game.");
} finally {
  await chrome.close();
}
