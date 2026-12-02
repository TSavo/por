// node tools/web/check-quick-load.mjs [--shots DIR]   (npm run verify:quick-load)
//
// Quick save and quick load (#513) on the browser build (tools/web/serve.ts), in headless Chrome. The page's
// own save import puts qa/fixtures/walk-grishnak-inn slot H in browser storage; after a restart, L and H
// load it. F5 quick saves ("Quick saved."), a turn changes the facing, F8 asks the native "Quick load" line,
// Y restarts the page, and the page loads the quick save by itself with the game's own Load: the party is
// back on the square and facing it was saved at. Slot H itself is untouched.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { exploring } from "../acceptance/harness.mjs";
import { gamePage, openChrome } from "./chrome-check.mjs";

const args = process.argv.slice(2);
const shots = args.includes("--shots") ? resolve(args[args.indexOf("--shots") + 1]) : undefined;
if (shots) mkdirSync(shots, { recursive: true });
const pass = (what) => console.log(`ok   ${what}`);
const work = mkdtempSync(join(tmpdir(), "por-quick-load-"));
const folder = join(work, "saves");
mkdirSync(folder);
copyFileSync(resolve("qa/fixtures/walk-grishnak-inn/after/H.json"), join(folder, "H.json"));

const probe = createServer().listen(0, "127.0.0.1");
await once(probe, "listening");
const { port } = probe.address();
await new Promise((done) => probe.close(done));
const server = spawn(process.execPath, ["--import", "tsx", "tools/web/serve.ts"], {
  env: { ...process.env, POR_PLAY_PORT: String(port), POR_CLOCK: "fixed" }, stdio: ["ignore", "pipe", "inherit"],
});
let chrome;
try {
  await Promise.race([once(server.stdout, "data"), once(server, "exit").then(([code]) => { throw new Error(`Server exited ${code}`); })]);
  chrome = await openChrome(`http://127.0.0.1:${port}/`, { log: (line) => /exception/i.test(line) && console.log(`  page ${line}`) });
  await chrome.until("the game's Settings", 'state.ready && !document.querySelector("#save-import").hidden', 240);
  await chrome.command("Page.setInterceptFileChooserDialog", { enabled: true });
  await chrome.command("Runtime.evaluate", { expression: 'document.querySelector("#save-import-button").click()', userGesture: true });
  const { root } = await chrome.command("DOM.getDocument");
  const { nodeId } = await chrome.command("DOM.querySelector", { nodeId: root.nodeId, selector: "#save-import-folder" });
  await chrome.command("DOM.setFileInputFiles", { nodeId, files: [folder] });
  await chrome.until("the import", 'document.querySelector("#save-import-status").textContent.includes("Restart the game")', 60);

  const page = gamePage(chrome);
  const toMenu = async () => {
    await chrome.until("the game's first frame", "typeof state === 'object' && state.sequence > 0 && state.ready", 240);
    await chrome.until("publisher finishes", "typeof publisherSplashUp !== 'function' || !publisherSplashUp()", 60);
  };
  const here = async () => /(\d+),(\d+) ([NESW]) \d\d:\d\d/.exec(await page.text())?.slice(1, 4).join(" ");
  await chrome.command("Page.reload");
  await toMenu();
  let text = await page.text();
  for (let presses = 0; !/Load Saved Game/.test(text) && presses < 12; presses++) text = await page.press("enter");
  await page.press("l", /Load Which Game/);
  await page.press("h", exploring);
  const saved = await here();
  assert.ok(saved, "the party is on the map");

  await chrome.key("f5");
  await chrome.until("Quick saved.", "state.notice === 'Quick saved.'", 60);
  pass(`F5 quick saved at ${saved}`);
  await page.press("right");
  const moved = await here();
  assert.notEqual(moved, saved, "the turn changed the facing");

  await chrome.key("f8");
  await chrome.until("the quick-load question", "!document.querySelector('#quick-load-ask').hidden", 10);
  const ask = await chrome.evaluate("document.querySelector('#quick-load-ask').textContent.replace(/\\s+/g, ' ').trim()");
  assert.match(ask, /Quick load.*Yes.*No/i, `the native line: ${ask}`);
  if (shots) await chrome.screenshot(join(shots, "quick-load-ask.png"));
  pass(`F8 after play asks: "${ask}"`);
  await chrome.key("y");
  await new Promise((done) => setTimeout(done, 2000));
  await toMenu();
  await chrome.until("the quick save loaded", `(() => { const cells = Array(1000).fill(" "); for (const [c, ch] of state.text ?? []) cells[c] = String.fromCharCode(ch);
    const text = cells.join("").replace(/ +/g, " ").trim(); return ${exploring}.test(text) && !posting; })()`, 240);
  await page.settle(60);
  assert.equal(await here(), saved, "back where the quick save was made");
  if (shots) await chrome.screenshot(join(shots, "quick-loaded.png"));
  pass(`Y restarted and the page loaded the quick save: ${await here()}`);
} finally {
  await chrome?.close().catch(() => {});
  server.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log("Verified quick save and quick load in the browser build.");
