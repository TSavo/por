import assert from "node:assert/strict";
import { loadParty } from "./acceptance/party.mjs";
import { makeCamp } from "./acceptance/party-care.mjs";
const game=await loadParty({seconds:600},"qa/fixtures/guide-party-slums-first-training","H");
try {await makeCamp(game); await game.viewSheet("ELSPETH");await game.press("e");await game.press("m");await game.press("m");await game.selectLine(/^Cure Light Wounds$/);
assert.equal(game.frame.spellInformation?.spell.id,3);
assert.equal(game.frame.spellInformation?.spell.name,"Cure Light Wounds");
assert.equal(game.frame.spellInformation?.casterLevel,2);
const info=game.frame.spellInformation;
await game.send(":presentation classic");
assert.deepEqual(game.frame.spellInformation,info);
await game.press("e");
assert.equal(game.frame.spellInformation,undefined);
console.log("Native Memorize selection reports Cure Light Wounds; lookup does not memorize or advance rest.");}
finally {game.close();}
