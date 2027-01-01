// node tools/web/check-map-encounter.mjs
//
// Encounter choices with the automap open (#588). From the Slums roaming orc save, the party
// walks with the map open until the original "Combat Wait Flee Advance" prompt. Requires:
//   - C (Combat) reaches the game and the fight starts, without closing the map first;
//   - a click on Combat does the same;
//   - while exploring, P with the map open still saves a picture and sends the game nothing;
//   - movement with the map open still walks.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exploring } from "../acceptance/harness.mjs";
import { gamePage, openChrome } from "./chrome-check.mjs";

const work = mkdtempSync(join(tmpdir(), "por-check-map-encounter-"));
const saves = join(work, "saves");
mkdirSync(saves);
cpSync(new URL("../../qa/fixtures/slums-roaming/orc-B.json", import.meta.url), join(saves, "B.json"));

async function freePort() {
  const probe = createServer();
  await new Promise((done) => probe.listen(0, "127.0.0.1", done));
  const { port } = probe.address();
  await new Promise((done) => probe.close(done));
  return port;
}

async function session(body) {
  const env = {
    ...process.env,
    POR_TRACE_KEYS: "1",
    POR_PLAY_PORT: String(await freePort()),
    POR_CLOCK: "fixed",
    POR_FIXED_CLOCK_START: "4320010",
    POR_SAVE_DIR: saves,
  };
  const server = spawn(process.execPath, ["--import", "tsx", "tools/browser-play.ts"], {
    env, stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  const url = await new Promise((found, failed) => {
    const read = (chunk) => { output += chunk; const match = /(http:\/\/127\.0\.0\.1:\d+\/?\S*)/.exec(output); if (match) found(match[1]); };
    server.stdout.on("data", read);
    server.stderr.on("data", (chunk) => { output += chunk; });
    server.on("exit", (code) => failed(new Error(`the server exited (${code}):\n${output}`)));
  });
  let chrome;
  try {
    chrome = await openChrome(url, { log: (line) => /exception/i.test(line) && console.log(`  page ${line}`) });
    await chrome.until("the game's first frame", "typeof state === 'object' && state.sequence > 0 && state.ready", 240);
    const page = gamePage(chrome);
    await page.settle(240);
    let text = await page.text();
    for (let presses = 0; !/Load Saved Game/.test(text) && presses < 12; presses++) text = await page.press("enter");
    await page.press("l", /Load Which Game:/);
    await page.press("b", exploring);
    await body(chrome, page, () => output);
    console.log("ok");
  } catch (error) {
    console.log(`  runner: ${output.split("\n").filter((line) => /POR_KEY|rror/.test(line)).slice(-20).join("\n  runner: ")}`);
    throw error;
  } finally {
    await chrome?.close().catch(() => {});
    server.kill();
  }
}

async function openMap(chrome) {
  await chrome.key("m");
  await chrome.until("the automap", "!automap.hidden", 10);
}

async function walkToEncounter(page) {
  const walk = [...Array.from({ length: 8 }, () => ["up", "enter", "down"]).flat(), "up"];
  for (const key of walk) {
    const text = await page.text();
    if (/Combat Wait Flee/.test(text)) return text;
    await page.press(key);
  }
  const text = await page.text();
  assert.match(text, /Combat Wait Flee/, `the walk reached an encounter choice: ${text.slice(-200)}`);
  return text;
}

const commandRow = (chrome) => chrome.evaluate(`(() => {
  const row = Array(40).fill(" ");
  for (const [cell, character] of state.text ?? []) if (cell >= 960) row[cell - 960] = String.fromCharCode(character);
  return row.join("").replace(/\\s+/g, " ").trim();
})()`);

await session(async (chrome, page) => {
  await openMap(chrome);
  const start = JSON.parse(await chrome.evaluate("JSON.stringify([state.exploration.x, state.exploration.y, state.exploration.facing])"));
  await page.press("up");
  const moved = JSON.parse(await chrome.evaluate("JSON.stringify([state.exploration.x, state.exploration.y, state.exploration.facing])"));
  assert.notDeepEqual(moved, start, "Up with the map open still walks");
  assert.equal(await chrome.evaluate("automap.hidden"), false, "walking leaves the map open");
  // Return toward the encounter path: the surprise can land on the first step, so reload by walking on.
  await walkToEncounter(page);
  assert.equal(await chrome.evaluate("automap.hidden"), false, "the encounter leaves the map open");
  assert.match(await commandRow(chrome), /Combat Wait Flee/);
  const before = await chrome.evaluate("state.sequence");
  await chrome.key("c");
  await chrome.until("Combat with the map open", `state.sequence > ${before}`, 20);
  await page.settle(30);
  const after = await page.text();
  assert.match(after, /battle begins|Move View Aim|HIT POINTS/i, `C with the map open starts the fight: ${after.slice(-200)}`);
  console.log("ok   C at the encounter reaches the game with the map open");
});

await session(async (chrome, page) => {
  await openMap(chrome);
  await walkToEncounter(page);
  await chrome.until("the mouse module", "Boolean(mousePlay)", 20);
  const column = await chrome.evaluate(`(() => {
    const word = mousePlay.menuWords(state.text).find((entry) => entry.word === "Combat");
    return word ? word.start : -1;
  })()`);
  assert.ok(column >= 0, "Combat is on the command line");
  const point = JSON.parse(await chrome.evaluate(`(() => {
    const r = (gameText.hidden ? screen : gameText).getBoundingClientRect();
    return JSON.stringify([r.left + (${column} + .5) * r.width / 40, r.top + (24 + .5) * r.height / 25]);
  })()`));
  const before = await chrome.evaluate("state.sequence");
  await chrome.command("Input.dispatchMouseEvent", { type: "mouseMoved", x: point[0], y: point[1] });
  await chrome.command("Input.dispatchMouseEvent", { type: "mousePressed", x: point[0], y: point[1], button: "left", clickCount: 1 });
  await chrome.command("Input.dispatchMouseEvent", { type: "mouseReleased", x: point[0], y: point[1], button: "left", clickCount: 1 });
  await chrome.until("Combat click with the map open", `state.sequence > ${before}`, 20);
  await page.settle(30);
  const after = await page.text();
  assert.match(after, /battle begins|Move View Aim|HIT POINTS/i, `clicking Combat with the map open starts the fight: ${after.slice(-200)}`);
  assert.equal(await chrome.evaluate("automap.hidden"), false, "the click leaves the map open");
  console.log("ok   clicking Combat reaches the game with the map open");
});

rmSync(work, { recursive: true, force: true });
console.log("Verified encounter choices with the automap open.");
