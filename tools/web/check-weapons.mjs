// Verify native weapon designation and F10 from focused weapon controls.
// Run with either source and POR_GAMEDATA pointing at 1.3 to unlock Classic.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { exploring, items } from "../acceptance/harness.mjs";
import { gamePage, openChrome } from "./chrome-check.mjs";

const args = process.argv.slice(2);
const shots = args.includes("--shots")
  ? resolve(args[args.indexOf("--shots") + 1])
  : undefined;
if (shots) mkdirSync(shots, { recursive: true });
let fixture = new URL(
  "../../qa/fixtures/guide-party-slums-first-training/",
  import.meta.url,
);
let fixtureOverride;
const campMenu = /Camp: Save View Magic Rest Alter Exit\s*$/;
const log = (line) => console.log(line);

async function freePort() {
  const probe = createServer();
  await new Promise((done) => probe.listen(0, "127.0.0.1", done));
  const { port } = probe.address();
  await new Promise((done) => probe.close(done));
  return port;
}

async function session(name, body) {
  const work = mkdtempSync(join(tmpdir(), "por-check-fix-"));
  const saves = join(work, "saves");
  mkdirSync(saves);
  if (fixtureOverride) fixture = fixtureOverride;
  for (const file of readdirSync(fixture).filter((file) =>
    file.endsWith(".json"),
  ))
    cpSync(new URL(file, fixture), join(saves, file));
  const env = {
    ...process.env,
    POR_TRACE_KEYS: "1",
    POR_PLAY_PORT: String(await freePort()),
    POR_CLOCK: "fixed",
    POR_SAVE_DIR: saves,
  };
  const server = spawn(
    process.execPath,
    ["--import", "tsx", "tools/browser-play.ts"],
    { env, stdio: ["ignore", "pipe", "pipe"] },
  );
  let output = "";
  const url = await new Promise((found, failed) => {
    const read = (chunk) => {
      output += chunk;
      const match = /(http:\/\/127\.0\.0\.1:\d+\/?\S*)/.exec(output);
      if (match) found(match[1]);
    };
    server.stdout.on("data", read);
    server.stderr.on("data", (chunk) => {
      output += chunk;
    });
    server.on("exit", (code) =>
      failed(new Error(`the server exited (${code}):\n${output}`)),
    );
  });
  const chrome = await openChrome(url, {
    log: (line) => /exception/i.test(line) && log(`  page ${line}`),
  });
  try {
    await chrome.until(
      "the game's first frame",
      "typeof state === 'object' && state.sequence > 0 && state.ready",
      240,
    );
    const page = gamePage(chrome);
    await page.settle(240);
    await chrome.until(
      "the publisher splash to finish",
      "!publisherSplashUp()",
      30,
    );
    let text = await page.text();
    for (
      let presses = 0;
      !/Load Saved Game/.test(text) && presses < 12;
      presses++
    )
      text = await page.press("enter");
    await page.press("l", /Load Which Game:/);
    await page.press("h", exploring);
    try {
      await body(chrome, page);
    } catch (error) {
      log(
        `  page: menu=${JSON.stringify(await chrome.evaluate("gameMenuText().trim()").catch(() => "?"))} partyFix=${await chrome.evaluate("String(partyFix)").catch(() => "?")} fixAvailable=${await chrome.evaluate("String(state.fixAvailable)").catch(() => "?")} ready=${await chrome.evaluate("String(state.ready)").catch(() => "?")}`,
      );
      log(
        `  runner: ${output
          .split("\n")
          .filter((line) => /POR_FIX|POR_KEY|rror/.test(line))
          .slice(-25)
          .join("\n  runner: ")}`,
      );
      throw error;
    }
    log(`ok   ${name}`);
  } finally {
    await chrome.close();
    server.kill();
    rmSync(work, { recursive: true, force: true });
  }
}

await session(
  "designate native weapons through HTML controls and preserve them across F10",
  async (chrome, page) => {
    await chrome.until(
      "the publisher splash to finish",
      "!publisherSplashUp()",
      30,
    );
    for (let i = 0; i < 8; i++) {
      await page.press("v", /View:/);
      if ((await page.text()).startsWith("DORIAN ")) break;
      await page.press("e");
      await page.press("end");
    }
    await chrome.until(
      "weapon controls",
      '!weaponPanel.hidden && weaponPanel.querySelectorAll("select").length===2',
    );
    for (const mode of ["melee", "missile"]) {
      const before = await chrome.evaluate("state.sequence");
      await chrome.evaluate(
        `(()=>{const select=weaponPanel.querySelector('select[aria-label="${mode === "melee" ? "Melee" : "Missile"} weapon"]');select.selectedIndex=1;select.dispatchEvent(new Event("change"));})()`,
      );
      await chrome.until(
        "designation accepted",
        `state.sequence > ${before} && state.ready && state.weaponControls.choices.some(choice=>choice.mode === ${JSON.stringify(mode)} && choice.selected)`,
      );
      await page.settle();
    }
    async function focusedRoundTrip(selector, description) {
      const nativeText = await chrome.evaluate("JSON.stringify(state.text)");
      const selected = await chrome.evaluate(
        "JSON.stringify(state.weaponControls.choices.filter(choice=>choice.selected))",
      );
      await chrome.evaluate(
        `weaponPanel.querySelector(${JSON.stringify(selector)}).focus()`,
      );
      assert.equal(
        await chrome.evaluate(
          `document.activeElement===weaponPanel.querySelector(${JSON.stringify(selector)})`,
        ),
        true,
      );
      await chrome.key("f10");
      await chrome.until(
        `${description}: Classic hides controls`,
        "!enhanced && weaponPanel.hidden",
      );
      await chrome.key("f10");
      await chrome.until(
        `${description}: Enhanced returns`,
        "enhanced && !weaponPanel.hidden",
      );
      await page.settle();
      assert.equal(
        await chrome.evaluate("JSON.stringify(state.text)"),
        nativeText,
        description + ": no native input",
      );
      assert.equal(
        await chrome.evaluate(
          "JSON.stringify(state.weaponControls.choices.filter(choice=>choice.selected))",
        ),
        selected,
        description + ": designations retained",
      );
      log(`ok   focused ${description} F10 round trip`);
    }
    await focusedRoundTrip("select", "melee selector");
    await focusedRoundTrip("label:last-of-type select", "missile selector");
    await page.press("e");
    const route = readFileSync(
      new URL(
        "../../qa/fixtures/visit-training-hall/commands.jsonl",
        import.meta.url,
      ),
      "utf8",
    )
      .trim()
      .split("\n")
      .slice(0, 18)
      .map(JSON.parse);
    for (const key of route) await page.press(key);
    if (/Press.*continue/i.test(await page.text())) await page.press("enter");
    await page.press("y", /WHO WILL DUEL/i);
    const { highlighted } = await import("../acceptance/harness.mjs");
    for (
      let i = 0;
      highlighted({ text: await chrome.evaluate("state.text") }) !== "DORIAN";
      i++
    ) {
      assert.ok(i < 8);
      await page.press("end");
    }
    await page.press("enter");
    await chrome.until(
      "combat weapon actions",
      "state.weaponControls?.combat && weaponPanel.querySelectorAll('button').length===2",
    );
    await focusedRoundTrip("button", "Fire button");
    await focusedRoundTrip("button:last-of-type", "Melee button");
  },
);
