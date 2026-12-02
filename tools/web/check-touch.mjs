// node tools/web/check-touch.mjs
//
// Touch play (#529) in Playwright's phone emulation (a coarse pointer, touch) with the runner: the key strip
// shows under the game in Enhanced, the page has no sideways scroll in portrait or landscape, the strip's
// Enter and arrows reach the game, and the strip is hidden on a desktop pointer.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, devices } from "playwright";

const pass = (what) => console.log(`ok   ${what}`);
const saves = mkdtempSync(join(tmpdir(), "por-touch-"));
cpSync(new URL("../../qa/fixtures/walk-grishnak-inn/after/H.json", import.meta.url), join(saves, "H.json"));
const probe = createServer();
await new Promise((done) => probe.listen(0, "127.0.0.1", done));
const port = probe.address().port;
await new Promise((done) => probe.close(done));
let output = "";
const server = spawn(process.execPath, ["--import", "tsx", "tools/browser-play.ts"], {
  env: { ...process.env, POR_PLAY_PORT: String(port), POR_SAVE_DIR: saves, POR_CLOCK: "fixed", POR_TRACE_KEYS: "1" },
  stdio: ["ignore", "pipe", "pipe"],
});
const url = await new Promise((found, failed) => {
  server.stdout.on("data", (chunk) => { output += chunk; const match = output.match(/http:\/\/127\.0\.0\.1:\d+/); if (match) found(match[0]); });
  server.stderr.on("data", (chunk) => { output += chunk; });
  server.on("exit", (code) => failed(new Error(`Server exited ${code}: ${output}`)));
});
const keys = () => (output.match(/^POR_KEY .*$/gm) ?? []).map((line) => { const key = line.slice(8).trim(); try { return JSON.parse(key); } catch { return key; } });
const browser = await chromium.launch();
const text = (page) => page.evaluate("Array.isArray(state.text) ? state.text.join('') : String(state.text ?? '')").catch(() => "");
try {
  const phone = await browser.newContext({ ...devices["Pixel 7"] });
  const page = await phone.newPage();
  await page.goto(url);
  await page.waitForFunction("typeof state === 'object' && state.sequence > 0 && state.ready", null, { timeout: 240_000 });
  await page.waitForFunction("!document.querySelector('#touch-keys').hidden", null, { timeout: 30_000 });
  pass("the key strip shows on a touch screen in Enhanced");
  for (const [width, height] of [[412, 915], [915, 412]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(300);
    const wide = await page.evaluate("document.documentElement.scrollWidth - innerWidth");
    assert.ok(wide <= 1, `no sideways scroll at ${width}x${height} (${wide}px)`);
    const box = await page.locator("#touch-keys").boundingBox();
    assert.ok(box && box.width <= width && box.height >= 40, `strip fits at ${width}x${height}`);
  }
  await page.setViewportSize({ width: 412, height: 915 });
  pass("no sideways scroll in portrait or landscape");
  await page.waitForFunction("typeof publisherSplashUp !== 'function' || !publisherSplashUp()", null, { timeout: 40_000 });
  const enter = page.locator("#touch-keys button[data-key='Enter']");
  for (let taps = 0; !/Load Saved Game/.test(await text(page)) && taps < 14; taps++) { await enter.tap(); await page.waitForTimeout(1500); }
  assert.match(await text(page), /Load Saved Game/, "Enter taps reach the main menu");
  pass("Enter on the strip advances the title to the menu");
  const before = keys().length;
  await page.locator("#touch-keys button[data-key='ArrowDown']").tap();
  await page.waitForTimeout(800);
  assert.ok(keys().slice(before).includes("down"), `↓ reaches the game (${keys().slice(before)})`);
  pass("an arrow on the strip reaches the game");
  await page.screenshot({ path: join(tmpdir(), "por-touch.png") });
  await phone.close();
  const desk = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const deskPage = await desk.newPage();
  await deskPage.goto(url);
  await deskPage.waitForFunction("typeof state === 'object' && state.sequence > 0", null, { timeout: 240_000 });
  await deskPage.waitForTimeout(1000);
  assert.equal(await deskPage.evaluate("document.querySelector('#touch-keys').hidden"), true, "hidden on a desktop pointer");
  pass("the strip stays hidden on a desktop");
  await desk.close();
} finally {
  await browser.close();
  server.kill();
  rmSync(saves, { recursive: true, force: true });
}
console.log("Verified touch play.");
