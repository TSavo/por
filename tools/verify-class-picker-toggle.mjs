// Exercise display changes while the native creation menu itself is open.
import assert from "node:assert/strict";
import { startGame } from "./acceptance/harness.mjs";

const game = await startGame({ pregen: false, env: { POR_GAME_SOURCE: process.env.POR_GAME_SOURCE ?? "port" }, seconds: 300 });
try {
  await game.send(":presentation enhanced");
  await game.press("c");
  await game.selectLine(/^Half-Elf$/);
  await game.press("enter");
  await game.selectLine(/^Male$/);
  await game.press("enter");
  const choices = () => game.rows().map(row => row.trim()).filter(Boolean);
  assert.ok(choices().includes("Cleric/Ranger"));
  await game.selectLine(/^Cleric\/Ranger$/);
  await game.send(":presentation classic");
  assert.ok(!choices().includes("Cleric/Ranger") && !choices().includes("Ranger"), "Classic removes both Ranger choices immediately");
  await game.selectLine(/^Cleric\/Fighter\/Magic-User$/);
  await game.send(":presentation enhanced");
  assert.ok(choices().includes("Ranger") && choices().includes("Cleric/Ranger"));
  await game.send(":presentation classic");
  await game.press("enter", /Lawful Good/);
  await game.selectLine(/^Lawful Good$/);
  await game.press("enter");
  game.expect(/Cleric\/Fighter\/Magic-User/i, "The preserved class selection matches the class on the roll.");
  console.log("Half-elf native class picker follows three presentation changes; the highlighted original class is kept on the roll.");
} finally {
  game.close();
}
