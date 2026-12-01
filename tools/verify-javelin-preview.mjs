import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { makeJavelinAimFixture } from "./acceptance/spell-info-fixture.mjs";
import { loadParty } from "./acceptance/party.mjs";

const folder=makeJavelinAimFixture();
const game=await loadParty({ seconds:600 },folder,"B");
try {
 await game.send(":presentation enhanced");
 await game.press("up");
 if(/Locked/.test(game.menu()))await game.press("b");
 await game.startFight("enter");
 await game.press("u");
 await game.selectItem(/Javelin/);
 await game.press("u");
 for(let prompt=0;!/^Aim:/.test(game.menu()) && prompt<5;prompt++)await game.press("enter");
 game.expect(/Aim:Next/);
 assert.equal(game.frame.spellPreview?.spell.id,60);
 await game.press("n");
 assert.equal(game.frame.spellPreview?.spell.id,60);
 assert.ok(game.frame.spellPreview.cells.length>1);
 assert.ok(game.frame.spellPreview.cells.every(([x,y])=>x>=0 && x<50 && y>=0 && y<25));
 const aimedFrame=game.frame.frame;
 const aimedCombatant=game.combatant()?.name;
 await game.send(":presentation classic");
 assert.equal(game.frame.spellPreview,undefined);
 await game.send(":presentation enhanced");
 assert.equal(game.frame.spellPreview?.spell.id,60);
 assert.equal(game.frame.frame,aimedFrame);
 assert.equal(game.combatant()?.name,aimedCombatant,"presentation refresh preserves the active combat turn");
 console.log("Native Use on a readied Javelin enters its exact Lightning preview before target confirmation.");
} finally {
 game.close();
 rmSync(folder,{recursive:true,force:true});
}
