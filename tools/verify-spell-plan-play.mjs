import assert from "node:assert/strict";
import { loadParty, saveGame } from "./acceptance/party.mjs";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  makeCamp,
  restForSpells,
  castInCamp,
} from "./acceptance/party-care.mjs";
const saved = mkdtempSync(join(tmpdir(), "por-plans-play-"));
const fixture = JSON.parse(
  readFileSync(
    new URL(
      "../qa/fixtures/" +
        (process.env.POR_PLAN_FIXTURE ?? "guide-party-slums-first-training") +
        "/H.json",
      import.meta.url,
    ),
  ),
);
const recordName = Object.keys(fixture.party).find(
  (name) =>
    name.endsWith(".SAV") &&
    Buffer.from(fixture.party[name], "base64").subarray(1, 8).toString() ===
      "ELSPETH",
);
assert.ok(recordName, "the recorded party has ELSPETH");
const caster = Buffer.from(fixture.party[recordName], "base64");
// Isolate replenishment from the prepared spells in the recorded campaign checkpoint.
caster.fill(0, 0x17, 0x2c);
fixture.party[recordName] = caster.toString("base64");
writeFileSync(join(saved, "H.json"), JSON.stringify(fixture));
const game = await loadParty({ seconds: 600 }, saved, "H");
try {
  await game.send(":presentation enhanced");
  await makeCamp(game);
  await game.viewSheet("ELSPETH");
  await game.press("e");
  await game.press("m");
  const view = game.frame.spellPreparation;
  assert.ok(view, game.text());
  assert.ok(view.spells.length);
  const candidate = view.spells.find(
    (spell) =>
      /Cure Light Wounds/i.test(spell.name) &&
      view.slots[spell.pool].capacity > 0,
  );
  assert.ok(candidate);
  assert.equal(candidate.ready + candidate.queued, 0);
  await game.send(":plan add " + candidate.id);
  assert.equal(
    game.frame.spellPreparation.spells.find(
      (spell) => spell.id === candidate.id,
    ).usual,
    1,
  );
  await game.send(":plan restore");
  assert.equal(
    game.frame.spellPreparation.spells.find(
      (spell) => spell.id === candidate.id,
    ).queued,
    1,
  );
  await game.send(":plan restore");
  assert.equal(
    game.frame.spellPreparation.spells.find(
      (spell) => spell.id === candidate.id,
    ).queued,
    1,
  );
  await game.press("e");
  await saveGame(game, "I");
  cpSync(game.saves, saved, { recursive: true });
  const reloaded = await loadParty({ seconds: 600 }, saved, "I");
  try {
    await reloaded.send(":presentation enhanced");
    await makeCamp(reloaded);
    await reloaded.viewSheet("ELSPETH");
    await reloaded.press("e");
    await reloaded.press("m");
    assert.equal(
      reloaded.frame.spellPreparation.spells.find(
        (spell) => spell.id === candidate.id,
      ).usual,
      1,
    );
    const rested = await restForSpells(reloaded);
    if (!rested) {
      reloaded.expect(/ROUSTED BY THE CITY WATCH/i);
      await reloaded.press("g");
      await makeCamp(reloaded);
    }
    await reloaded.viewSheet("ELSPETH");
    await reloaded.press("e");
    await reloaded.press("m");
    const prepared = reloaded.frame.spellPreparation.spells.find(
      (spell) => spell.id === candidate.id,
    );
    assert.equal(prepared.usual, 1);
    if (!rested) {
      // The native interruption discards pending selections. The saved usual
      // plan remains available to select the same spell for the next attempt.
      await reloaded.send(":plan restore");
      const retry = reloaded.frame.spellPreparation.spells.find(
        (spell) => spell.id === candidate.id,
      );
      assert.equal(retry.ready + retry.queued, 1);
    } else {
      assert.equal(prepared.ready, 1);
      await reloaded.press("e");
      assert.equal(
        await castInCamp(reloaded, "ELSPETH", /Cure Light Wounds/i, "ELSPETH"),
        true,
      );
      await reloaded.press("m");
      const spent = reloaded.frame.spellPreparation.spells.find(
        (spell) => spell.id === candidate.id,
      );
      assert.equal(spent.ready + spent.queued, 0);
      assert.equal(
        await restForSpells(reloaded),
        true,
        "Rest automatically requeues the spent planned spell",
      );
      await reloaded.press("m");
      assert.equal(
        reloaded.frame.spellPreparation.spells.find(
          (spell) => spell.id === candidate.id,
        ).ready,
        1,
      );
    }
    console.log(
      rested
        ? "Native rest memorized the planned spell."
        : "Native city-watch interruption preserved the usual plan for retry.",
    );
  } finally {
    reloaded.close();
  }
  console.log(
    "Native preparation menu exposes and restores a usual spell for",
    view.character,
    candidate.name,
  );
} finally {
  game.close();
  rmSync(saved, { recursive: true, force: true });
}
