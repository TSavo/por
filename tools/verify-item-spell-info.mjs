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

// These controlled inventory records exercise the actual UseItem mapping, including the special
// Javelin spell. The equipment templates come from the shipped native item data.
const itemRows=JSON.parse(readFileSync(new URL("../game/content/items.json",import.meta.url))).records
  .flatMap(record=>record.rows).map(hex=>Buffer.from(hex,"hex")).filter(row=>row.length===63);
const wand=Buffer.from(itemRows.find(row=>row[0x3d]===88 && row[0x3e]===0));
const potion=Buffer.from(itemRows.find(row=>row[0x3d]===80 && row[0x3e]===0));
const javelin=Buffer.from(itemRows.find(row=>row[0x2e]===21));
javelin[0x3c]=1;javelin[0x3d]=83;javelin[0x3e]=0;
const samples=[wand,potion,javelin];
for(const item of samples){item[0x35]=0;item[0x34]=0;}
const sampleFolder=mkdtempSync(join(tmpdir(),"por-casting-items-"));
const checkpoint=JSON.parse(readFileSync(new URL("../qa/fixtures/guide-party-slums-first-training/H.json",import.meta.url)));
const character=Buffer.from(checkpoint.party["SAVE\\CHRDATH4.SAV"],"base64");
character[0xc7]=samples.length;
checkpoint.party["SAVE\\CHRDATH4.SAV"]=character.toString("base64");
checkpoint.party["SAVE\\CHRDATH4.ITM"]=Buffer.concat(samples).toString("base64");
writeFileSync(join(sampleFolder,"H.json"),JSON.stringify(checkpoint));
const sampleGame=await loadParty({seconds:600},sampleFolder,"H");
try {
 await sampleGame.viewSheet("ELSPETH");await sampleGame.press("i");
 for(const [name,id] of [[/^Wand/,65],[/^Potion/,57],[/Javelin/,60]]) {
  await sampleGame.selectItem(name);
  assert.equal(sampleGame.frame.spellInformation?.spell.id,id);
  assert.equal(sampleGame.frame.spellInformation?.fromItem,true);
 }
 assert.equal(sampleGame.frame.spellInformation.range,28);
 assert.equal(sampleGame.frame.spellInformation.casterLevel,12);
 assert.equal(sampleGame.frame.spellInformation.rangeCasterLevel,6);
}finally{sampleGame.close();rmSync(sampleFolder,{recursive:true,force:true});}
console.log("Wand, potion and Javelin Info match native item-to-spell IDs and item casting range.");
