// node tools/verify-fix-report.mjs   (npm run verify:fix-report)
//
// Fix explains itself (#527), Enhanced. On the Camp menu:
//   - the guide party in New Phlan (qa/fixtures/guide-party-new-phlan, slot A), nobody hurt: Fix is not
//     offered and the reason is "Nobody is hurt.";
//   - the Sokal party in City Hall (qa/fixtures/sokal-six-fighters, slot H), Enna hurt and the Curate
//     down: "No cleric is well enough to cast: CURATE.";
//   - the hurt party in the inn (qa/fixtures/walk-grishnak-inn/after, slot H): Fix runs as before, and
//     the report names the clerics, the cures and each member's hit points gained, which add up to what
//     the party list shows. Classic says nothing.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { loadParty } from "./acceptance/party.mjs";
import { campMenu, magicMenu, makeCamp, restMenu } from "./acceptance/party-care.mjs";

const fixture = (path) => fileURLToPath(new URL(`../qa/fixtures/${path}/`, import.meta.url));
async function atCamp(path, slot, before = async () => {}) {
  const game = await loadParty({ seconds: 900 }, fixture(path), slot);
  await before(game);
  await makeCamp(game);
  assert.equal(game.frame.fixReason, undefined, "Classic: no reason");
  await game.send(":presentation enhanced|home");
  await game.settle({ until: campMenu });
  return game;
}

let game = await atCamp("guide-party-new-phlan", "A");
try {
  assert.equal(game.frame.fixAvailable, undefined);
  assert.equal(game.frame.fixReason, "Nobody is hurt.");
  console.log(`guide party: ${game.frame.fixReason}`);
} finally { game.close(); }

game = await atCamp("sokal-six-fighters", "H", async (g) => { await g.press("up"); await g.press("y"); });
try {
  assert.equal(game.frame.fixAvailable, undefined);
  assert.equal(game.frame.fixReason, "No cleric is well enough to cast: CURATE.");
  console.log(`Sokal party: ${game.frame.fixReason}`);
} finally { game.close(); }

game = await atCamp("walk-grishnak-inn/after", "H");
try {
  assert.ok(game.frame.fixAvailable, "a hurt party with clerics is offered Fix");
  assert.equal(game.frame.fixReason, undefined);
  const before = game.party();
  await game.press(":fix", magicMenu);
  await game.press("r", restMenu);
  await game.press("r");
  assert.ok(magicMenu.test(game.menu()), "the rest ran to its end");
  await game.press("e", campMenu);
  const after = game.party();
  const report = game.frame.fixReport;
  console.log(report);
  const match = /^Fix: (.+) cast (\d+) Cure Light Wounds, healing (\d+): (.+)\.$/.exec(report ?? "");
  assert.ok(match, report);
  const gains = Object.fromEntries(match[4].split(", ").map((entry) => { const [, name, gained] = /^(.+) \+(\d+)$/.exec(entry); return [name, +gained]; }));
  assert.equal(Object.values(gains).reduce((sum, value) => sum + value, 0), +match[3], "the gains add up");
  for (const [index, member] of after.entries()) {
    assert.equal(member.hp - before[index].hp, gains[member.name] ?? 0, `${member.name}: the report's gain is the party list's`);
  }
  await game.press("e");
  assert.equal(game.frame.fixReport, undefined, "leaving camp clears the report");
  console.log("Verified Fix's reasons and report.");
} finally { game.close(); }
