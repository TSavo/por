// node tools/web/check-art-pack.mjs
//
// Art packs (#531) in headless Chrome with the runner, from qa/fixtures/walk-grishnak-inn (slot H). A pack
// folder made here holds a scene picture (scene:title-edition, twice the shipped size), a portrait for the
// first character (character:<NAME>), a picture of the wrong shape and a text file. Loading it keeps the two
// good pictures and lists the two problems. After a restart of the page the scene key is served from the
// pack and the View screen shows the character's own portrait, with the game's text the same as without the
// pack. Turning the pack off brings the shipped art back after a restart.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { gamePage, openChrome } from "./chrome-check.mjs";

const pass = (what) => console.log(`ok   ${what}`);
/** A plain PNG of one colour. */
function png(width, height, [r, g, b]) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buffer) => { let c = 0xffffffff; for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const out = Buffer.alloc(12 + data.length); out.writeUInt32BE(data.length); out.write(type, 4, "ascii"); data.copy(out, 8); out.writeUInt32BE(crc(out.subarray(4, 8 + data.length)), 8 + data.length); return out; };
  const header = Buffer.alloc(13); header.writeUInt32BE(width); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rows.set([r, g, b], y * (width * 3 + 1) + 1 + x * 3);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

const saves = mkdtempSync(join(tmpdir(), "por-art-pack-"));
const packFolder = mkdtempSync(join(tmpdir(), "por-art-pack-files-"));
cpSync(new URL("../../qa/fixtures/walk-grishnak-inn/after/H.json", import.meta.url), join(saves, "H.json"));
const probe = createServer();
await new Promise((done) => probe.listen(0, "127.0.0.1", done));
const port = probe.address().port;
await new Promise((done) => probe.close(done));
let output = "";
const server = spawn(process.execPath, ["--import", "tsx", "tools/browser-play.ts"], {
  env: { ...process.env, POR_PLAY_PORT: String(port), POR_SAVE_DIR: saves, POR_CLOCK: "fixed" },
  stdio: ["ignore", "pipe", "pipe"],
});
const url = await new Promise((found, failed) => {
  server.stdout.on("data", (chunk) => { output += chunk; const match = output.match(/http:\/\/127\.0\.0\.1:\d+/); if (match) found(match[0]); });
  server.stderr.on("data", (chunk) => { output += chunk; });
  server.on("exit", (code) => failed(new Error(`Server exited ${code}: ${output}`)));
});
const chrome = await openChrome(url);
const page = gamePage(chrome);
const delay = (ms) => new Promise((done) => setTimeout(done, ms));
const restart = async () => {
  await chrome.command("Page.reload");
  await delay(1000);
  await chrome.until("the game again", "typeof state === 'object' && state.sequence > 0 && state.ready", 120);
  await delay(1500);
};
const viewScreen = async () => {
  await page.press("v", /Items/);
  await chrome.until("the portrait", "document.querySelector('#tile-art .character-sheet-part, #tile-art .pack-portrait')?.complete", 20).catch(() => {});
  await delay(500);
  const seen = await chrome.evaluate(`(() => { const own = document.querySelector('#tile-art .pack-portrait');
    return { own: own ? own.naturalWidth : 0, parts: document.querySelectorAll('#tile-art .character-sheet-part').length }; })()`);
  const text = await page.text();
  const name = await chrome.evaluate("(() => { const cells = state.text.filter(([cell, c]) => cell < 960 && c > 32); const row = Math.min(...cells.map(([cell]) => Math.floor(cell / 40))); const line = Array(40).fill(' '); for (const [cell, c] of cells) if (Math.floor(cell / 40) === row) line[cell % 40] = String.fromCharCode(c); return line.join('').trim(); })()");
  if (process.env.DEBUG_PACK) console.log(await chrome.evaluate("JSON.stringify({ sheet: state.characterSheet, portrait: state.portrait, art: typeof state.art === 'string' ? state.art.slice(0, 80) : state.art, imgs: [...document.querySelectorAll('#tile-art img, img')].map((i) => i.className + ' ' + (i.getAttribute('src') ?? '').slice(0, 80)) })"));
  await page.press("escape", /Cast View Encamp Search Look/);
  return { ...seen, text, name };
};
try {
  await chrome.until("first frame", "typeof state === 'object' && state.sequence > 0 && state.ready", 240);
  await page.settle(240);
  await chrome.until("publisher finishes", "typeof publisherSplashUp !== 'function' || !publisherSplashUp()", 40);
  let text = await page.text();
  for (let presses = 0; !/Load Saved Game/.test(text) && presses < 12; presses++) text = await page.press("enter");
  await page.press("l", /Load Which Game/);
  await page.press("h", /Cast View Encamp Search Look/);
  await page.settle();
  const shipped = await viewScreen();
  assert.ok(shipped.own === 0, `shipped portrait parts (${JSON.stringify(shipped)})`);
  const { name } = shipped;
  const [width, height] = await chrome.evaluate(`fetch('/art/scene:title-edition', { headers: { 'X-POR-Shipped': '1' } }).then((r) => r.blob()).then(createImageBitmap).then((b) => [b.width, b.height])`);
  writeFileSync(join(packFolder, "scene~title-edition.png"), png(width * 2, height * 2, [255, 0, 255]));
  writeFileSync(join(packFolder, `character~${name}.png`), png(130, 150, [0, 255, 255]));
  writeFileSync(join(packFolder, "scene~publisher.png"), png(10, 300, [0, 0, 0]));
  writeFileSync(join(packFolder, "notes.txt"), "not a picture");
  await chrome.until("art pack ready", "!document.querySelector('#art-pack-load').disabled && /No pack/.test(document.querySelector('#art-pack-status').textContent)", 30);
  // Chrome's test hook sets files, not a folder: the same files without the folder picker.
  await chrome.evaluate("document.querySelector('#art-pack-folder').removeAttribute('webkitdirectory')");
  const { root } = await chrome.command("DOM.getDocument", {});
  const { nodeId } = await chrome.command("DOM.querySelector", { nodeId: root.nodeId, selector: "#art-pack-folder" });
  await chrome.command("DOM.setFileInputFiles", { nodeId, files: ["scene~title-edition.png", `character~${name}.png`, "scene~publisher.png", "notes.txt"].map((file) => join(packFolder, file)) });
  if (process.env.DEBUG_PACK) console.log("files:", await chrome.evaluate("document.querySelector('#art-pack-folder').files.length"));
  const status = await chrome.until("pack loaded", "(() => { const t = document.querySelector('#art-pack-status').textContent; return /pictures loaded|Nothing loaded|could not/.test(t) && t; })()", 30).catch(async (error) => { console.log("status:", await chrome.evaluate("document.querySelector('#art-pack-status').textContent"), chrome.consoleLines.slice(-8)); throw error; });
  assert.match(status, /^2 pictures loaded/, status);
  assert.match(status, /scene:publisher: 10x300/, status);
  assert.match(status, /notes\.txt: not a PNG/, status);
  pass(`loading reports: ${status}`);

  await restart();
  const served = await chrome.evaluate("fetch('/art/scene:title-edition').then((r) => r.blob()).then(createImageBitmap).then((b) => [b.width, b.height])");
  assert.deepEqual(served, [width * 2, height * 2], "the scene key comes from the pack after a restart");
  pass(`scene:title-edition from the pack: ${served.join("x")} (shipped ${width}x${height})`);
  const own = await viewScreen();
  assert.equal(own.own, 130, `the character's own portrait (${JSON.stringify(own)})`);
  assert.equal(own.text, shipped.text, "the View screen's text is the same");
  pass(`${name}'s own portrait on View; the game's text unchanged`);
  await chrome.screenshot(join(tmpdir(), "por-art-pack-view.png"));

  await chrome.evaluate("(() => { const box = document.querySelector('#art-pack-setting'); box.checked = false; box.dispatchEvent(new Event('change')); })()");
  await chrome.until("pack off", "/not in use/.test(document.querySelector('#art-pack-status').textContent)", 10);
  await restart();
  const back = await chrome.evaluate("fetch('/art/scene:title-edition').then((r) => r.blob()).then(createImageBitmap).then((b) => [b.width, b.height])");
  assert.deepEqual(back, [width, height], "shipped art again");
  const off = await viewScreen();
  assert.ok(off.own === 0, `shipped portrait again (${JSON.stringify(off)})`);
  pass("turning the pack off brings the shipped art back");
} finally {
  await chrome.close().catch(() => {});
  server.kill();
  rmSync(saves, { recursive: true, force: true });
  rmSync(packFolder, { recursive: true, force: true });
}
console.log("Verified art packs.");
