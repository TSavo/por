import assert from "node:assert/strict";
import {loadParty} from "./acceptance/party.mjs";
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from "node:fs";
const folder=mkdtempSync("/tmp/por-iteminfo-");
const save=JSON.parse(readFileSync("qa/fixtures/guide-party-slums-first-training/H.json"));
for(const key of Object.keys(save.party).filter(key=>key.endsWith(".ITM"))) {
 const items=Buffer.from(save.party[key],"base64");for(let index=0;index<items.length;index+=63)items[index+0x35]=0;save.party[key]=items.toString("base64");
}
writeFileSync(folder+"/H.json",JSON.stringify(save));
const game=await loadParty({seconds:600},folder,"H");
try { await game.viewSheet("ELSPETH");await game.press("i");await game.selectItem(/Clerical Scroll/);
assert.equal(game.frame.spellInformation.itemName,"Clerical Scroll With 2 Spells");
assert.deepEqual(game.frame.spellInformation.itemSpells.map(spell=>spell.id),[3,3]);
console.log("An identified scroll exposes exactly its two native Cure spells."); }finally{game.close();rmSync(folder,{recursive:true,force:true});}
