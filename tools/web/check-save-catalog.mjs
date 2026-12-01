// node tools/web/check-save-catalog.mjs [--shots DIR]   (npm run verify:save-catalog)
//
// The save catalog (#402) beside the game's Load and Save prompts, in headless Chrome with the runner,
// from qa/fixtures/walk-grishnak-inn/after (slot H, saved before the catalog existed). Requires:
//   - at "Load Which Game" the panel lists the slots the game offers: H, with its party's names, and a
//     damaged slot file J as "Unreadable", which cannot be chosen (the game still starts);
//   - choosing H's row loads slot H through the game's own prompt (the party is exploring after);
//   - at "Save Which Game" every row is enabled; saving to E writes the real time and the party's area
//     into slot E, and the next Load lists E with its place and time;
//   - saving over E keeps the first save as E's backup; at Load, Restore swaps them, and loading E
//     then returns the party to where the first save was made;
//   - the panel is gone once the prompt is.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { exploring } from "../acceptance/harness.mjs";
import { gamePage, openChrome } from "./chrome-check.mjs";

const args = process.argv.slice(2);
const shots = args.includes("--shots") ? resolve(args[args.indexOf("--shots") + 1]) : undefined;
if (shots) mkdirSync(shots, { recursive: true });
const work = mkdtempSync(join(tmpdir(), "por-check-saves-"));
const saves = join(work, "saves");
mkdirSync(saves);
cpSync(new URL("../../qa/fixtures/walk-grishnak-inn/after/H.json", import.meta.url), join(saves, "H.json"));
// A damaged slot file: the game still starts, and the list says J cannot be read.
writeFileSync(join(saves, "J.json"), '{"version":1,"name":"SAVGAMJ.D');
const log = (line) => console.log(line);

async function freePort() {
  const probe = createServer();
  await new Promise((done) => probe.listen(0, "127.0.0.1", done));
  const { port } = probe.address();
  await new Promise((done) => probe.close(done));
  return port;
}

async function session(name, body) {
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
    await chrome.until("the catalog", "!saveCatalogPanel.hidden && document.querySelectorAll('#save-slots button').length > 0", 20);
    await body(chrome, page);
    log(`ok   ${name}`);
  } finally {
    await chrome?.close().catch(() => {});
    server.kill();
  }
}

const rows = (chrome) => chrome.evaluate(`JSON.stringify([...document.querySelectorAll("#save-slots button[data-slot]")].map((b) => [b.dataset.slot, b.textContent.trim(), b.disabled]))`).then(JSON.parse);

let area, firstPosition, secondPosition;
const where = (chrome) => chrome.evaluate("JSON.stringify([state.exploration.area, state.exploration.mapId, state.exploration.x, state.exploration.y, state.exploration.facing])");
await session("Load lists the slots, loads by its row, and Save stamps place and time", async (chrome, page) => {
  let list = await rows(chrome);
  // Load offers only H, as the game's own prompt does; H predates place and time. J's file is damaged.
  assert.deepEqual(list, [["H", "H AELAR, BRENNAN +5", false], ["J", "J Unreadable: the file is damaged", true]]);
  if (shots) await chrome.screenshot(join(shots, "load-catalog.png"));
  // H's row presses H at the game's own prompt.
  await chrome.evaluate(`document.querySelector('#save-slots button[data-slot="H"]').click()`);
  await chrome.until("exploring after the load", "saveCatalogPanel.hidden && Boolean(state.exploration)", 60);
  area = await chrome.evaluate("state.exploration.area");
  // Save to E from Camp.
  await page.settle();
  await page.press("e", /Camp: Save View Magic Rest Alter Exit/);
  await page.press("s", /Save Which Game/);
  await chrome.until("the save catalog", "!saveCatalogPanel.hidden", 10);
  list = await rows(chrome);
  assert.deepEqual(list.map(([letter]) => letter), [..."ABCDEFGHIJ"], "Save lists every slot");
  assert.ok(list.every(([, , disabled]) => !disabled), "Every slot can be saved over");
  assert.equal(list.find(([letter]) => letter === "A")[1], "A Empty");
  if (shots) await chrome.screenshot(join(shots, "save-catalog.png"));
  assert.equal(await chrome.evaluate(`document.querySelector("#save-catalog-title").textContent`), "Save the game");
  const before = Date.now();
  await page.press("e", /Quit TO DOS Yes No/i);
  const slot = JSON.parse(readFileSync(join(saves, "E.json"), "utf8"));
  assert.ok(slot.savedAt >= before - 60_000 && slot.savedAt <= Date.now(), `E keeps the real time: ${slot.savedAt}`);
  assert.deepEqual(slot.place, { area }, "E keeps the party's area");

  // Save over E after a step: the first save becomes E's backup (#402 stage 2).
  await page.press("n", /Camp: Save View Magic Rest Alter Exit/);
  await page.press("e", exploring);
  firstPosition = await where(chrome);
  for (let step = 0; step < 4 && await where(chrome) === firstPosition; step++) {
    await page.settle();
    for (const turn of [[], ["left"], ["right"], ["left", "left"]][step]) await page.press(turn);
    await page.press("up");
  }
  secondPosition = await where(chrome);
  assert.notEqual(secondPosition, firstPosition, "the party moved before the second save");
  await page.settle();
  await page.press("e", /Camp: Save View Magic Rest Alter Exit/);
  await page.press("s", /Save Which Game/);
  await page.press("e", /Quit TO DOS Yes No/i);
  const backup = JSON.parse(readFileSync(join(saves, "E.json"), "utf8")).backup;
  assert.equal(backup?.savedAt, slot.savedAt, "the first save of E is now its backup");
});

await session("the next Load lists E with its place and time", async (chrome, page) => {
  const list = await rows(chrome);
  const e = list.find(([letter]) => letter === "E");
  const place = await chrome.evaluate(`geographyModel.areas?.find((entry) => entry.id === ${area})?.label ?? areaNames[${area}] ?? "Area ${area}"`);
  assert.match(e[1], new RegExp(`^E AELAR, BRENNAN \\+5  ·  ${place.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}  ·  \\d{1,2} [A-Z][a-z]{2} \\d{4}, \\d{2}:\\d{2}$`), e[1]);
  log(`ok   ${e[1]}`);
  if (shots) await chrome.screenshot(join(shots, "load-catalog-dated.png"));
  // Name E (#402): the words go in E's record and lead its row; the game's prompt is unchanged.
  await chrome.evaluate(`document.querySelector('#save-slots button[data-describe="E"]').click()`);
  await chrome.evaluate(`(() => { const input = document.querySelector('#save-slots .slot-describe input');
    input.value = "Before the inn"; input.form.requestSubmit(); })()`);
  await chrome.until("the named slot", `state.saveCatalog?.find((slot) => slot.letter === "E")?.description === "Before the inn"`, 20);
  assert.equal(JSON.parse(readFileSync(join(saves, "E.json"), "utf8")).description, "Before the inn");
  const named = await chrome.evaluate(`document.querySelector('#save-slots button[data-slot="E"]').textContent`);
  assert.match(named, /^E "Before the inn"  ·  AELAR, BRENNAN \+5/, named);
  assert.match(await page.text(), /Load Which Game:/, "naming leaves the game at its own prompt");
  log(`ok   ${named}`);
  if (shots) await chrome.screenshot(join(shots, "load-catalog-named.png"));
  // E's earlier save is offered with Restore; Restore swaps it in, and loading E returns to it.
  const earlier = await chrome.evaluate(`document.querySelector('#save-slots button[data-restore="E"]')?.parentElement.textContent ?? ""`);
  assert.match(earlier, /^Earlier: AELAR, BRENNAN \+5/, earlier);
  // After Restore the named save is the earlier one, with its name.
  await chrome.evaluate(`document.querySelector('#save-slots button[data-restore="E"]').click()`);
  await chrome.until("the swapped slot", `state.saveCatalog?.find((slot) => slot.letter === "E")?.savedAt < state.saveCatalog?.find((slot) => slot.letter === "E")?.backup?.savedAt`, 20);
  assert.match(await page.text(), /Load Which Game:/, "Restore leaves the game at its own prompt");
  assert.equal(JSON.parse(readFileSync(join(saves, "E.json"), "utf8")).backup.description, "Before the inn", "the name stays with its save");
  await chrome.evaluate(`document.querySelector('#save-slots button[data-slot="E"]').click()`);
  await chrome.until("exploring after the load", "saveCatalogPanel.hidden && Boolean(state.exploration)", 60);
  assert.equal(await where(chrome), firstPosition, "Loading E after Restore returns to the first save");
  log("ok   Restore puts E's earlier save back, and the later one becomes its backup");
});

await session("Copy keeps a save beside its slot, and Restore swaps it back in", async (chrome, page) => {
  // E holds the first save now (the name stayed with the later one, its backup). Copy it, then bring
  // the later save back with the backup's Restore.
  await chrome.evaluate(`document.querySelector('#save-slots button[data-copy="E"]').click()`);
  await chrome.until("the copy", `state.saveCatalog?.find((slot) => slot.letter === "E")?.copies?.length === 1`, 20);
  const copyLine = await chrome.evaluate(`document.querySelector('#save-slots .slot-copy')?.textContent ?? ""`);
  assert.match(copyLine, /^Copy kept .*: AELAR, BRENNAN \+5.*Restore Forget$/, copyLine);
  log(`ok   ${copyLine}`);
  await chrome.evaluate(`document.querySelector('#save-slots button[data-restore="E"]').click()`);
  await chrome.until("the later save back in E", `state.saveCatalog?.find((slot) => slot.letter === "E")?.savedAt > state.saveCatalog?.find((slot) => slot.letter === "E")?.backup?.savedAt`, 20);
  if (shots) await chrome.screenshot(join(shots, "load-catalog-copy.png"));
  // The copy's Restore swaps the first save back in; the later save is kept as the copy.
  await chrome.evaluate(`document.querySelector('#save-slots button[data-restore-copy="E 0"]').click()`);
  await chrome.until("the copy restored", `state.saveCatalog?.find((slot) => slot.letter === "E")?.copies?.[0]?.description === "Before the inn"`, 20);
  const record = JSON.parse(readFileSync(join(saves, "E.json"), "utf8"));
  assert.equal(record.copies.length, 1, "the save it replaced is kept as the copy");
  assert.ok(record.copies[0].savedAt > record.savedAt, "and it is the later save");
  assert.match(await page.text(), /Load Which Game:/, "copies leave the game at its own prompt");
  await chrome.evaluate(`document.querySelector('#save-slots button[data-slot="E"]').click()`);
  await chrome.until("exploring after the load", "saveCatalogPanel.hidden && Boolean(state.exploration)", 60);
  assert.equal(await where(chrome), firstPosition, "Loading E after the copy's Restore returns to the first save");
  log("ok   the copy's Restore swaps it with E's save, and loading E returns to it");
});

rmSync(work, { recursive: true, force: true });
console.log("Verified the save catalog beside the game's Load and Save prompts.");
