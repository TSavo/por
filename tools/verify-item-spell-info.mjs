import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadParty } from "./acceptance/party.mjs";

for (const identified of [false, true]) {
  const folder = mkdtempSync(join(tmpdir(), "por-iteminfo-"));
  const save = JSON.parse(readFileSync(new URL("../qa/fixtures/guide-party-slums-first-training/H.json", import.meta.url)));
  for (const key of Object.keys(save.party).filter(key => key.endsWith(".ITM"))) {
    const items = Buffer.from(save.party[key], "base64");
    for (let index = 0; index < items.length; index += 63) items[index + 0x35] = identified ? 0 : 6;
    save.party[key] = items.toString("base64");
  }
  writeFileSync(join(folder, "H.json"), JSON.stringify(save));
  const game = await loadParty({ seconds: 600 }, folder, "H");
  try {
    await game.viewSheet("ELSPETH");
    await game.press("i");
    await game.selectItem(/Clerical Scroll/);
    if (identified) {
      assert.equal(game.frame.spellInformation.itemName, "Clerical Scroll With 2 Spells");
      assert.deepEqual(game.frame.spellInformation.itemSpells.map(spell => spell.id), [3, 3]);
    } else assert.equal(game.frame.spellInformation, undefined, "unidentified properties remain hidden");
  } finally {
    game.close();
    rmSync(folder, { recursive: true, force: true });
  }
}
console.log("Identified scrolls expose their native spells; unknown scroll properties remain hidden.");
