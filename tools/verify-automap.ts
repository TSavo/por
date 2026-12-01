import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseDax } from "../src/lib/dax.js";
import { parseGeo } from "../src/lib/world.js";
import { cleanAutomap, openAutomap } from "./automap.js";
import { findGameRoot, readGameFile } from "./gamedata.js";
import { mapNoteCommand, parseMapNoteCommand } from "./map-note-command.js";
import { openSaveSlots } from "./save-slots.js";

// The discovered map belongs to the running game. It is recorded from the
// tiles the guest reports, saved in the slot, and restored on load.

const root = findGameRoot();
if (!root) throw new Error("Pool of Radiance game data not found");
const newPhlan = parseDax("GEO3.DAX", readGameFile(root, "GEO3.DAX")).entries
  .find(entry => entry.id === 0 && entry.rawSize === 0x402);
ok(newPhlan, "GEO3.DAX has no New Phlan map");
const walls = parseGeo(newPhlan.data, 0).cells[1 * 16 + 15]!.wall;

const map = openAutomap(root);
strictEqual(map.revision, 0);
deepStrictEqual(map.snapshot(), {});

// A position reported by the guest gains the walls of its own map.
const dock = map.locate({ area: 0, x: 15, y: 1, facing: 6 });
deepStrictEqual(dock.walls, walls);
strictEqual(dock.mapId, undefined);
const passage = dock.passage;
deepStrictEqual(passage, [0, 0, 0, 0]);
map.record(dock);
strictEqual(map.revision, 1);
deepStrictEqual(map.snapshot(), { 0: { cells: { "15,1": { x: 15, y: 1, walls, passage } }, position: { x: 15, y: 1, facing: 6 } } });
map.record(dock);
strictEqual(map.revision, 1, "Standing still does not change the map");
map.record({ ...dock, facing: 4 });
strictEqual(map.revision, 2, "Turning moves the party marker");

// A floor with its own atlas plate is kept apart from the area's surface map.
const drawn = Buffer.alloc(512);
drawn[3 * 16 + 4] = 0x12;
drawn[256 + 3 * 16 + 4] = 0x34;
const catacombs = map.locate({ area: 29, x: 9, y: 9, facing: 0 },
  { area: 29, x: 4, y: 3, facing: 2, mapId: 32, walls: drawn.toString("base64") });
deepStrictEqual(catacombs, { area: 29, x: 4, y: 3, facing: 2, mapId: 32, walls: [1, 2, 3, 4] });
map.record(catacombs);
deepStrictEqual(map.snapshot()[0]!.entrances, [
  { x: 15, y: 1, to: { area: 29, mapId: 32, name: "Kuto's Catacombs" } },
]);
deepStrictEqual(map.snapshot()[29], { cells: {},
  floors: { 32: { cells: { "4,3": { x: 4, y: 3, walls: [1, 2, 3, 4] } }, position: { x: 4, y: 3, facing: 2 },
    entrances: [{ x: 4, y: 3, to: { area: 0, name: "New Phlan" } }] } } });

// Positions outside the 16-by-16 map and tiles without walls are not recorded.
const before = map.revision;
map.record({ area: 26, x: 27, y: 8, facing: 0 });
map.record(map.locate({ area: 0, x: 16, y: 1, facing: 0 }));
strictEqual(map.revision, before);

// A label marks the tile the party stands on. An empty label removes it.
ok(map.label(dock, "  Passenger\tdock  "));
strictEqual(map.snapshot()[0]!.cells["15,1"]!.label, "Passenger dock");
ok(map.label(dock, "x".repeat(60)));
strictEqual(map.snapshot()[0]!.cells["15,1"]!.label, "x".repeat(40));
ok(map.label(dock, ""));
strictEqual(map.snapshot()[0]!.cells["15,1"]!.label, undefined);
ok(!map.label({ area: 0, x: 3, y: 3, facing: 0 }, "Unvisited"), "Only a discovered tile takes a label");
ok(map.label(dock, "Passenger dock"));

// Notes (#396): any explored square of a map takes a label and a longer note.
const notes = openAutomap(root);
notes.record(dock);
notes.record(map.locate({ area: 0, x: 14, y: 1, facing: 6 }));
notes.record(catacombs);
const behind = { area: 0, x: 15, y: 1 };
ok(notes.mark("shop", { ...dock }), "A shop marker on the dock");
const markRevision = notes.revision;
const entrancesBefore = notes.snapshot()[0]!.entrances;
ok(entrancesBefore?.length, "Walking into the catacombs and back left entrances");
ok(notes.annotate(behind, " Ferry\tdock ", "Boat to Sokal Keep\r\n\r\n  costs nothing  \n\n"));
strictEqual(notes.revision, markRevision + 1);
deepStrictEqual({ label: notes.snapshot()[0]!.cells["15,1"]!.label, note: notes.snapshot()[0]!.cells["15,1"]!.note },
  { label: "Ferry dock", note: "Boat to Sokal Keep\n\ncosts nothing" });
ok(notes.annotate(behind, "Ferry dock", "Boat to Sokal Keep\n\ncosts nothing"));
strictEqual(notes.revision, markRevision + 1, "Writing the same text again changes nothing");
ok(notes.annotate(behind, "", "y".repeat(500)));
strictEqual(notes.snapshot()[0]!.cells["15,1"]!.note, "y".repeat(400), "A note keeps at most 400 characters");
strictEqual(notes.snapshot()[0]!.cells["15,1"]!.label, undefined);
ok(notes.annotate(behind, "Lines", Array.from({ length: 12 }, (_, n) => `line ${n}`).join("\n")));
strictEqual(notes.snapshot()[0]!.cells["15,1"]!.note!.split("\n").length, 8, "A note keeps at most 8 lines");
ok(!notes.annotate({ area: 0, x: 3, y: 3 }, "Unvisited", "secret"), "An unexplored square takes no note");
ok(!notes.annotate({ area: 0, x: 16, y: 3 }, "Outside"), "Nothing outside the 16-by-16 map");
ok(!notes.annotate({ area: 29, x: 4, y: 3 }, "Wrong floor"), "The catacombs square is on its own floor");
ok(notes.annotate({ area: 29, mapId: 32, x: 4, y: 3 }, "Crypt stairs", "Undead below"));
strictEqual(notes.snapshot()[0]!.cells["14,1"]!.label, undefined, "Other squares are untouched");
strictEqual(notes.snapshot()[29]!.floors![32]!.cells["4,3"]!.note, "Undead below");
ok(notes.annotate(behind, "", ""));
deepStrictEqual(notes.snapshot()[0]!.cells["15,1"], { x: 15, y: 1, walls, passage: [0, 0, 0, 0] }, "Removing a note leaves the square");
deepStrictEqual(notes.snapshot()[0]!.markers, [{ x: 15, y: 1, kind: "shop" }], "Removing a note keeps discovered markers");
deepStrictEqual(notes.snapshot()[0]!.entrances, entrancesBefore, "Removing a note keeps entrances");
// Journal links (#397): a journal marker remembers the leads learned on its square.
const links = openAutomap(root);
links.record(dock);
ok(links.mark("journal", { ...dock }, "commission-slums"), "The first lead stamps the square");
ok(links.mark("journal", { ...dock }, "journal-entry-7"), "A second lead on the same square is added");
ok(!links.mark("journal", { ...dock }, "commission-slums"), "The same lead is remembered once");
ok(!links.mark("journal", { ...dock }, "Not An Id"), "A malformed id adds nothing");
ok(!links.mark("journal", { ...dock }), "A journal stamp without a lead adds nothing to a stamped square");
ok(links.mark("shop", { ...dock }, "commission-slums"));
deepStrictEqual(links.snapshot()[0]!.markers, [
  { x: 15, y: 1, kind: "journal", leads: ["commission-slums", "journal-entry-7"] },
  { x: 15, y: 1, kind: "shop" },
], "Only journal markers carry leads");
for (let n = 0; n < 20; n++) links.mark("journal", { ...dock }, `journal-entry-${100 + n}`);
strictEqual(links.snapshot()[0]!.markers![0]!.leads!.length, 16, "A square remembers at most 16 leads");
deepStrictEqual(cleanAutomap({ 0: { cells: { "1,1": { x: 1, y: 1, walls: [0, 0, 0, 0] } }, markers: [
  { x: 1, y: 1, kind: "journal", leads: ["ok-id", "ok-id", 5, "<b>", "x".repeat(80)] },
  { x: 1, y: 1, kind: "hazard", leads: ["ok-id"] },
] } })[0]!.markers, [{ x: 1, y: 1, kind: "journal", leads: ["ok-id"] }, { x: 1, y: 1, kind: "hazard" }],
"Saved lead ids are cleaned and only journal markers keep them");
// A journal marker saved before links existed loads unchanged, and a new lead joins it.
const linkedLater = openAutomap(root);
linkedLater.restore({ 0: { cells: { "15,1": { x: 15, y: 1, walls } }, markers: [{ x: 15, y: 1, kind: "journal" }] } });
ok(linkedLater.mark("journal", { ...dock }, "commission-sokal"));
deepStrictEqual(linkedLater.snapshot()[0]!.markers, [{ x: 15, y: 1, kind: "journal", leads: ["commission-sokal"] }]);

// A slot written before notes existed keeps its labels and gains no note.
const older = openAutomap(root);
older.restore({ 0: { cells: { "15,1": { x: 15, y: 1, walls, label: "Old dock" } } } });
deepStrictEqual(older.snapshot()[0]!.cells["15,1"], { x: 15, y: 1, walls, passage: [0, 0, 0, 0], label: "Old dock" });
deepStrictEqual(cleanAutomap({ 0: { cells: { a: { x: 1, y: 1, walls: [0, 0, 0, 0], note: 5 } } } })[0]!.cells["1,1"], { x: 1, y: 1, walls: [0, 0, 0, 0] });

// The page's command carries both texts on one line.
for (const note of [{ x: 15, y: 1, label: "Ferry | dock", note: "Line one\nLine two: 100% sure?" },
  { x: 0, y: 0, label: "", note: "" }, { x: 9, y: 12, label: "x".repeat(40), note: "~".repeat(400) }]) {
  deepStrictEqual(parseMapNoteCommand(mapNoteCommand(note)), note);
}
const longest = mapNoteCommand({ x: 15, y: 15, label: "%".repeat(40), note: Array(8).fill("%".repeat(49)).join("\n") });
ok(parseMapNoteCommand(longest), `The longest note fits the command (${longest.length} characters)`);
// The runner's input line drops trailing spaces: an empty note, or both texts, may be missing.
deepStrictEqual(parseMapNoteCommand(mapNoteCommand({ x: 4, y: 12, label: "Inn", note: "" }).trimEnd()), { x: 4, y: 12, label: "Inn", note: "" });
deepStrictEqual(parseMapNoteCommand(mapNoteCommand({ x: 4, y: 12, label: "", note: "" }).trimEnd()), { x: 4, y: 12, label: "", note: "" });
for (const bad of [":map-note 16 1 a b", ":map-note 1 1 a=", ":map-note 1 1 %ZZ b", ":map-note 1 1 a b c", `:map-note 1 1 a ${"b".repeat(1300)}`]) {
  strictEqual(parseMapNoteCommand(bad), undefined, bad);
}

ok(map.annotate({ area: 0, x: 15, y: 1 }, "Passenger dock", "Ships leave at dawn"));

// The save slot carries the map, and loading the slot restores it.
const directory = mkdtempSync(join(tmpdir(), "por-automap-"));
try {
  const saved = map.snapshot();
  openSaveSlots(directory).save("SAVGAMA.DAT", new Uint8Array([1, 2, 3]), [], undefined, [], saved);
  const slot = openSaveSlots(directory).get("SAVGAMA.DAT");
  deepStrictEqual(slot?.automap, saved);
  strictEqual(JSON.parse(readFileSync(join(directory, "A.json"), "utf8")).automap[0].cells["15,1"].label, "Passenger dock");
  strictEqual(JSON.parse(readFileSync(join(directory, "A.json"), "utf8")).automap[0].cells["15,1"].note, "Ships leave at dawn");
  const loaded = openAutomap(root);
  loaded.restore(slot?.automap);
  deepStrictEqual(loaded.snapshot(), saved);
  strictEqual(loaded.revision, 1, "Loading tells the page to fetch the map again");
  // A slot saved before maps were stored loads as an empty map.
  openSaveSlots(directory).save("SAVGAMB.DAT", new Uint8Array([1]), [], undefined, []);
  loaded.restore(openSaveSlots(directory).get("SAVGAMB.DAT")?.automap);
  deepStrictEqual(loaded.snapshot(), {});
} finally {
  rmSync(directory, { recursive: true, force: true });
}

// A map kept by an older browser adds tiles and never replaces recorded ones.
const adopted = openAutomap(root);
adopted.record(dock);
ok(adopted.adopt({
  0: { cells: { "15,1": { x: 15, y: 1, walls: [9, 9, 9, 9], label: "Old" }, "14,1": { x: 14, y: 1, walls: [1, 0, 1, 0] } } },
  29: { cells: {}, floors: { 32: { cells: { "4,3": { x: 4, y: 3, walls: [1, 2, 3, 4] } } } } },
}));
deepStrictEqual(adopted.snapshot()[0]!.cells["15,1"], { x: 15, y: 1, walls, passage: [0, 0, 0, 0] });
deepStrictEqual(adopted.snapshot()[0]!.cells["14,1"], { x: 14, y: 1, walls: [1, 0, 1, 0] });
ok(adopted.snapshot()[29]!.floors![32]!.cells["4,3"]);
ok(!adopted.adopt({ 0: { cells: { "15,1": { x: 15, y: 1, walls: [9, 9, 9, 9] } } } }), "Nothing new to add");

// Malformed records are dropped.
deepStrictEqual(cleanAutomap({
  0: { cells: { a: { x: 16, y: 0, walls: [0, 0, 0, 0] }, b: { x: 1, y: 2, walls: [0, 0, 0] }, c: { x: 1, y: 2, walls: [1, 2, 3, 4], label: 7 } },
    position: { x: 1, y: 2, facing: 10 } },
  nowhere: { cells: {} }, 5: "junk", 6: { cells: null },
}), { 0: { cells: { "1,2": { x: 1, y: 2, walls: [1, 2, 3, 4] } }, position: { x: 1, y: 2, facing: 2 } } });
deepStrictEqual(cleanAutomap("junk"), {});

console.log("verified the discovered map records guest tiles, keeps labels and notes, and round-trips through a save slot");
