// node tools/web/check-record-kill.mjs [--shots DIR]   (npm run verify:record-kill)
//
// A character's Record (#399) with real kills, in headless Chrome. The recorded route of
// check-character-record.mjs has no kill (its other fights are developer wins), so here a real fight is
// played: the thrown-axe fixture's kobolds, every turn Quick (the game plays it). At the treasure, View on
// each member and the Record show Kills, Damage dealt and Damage taken equal to what the game's own
// damage routine reported (POR_TRACE_STATISTICS), and the party has killed at least one kobold.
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
const saves = axeFixture();
const probe = createServer();
await new Promise((done) => probe.listen(0, "127.0.0.1", done));
const port = probe.address().port;
await new Promise((done) => probe.close(done));
let output = "";
const server = spawn(process.execPath, ["--import", "tsx", "tools/browser-play.ts"], {
  env: { ...process.env, POR_PLAY_PORT: String(port), POR_CLOCK: "fixed", POR_SAVE_DIR: saves, POR_TRACE_STATISTICS: "1" },
  stdio: ["ignore", "pipe", "pipe"],
});
const url = await new Promise((found, failed) => {
  const read = (chunk) => { output += chunk; const match = /(http:\/\/127\.0\.0\.1:\d+)/.exec(output); if (match) found(match[1]); };
  server.stdout.on("data", read);
  server.stderr.on("data", (chunk) => { output += chunk; });
  server.on("exit", (code) => failed(new Error(`the server exited (${code}):\n${output}`)));
});
const counted = () => output.split("\n").filter((line) => line.startsWith("POR_STATISTICS ")).map((line) => JSON.parse(line.slice(15)));
const chrome = await openChrome(url);
try {
  await chrome.until("the game's first frame", "typeof state === 'object' && state.sequence > 0 && state.ready", 240);
  await chrome.evaluate(`(() => { const box = document.querySelector("#return-thrown-setting"); if (box?.checked) box.click(); return true; })()`);
  const page = gamePage(chrome);
  await page.settle(240);
  let text = await page.text();
  for (let presses = 0; !/Load Saved Game/.test(text) && presses < 12; presses++) text = await page.press("enter");
  await page.press("l", /Load Which Game:/);
  await page.press("b");
  text = await page.press("up");
  if (/Locked/.test(text)) text = await page.press("b");
  const fightPress = (key) => page.press(key, undefined, 600);
  for (let presses = 0; presses < 400; presses++) {
    await page.settle(600);
    text = await page.text();
    if (treasureMenu.test(text)) break;
    if (/Continue Battle:Yes No\s*$/.test(text)) await fightPress("n");
    else if (/Move View Aim .*Quick Done\s*$/.test(text)) await fightPress("q");
    else await fightPress("enter");
  }
  assert.match(text, treasureMenu, "the fight is won and the treasure is up");
  const events = counted();
  const kills = events.filter((event) => event.counted?.includes("kill"));
  assert.ok(kills.length > 0, "the party killed at least one kobold");
  const sum = (field, who) => events.filter((event) => event.counted?.includes(field) &&
    (field === "taken" ? event.target === who : event.attacker === who)).reduce((total, event) => total + (field === "kill" ? 1 : event.lost), 0);
  console.log(`ok   the fight was played by the game; ${kills.length} kills: ${kills.map(({ attacker, target }) => `${attacker} -> ${target}`).join(", ")}`);
  const party = await chrome.evaluate(`(() => { const cells = Array(1000).fill(" "); for (const [cell, c] of state.text) cells[cell] = String.fromCharCode(c);
    return Array.from({ length: 24 }, (_, row) => cells.slice(row * 40, row * 40 + 40).join("")).map((row) => /^\\s+(\\S.*?)\\s+\\d+\\s+-?\\d+\\s*$/.exec(row)?.[1]).filter(Boolean); })()`);
  assert.ok(party.length >= 2, `the treasure lists the party (${party})`);
  let shownKills = 0;
  for (let index = 0; index < party.length; index++) {
    // The game's own keys to that member's View: Home or End along the list, then View (tools/alt-items.mjs).
    const keys = JSON.parse(await chrome.evaluate(`JSON.stringify(altItems.itemsKeys(state.text, ${index}) ?? null)`));
    assert.ok(keys, `the treasure's list reaches member ${index + 1}`);
    for (const key of keys) await page.press(key);
    await chrome.until("the viewed character's record", `state.characterRecord?.name === ${JSON.stringify(party[index])}`, 20);
    const record = JSON.parse(await chrome.evaluate("JSON.stringify(state.characterRecord)"));
    assert.equal(record.name, party[index], "View shows the member chosen");
    assert.deepEqual([record.kills, record.dealt, record.taken], [sum("kill", record.name), sum("dealt", record.name), sum("taken", record.name)],
      `${record.name}'s Record matches the game's own damage reports`);
    await chrome.evaluate("document.querySelector('#record-command').click()");
    const shown = await chrome.evaluate("document.querySelector('#character-record').hidden ? '' : document.querySelector('#character-record').innerText");
    assert.match(shown, new RegExp(`${record.name}'s Record[\\s\\S]*Kills\\s+${record.kills}[\\s\\S]*Damage dealt\\s+${record.dealt}[\\s\\S]*Damage taken\\s+${record.taken}`), shown);
    console.log(`ok   ${record.name}: Kills ${record.kills}, Damage dealt ${record.dealt}, Damage taken ${record.taken}`);
    if (record.kills && !shownKills && shots) await chrome.screenshot(join(shots, "record-kills.png"));
    shownKills += record.kills;
    await chrome.key("escape");
    for (let presses = 0; presses < 3 && !treasureMenu.test(await page.text()); presses++) await page.press("e");
    assert.match(await page.text(), treasureMenu, "Exit returns to the treasure");
  }
  assert.equal(shownKills, kills.length, "the Records' kills add up to the fight's");
  console.log("Verified the Record's kills from a real fight in Chrome.");
} finally {
  await chrome.close().catch(() => {});
  server.kill();
  rmSync(saves, { recursive: true, force: true });
}
