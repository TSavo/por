// The Moonsea travel map in the game's frame (bolted-on UI audit item 4): the painting and Phlan's
// destinations sit inside #play with a native `Travel:` command line, never across the window.
//   POR_CHROME=<chrome> POR_GAMEDATA=<1.3 files> node tools/web/check-travel-map.mjs [screenshot directory]
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { openChromeCampaignLeg } from "../chrome-campaign-replay.mjs";

const shots = process.argv[2] && resolve(process.argv[2]);
if (shots) mkdirSync(shots, { recursive: true });
process.env.POR_FIXED_CLOCK_START = "4320000";
const chrome = await openChromeCampaignLeg({
  chromePath: process.env.POR_CHROME ?? "/usr/bin/google-chrome",
  directory: join(mkdtempSync(join(tmpdir(), "por-travel-map-")), "chrome"),
  checkpointDir: resolve("qa/fixtures/middle-wilderness-patrols"),
  bootKeys: "31000000:1c0d,45000000:266c,52000000:1e61", startAt: "85000000",
});
const run = expression => chrome.evaluate(expression);
const key = key => run(`window.dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(key)}, cancelable: true }))`);
const shot = async name => { if (shots) writeFileSync(join(shots, name), await chrome.screenshot()); };
const shown = id => run(`document.querySelector("${id}").checkVisibility()`);
try {
  await chrome.nextFrame();
  for (let tries = 0; !(await shown("#travel-map")); tries++) {
    assert.ok(tries < 100, "The Moonsea map never opened on the travel menu");
    await new Promise(done => setTimeout(done, 100));
  }
  assert.ok(await run(`(() => {
    const play = document.querySelector("#play"), map = document.querySelector("#travel-map");
    const [outer, inner] = [play, map].map(element => element.getBoundingClientRect());
    return play.contains(map) && inner.left > outer.left && inner.top > outer.top && inner.right < outer.right &&
      inner.bottom < outer.bottom && getComputedStyle(map).fontFamily.includes("Game Web Font");
  })()`), "The painting sits inside the game's frame in the game's font");
  assert.equal(await run('document.querySelector("#travel-commands").innerText.replace(/\\s+/g, " ").trim()'), "Travel: Phlan Exit");
  await shot("moonsea.png");

  await run('document.querySelector("#choose-phlan").click()');
  assert.ok(await shown("#phlan-approaches") && !(await shown("#travel-map svg")), "Phlan's list replaces the painting");
  assert.equal(await run('document.querySelector("#travel-commands").innerText.replace(/\\s+/g, " ").trim()'), "Travel: Choose More Back Exit");
  assert.equal(await run('document.querySelector("[data-approach][aria-current=true]")?.dataset.approach'), "newPhlan");
  await key("ArrowDown");
  assert.equal(await run('document.querySelector("[data-approach][aria-current=true]")?.dataset.approach'), "cityHall");
  assert.equal(await run("document.querySelector('#choose-approach').disabled"), false);
  await shot("phlan.png");

  assert.equal(await shown("#phlan-more-options"), false);
  await key("m");
  assert.ok(await shown("#phlan-more-options") && await shown("#travel-map"), "M shows More, and keeps the map open");
  assert.equal(await run("document.querySelector('#phlan-more').getAttribute('aria-expanded')"), "true");
  await shot("phlan-more.png");
  await key("m");
  assert.equal(await run('document.querySelector("[data-approach][aria-current=true]")?.dataset.approach'), "newPhlan",
    "Collapsing More moves the highlight back to a listed destination");
  await key("m");

  await key("b");
  assert.ok(!(await shown("#phlan-approaches")) && await shown("#travel-map svg"), "Back returns to the painting");
  assert.equal(await run('document.activeElement === document.querySelector("[data-destination=phlan]")'), true);

  await run('document.querySelector("#choose-phlan").click()');
  await key("ArrowDown");
  await key("c");
  assert.equal(await run("activeTravel?.destination"), "cityHall", "Choose travels to the highlighted destination");
  await key("Escape");
  assert.equal(await run("Boolean(activeTravel)"), false);
  console.log("Verified the Moonsea travel map and Phlan destinations inside the game's frame.");
} finally {
  await chrome.close();
}
