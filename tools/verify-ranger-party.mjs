import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startGame } from "./acceptance/harness.mjs";

// Start at native Add with four named rangers in the existing acceptance roster.
const roster = JSON.parse(readFileSync(new URL("../qa/fixtures/paladin-roster/roster.json", import.meta.url), "utf8"));
const names = ["AELAR", "BRENNAN", "CAELUM", "DORIAN"];
for (const [index, name] of names.entries()) {
  const key = `SAVE\\${name}.CHA`;
  const bytes = Buffer.from(roster.files[key], "base64");
  bytes.fill(0, 0x96, 0x9e);
  bytes[0x2e] = index % 2 ? 4 : 7;
  bytes[0x2f] = index % 2 ? 10 : 4;
  if (bytes[0x2f] === 10) bytes[0x97] = 1;
  bytes[0x9a] = 1;
  bytes[0xa0] = 0;
  roster.files[key] = bytes.toString("base64");
}
const saves = mkdtempSync(join(tmpdir(), "por-ranger-roster-"));
try {
  writeFileSync(join(saves, "roster.json"), JSON.stringify(roster));
  const game = await startGame({ pregen: false, saves, seconds: 600 });
  try {
    await game.press("a", /Add a character: Add Exit\s*$/);
    for (const [index, name] of names.entries()) {
      await game.selectLine(new RegExp(`^${name}$`));
      const before = game.reported().length;
      await game.press("a", undefined, "", { mayChangeNothing: true });
      const added = game.rows().some(row => row.trim() === `* ${name}`);
      assert.equal(added, index < 3, `Add ${name} to ${index} rangers`);
      if (index === 3) assert.match(game.reported().slice(before), /POR_PARTY_RULE Too many rangers in party\./);
    }
    await game.selectLine(/^FINN$/);
    await game.press("a");
    assert.ok(game.rows().some(row => row.trim() === "* FINN"));
    console.log("Native Add admits three rangers including a cleric/ranger, refuses a fourth, and still admits a non-ranger.");
  } finally {
    game.close();
  }
} finally {
  rmSync(saves, { recursive: true, force: true });
}
