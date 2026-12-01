import assert from "node:assert/strict";
import { loadParty, saveGame } from "./acceptance/party.mjs";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeCamp } from "./acceptance/party-care.mjs";
const saved=mkdtempSync(join(tmpdir(),"por-plans-play-"));
const game=await loadParty({seconds:600},"qa/fixtures/guide-party-slums-first-training","H");
try {
  await game.send(":presentation enhanced");
  await makeCamp(game);
  await game.viewSheet("ELSPETH");
  await game.press("e");
  await game.press("m");
  const view=game.frame.spellPreparation;
  assert.ok(view,game.text());
  assert.ok(view.spells.length);
  const candidate=view.spells.find(spell=>view.slots[spell.pool].capacity>0);
  assert.ok(candidate);
  await game.send(":plan add "+candidate.id);
  assert.equal(game.frame.spellPreparation.spells.find(spell=>spell.id===candidate.id).usual,1);
  await game.send(":plan restore");
  assert.ok(game.frame.spellPreparation.spells.find(spell=>spell.id===candidate.id).ready+
    game.frame.spellPreparation.spells.find(spell=>spell.id===candidate.id).queued>0);
  await game.press("e");
  await saveGame(game,"I");
  cpSync(game.saves,saved,{recursive:true});
  const reloaded=await loadParty({seconds:600},saved,"I");
  try {
    await reloaded.send(":presentation enhanced");
    await makeCamp(reloaded);
    await reloaded.viewSheet("ELSPETH");
    await reloaded.press("e");
    await reloaded.press("m");
    assert.equal(reloaded.frame.spellPreparation.spells.find(spell=>spell.id===candidate.id).usual,1);
  } finally {reloaded.close();}
  console.log("Native preparation menu exposes and restores a usual spell for",view.character,candidate.name);
} finally {game.close();rmSync(saved,{recursive:true,force:true});}
