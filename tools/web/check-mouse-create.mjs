// node tools/web/check-mouse-create.mjs [--shots DIR]   (npm run verify:mouse-create)
//
// Character creation by mouse (#514), in headless Chrome, from the game's first menu with no saves.
// Every choice is a click: Create New Character (its marked letter), then on each of the race, gender,
// class and alignment lists one click on the row (Home or End until it is highlighted, then Enter); Yes
// to keep the roll; Keep for the portrait, Exit for the icon, Yes to the icon. Only
// the name is typed (a name has no mouse equivalent in the original either). Each click must send exactly
// the keys it stands for (the runner's POR_KEY trace), and the sheet the game rolls has every choice.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { gamePage, openChrome } from "./chrome-check.mjs";
import { mouseClicks } from "./mouse-clicks.mjs";

const args = process.argv.slice(2);
const shots = args.includes("--shots") ? resolve(args[args.indexOf("--shots") + 1]) : undefined;
if (shots) mkdirSync(shots, { recursive: true });
const pass = (what) => console.log(`ok   ${what}`);
const saves = mkdtempSync(join(tmpdir(), "por-mouse-create-"));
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
const { keys, click, clickWord, rowOf, sent } = mouseClicks(chrome, () => output);
const commandRow = () => chrome.evaluate("commandRow()");
const choices = { race: "Elf", gender: "Female", classes: "Fighter/Magic-User", alignment: "Chaotic Good" };
try {
  await chrome.until("first frame", "typeof state === 'object' && state.sequence > 0 && state.ready", 240);
  const page = gamePage(chrome);
  await page.settle(240);
  await chrome.until("publisher finishes", "!publisherSplashUp()", 40);
  await chrome.until("the mouse module", "Boolean(mousePlay)", 20);
  let text = await page.text();
  for (let presses = 0; !/Create New Character/.test(text) && presses < 12; presses++) text = await page.press("enter");
  const start = keys().length;
  const [createColumn, createRow] = await rowOf("/Create New Character/");
  await click(createColumn + 3, createRow, ["c"]);
  await chrome.until("the races", "/Half-Elf/.test(state.text.map(([, c]) => String.fromCharCode(c)).join(''))", 20).catch(() => {});
  // A list row: the keys a click on it stands for (Home or End to it), then a second click (Enter).
  const list = () => chrome.evaluate("JSON.stringify(mousePlay.highlightedList(state.text) ?? null)").then(JSON.parse);
  for (const [field, words] of Object.entries(choices)) {
    await page.settle();
    const found = await rowOf(`/^\\s*${words.replace("/", "\\/").replace("-", "\\-")}\\s*$/`);
    assert.ok(found, `the ${field} list offers ${words}`);
    const [column, row] = found;
    const highlighted = await list();
    assert.ok(highlighted, `the ${field} list has a highlight`);
    const steps = row - highlighted.selected;
    // Creation's lists are the page's choice rows: one click moves the highlight there with the game's own
    // Home or End and chooses it with Enter.
    await click(column + 1, row, [...Array(Math.abs(steps)).fill(steps > 0 ? "end" : "home"), "enter"]);
    pass(`${field}: one click on ${words} sends ${Math.abs(steps)} steps and Enter`);
  }
  await page.settle();
  assert.match(await commandRow(), /Keep this character\? Yes No\s*$/);
  const sheet = await page.text();
  for (const words of Object.values(choices)) assert.ok(sheet.includes(words), `the roll shows ${words}`);
  if (shots) await chrome.screenshot(join(shots, "mouse-create-roll.png"));
  await clickWord("Yes");
  await chrome.until("the name", "/Character name:/.test(commandRow())", 20);
  const typedFrom = keys().length;
  for (const letter of "MOUSEY") await page.press(letter.toLowerCase());
  await page.press("enter");
  const typed = keys().slice(typedFrom);
  await page.settle();
  for (const [step, wanted] of [["Keep", /Parts color-1 color-2 Size Exit\s*$/], ["Exit", /Is this icon ok\? Yes No\s*$/], ["Yes", /Create New Character/]]) {
    await clickWord(step);
    await page.settle();
    if (step !== "Yes") assert.match(await commandRow(), wanted, `${step} leads on (keys ${JSON.stringify(keys().slice(-12))})`);
  }
  assert.match(await page.text(), /Create New Character/, "creation ends on the game's menu");
  assert.deepEqual(keys().slice(start), [...sent.slice(0, sent.length - 3), ...typed, ...sent.slice(-3)], "every key was a click's, but for the typed name");
  pass(`MOUSEY created: ${sent.length} keys from clicks, the name typed (${typed.length} keys)`);
  console.log("Verified character creation by mouse.");
} finally {
  await chrome.close().catch(() => {});
  server.kill();
  rmSync(saves, { recursive: true, force: true });
}
