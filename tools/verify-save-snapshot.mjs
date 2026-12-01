// Autosave snapshots (#402 stage 3), at the runner. The game's own Save, run in a copy of memory:
//   - at the Camp menu writes exactly the files pressing Save, the slot and No writes there;
//   - leaves the live game's memory (its dice, clock and dispatch state) and registers as they were;
//   - at the exploring prompt changes nothing on screen, and the save it makes loads back onto the
//     map at the same square, with the same party, as where it was taken.
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exploring, startGame } from "./acceptance/harness.mjs";
import { guidePartyFixture, saveGame } from "./acceptance/party.mjs";
import { campMenu } from "./acceptance/party-care.mjs";

const saves = mkdtempSync(join(tmpdir(), "por-snapshot-saves-"));
const out = mkdtempSync(join(tmpdir(), "por-snapshot-out-"));
for (const file of readdirSync(guidePartyFixture).filter((name) => name.endsWith(".json"))) cpSync(join(guidePartyFixture, file), join(saves, file));
const base = (name) => name.replace(/^.*\\/, "").toUpperCase();
const asLetter = (name, letter) => name.replace(/^(SAVGAM|CHRDAT)[A-J]/, `$1${letter}`);

async function snapshot(game, letter) {
  const before = game.text();
  const mark = game.reported().length;
  await game.send(`:snapshot-save ${letter}`);
  await new Promise((resolve) => setTimeout(resolve, 300));
  const report = game.reported().slice(mark).split("\n").find((line) => /^POR_SNAPSHOT/.test(line));
  assert.ok(report && !/FAILED/.test(report), `the snapshot was taken: ${report ?? "(no report)"}`);
  assert.equal(game.text(), before, "taking the snapshot leaves the screen as it was");
  const state = game.reported().slice(mark).split("\n").find((line) => /^POR_SNAPSHOT_STATE/.test(line));
  assert.equal(state, "POR_SNAPSHOT_STATE unchanged", "and the live memory (dice, clock, dispatch) and registers");
  const files = new Map();
  for (const name of readdirSync(out).filter((file) => asLetter(file, letter) === file)) files.set(name, readFileSync(join(out, name)));
  return files;
}
function slotFiles(letter) {
  const slot = JSON.parse(readFileSync(join(saves, `${letter}.json`), "utf8"));
  const files = new Map([[base(slot.name), Buffer.from(slot.data, "base64")]]);
  for (const [name, data] of Object.entries(slot.party ?? {})) files.set(base(name), Buffer.from(data, "base64"));
  return { slot, files };
}

let game = await startGame({ seconds: 400, pregen: false, saves, env: { POR_SNAPSHOT_OUT: out } });
let explored;
let shown;
try {
  await game.press("l", /Load Which Game: [A-J]/);
  await game.press("a", exploring);
  shown = game.text();
  explored = await snapshot(game, "D");
  await game.press("e", campMenu);
  const camped = await snapshot(game, "E");
  await saveGame(game, "C");
  const { files: native } = slotFiles("C");
  assert.deepEqual([...camped.keys()].map((name) => asLetter(name, "C")).sort(), [...native.keys()].sort(), "the same files");
  for (const [name, data] of camped) {
    const theirs = native.get(asLetter(name, "C"));
    assert.equal(data.length, theirs.length, `${name}: the same length`);
    // The save ends with the party's file names as Pascal strings in a stack buffer: past each
    // string's length the bytes are whatever the stack held (the Camp menu's text, natively).
    const names = [...theirs.toString("latin1").matchAll(/\x08CHRDAT/g)].map((match) => match.index);
    const meaningful = (index) => !names.some((at, n) => index > at + theirs[at] && index < (names[n + 1] ?? theirs.length));
    const differ = [...data].flatMap((byte, index) => meaningful(index) && byte !== theirs[index] &&
      !(byte === 0x45 && theirs[index] === 0x43) ? [index] : []);
    assert.deepEqual(differ, [], `${name}: the same bytes as the native save, but for the slot letter`);
  }
  console.log(`verified a snapshot at Camp writes the native save's ${native.size} files: the same bytes, but for the slot letter and stack residue`);
} finally {
  game.close();
}

// The exploring snapshot as slot D, beside the fixture's own slots.
const { slot: template } = slotFiles("C");
const dat = [...explored.keys()].find((name) => name.startsWith("SAVGAM"));
const party = Object.fromEntries([...explored].filter(([name]) => name !== dat).map(([name, data]) => [`SAVE\\${name}`, data.toString("base64")]));
writeFileSync(join(saves, "D.json"), JSON.stringify({ ...template, name: `SAVE\\${dat}`, data: explored.get(dat).toString("base64"), party }));
game = await startGame({ seconds: 300, pregen: false, saves });
try {
  await game.press("l", /Load Which Game: [A-J]/);
  await game.press("d", exploring, "the snapshot loads onto the map");
  assert.equal(game.text(), shown, "the same square, facing, time and party as where it was taken");
  console.log("verified a snapshot taken while exploring loads back to the same place and party");
} finally {
  game.close();
  rmSync(saves, { recursive: true, force: true });
  rmSync(out, { recursive: true, force: true });
}
console.log("done");
