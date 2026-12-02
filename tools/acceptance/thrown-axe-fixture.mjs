// The spell-aim fixture (slums, a kobold fight, slot B) with each member's weapon replaced by one readied
// Hand Axe +1, for the thrown-weapon checks (#534). Returns the folder; the caller removes it.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeSpellAimFixture } from "./spell-info-fixture.mjs";

export function axeFixture() {
  const folder = makeSpellAimFixture();
  const saved = JSON.parse(readFileSync(join(folder, "B.json")));
  const rows = JSON.parse(readFileSync(new URL("../../game/content/items.json", import.meta.url))).records.flatMap((record) => record.rows);
  const axe = rows.map((hex) => Buffer.from(hex, "hex")).find((row) => row.length === 63 && row[0x2e] === 2);
  for (const key of Object.keys(saved.party).filter((name) => name.endsWith(".SAV"))) {
    const character = Buffer.from(saved.party[key], "base64");
    character[0x2f] = 2; character.fill(0, 0x96, 0x9e); character[0x98] = 6; character.fill(0, 0x17, 0x2c); character[0xc7] = 1;
    const item = Buffer.from(axe);
    item[0x34] = 1; item[0x35] = 0; item[0x3c] = 0; item[0x3d] = 0; item[0x3e] = 0; item[0x39] = 1;
    saved.party[key] = character.toString("base64");
    saved.party[key.replace(/\.SAV$/, ".ITM")] = item.toString("base64");
  }
  writeFileSync(join(folder, "B.json"), JSON.stringify(saved));
  return folder;
}
