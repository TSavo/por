// node tools/web/check-thrown-return.mjs [--shots DIR]   (npm run verify:thrown-return-page)
//
// Return thrown weapons (#534) in headless Chrome: the page's own automatic run at the treasure. From the
// spell-aim fixture with each member holding one readied Hand Axe +1 (tools/acceptance/thrown-axe-
// fixture.mjs), the fight is played with Aim at a kobold out of reach (a throw) on each member's first
// turn and Quick after. At the treasure the page, with nobody pressing anything, takes each listed axe
// back with the game's own Take and readies it, says so under the game, and leaves nothing listed; every
// thrower then carries its axe. With the Settings row off, the page leaves the treasure alone.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { axeFixture } from "../acceptance/thrown-axe-fixture.mjs";
import { gamePage, openChrome } from "./chrome-check.mjs";

const args = process.argv.slice(2);
const shots = args.includes("--shots") ? resolve(args[args.indexOf("--shots") + 1]) : undefined;
if (shots) mkdirSync(shots, { recursive: true });
const treasureMenu = /View (?:Take )?Pool (?:Share )?Exit\s*$/;
const pass = (what) => console.log(`ok   ${what}`);
async function freePort() {
  const probe = createServer();
  await new Promise((done) => probe.listen(0, "127.0.0.1", done));
  const { port } = probe.address();
  await new Promise((done) => probe.close(done));
  return port;
}

async function play(on) {
  const saves = axeFixture();
  const env = { ...process.env, POR_PLAY_PORT: String(await freePort()), POR_CLOCK: "fixed", POR_SAVE_DIR: saves };
  const server = spawn(process.execPath, ["--import", "tsx", "tools/browser-play.ts"], { env, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  const url = await new Promise((found, failed) => {
    const read = (chunk) => { output += chunk; const match = /(http:\/\/127\.0\.0\.1:\d+\/?\S*)/.exec(output); if (match) found(match[1]); };
    server.stdout.on("data", read);
    server.stderr.on("data", (chunk) => { output += chunk; });
    server.on("exit", (code) => failed(new Error(`the server exited (${code}):\n${output}`)));
  });
  const chrome = await openChrome(url, { log: (line) => /exception/i.test(line) && console.log(`  page ${line}`) });
  const close = async () => { await chrome.close().catch(() => {}); server.kill(); rmSync(saves, { recursive: true, force: true }); };
  try {
    await chrome.until("the game's first frame", "typeof state === 'object' && state.sequence > 0 && state.ready", 240);
    await chrome.evaluate(`(() => { const box = document.querySelector("#return-thrown-setting"); if (box.checked !== ${on}) box.click(); return box.checked; })()`);
    const page = gamePage(chrome);
    // The page acts the moment the treasure is up, so the list it acted on is caught as it appears.
    await chrome.evaluate("setInterval(() => { if (state.thrownReturns && !window.thrownSeen) window.thrownSeen = JSON.parse(JSON.stringify(state.thrownReturns)); }, 10), true");
    await page.settle(240);
    let text = await page.text();
    for (let presses = 0; !/Load Saved Game/.test(text) && presses < 12; presses++) text = await page.press("enter");
    await page.press("l", /Load Which Game:/);
    await page.press("b");
    text = await page.press("up");
    if (/Locked/.test(text)) text = await page.press("b");
    // The fight: each member throws (Aim at a kobold two or more squares off, Target) once, then Quick.
    const rowsOf = `(() => { const cells = Array(1000).fill(" "); for (const [cell, c] of state.text ?? []) cells[cell] = String.fromCharCode(c);
      return Array.from({ length: 25 }, (_, row) => cells.slice(row * 40, row * 40 + 40).join("")); })()`;
    const shown = async () => {
      const rows = await chrome.evaluate(rowsOf);
      const at = rows.findIndex((row) => /^\s{20,}Hitpoints \d+\s*$/.test(row));
      const panel = at < 1 ? [] : rows.slice(0, 24).map((row) => row.slice(rows[at].search(/\S/)).trim()).filter(Boolean);
      const hitpoints = panel.findIndex((line) => /^Hitpoints \d+$/.test(line));
      const range = /Range = (\d+)/.exec(rows.join("\n"));
      return { name: panel[hitpoints - 1], range: range ? +range[1] : undefined, menu: rows[24].trim() };
    };
    // A fight the computer plays (Quick) runs a while between prompts.
    const fightPress = (key) => page.press(key, undefined, 600);
    const turned = new Set();
    for (let presses = 0; presses < 400; presses++) {
      await page.settle(600);
      text = await page.text();
      if (treasureMenu.test(text)) break;
      const now = await shown();
      if (process.env.POR_CHECK_TRACE) console.error(`[${presses}] ${now.name ?? "-"} | ${now.menu}`);
      if (/Continue Battle:Yes No$/.test(now.menu)) { await fightPress("n"); continue; }
      if (!/Move View Aim .*Quick Done$/.test(now.menu)) { await fightPress("enter"); continue; }
      if (now.name && !turned.has(now.name)) {
        turned.add(now.name);
        await fightPress("a");
        let thrown = false;
        for (let place = 0; place < 12 && !thrown; place++) {
          const target = await shown();
          if (target.name === "KOBOLD" && target.range > 1 && /\bTarget\b/.test(target.menu)) { await fightPress("t"); thrown = true; }
          else await fightPress("n");
        }
        if (thrown) continue;
        await fightPress("e");
      }
      await fightPress("q");
    }
    assert.match(text, treasureMenu, "the fight is won and the treasure is up");
    const listed = await chrome.evaluate("window.thrownSeen ?? null");
    return { chrome, page, close, listed, output: () => output };
  } catch (error) { await close(); throw error; }
}

const on = await play(true);
try {
  // The page starts by itself at the treasure; wait until it has nothing left to do.
  await on.chrome.until("the page took the axes back", "!state.thrownReturns && !returningThrown && document.querySelector('#thrown-line').textContent !== ''", 120);
  const line = await on.chrome.evaluate("document.querySelector('#thrown-line').textContent");
  const listed = on.listed;
  assert.ok(listed?.returns.length, "the treasure listed thrown axes");
  console.log(`listed: ${listed.returns.map(({ name }) => name).join(", ")}; the page says: ${line}`);
  for (const { name } of listed.returns) assert.match(line, new RegExp(name, "i"), `the line names ${name}`);
  if (shots) await on.chrome.screenshot(join(shots, "thrown-return.png"));
  pass("at the treasure the page took the thrown axes back by itself and said so");
  for (const { name } of listed.returns) {
    let text = await on.page.text();
    for (let presses = 0; presses < 8 && !new RegExp(`^${name}\\b`).test(text); presses++) {
      text = await on.page.press("v");
      if (new RegExp(`^${name}\\b`).test(text)) break;
      await on.page.press("e"); text = await on.page.press("end");
    }
    text = await on.page.press("i");
    assert.match(text, /Hand Axe/, `${name} carries the axe`);
    await on.page.press("e"); await on.page.press("e");
  }
  pass("every thrower carries its axe again");
} finally { await on.close(); }

const off = await play(false);
try {
  await new Promise((done) => setTimeout(done, 4000));
  const line = await off.chrome.evaluate("document.querySelector('#thrown-line').textContent");
  assert.equal(line, "", "with the row off the page says nothing");
  assert.match(await off.page.text(), treasureMenu, "and leaves the treasure menu as it was");
  pass("with the Settings row off the page leaves the treasure alone");
} finally { await off.close(); }
console.log("Verified the page's thrown-weapon return.");
