// node tools/web/check-journal-map.mjs [--shots DIR]   (npm run verify:journal-map)
//
// Journal and map links (#397) on the page, in headless Chrome with the runner, from the party of
// qa/fixtures/walk-grishnak-inn/after (slot H). The fixture predates links, so the check gives its
// discovered map journal markers that remember leads its journal already holds, one on each of its
// three areas, one of them with two leads (several leads at one square). Requires:
//   - the journal offers Map only on leads with a remembered square;
//   - Map on another area's lead closes the journal and shows that area's Local map with the square
//     selected, no party arrow, no Mark, and its leads named under the map;
//   - that map is only looked at: a click selects a square but opens no note editor;
//   - the map's Journal command closes the map and opens the journal with that lead marked;
//   - every lead of a square is named under the map and marked in the journal;
//   - Map on a lead of the party's own map shows the party's map and its arrow;
//   - Atlas beside Map shows the illustrated plate of the lead's place (its floor's, else its area's);
//   - Region on a council commission picks out its place on the Region map, only once discovered;
//   - Local returns to the party's map; none of it moves the party or changes the game's screen.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { exploring } from "../acceptance/harness.mjs";
import { gamePage, openChrome } from "./chrome-check.mjs";

const args = process.argv.slice(2);
const shots = args.includes("--shots") ? resolve(args[args.indexOf("--shots") + 1]) : undefined;
if (shots) mkdirSync(shots, { recursive: true });
const fixture = JSON.parse(readFileSync(new URL("../../qa/fixtures/walk-grishnak-inn/after/H.json", import.meta.url), "utf8"));
const work = mkdtempSync(join(tmpdir(), "por-check-journal-map-"));
const saves = join(work, "saves");
mkdirSync(saves);
// One linked square on each discovered area; each lead is one the fixture's journal holds.
const links = { 0: ["7,7", ["harbor-trade"]], 20: ["13,5", ["council-commissions", "phlan-training-schools"]], 21: ["8,8", ["phlan-paid-rest"]] };
for (const [area, [square, leads]] of Object.entries(links)) {
  assert.ok(fixture.automap[area].cells[square], `area ${area} has explored square ${square}`);
  for (const id of leads) assert.ok(fixture.leads.some((lead) => lead.id === id), `the journal holds ${id}`);
  const [x, y] = square.split(",").map(Number);
  fixture.automap[area].markers = [{ x, y, kind: "journal", leads }];
}
writeFileSync(join(saves, "H.json"), JSON.stringify(fixture));
const log = (line) => console.log(line);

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
const where = () => chrome.evaluate(`JSON.stringify([state.exploration.area, state.exploration.mapId, state.exploration.x, state.exploration.y, state.exploration.facing])`);
const mapButtons = () => chrome.evaluate(`JSON.stringify([...document.querySelectorAll("#leads .lead-map")].map((b) => b.dataset.mapLeadId))`).then(JSON.parse);

async function clickSquare({ x, y }) {
  const point = JSON.parse(await chrome.evaluate(`(() => {
    const m = automapSvg.getScreenCTM(); const p = new DOMPoint(${x} + .5, ${y} + .5).matrixTransform(m);
    return JSON.stringify({ x: p.x, y: p.y }); })()`));
  for (const type of ["mousePressed", "mouseReleased"]) {
    await chrome.command("Input.dispatchMouseEvent", { type, x: point.x, y: point.y, button: "left", clickCount: 1 });
  }
}

async function openJournal(page) {
  await page.settle();
  await chrome.key("j");
  await chrome.until("the journal", `!journal.hidden && document.querySelectorAll("#leads li").length > 0`, 20);
}

try {
  chrome = await openChrome(url, { log: (line) => /exception/i.test(line) && log(`  page ${line}`) });
  await chrome.until("the game's first frame", "typeof state === 'object' && state.sequence > 0 && state.ready", 240);
  const page = gamePage(chrome);
  await page.settle(240);
  let text = await page.text();
  for (let presses = 0; !/Load Saved Game/.test(text) && presses < 12; presses++) text = await page.press("enter");
  await page.press("l", /Load Which Game:/);
  await page.press("h", exploring);
  await chrome.until("the links module and the map's leads", "Boolean(mapLinks) && Object.keys(linkedLeadNames).length === 4", 30);
  const party = JSON.parse(await chrome.evaluate("JSON.stringify(state.exploration)"));
  assert.ok(links[party.area] && party.mapId === undefined, `the party is on a linked map: ${JSON.stringify(party)}`);
  const ownLeads = links[party.area][1];
  const otherArea = Object.keys(links).map(Number).find((area) => area !== party.area);
  const [otherSquare, otherLeads] = links[otherArea];
  const start = await where();
  const screen = await page.text();

  // The journal offers Map on the linked leads and on no other.
  await openJournal(page);
  assert.deepEqual((await mapButtons()).sort(), Object.values(links).flatMap(([, ids]) => ids).sort(), "Map only on linked leads");
  if (shots) await chrome.screenshot(join(shots, "journal-map-command.png"));
  log("ok   the journal offers Map only on leads with a remembered square");

  // Map on another area's lead: that area's Local map, the square selected, no party arrow, no Mark.
  await chrome.evaluate(`document.querySelector('#leads .lead-map[data-map-lead-id="${otherLeads[0]}"]').click()`);
  await chrome.until("the other area's map", `journal.hidden && !automap.hidden && mapFocus?.area === ${otherArea}`, 20);
  const [ox, oy] = otherSquare.split(",").map(Number);
  assert.deepEqual(JSON.parse(await chrome.evaluate("JSON.stringify(shownMapSelection())")), { x: ox, y: oy, area: otherArea });
  assert.equal(await chrome.evaluate(`Boolean(automapSvg.querySelector("path.party"))`), false, "No party arrow on another area's map");
  assert.equal(await chrome.evaluate("markMap.hidden"), true, "Mark is for the party's own square");
  const titleOf = (id) => fixture.leads.find((lead) => lead.id === id).title;
  const otherTitle = titleOf(otherLeads[0]);
  assert.equal(await chrome.evaluate("mapLeadLine.textContent"), `Learned here: ${otherLeads.map(titleOf).join("; ")}`,
    "Every lead of the square is named");
  assert.equal(await chrome.evaluate("mapJournal.hidden"), false, "The Journal command is offered");
  if (shots) await chrome.screenshot(join(shots, "map-other-area-lead.png"));
  log("ok   Map shows another area's Local map with the lead's square selected");

  // That map is only looked at: a click selects a square and opens no editor.
  const cell = Object.values(fixture.automap[otherArea].cells).find((c) => `${c.x},${c.y}` !== otherSquare);
  await clickSquare(cell);
  assert.equal(await chrome.evaluate(`document.querySelector("#map-note-editor").hidden`), true, "No note editor on another area's map");
  assert.equal(await chrome.evaluate("mapJournal.hidden"), true, "A square without leads offers no Journal command");
  await clickSquare({ x: ox, y: oy });
  assert.equal(await chrome.evaluate("mapJournal.hidden"), false);

  // Journal from the map: the map closes, the journal opens with the lead marked.
  await chrome.evaluate("mapJournal.click()");
  await chrome.until("the journal with the lead marked", `automap.hidden && !journal.hidden && document.querySelector("#leads li.map-linked")`, 20);
  assert.equal(await chrome.evaluate(`document.querySelector("#leads li.map-linked strong").textContent`), otherTitle);
  assert.equal(await chrome.evaluate(`document.querySelectorAll("#leads li.map-linked").length`), otherLeads.length, "Every lead of the square is marked");
  assert.ok(await chrome.evaluate(`document.querySelector("#leads li.map-linked").contains(document.activeElement)`), "Focus is on the marked lead");
  if (shots) await chrome.screenshot(join(shots, "journal-marked-lead.png"));
  log("ok   the map's Journal command opens the journal with the lead marked");

  // Map on a lead of the party's own map: the party's map, its arrow, and both leads of the square.
  await chrome.evaluate(`document.querySelector('#leads .lead-map[data-map-lead-id="${ownLeads[0]}"]').click()`);
  await chrome.until("the party's map", `journal.hidden && !automap.hidden && mapFocus === undefined && shownMapSelection()`, 20);
  assert.equal(await chrome.evaluate(`Boolean(automapSvg.querySelector("path.party"))`), true);
  assert.equal(await chrome.evaluate("markMap.hidden"), false);
  assert.equal(await chrome.evaluate("mapLeadLine.textContent"), `Learned here: ${ownLeads.map(titleOf).join("; ")}`);
  if (shots) await chrome.screenshot(join(shots, "map-own-area-leads.png"));
  log("ok   Map on the party's own map shows its arrow and the square's leads");

  // Atlas beside Map: the illustrated plate of the lead's place, chosen as the map's Atlas view does.
  const plates = JSON.parse(readFileSync(new URL("../../src/maps/atlas.json", import.meta.url), "utf8"));
  const plateOf = (area) => plates.find((sheet) => sheet.areas.includes(area) && sheet.mapId === undefined && sheet.areas.length === 1) ??
    plates.find((sheet) => sheet.areas.includes(area) && sheet.mapId === undefined);
  await chrome.evaluate(`document.querySelector("#close-map").click()`);
  await chrome.until("the map closed", "automap.hidden", 5);
  await openJournal(page);
  const atlasButtons = JSON.parse(await chrome.evaluate(`JSON.stringify([...document.querySelectorAll("#leads .lead-atlas")].map((b) => b.dataset.atlasLeadId))`));
  assert.deepEqual(atlasButtons.sort(), Object.entries(links).filter(([area]) => plateOf(Number(area))).flatMap(([, [, ids]]) => ids).sort(), "Atlas on linked leads with a plate");
  await chrome.evaluate(`document.querySelector('#leads .lead-atlas[data-atlas-lead-id="${otherLeads[0]}"]').click()`);
  await chrome.until("the other area's plate", `journal.hidden && !automap.hidden && mapMode === "atlas" && mapFocus?.area === ${otherArea}`, 20);
  assert.equal(await chrome.evaluate("atlasSheet.value"), plateOf(otherArea).file, "the plate of the lead's area");
  // The plate as the city stands: a reclaimed place shows its restored variant (#401).
  const shownFile = await chrome.evaluate(`atlasFile(${JSON.stringify(plateOf(otherArea))})`);
  assert.match(await chrome.evaluate("atlasImage.getAttribute('src')"), new RegExp(encodeURIComponent(shownFile).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.equal(await chrome.evaluate("mapLeadLine.textContent"), `Learned here: ${otherLeads.map(titleOf).join("; ")}`, "the plate names the lead's square's leads");
  assert.equal(await chrome.evaluate("mapJournal.hidden"), false, "and offers the way back to the journal");
  if (shots) await chrome.screenshot(join(shots, "atlas-lead-plate.png"));
  log(`ok   Atlas shows ${plateOf(otherArea).title}, the plate of the lead's place`);

  // Region on a council commission whose place the party has discovered: the Slums (20) and Sokal Keep
  // (21) here; the auction's Podal Plaza and Cadorna's textile house are not, so their leads have none.
  await chrome.evaluate(`document.querySelector("#close-map").click()`);
  await chrome.until("the map closed", "automap.hidden", 5);
  await openJournal(page);
  const regionButtons = JSON.parse(await chrome.evaluate(`JSON.stringify([...document.querySelectorAll("#leads .lead-region")].map((b) => b.dataset.regionLeadId))`));
  assert.deepEqual(regionButtons.sort(), ["commission-ohlo", "commission-slums", "commission-sokal"],
    "Region on the commissions whose places are discovered (Ohlo's potion is fetched in the Slums)");
  await chrome.evaluate(`document.querySelector('#leads .lead-region[data-region-lead-id="commission-sokal"]').click()`);
  await chrome.until("the Region map", `journal.hidden && !automap.hidden && mapMode === "region"`, 20);
  const focused = JSON.parse(await chrome.evaluate(`JSON.stringify([...automapSvg.querySelectorAll("rect.region-area.focus")].length)`));
  assert.equal(focused, 1, "one place is picked out");
  assert.equal(await chrome.evaluate(`regionFocus.has(21) && regionFocus.size === 1`), true, "Sokal Keep");
  if (shots) await chrome.screenshot(join(shots, "region-lead-place.png"));
  log("ok   Region on the Sokal Keep commission picks out Sokal Keep on the Region map; the auction has none");
  await chrome.evaluate(`document.querySelector("#close-map").click()`);
  await chrome.until("the map closed", "automap.hidden && regionFocus === undefined", 5);
  await chrome.evaluate("toggleAutomap()");

  // Local returns to the party's map after looking at another; Escape and Exit close it.
  await chrome.evaluate("mapFocus = { area: " + otherArea + " }; renderAutomap()");
  await chrome.evaluate("localMap.click()");
  assert.equal(await chrome.evaluate(`mapFocus === undefined && Boolean(automapSvg.querySelector("path.party"))`), true, "Local is the party's map");
  await chrome.evaluate(`document.querySelector("#close-map").click()`);
  await chrome.until("the map closed", "automap.hidden", 5);
  assert.equal(await where(), start, "Following links never moved the party");
  await page.settle();
  assert.equal(await page.text(), screen, "Following links leaves the game's screen as it was");
  log("ok   Local returns to the party's map; the party never moved");
} catch (error) {
  log(`  runner: ${output.split("\n").filter((line) => /POR_KEY|rror/.test(line)).slice(-20).join("\n  runner: ")}`);
  throw error;
} finally {
  await chrome?.close().catch(() => {});
  server.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log("Verified journal and map links: Map on linked leads, another area's map looked at only, Journal marks the lead.");
