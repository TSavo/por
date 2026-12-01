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
import { copiesPerSlot, openSaveSlots } from "./save-slots.js";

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
} finally {
  rmSync(directory, { recursive: true, force: true });
}
