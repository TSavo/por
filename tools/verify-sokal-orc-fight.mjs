// node tools/verify-sokal-orc-fight.mjs
//
// The Sokal Keep courtyard fight (#589): 4 ORC LEADER, 15 HOBGOBLIN and 31 ORC, entered from the
// trained party's save at (9,11 E) after the rest of the keep is already clear. Enhanced AI routing
// is on. The fight must keep producing frames and reach Continue Battle; a step-budget stop fails.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync } from "node:fs";
import { createInterface } from "node:readline";
import { join } from "node:path";

const saveDir = mkdtempSync(join("out", "sokal-orc-fight-"));
mkdirSync(saveDir, { recursive: true });
copyFileSync("qa/fixtures/sokal-six-fighters/J.json", join(saveDir, "J.json"));

const runner = spawn(process.execPath, ["--import", "tsx", "tools/boot-translated.ts"], {
  env: {
    ...process.env,
    POR_PREGEN_PARTY: "0",
    POR_BROWSER_PLAY: "1",
    POR_SAVE_DIR: saveDir,
    POR_BOOT_KEY_FILE: "",
    POR_BOOT_KEYS: "31000000:1c0d,45000000:266c,52000000:246a",
    POR_LIVE_AT: "85000000",
    POR_BOOT_STEPS: "450000000",
    POR_CLOCK: "fixed",
    POR_INPUT_COMPAT: "discard-poll-prompt",
    POR_TRACE_ROUTE: "1",
  },
  stdio: ["pipe", "pipe", "pipe"],
});

const lines = createInterface({ input: runner.stdout });
const iterator = lines[Symbol.asyncIterator]();
let lastText = "";
let frames = 0;
let stderr = "";
runner.stderr.on("data", (chunk) => { stderr += chunk; });

function visibleText(frame) {
  const cells = Array(1000).fill(" ");
  for (const [cell, character] of frame.text ?? []) cells[cell] = String.fromCharCode(character);
  return cells.join("").toLowerCase().replace(/ +/g, " ");
}

let timer = setTimeout(() => runner.kill(), 90_000);
async function nextFrame() {
  for (;;) {
    const { value, done } = await iterator.next();
    if (done || (typeof value === "string" && (value.startsWith("entry:") || value.startsWith("POR_CRASH")))) {
      throw new Error(`${done ? "Runner stopped" : value} after ${frames} frames\n${lastText}\n${stderr.slice(-2000)}`);
    }
    if (typeof value === "string" && value.startsWith("POR_FRAME ")) {
      clearTimeout(timer);
      timer = setTimeout(() => runner.kill(), 90_000);
      frames++;
      const frame = JSON.parse(value.slice(10));
      lastText = visibleText(frame);
      return frame;
    }
  }
}

async function send(command) {
  runner.stdin.write((command.startsWith(":presentation ") ? command : `:presentation enhanced|${command}`) + "\n");
  return nextFrame();
}

const walk = [
  "up", "left", "up", "up", "up", "up", "up", "up", "up", "enter", "y",
  "right", "left", "up", "up", "left", "up",
];

try {
  let frame = await nextFrame();
  assert.match(lastText, /9,11 e/, `the trained party starts at the courtyard approach: ${lastText}`);
  frame = await send("space");
  for (const key of walk) frame = await send(key);
  assert.match(lastText, /9,5 w/, `the party stands west of the courtyard: ${lastText}`);
  frame = await send("up");
  for (let i = 0; i < 8 && !/hitpoints|move view aim/.test(lastText); i++) frame = await send("enter");
  assert.match(lastText, /hitpoints|move view aim/, `the courtyard fight starts: ${lastText}`);
  frame = await send("q");
  frame = await send("alt-m");
  let polls = 0;
  while (polls < 1400 && !/continue battle|party has won|party has been destroyed/.test(lastText)) {
    if (frame.automaticCombat || frame.battleEntryPolling || frame.presentationPolling) frame = await send(":poll");
    else if (/move view aim|quick/.test(lastText)) frame = await send("q");
    else frame = await send("space");
    polls++;
  }
  const routes = stderr.split("\n").filter((line) => line.startsWith("POR_AI_ROUTE"));
  assert.match(lastText, /continue battle|party has won|party has been destroyed/,
    `the courtyard fight reaches its end: ${lastText}`);
  assert.ok(routes.length > 0, "Enhanced AI routing searched routes during the courtyard fight");
  console.log(`Sokal Keep courtyard fight: ${polls} polls, ${routes.length} AI routes, ended at: ${lastText.trim()}`);
} finally {
  clearTimeout(timer);
  runner.kill();
}
