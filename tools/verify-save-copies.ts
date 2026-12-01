// npx tsx tools/verify-save-copies.ts   (npm run verify:save-copies)
//
// Copies of a slot's saves (#402), on a directory of save records: Copy keeps the save beside the slot
// (up to five, then refuses), a new save over the slot keeps the copies and the backup as before,
// Restore swaps a copy with the save in the slot in one write so nothing is lost, and Forget lets one
// go. A record with an unreadable copy still loads, without that copy.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { autosavesPerSlot, copiesPerSlot, openSaveSlots } from "./save-slots.js";

const directory = mkdtempSync(join(tmpdir(), "por-save-copies-"));
try {
  const saves = openSaveSlots(directory);
  const save = (marker: number, savedAt: number) =>
    saves.save("SAVGAME.DAT", Uint8Array.of(marker), [], undefined, [{ name: "SAVE\\CHRDATE1.SAV", data: Uint8Array.of(marker) }], undefined, undefined, { area: marker }, savedAt);
  const data = () => (JSON.parse(readFileSync(join(directory, "E.json"), "utf8")) as { data: string }).data;
  const byte = (base64: string) => Buffer.from(base64, "base64")[0];
  assert.equal(saves.copy("E"), false, "an empty slot has nothing to copy");
  save(1, 1000);
  assert.equal(saves.copy("E"), true);
  assert.deepEqual(saves.catalog().find((slot) => slot.letter === "E")?.copies?.map((copy) => copy.place?.area), [1]);
  save(2, 2000);
  let record = JSON.parse(readFileSync(join(directory, "E.json"), "utf8"));
  assert.equal(byte(record.data), 2, "the new save is in the slot");
  assert.equal(byte(record.backup.data), 1, "the one it replaced is the backup");
  assert.equal(record.copies.length, 1, "and the copy is still kept");
  assert.equal(record.backup.copies, undefined, "a backup holds no copies of its own");
  // Restore swaps the copy (save 1) with the slot's save (save 2).
  assert.equal(saves.restoreCopy("E", 0), true);
  record = JSON.parse(readFileSync(join(directory, "E.json"), "utf8"));
  assert.equal(byte(data()), 1, "the copy is back in the slot");
  assert.equal(byte(record.copies[0].data), 2, "and the save it replaced is kept in its place");
  assert.equal(byte(record.backup.data), 1, "the backup is unchanged");
  assert.equal(record.copies[0].party["SAVE\\CHRDATE1.SAV"], Buffer.of(2).toString("base64"), "copies keep their party files");
  // Reopened from disk, the swap is what loads.
  assert.equal(byte(openSaveSlots(directory).get("SAVGAME.DAT")!.data), 1);
  for (let count = 1; count < copiesPerSlot; count++) assert.equal(saves.copy("E"), true);
  assert.equal(saves.copy("E"), false, "a sixth copy is refused, nothing is dropped");
  assert.equal(saves.catalog().find((slot) => slot.letter === "E")?.copies?.length, copiesPerSlot);
  assert.equal(saves.forgetCopy("E", 4), true);
  assert.equal(saves.forgetCopy("E", 9), false);
  assert.equal(saves.catalog().find((slot) => slot.letter === "E")?.copies?.length, copiesPerSlot - 1);
  // The backup Restore keeps the copies.
  assert.equal(saves.restore("E"), true);
  assert.equal(saves.catalog().find((slot) => slot.letter === "E")?.copies?.length, copiesPerSlot - 1);
  // An unreadable copy is dropped on reading; the slot still loads.
  record = JSON.parse(readFileSync(join(directory, "E.json"), "utf8"));
  record.copies.push({ version: 1, name: "SAVGAMA.DAT", data: "AA==", leads: [], keptAt: 1 });
  writeFileSync(join(directory, "E.json"), JSON.stringify(record));
  assert.equal(openSaveSlots(directory).catalog().find((slot) => slot.letter === "E")?.copies?.length, copiesPerSlot - 1);
  console.log("Verified copies of saves: Copy, the five-copy limit, Restore's swap, Forget, and new saves keep them.");

  // Autosaves (#402 stage 3) are copies marked auto: at most two, the newest replacing the oldest, and
  // never by dropping a copy the player kept.
  const auto = (marker: number) => saves.autosave("SAVGAMF.DAT", Uint8Array.of(marker), [], undefined,
    [{ name: "SAVE\\CHRDATF1.SAV", data: Uint8Array.of(marker) }], undefined, undefined, { area: marker });
  assert.equal(auto(1), false, "an autosave needs a slot the party saved in");
  saves.save("SAVGAMF.DAT", Uint8Array.of(9), [], undefined, [], undefined, undefined, { area: 9 });
  assert.equal(saves.copy("F"), true);
  for (const marker of [1, 2, 3]) assert.equal(auto(marker), true);
  const copiesOfF = () => saves.catalog().find((slot) => slot.letter === "F")!.copies!;
  assert.deepEqual(copiesOfF().map((copy) => [copy.place?.area, copy.auto ?? false]), [[9, false], [2, true], [3, true]],
    `the player's copy stays; the ${autosavesPerSlot} newest autosaves are kept`);
  assert.equal(byte(openSaveSlots(directory).get("SAVGAMF.DAT")!.data), 9, "an autosave never changes the slot's own save");
  assert.equal(saves.restoreCopy("F", 2), true);
  record = JSON.parse(readFileSync(join(directory, "F.json"), "utf8"));
  assert.equal(byte(record.data), 3, "Restore puts the autosave in the slot");
  assert.equal(record.auto, undefined, "as an ordinary save");
  assert.equal(record.copies[2].auto, undefined, "and the save it replaced is kept as the player's copy");
  for (let count = copiesOfF().length; count < copiesPerSlot; count++) assert.equal(saves.copy("F"), true);
  assert.equal(auto(4), true, "a full slot still takes an autosave in place of its oldest one");
  while (copiesOfF().some((copy) => copy.auto)) saves.forgetCopy("F", copiesOfF().findIndex((copy) => copy.auto));
  for (let count = copiesOfF().length; count < copiesPerSlot; count++) assert.equal(saves.copy("F"), true);
  assert.equal(auto(5), false, "five copies of the player's own and no autosave: nothing is dropped");
  saves.forgetCopy("F", 0);
  assert.equal(saves.autosave("SAVGAMF.DAT", Uint8Array.of(6), [], undefined, [], undefined, undefined, { area: 6 }, true), true);
  assert.deepEqual(copiesOfF().at(-1)?.fight, true, "an autosave made before a fight says so");
  console.log("Verified autosaves: two kept per slot, the slot's save and the player's copies untouched, Restore as a save.");

  // An unreadable slot file (damaged, empty, or not a save) does not stop the others from opening: it is
  // listed as unreadable, nothing loads from it, and a save over it keeps its text in the new record.
  writeFileSync(join(directory, "G.json"), "{\"version\":1,\"name\":\"SAVGAMG.D");
  writeFileSync(join(directory, "H.json"), "");
  writeFileSync(join(directory, "I.json"), JSON.stringify({ version: 1, name: "SAVGAMA.DAT", data: "AA==", leads: [] }));
  const reopened = openSaveSlots(directory);
  assert.deepEqual(reopened.unreadable(), [{ letter: "G", reason: "the file is damaged" }, { letter: "H", reason: "the file is empty" },
    { letter: "I", reason: "it is not a Pool of Radiance save" }]);
  assert.equal(reopened.catalog().find((slot) => slot.letter === "G")?.unreadable, "the file is damaged");
  assert.equal(reopened.get("SAVGAMG.DAT"), undefined, "nothing loads from it");
  assert.equal(reopened.get("SAVGAMF.DAT")!.data, saves.get("SAVGAMF.DAT")!.data, "the other slots open as before");
  assert.equal(readFileSync(join(directory, "G.json"), "utf8"), "{\"version\":1,\"name\":\"SAVGAMG.D", "opening leaves it as it was");
  reopened.save("SAVGAMG.DAT", Uint8Array.of(7), [], undefined, []);
  record = JSON.parse(readFileSync(join(directory, "G.json"), "utf8"));
  assert.equal(byte(record.data), 7, "a save over it is the slot's save");
  assert.equal(record.unreadable.text, "{\"version\":1,\"name\":\"SAVGAMG.D", "and the unreadable file is kept in it, exactly");
  assert.equal(reopened.catalog().find((slot) => slot.letter === "G")?.unreadable, undefined, "the slot is readable again");
  reopened.save("SAVGAMG.DAT", Uint8Array.of(8), [], undefined, []);
  assert.equal(JSON.parse(readFileSync(join(directory, "G.json"), "utf8")).unreadable.text, "{\"version\":1,\"name\":\"SAVGAMG.D", "through later saves too");
  console.log("Verified unreadable slots: listed with why, the others open, and a save over one keeps its text.");
} finally {
  rmSync(directory, { recursive: true, force: true });
}
