// node tools/web/check-temple-repair.mjs [--shots DIR]   (npm run check:temple-repair)
//
// Temple Repair (#526) in headless Chrome: qa/fixtures/sokal-six-fighters slot H walks to the Temple of
// Tyr, Enna sells her jewels and the party pools its money. The temple menu's line, in the game font,
// quotes Raise Dead x3 and the wounds; R asks "Repair? Yes No", and Yes buys through the temple's own
// Heal until the money runs out, then says what it bought and what the money did not reach.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { gamePage, openChrome } from "./chrome-check.mjs";

const args = process.argv.slice(2);
const shots = args.includes("--shots") ? resolve(args[args.indexOf("--shots") + 1]) : undefined;
if (shots) mkdirSync(shots, { recursive: true });
const work = mkdtempSync(join(tmpdir(), "por-check-temple-"));
const saves = join(work, "saves");
mkdirSync(saves);
copyFileSync(new URL("../../qa/fixtures/sokal-six-fighters/H.json", import.meta.url), join(saves, "H.json"));
const templeMenu = /Heal View (?:Take )?Pool (?:Share )?Appraise Exit\s*$/;
async function freePort() {
  const probe = createServer();
  await new Promise((done) => probe.listen(0, "127.0.0.1", done));
  const { port } = probe.address();
  await new Promise((done) => probe.close(done));
  return port;
}
const env = { ...process.env, POR_PLAY_PORT: String(await freePort()), POR_CLOCK: "fixed", POR_SAVE_DIR: saves };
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
  chrome = await openChrome(url, { log: (line) => /exception/i.test(line) && console.log(`  page ${line}`) });
  await chrome.until("the game's first frame", "typeof state === 'object' && state.sequence > 0 && state.ready", 240);
  const page = gamePage(chrome);
  await page.settle(240);
  let text = await page.text();
  for (let presses = 0; !/Load Saved Game/.test(text) && presses < 12; presses++) text = await page.press("enter");
  await page.press("l", /Load Which Game:/);
  await page.press("h");
  for (const key of ["up", "y", "up", "up", "right", ...Array(6).fill("up"), "left", "up", "right", "up", "right", "up"]) await page.press(key);
  await page.press("y", templeMenu);
  for (let presses = 0; presses < 8 && (await chrome.evaluate("state.templeCare?.members[state.templeCare.actor]?.name")) !== "ENNA"; presses++) await page.press("end");
  await page.press("a");
  for (let sold = 0; sold < 3; sold++) { await page.press("j"); await page.press("s"); }
  await page.press("p", templeMenu);
  const line = () => chrome.evaluate("templeRepairLine.hidden ? '' : templeRepairLine.textContent");
  assert.match(await line(), /Raise Dead x3: 16,500 gp; then \d+ hp of wounds/, "the quote");
  if (shots) await chrome.screenshot(join(shots, "temple-repair.png"));
  await chrome.key("r");
  await chrome.until("Repair? Yes No", "templeRepairLine.textContent.includes('Repair? Yes No')", 30);
  await chrome.key("y");
  await chrome.until("the repair", "!repairing && templeRepairLine.textContent.includes('Bought')", 600);
  const done = await line();
  // The jewels fetch what the game appraises and the cures roll their own dice: the money runs out at the Theurgist.
  assert.match(done, /Bought \d+ for [\d,]+ gp\. Not enough money for Raise Dead for THEURGIST\./, done);
  console.log(`ok   ${done.replace(/\s+/g, " ")}`);
  if (shots) await chrome.screenshot(join(shots, "temple-repaired.png"));
} catch (error) {
  console.log(`  runner: ${output.split("\n").filter((entry) => /rror/.test(entry)).slice(-20).join("\n  runner: ")}`);
  throw error;
} finally {
  await chrome?.close().catch(() => {});
  server.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log("Verified temple Repair in Chrome.");
