// POR_PACKAGED_APP=<staged Electron executable> xvfb-run node tools/web/check-packaged-map-items.mjs
//
// The map, journal, View and roster features in the packaged game (the staged Electron app, its por://
// page and engine worker), from the Grishnak inn party (qa/fixtures/walk-grishnak-inn/after) imported
// as slot H, its map given journal markers as tools/web/check-journal-map.mjs gives them. Requires:
//   - #397: the journal offers Map on the linked leads; Map on another area's lead shows that map with
//     the square selected, and the map's Journal command brings the journal back with the lead marked;
//   - #396: a click on an explored square opens the note editor, an unexplored one nothing; Save writes
//     the label and note there; the game's own Save keeps it in slot E, and after a restart loading E
//     shows it again;
//   - #398: View shows the Next level line, and the thief's sheet has the line of the record's skills;
//   - #406: View offers Sort, O sorts, and Items lists the readied things first;
//   - #404: at the party menu the library's Import takes an exported character file, and the game's
//     own Add list shows it.
// Evidence (screenshots) goes to POR_QA_OUTPUT (out/packaged-map-items).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { exploring } from "../acceptance/harness.mjs";
import { openPackagedGame } from "./packaged-game.mjs";

const output = resolve(process.env.POR_QA_OUTPUT ?? "out/packaged-map-items");
mkdirSync(output, { recursive: true });
const saves = mkdtempSync(join(tmpdir(), "por-packaged-map-items-"));
const fixture = JSON.parse(readFileSync("qa/fixtures/walk-grishnak-inn/after/H.json", "utf8"));
const links = { 0: ["7,7", ["harbor-trade"]], 20: ["13,5", ["council-commissions", "phlan-training-schools"]], 21: ["8,8", ["phlan-paid-rest"]] };
for (const [area, [square, leads]] of Object.entries(links)) {
  const [x, y] = square.split(",").map(Number);
  fixture.automap[area].markers = [{ x, y, kind: "journal", leads }];
}
writeFileSync(join(saves, "H.json"), JSON.stringify(fixture));

const game = await openPackagedGame({ saves });
const { chrome, page } = game;
const pass = (what) => console.log(`ok   ${what}`);
const clickSquare = async ({ x, y }) => {
  const point = JSON.parse(await chrome.evaluate(`(() => { const p = new DOMPoint(${x} + .5, ${y} + .5).matrixTransform(automapSvg.getScreenCTM());
    return JSON.stringify({ x: p.x, y: p.y }); })()`));
  for (const type of ["mousePressed", "mouseReleased"]) await chrome.command("Input.dispatchMouseEvent", { type, x: point.x, y: point.y, button: "left", clickCount: 1 });
};
const typeInto = async (selector, text) => {
  await chrome.evaluate(`(() => { const f = document.querySelector(${JSON.stringify(selector)}); f.focus(); f.select?.(); return true; })()`);
  await chrome.command("Input.insertText", { text });
};
const floor = () => chrome.until("the latest map", `automapRevision === state.automapRevision && JSON.stringify(discoveredLocalMap(state.exploration) ?? { cells: {} })`, 30).then(JSON.parse);
try {
  await game.loadSlot("h", exploring);
  await chrome.until("the links module and the map's leads", "Boolean(mapLinks) && Object.keys(linkedLeadNames).length === 4", 30);
  const party = JSON.parse(await chrome.evaluate("JSON.stringify(state.exploration)"));

  // #397: Map on another area's lead, and back to the journal.
  const otherArea = Object.keys(links).map(Number).find((area) => area !== party.area);
  const [otherSquare, otherLeads] = links[otherArea];
  await chrome.key("j");
  await chrome.until("the journal", `!journal.hidden && document.querySelectorAll("#leads .lead-map").length === 4`, 20);
  await chrome.evaluate(`document.querySelector('#leads .lead-map[data-map-lead-id="${otherLeads[0]}"]').click()`);
  await chrome.until("the other area's map", `journal.hidden && !automap.hidden && mapFocus?.area === ${otherArea}`, 20);
  const [ox, oy] = otherSquare.split(",").map(Number);
  assert.deepEqual(JSON.parse(await chrome.evaluate("JSON.stringify(shownMapSelection())")), { x: ox, y: oy, area: otherArea });
  await chrome.screenshot(join(output, "journal-map-link.png"));
  await chrome.evaluate("mapJournal.click()");
  await chrome.until("the journal with the lead marked", `automap.hidden && !journal.hidden && document.querySelectorAll("#leads li.map-linked").length === ${otherLeads.length}`, 20);
  await chrome.key("escape");
  await chrome.until("the journal closed", "journal.hidden", 10);
  pass(`journal: Map shows area ${otherArea}'s map at ${otherSquare}, and Journal brings back its ${otherLeads.length} lead(s) marked`);

  // #396: a note on an explored square, not on an unexplored one.
  await page.settle();
  await chrome.key("m");
  await chrome.until("the automap", `!automap.hidden && mapMode === "local" && Boolean(mapNotes)`, 10);
  const map = await floor();
  const other = Object.values(map.cells).find((cell) => cell.x !== party.x || cell.y !== party.y);
  let unknown;
  for (let n = 0; n < 256 && !unknown; n++) if (!map.cells[`${n % 16},${n >> 4}`]) unknown = { x: n % 16, y: n >> 4 };
  await clickSquare(unknown);
  assert.equal(await chrome.evaluate(`document.querySelector("#map-note-editor").hidden`), true, "an unexplored square takes no note");
  await clickSquare(other);
  await chrome.until("the editor", `!document.querySelector("#map-note-editor").hidden`, 5);
  await typeInto("#map-note-label", "Secret door?");
  await typeInto("#map-note-text", "Knock twice.\nThe innkeeper knows more.");
  await chrome.screenshot(join(output, "map-note-edit.png"));
  await chrome.evaluate(`document.querySelector("#map-note-editor button[type=submit]").click()`);
  await chrome.until("the saved note", `discoveredLocalMap(state.exploration)?.cells["${other.x},${other.y}"]?.note === "Knock twice.\\nThe innkeeper knows more."`, 10);
  await chrome.evaluate(`document.querySelector("#close-map").click()`);
  await chrome.until("the map closed", "automap.hidden", 5);
  pass(`map notes: square ${other.x},${other.y} took a label and note; an unexplored square opened nothing`);

  // #398 and #406 at View: the Next level line, Sort, then the thief's line from Camp.
  await page.press("v", /VIEW:/i);
  await chrome.until("the progress line", "!characterProgressLine.hidden", 10);
  assert.match(await chrome.evaluate("characterProgressLine.textContent"), /^Next level: /);
  await chrome.until("the Sort command", "!document.querySelector('#sort-command').hidden", 10);
  await page.press("o");
  await chrome.until("Sort done", "document.querySelector('#sort-command').hidden && !state.itemSort", 10);
  const list = await page.press("i", /Ready Use Trade Drop/i);
  const order = ["Banded Mail", "Quarter Staff", "Long Sword", "Shield"].map((name) => list.indexOf(name));
  assert.ok(order.every((at, index) => at >= 0 && (index === 0 || at > order[index - 1])), `Items lists the readied things first:\n${list}`);
  await chrome.screenshot(join(output, "items-sorted.png"));
  await page.press("escape");
  await page.press("e", exploring);
  pass("View: the Next level line; Sort put the readied Banded Mail and Quarter Staff first");
  await page.press("e", /Camp:/);
  let thief = "";
  for (let views = 0; views < 7 && !thief; views++) {
    await page.press("v", /VIEW:/i);
    await chrome.until("the progress line", "!characterProgressLine.hidden", 10);
    thief = await chrome.evaluate("thiefSkillsLine.hidden ? '' : thiefSkillsLine.textContent");
    if (thief) await chrome.screenshot(join(output, "view-thief.png"));
    await page.press("e", /Camp:/);
    await page.press("end");
  }
  assert.match(thief, /^Thief: Pick Pockets \d+%/, "a thief's sheet has the skills line");
  pass(`View: ${thief}`);

  // The game's own Save to slot E keeps the note; after a restart, E shows it again.
  await page.press("s", /Save Which Game/);
  await page.press("e", /Quit TO DOS Yes No/i);
  await game.restart();
  await game.loadSlot("e", exploring);
  await chrome.key("m");
  await chrome.until("the automap", `!automap.hidden && mapMode === "local"`, 10);
  assert.equal((await floor()).cells[`${other.x},${other.y}`]?.note, "Knock twice.\nThe innkeeper knows more.", "slot E keeps the note");
  await chrome.screenshot(join(output, "map-note-reloaded.png"));
  await chrome.evaluate(`document.querySelector("#close-map").click()`);
  pass("map notes: saved with the game in slot E and shown again after a restart");

  // #404: Import at the party menu.
  await game.restart();
  let text = await page.text();
  for (let i = 0; !/Add Character to Party/.test(text) && i < 12; i++) text = await page.press("enter");
  await chrome.until("the library", "Array.isArray(state.rosterLibrary) && !rosterLibraryPanel.hidden", 20);
  // A character of the H party's, renamed: a newcomer to this installation's (empty) roster.
  const member = Object.keys(fixture.party).filter((key) => key.endsWith(".SAV")).sort()[0];
  const record = Buffer.from(fixture.party[member], "base64").subarray(0, 0x11c);
  record.fill(0x20, 1, 16);
  record[0] = 8;
  record.write("NEWCOMER", 1, "latin1");
  const file = join(saves, "NEWCOMER.por-character.json");
  writeFileSync(file, JSON.stringify({ format: "por-character", version: 1, name: "NEWCOMER", file: "NEWCOMER", files: { "NEWCOMER.CHA": record.toString("base64") } }));
  const { root } = await chrome.command("DOM.getDocument");
  const { nodeId } = await chrome.command("DOM.querySelector", { nodeId: root.nodeId, selector: "#roster-import-file" });
  await chrome.command("DOM.setFileInputFiles", { nodeId, files: [file] });
  await chrome.until("the import's notice", `/^NEWCOMER joined the roster\.$/.test(document.querySelector("#roster-import-status").textContent)`, 20);
  await page.settle();
  if (!/Add a character: Add Exit/.test(await page.text())) await page.press("a", /Add a character: Add Exit/);
  let listed = await page.text();
  for (let presses = 0; presses < 8 && !/NEWCOMER/.test(listed); presses++) listed = await page.press("end");
  assert.match(listed, /NEWCOMER/, "the game's own Add list shows the import");
  await chrome.screenshot(join(output, "roster-import.png"));
  pass("roster: Import took NEWCOMER, and the game's Add list shows it");
  console.log("Verified the map, journal, View and roster features in the packaged game.");
} finally {
  await game.close();
}
