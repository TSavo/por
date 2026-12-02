// Art packs (#531), Enhanced: the player loads a folder of PNG pictures in Settings, keyed as
// upgrades/manifest.json keys the shipped art, and turns it on; each picture replaces the shipped one with
// that key, and keys the pack lacks keep the shipped art. A picture named character:<NAME> is that
// character's portrait on the View screen. Keys and sizes are checked on load and the problems are listed;
// the pack itself is kept in the browser (tools/art-pack-store.mjs) and served by tools/art-pack-worker.mjs.
// Ideas: DrEvil-TitaniumHelix's Gold Box Plus (PNG skins as mods), retro-ware's por-go (a PNG portrait on
// the character sheet) and jjanow's OpenGoldBox (art read from the player's own files).
import { packState, removePack, savePack, setPackEnabled } from "./art-pack-store.mjs";

export { packState, removePack, setPackEnabled };

/** A pack file's art key: from the pack's manifest, or from its name with ~ for each colon. */
export function keyForFile(path, manifest) {
  const name = path.split("/").pop();
  const listed = Object.entries(manifest ?? {}).find(([, file]) => file === name || path.endsWith(`/${file}`));
  if (listed) return listed[0];
  return /\.png$/i.test(name) ? name.slice(0, -4).replaceAll("~", ":") : undefined;
}

const characterKey = /^character:[A-Z0-9 '-]{1,15}$/;

async function size(blob) {
  const bitmap = await createImageBitmap(blob);
  const result = [bitmap.width, bitmap.height];
  bitmap.close();
  return result;
}

/** Read a chosen folder: the pictures by key and the problems found, each a short line. */
export async function readPack(files, { shippedSize } = {}) {
  const list = [...files];
  const problems = [];
  let manifest;
  const manifestFile = list.find((file) => /(^|\/)manifest\.json$/i.test(file.webkitRelativePath || file.name));
  if (manifestFile) {
    try { manifest = JSON.parse(await manifestFile.text()).assets; } catch { problems.push("manifest.json could not be read"); }
  }
  const pictures = {};
  for (const file of list) {
    const path = file.webkitRelativePath || file.name;
    if (file === manifestFile) continue;
    if (!/\.png$/i.test(path)) { problems.push(`${path.split("/").pop()}: not a PNG`); continue; }
    const key = keyForFile(path, manifest);
    try {
      const own = await size(file);
      if (characterKey.test(key)) { pictures[key] = file; continue; }
      const shipped = await shippedSize(key);
      if (!shipped) { problems.push(`${key}: no such picture`); continue; }
      if (Math.abs(own[0] / own[1] - shipped[0] / shipped[1]) > 0.02) {
        problems.push(`${key}: ${own[0]}x${own[1]}, needs the shape of ${shipped[0]}x${shipped[1]}`);
        continue;
      }
      pictures[key] = file;
    } catch { problems.push(`${path.split("/").pop()}: not a picture`); }
  }
  return { pictures, problems };
}

/** The shipped picture's size for a key, or undefined when there is none. */
export async function shippedSize(key) {
  const response = await fetch(`/art/${key}`, { headers: { "X-POR-Shipped": "1" } });
  if (!response.ok) return undefined;
  return size(await response.blob());
}

/** Load a pack: keep what passed, turn it on, and report. */
export async function loadPack(files) {
  const { pictures, problems } = await readPack(files, { shippedSize });
  const count = Object.keys(pictures).length;
  if (count) { await savePack(pictures); await setPackEnabled(true); }
  return { count, problems };
}

/** Start the worker that serves the pack; without one (no service workers here) the pack cannot show. */
export async function startArtPack() {
  if (!("serviceWorker" in navigator)) return false;
  try {
    await navigator.serviceWorker.register("/art-pack-worker.mjs", { type: "module", scope: "/" });
    return true;
  } catch { return false; }
}
