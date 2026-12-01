import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// Prepare the level, XP and gear needed to reach each rule from a short replay.
// Only the designated party records change. The game loads the stock checkpoint,
// then performs every inventory, training, movement, and combat action itself.
export function makeRangerCheckpoint(filename, slot, members) {
  const saved = JSON.parse(readFileSync(new URL(`../../qa/fixtures/${filename}`, import.meta.url), "utf8"));
  for (const [index, { level, xp, cleric = 0, race = 7 }] of members.entries()) {
    const key = `SAVE\\CHRDAT${slot}${index + 1}.SAV`;
    const bytes = Buffer.from(saved.party[key], "base64");
    bytes[0x2e] = race;
    bytes[0x2f] = cleric ? 10 : 4;
    bytes.fill(0, 0x96, 0x9e);
    bytes[0x96] = cleric;
    bytes[0x9a] = level;
    bytes[0xa0] = 0;
    bytes[0xb0] = cleric ? 0x82 : 0x80;
    bytes.writeUInt16LE(5000, 0x8e);
    bytes.writeUInt32LE(xp, 0xac);
    saved.party[key] = bytes.toString("base64");
  }
  const folder = mkdtempSync(join(tmpdir(), "por-ranger-"));
  try {
    writeFileSync(join(folder, `${slot}.json`), JSON.stringify(saved));
    return folder;
  } catch (error) {
    rmSync(folder, { recursive: true, force: true });
    throw error;
  }
}

export function makeRangerTrainingFixture() {
  return makeRangerCheckpoint("guide-party-slums-first-training/H.json", "H", [
    { level: 7, xp: 150001 }, { level: 8, xp: 999999 },
    { level: 1, cleric: 1, race: 4, xp: 4501 },
  ]);
}
