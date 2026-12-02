// POR_PACKAGED_APP=<staged app> xvfb-run -a node tools/web/check-packaged-quick-load.mjs [--shots DIR]
//
// Quick save and quick load (#513) in the packaged Electron app: walk-grishnak-inn slot H imported through
// Settings, L and H, F5 ("Quick saved."), a turn, F8 and the native "Quick load" line, Y: the app restarts
// its page and loads the quick save by itself, back on the square and facing it was saved at.
// The browser build's run of the same is tools/web/check-quick-load.mjs.
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { exploring } from "../acceptance/harness.mjs";
import { openPackagedGame } from "./packaged-game.mjs";

const args = process.argv.slice(2);
const shots = args.includes("--shots") ? resolve(args[args.indexOf("--shots") + 1]) : undefined;
if (shots) mkdirSync(shots, { recursive: true });
const pass = (what) => console.log(`ok   ${what}`);
const work = mkdtempSync(join(tmpdir(), "por-packaged-quick-load-"));
copyFileSync(resolve("qa/fixtures/walk-grishnak-inn/after/H.json"), join(work, "H.json"));
const game = await openPackagedGame({ saves: work, log: (line) => /exception/i.test(line) && console.log(`  page ${line}`) });
const { chrome, page } = game;
try {
  const here = async () => /(\d+),(\d+) ([NESW]) \d\d:\d\d/.exec(await page.text())?.slice(1, 4).join(" ");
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
  assert.notEqual(await here(), saved, "the turn changed the facing");
  await chrome.key("f8");
  await chrome.until("the quick-load question", "!document.querySelector('#quick-load-ask').hidden", 10);
  if (shots) await chrome.screenshot(join(shots, "packaged-quick-load-ask.png"));
  pass("F8 after play asks the native Quick load line");
  await chrome.key("y");
  await new Promise((done) => setTimeout(done, 2000));
  await chrome.until("the page again", "typeof state === 'object' && state.ready", 240);
  await chrome.until("the quick save loaded", `(() => { const cells = Array(1000).fill(" "); for (const [c, ch] of state.text ?? []) cells[c] = String.fromCharCode(ch);
    return ${exploring}.test(cells.join("").replace(/ +/g, " ").trim()) && !posting; })()`, 240);
  await page.settle(60);
  assert.equal(await here(), saved, "back where the quick save was made");
  if (shots) await chrome.screenshot(join(shots, "packaged-quick-loaded.png"));
  pass(`Y restarted the app's page and loaded the quick save: ${await here()}`);
} finally {
  await chrome.close().catch(() => {});
  rmSync(work, { recursive: true, force: true });
}
console.log("Verified quick save and quick load in the packaged app.");
