// node tools/web/check-character-record.mjs   (npm run verify:character-record; POR_CHROME names Chrome)
//
// A character's Record (#399, first part) in headless Chrome, on the recorded boar fight of
// qa/fixtures/walk-kobold-king (the route verify-combat-reports.mjs checks). Requires:
//   - each call of the game's damage routine is counted once, as the fight reports it: ALDA hits the
//     wild boar for 1 and DORN for 4 (a boar already down, so no kill); the route's other fights are
//     developer wins, which count for no one (kills are covered by tools/verify-character-stats.ts);
//   - redraws and animations between the reports add nothing;
//   - after the fight, View's Record (R) shows the viewed character's counts in the game's style.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { copyCampaignSaves, openChromeCampaignLeg } from "../chrome-campaign-replay.mjs";

const args = process.argv.slice(2);
const shots = args.includes("--shots") ? resolve(args[args.indexOf("--shots") + 1]) : undefined;
if (shots) mkdirSync(shots, { recursive: true });
const chromePath = process.env.POR_CHROME ?? "/usr/bin/google-chrome";
process.env.POR_TRACE_STATISTICS = "1";
// The route was recorded before Quick-mode bandaging and AI routing (#403), which change what computer turns do in
// Enhanced; replaying it with bandaging on plays a different fight.
process.env.POR_QUICK_BANDAGE = "off";
process.env.POR_AI_ROUTING = "off";
const fixture = resolve("qa/fixtures/walk-kobold-king");
const directory = mkdtempSync(join(tmpdir(), "por-character-record-"));
const saves = join(directory, "saves");
mkdirSync(saves);
const boot = JSON.parse(readFileSync(join(fixture, "boot.json"), "utf8"));
copyCampaignSaves(resolve(fixture, boot.checkpointSource ?? "."), saves);
const commands = readFileSync(join(fixture, "commands.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
const legDirectory = join(directory, "chrome");
const leg = await openChromeCampaignLeg({ chromePath, directory: legDirectory, checkpointDir: saves, ...boot, schedule: join(fixture, "prompts.jsonl") });
const counted = () => readFileSync(join(legDirectory, "runner.log"), "utf8").split("\n")
  .filter((line) => line.startsWith("POR_STATISTICS ")).map((line) => JSON.parse(line.slice("POR_STATISTICS ".length)));
let passed = false;
try {
  await leg.nextFrame();
  let index = 0;
  for (; index < commands.length; index++) {
    await leg.send(commands[index]);
    await leg.nextFrame();
    if (counted().some((event) => event.target === "WILD BOAR" && event.attacker === "DORN")) break;
  }
  const boar = counted().filter((event) => event.target === "WILD BOAR");
  assert.deepEqual(boar.map(({ attacker, lost, down, counted }) => [attacker, lost, down, counted]),
    [["ALDA", 1, false, ["dealt"]], ["DORN", 4, false, ["dealt"]]], JSON.stringify(boar));
  assert.ok(!counted().some((event) => event.counted?.includes("kill")), "the route's other fights are developer wins: no kills");
  assert.ok(!counted().some((event) => event.damage === 255), "developer wins are not counted");
  assert.match(readFileSync(join(legDirectory, "runner.log"), "utf8"), /POR_DEVELOPER_VICTORY/, "the route has developer wins");
  console.log("ok   ALDA dealt 1 and DORN 4 to the boar, once each, as the fight reported; developer wins count for no one");
  // Play on to the end of the fight and back to exploring.
  for (index++; index < commands.length; index++) {
    const text = await leg.evaluate("gameMenuText()");
    if (/Area Cast View Encamp Search Look\s*$/.test(text)) break;
    await leg.send(commands[index]);
    await leg.nextFrame();
  }
  await leg.send("v");
  await leg.nextFrame();
  const record = JSON.parse(await leg.evaluate("JSON.stringify(state.characterRecord ?? null)"));
  assert.ok(record, "View sends the viewed character's record");
  const events = counted();
  const sum = (field, who) => events.filter((event) => event.counted?.includes(field) &&
    (field === "taken" ? event.target === who : event.attacker === who)).reduce((total, event) => total + (field === "kill" ? 1 : event.lost), 0);
  const healing = (who, given) => events.filter((event) => event.gained !== undefined &&
    (given ? event.healer === who && !event.natural : event.target === who)).reduce((total, event) => total + event.gained, 0);
  assert.deepEqual(record, { name: record.name, kills: sum("kill", record.name), dealt: sum("dealt", record.name), taken: sum("taken", record.name),
    healed: healing(record.name, true), mended: healing(record.name, false),
    cast: events.filter((event) => event.spell !== undefined && event.caster === record.name).length,
    looted: events.filter((event) => event.looter === record.name).reduce((total, event) => total + event.items, 0) });
  assert.equal(await leg.evaluate("document.querySelector('#record-command').hidden"), false, "View offers Record");
  if (shots) writeFileSync(join(shots, "view-record-command.png"), await leg.screenshot());
  await leg.evaluate("document.querySelector('#record-command').click()");
  const shown = await leg.evaluate("document.querySelector('#character-record').hidden ? '' : document.querySelector('#character-record').innerText");
  assert.match(shown, new RegExp(`${record.name}'s Record[\\s\\S]*Kills\\s+${record.kills}[\\s\\S]*Damage dealt\\s+${record.dealt}[\\s\\S]*Damage taken\\s+${record.taken}[\\s\\S]*Healing given\\s+${record.healed}[\\s\\S]*Healing received\\s+${record.mended}[\\s\\S]*Spells cast\\s+${record.cast}[\\s\\S]*Items looted\\s+${record.looted}`), shown);
  console.log(`ok   ${shown.replace(/\s+/g, " ").trim()}`);
  if (shots) writeFileSync(join(shots, "view-record.png"), await leg.screenshot());
  passed = true;
} finally {
  await leg.close();
  if (!passed) console.log(`  runner log kept: ${join(legDirectory, "runner.log")}`);
  else try { rmSync(directory, { recursive: true, force: true, maxRetries: 5 }); } catch { /* Chrome may still hold its profile. */ }
}
console.log("Verified the character Record against the game's own damage routine.");
