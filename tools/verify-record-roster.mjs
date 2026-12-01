// node tools/verify-record-roster.mjs   (npm run verify:character-record)
//
// A character's Record (#399) through the roster, at the runner, with the game's own menus. In a new
// campaign BROTHER SEAN casts Bless in camp (a spell cast on his Record). At the training hall he is
// removed from the party: the game writes him to the roster, and his Record goes with him. In another
// campaign, started from the opening menu with no save at all, Add brings him back, and View's Record
// shows the cast he made in the first.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addReadyMadeParty, beginAdventuring, exploring, startGame } from "./acceptance/harness.mjs";
import { breakCamp, castInCamp, makeCamp } from "./acceptance/party-care.mjs";

const who = "BROTHER SEAN";
const saves = mkdtempSync(join(tmpdir(), "por-record-roster-"));
const view = async (game) => {
  await game.press("end");
  await game.highlight(who);
  await game.press("v", /VIEW:/i);
  const record = game.frame.characterRecord;
  await game.press("e");
  return record;
};

let game = await startGame({ saves, seconds: 400 });
try {
  await game.send(":presentation enhanced");
  await addReadyMadeParty(game);
  await beginAdventuring(game);
  await makeCamp(game);
  assert.ok(await castInCamp(game, who, /^Bless$/), `${who} casts Bless in camp`);
  await breakCamp(game);
  const first = await view(game);
  assert.equal(first?.name, who);
  assert.equal(first.cast, 1, `${who}'s Record counts the cast: ${JSON.stringify(first)}`);
  console.log(`ok   ${who} cast Bless: his Record shows Spells cast ${first.cast}`);

  // The training hall, past the Temple of Sune: the magic-users' trainer at (7,0).
  await game.walk("EN");
  await game.press("n", exploring, "No leaves the party where it stood");
  await game.walk("ENNEEEENN");
  await game.walk("E");
  await game.press("y", /Train Character/);
  game.expect(/Remove Character/i, "the trainer's party menu offers Remove");
  await game.press("end");
  await game.highlight(who);
  await game.press("r");
  for (let presses = 0; presses < 6 && game.party().some(({ name }) => name === who); presses++) {
    await game.press(/\bYes\b/.test(game.menu()) ? "y" : "enter");
  }
  assert.ok(!game.party().some(({ name }) => name === who), `${who} left the party: ${game.text()}`);
  const roster = JSON.parse(readFileSync(join(saves, "roster.json"), "utf8"));
  const carried = Object.entries(roster.enhancements?.statistics ?? {}).find(([key]) => JSON.parse(key)[0] === who);
  assert.deepEqual(carried?.[1], { kills: first.kills, dealt: first.dealt, taken: first.taken, healed: first.healed,
    mended: first.mended, cast: first.cast, looted: first.looted }, "the roster keeps his Record beside his file");
  console.log(`ok   removed at the training hall, ${who} is on the roster with his Record`);
} finally {
  game.close();
}

// Another campaign: no save, only the roster the first one wrote.
for (const file of ["A.json", "B.json"]) rmSync(join(saves, file), { force: true });
game = await startGame({ saves, pregen: false, seconds: 400 });
try {
  await game.send(":presentation enhanced");
  game.expect(/Add Character to Party/);
  await game.press("a", /Add a character: Add Exit/);
  // The roster's list holds the characters written to it and not in a party: only him.
  assert.match(game.text(), new RegExp(`^\\s*${who}\\s+Add a character`), game.text());
  await game.press("a");
  await game.press("e");
  await beginAdventuring(game);
  game.expect(exploring);
  const second = await view(game);
  assert.equal(second?.cast, 1, `Add brings his Record into the new campaign: ${JSON.stringify(second)}`);
  console.log(`ok   added in a new campaign, ${who}'s Record still shows Spells cast ${second.cast}`);
} finally {
  game.close();
  rmSync(saves, { recursive: true, force: true });
}
console.log("Verified a character's Record goes with him through the roster.");
