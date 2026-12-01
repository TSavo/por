// node tools/web/check-map-picture.mjs [--shots DIR]   (npm run verify:map-picture)
//
// The map's Picture command (#396) on the page, in headless Chrome with the runner, from the guide party's
// slot A at the inn. Requires:
//   - the Map: line offers Picture on Local and Region, and not on an Atlas plate;
//   - Picture (and P with the map open) saves a PNG named for the map, the map's own size and colours:
//     the party's marker and the walls are in it, over the map's background;
//   - none of it sends the game a key.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { exploring } from "../acceptance/harness.mjs";
import { gamePage, openChrome } from "./chrome-check.mjs";

const args = process.argv.slice(2);
const shots = args.includes("--shots") ? resolve(args[args.indexOf("--shots") + 1]) : undefined;
if (shots) mkdirSync(shots, { recursive: true });
const work = mkdtempSync(join(tmpdir(), "por-check-map-picture-"));
const saves = join(work, "saves");
mkdirSync(saves);
cpSync(new URL("../../qa/fixtures/guide-party-new-phlan/A.json", import.meta.url), join(saves, "A.json"));
const log = (line) => console.log(line);

async function freePort() {
  const probe = createServer();
  await new Promise((done) => probe.listen(0, "127.0.0.1", done));
  const { port } = probe.address();
  await new Promise((done) => probe.close(done));
  return port;
}

const env = { ...process.env, POR_TRACE_KEYS: "1", POR_PLAY_PORT: String(await freePort()), POR_CLOCK: "fixed", POR_SAVE_DIR: saves };
const server = spawn(process.execPath, ["--import", "tsx", "tools/browser-play.ts"], { env, stdio: ["ignore", "pipe", "pipe"] });
let output = "";
const url = await new Promise((found, failed) => {
  const read = (chunk) => { output += chunk; const match = /(http:\/\/127\.0\.0\.1:\d+\/?\S*)/.exec(output); if (match) found(match[1]); };
  server.stdout.on("data", read);
  server.stderr.on("data", (chunk) => { output += chunk; });
  server.on("exit", (code) => failed(new Error(`the server exited (${code}):\n${output}`)));
});
let chrome;

// The picture the page last handed the browser to save: its name, size, and the pixels' colours.
const lastPicture = `(async () => {
  const saved = window.__pictures.at(-1);
  if (!saved) return "";
  // The page's policy lets images come from data: URLs, which is what the picture is.
  const image = new Image();
  await new Promise((done, failed) => { image.onload = done; image.onerror = failed; image.src = saved.href; });
  const canvas = new OffscreenCanvas(image.width, image.height);
  const draw = canvas.getContext("2d");
  draw.drawImage(image, 0, 0);
  const pixels = draw.getImageData(0, 0, image.width, image.height).data;
  const colours = new Map();
  for (let i = 0; i < pixels.length; i += 4) {
    const key = [pixels[i], pixels[i + 1], pixels[i + 2]].map((v) => v.toString(16).padStart(2, "0")).join("");
    colours.set(key, (colours.get(key) ?? 0) + 1);
  }
  const png = saved.href.startsWith("data:image/png;base64,") ? saved.href.slice(22) : "";
  return JSON.stringify({ name: saved.download, width: image.width, height: image.height, count: window.__pictures.length,
    colours: Object.fromEntries(colours), png });
})()`;
const near = (colours, hex, within = 24) => Object.entries(colours).filter(([key]) =>
  [0, 2, 4].every((at) => Math.abs(parseInt(key.slice(at, at + 2), 16) - parseInt(hex.slice(at, at + 2), 16)) <= within))
  .reduce((sum, [, count]) => sum + count, 0);

try {
  chrome = await openChrome(url, { log: (line) => /exception/i.test(line) && log(`  page ${line}`) });
  await chrome.until("the game's first frame", "typeof state === 'object' && state.sequence > 0 && state.ready", 240);
  const page = gamePage(chrome);
  await page.settle(240);
  let text = await page.text();
  for (let presses = 0; !/Load Saved Game/.test(text) && presses < 12; presses++) text = await page.press("enter");
  await page.press("l", /Load Which Game:/);
  await page.press("a", exploring);
  await page.settle();
  await chrome.evaluate(`window.__pictures = []; HTMLAnchorElement.prototype.click = function () {
    if (this.download) window.__pictures.push({ href: this.href, download: this.download }); }; true`);
  await chrome.key("m");
  await chrome.until("the automap", `!automap.hidden && mapMode === "local"`, 10);
  const sequence = await chrome.evaluate("state.sequence");
  assert.equal(await chrome.evaluate(`document.querySelector("#map-picture").hidden`), false, "Local offers Picture");
  await chrome.evaluate(`document.querySelector("#map-picture").click(); true`);
  await chrome.until("the Local picture", "window.__pictures.length === 1", 20);
  const local = JSON.parse(await chrome.evaluate(lastPicture));
  const title = await chrome.evaluate(`document.querySelector("#automap-title").textContent`);
  assert.match(local.name, /^map-[a-z0-9-]+\.png$/, `named for the map: ${local.name} (${title})`);
  assert.equal(local.width, 1024);
  const [, , w, h] = (await chrome.evaluate(`automapSvg.getAttribute("viewBox")`)).split(" ").map(Number);
  assert.equal(local.height, Math.round(1024 * h / w), "the map's own proportions");
  assert.ok(near(local.colours, "100e12", 2) > local.width * local.height / 4, "over the map's background");
  assert.ok(near(local.colours, "f3d9a0") > 500, "the walls are drawn in the map's colour");
  assert.ok(near(local.colours, "f3d36d", 12) > 50, "the party's marker is drawn");
  if (shots) writeFileSync(join(shots, local.name), Buffer.from(local.png, "base64"));
  log(`ok   Picture saves the Local map as ${local.name}, ${local.width}x${local.height}`);

  await chrome.evaluate(`document.querySelector("#region-map").click(); true`);
  await chrome.until("the region map", `mapMode === "region"`, 10);
  await chrome.key("p");
  await chrome.until("the Region picture", "window.__pictures.length === 2", 20);
  const region = JSON.parse(await chrome.evaluate(lastPicture));
  assert.notEqual(region.name, local.name, `named for the region: ${region.name}`);
  assert.ok(Object.keys(region.colours).length > 8, "the region is drawn, not a blank picture");
  if (shots) writeFileSync(join(shots, region.name), Buffer.from(region.png, "base64"));
  log(`ok   P saves the Region map as ${region.name}`);

  if (!(await chrome.evaluate(`document.querySelector("#atlas-map").hidden`))) {
    await chrome.evaluate(`document.querySelector("#atlas-map").click(); true`);
    await chrome.until("the atlas", `mapMode === "atlas"`, 10);
    assert.equal(await chrome.evaluate(`document.querySelector("#map-picture").hidden`), true, "an Atlas plate has no Picture");
    log("ok   an Atlas plate offers no Picture");
  }
  if (shots) await chrome.screenshot(join(shots, "map-picture-command.png"));
  assert.equal(await chrome.evaluate("state.sequence"), sequence, "Picture sends the game nothing");
} catch (error) {
  log(`  runner: ${output.split("\n").filter((line) => /rror/.test(line)).slice(-20).join("\n  runner: ")}`);
  throw error;
} finally {
  await chrome?.close().catch(() => {});
  server.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log("Verified the map's Picture command on the page.");
console.log("done");
