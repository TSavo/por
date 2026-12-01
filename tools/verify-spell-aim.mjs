import assert from "node:assert/strict";
import { loadParty } from "./acceptance/party.mjs";
import { mkdtempSync,readFileSync,writeFileSync,rmSync } from "node:fs";
const folder=mkdtempSync("/tmp/por-spellaim-");
const save=JSON.parse(readFileSync("qa/fixtures/slums-set-portraits/feeding-B.json"));
for(const key of Object.keys(save.party).filter(key=>key.endsWith(".SAV"))) {
 const b=Buffer.from(save.party[key],"base64");
 b[0x2f]=5;b.fill(0,0x96,0x9e);b[0x9b]=8;b[0x47]=1;b[0x9a]=0;
 b.fill(0,0x17,0x2c);b[0x17]=21;b[0x32+21]=1;b[0x10f]=0;
 save.party[key]=b.toString("base64");
}
writeFileSync(folder+"/B.json",JSON.stringify(save));
const game=await loadParty({seconds:600},folder,"B");
try {await game.press("up");if(/Locked/.test(game.menu()))await game.press("b");await game.startFight("enter");
for(let i=0;i<20;i++) {
 
 if(/^Aim:/.test(game.menu())){assert.equal(game.frame.spellPreview?.spell.id,21);
 assert.ok(game.frame.spellPreview.cells.length);
 assert.ok(game.frame.spellPreview.targets.length);
 await game.press("m");
 assert.equal(game.frame.spellPreview?.spell.id,21,"manual aim preserves active spell identity");
 await game.press("right");
 assert.ok(game.frame.spellPreview.cells.length);
 console.log("Actual Sleep targeting and manual cursor show native affected cells and creature counts.");
 break;}
 if(/Cast/.test(game.menu()) && game.fighting()){await game.press("c");}
 else if(/Choose Spell: Cast/.test(game.menu())){await game.selectLine(/^Sleep$/);await game.press("enter");}
 else if(game.fighting()){await game.press("d");if(/Guard/.test(game.menu()))await game.press("g");}
 else if(/Guard/.test(game.menu()))await game.press("g");
 else if(/Continue Battle/.test(game.menu()))break;
 else await game.press("enter",undefined,"",{mayChangeNothing:true});
}
}finally{game.close();rmSync(folder,{recursive:true,force:true});}
