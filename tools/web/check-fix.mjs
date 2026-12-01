// node tools/web/check-fix.mjs [--shots DIR]   (npm run verify:fix-page)
//
// Fix (#379) on the page, in headless Chrome with the runner: the party of
// qa/fixtures/walk-grishnak-inn/after (slot H) is hurt (ELSPETH 17 of 26, the CURATE 22 of 26) and has
// clerics. Requires, from the 1.3 files in POR_GAMEDATA (so Classic is available):
//   - Enhanced: no Fix button while exploring; on the Camp menu the button stands after Exit;
//   - Classic (F10): no button, and F leaves the party as it was;
//   - Enhanced again: F heals, and with nobody hurt the button is gone;
//   - a second game: clicking the button heals.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { exploring, items } from "../acceptance/harness.mjs";
import { gamePage, openChrome } from "./chrome-check.mjs";

const args = process.argv.slice(2);
const shots = args.includes("--shots") ? resolve(args[args.indexOf("--shots") + 1]) : undefined;
if (shots) mkdirSync(shots, { recursive: true });
let fixture = new URL("../../qa/fixtures/walk-grishnak-inn/after/", import.meta.url);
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
  for (const file of readdirSync(fixture).filter((file) => file.endsWith(".json"))) cpSync(new URL(file, fixture), join(saves, file));
  const env = { ...process.env, POR_TRACE_KEYS: "1", POR_PLAY_PORT: String(await freePort()), POR_CLOCK: "fixed", POR_SAVE_DIR: saves };
  const server = spawn(process.execPath, ["--import", "tsx", "tools/browser-play.ts"], { env, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  const url = await new Promise((found, failed) => {
    const read = (chunk) => { output += chunk; const match = /(http:\/\/127\.0\.0\.1:\d+\/?\S*)/.exec(output); if (match) found(match[1]); };
    server.stdout.on("data", read);
    server.stderr.on("data", (chunk) => { output += chunk; });
    server.on("exit", (code) => failed(new Error(`the server exited (${code}):\n${output}`)));
  });
  const chrome = await openChrome(url, { log: (line) => /exception/i.test(line) && log(`  page ${line}`) });
  try {
    await chrome.until("the game's first frame", "typeof state === 'object' && state.sequence > 0 && state.ready", 240);
    const page = gamePage(chrome);
    await page.settle(240);
    if (process.env.POR_PALADIN_PAGE) await chrome.until("the publisher splash to finish", "!publisherSplashUp()", 30);
    let text = await page.text();
    for (let presses = 0; !/Load Saved Game/.test(text) && presses < 12; presses++) text = await page.press("enter");
    await page.press("l", /Load Which Game:/);
    await page.press("h", exploring);
    try { await body(chrome, page); } catch (error) {
      log(`  page: menu=${JSON.stringify(await chrome.evaluate("gameMenuText().trim()").catch(() => "?"))} partyFix=${await chrome.evaluate("String(partyFix)").catch(() => "?")} fixAvailable=${await chrome.evaluate("String(state.fixAvailable)").catch(() => "?")} ready=${await chrome.evaluate("String(state.ready)").catch(() => "?")}`);
      log(`  runner: ${output.split("\n").filter((line) => /POR_FIX|POR_KEY|rror/.test(line)).slice(-25).join("\n  runner: ")}`);
      throw error;
    }
    log(`ok   ${name}`);
  } finally {
    await chrome.close();
    server.kill();
    rmSync(work, { recursive: true, force: true });
  }
}

const shown = (chrome) => chrome.evaluate(`!document.querySelector("#fix-party").hidden && document.querySelector("#fix-party").offsetWidth > 0`);
const hp = async (page, name) => +new RegExp(`${name}\\s+-?\\d+\\s+(\\d+)`).exec(await page.text())?.[1];


if (process.env.POR_SPELL_PLAN_HIDE_PAGE) {
  await session("an expanded spell plan stays invisible outside Magic, in Journal and in Classic", async (chrome, page) => {
    await page.press("e", /Camp: Save View Magic Rest Alter Exit/);
    for (let views = 0; views < 8; views++) {
      await page.press("v", /View:/);
      if (/ELSPETH/.test((await page.text()).slice(0, 100))) break;
      await page.press("e");
      await page.press("end");
    }
    await page.press("e");
    await page.press("m", /Cast Memorize Scribe Display Rest Exit/);
    await chrome.until("native styled plan", '!spellPreparationPanel.hidden && getComputedStyle(spellPreparationPanel).fontFamily.includes("Game Web Font")');
    await chrome.evaluate("spellPreparationPanel.open=true; screen.focus()");
    await page.press("e", /Camp: Save View Magic Rest Alter Exit/);
    assert.deepEqual(await chrome.evaluate("({open:spellPreparationPanel.open,hidden:spellPreparationPanel.hidden,display:getComputedStyle(spellPreparationPanel).display})"),
      {open:true,hidden:true,display:"none"}, "leaving Magic hides an open disclosure");
    await page.press("m", /Cast Memorize Scribe Display Rest Exit/);
    await chrome.until("expanded plan returns", "spellPreparationPanel.open && !spellPreparationPanel.hidden && getComputedStyle(spellPreparationPanel).display !== 'none'");
    await chrome.evaluate("journalToggle.click()");
    await chrome.until("Journal replaces plan", "!!state.journal && spellPreparationPanel.hidden");
    assert.equal(await chrome.evaluate("getComputedStyle(spellPreparationPanel).display"), "none");
    assert.equal(await chrome.evaluate("spellPreparationPanel.open"), true);
    await chrome.evaluate("document.querySelector('#close-journal').click()");
    await chrome.until("plan returns from Journal", "!state.journal && !spellPreparationPanel.hidden");
    await chrome.key("f10");
    await chrome.until("Classic hides expanded plan", "!enhanced && spellPreparationPanel.hidden");
    assert.equal(await chrome.evaluate("getComputedStyle(spellPreparationPanel).display"), "none");
    assert.equal(await chrome.evaluate("spellPreparationPanel.open"), true);
  });
  process.exit(0);
}

if (process.env.POR_SPELL_PLAN_PAGE) {
  await session("usual spell controls preserve preparation and follow F10", async (chrome, page) => {
    await page.press("e", /Camp: Save View Magic Rest Alter Exit/);
    for (let views = 0; views < 8; views++) {
      await page.press("v", /View:/);
      if (/ELSPETH/.test((await page.text()).slice(0, 100))) break;
      await page.press("e");
      await page.press("end");
    }
    await page.press("e");
    await page.press("m", /Cast Memorize Scribe Display Rest Exit/);
    await chrome.until("spell plan panel", '!document.querySelector("#spell-preparation").hidden');
    if (shots) {
      await chrome.until("native control stylesheet", 'getComputedStyle(spellPreparationPanel).fontFamily.includes("Game Web Font")');
      await chrome.screenshot(join(shots, "spell-plan-collapsed.png"));
    }
    await chrome.evaluate('document.querySelector("#spell-preparation").open = true');
    if (shots) {
      assert.equal(await chrome.evaluate("document.documentElement.dataset.presentation"), "enhanced");
      const geometry = await chrome.evaluate("(() => { const game = document.querySelector('#play').getBoundingClientRect(); const panel = spellPreparationPanel.getBoundingClientRect(); return {left:(panel.left-game.left)/game.width,top:(panel.top-game.top)/game.height,bottom:(panel.bottom-game.top)/game.height}; })()");
      assert.ok(geometry.left >= .42 && geometry.top >= .039 && geometry.top < .06 && geometry.bottom <= .645,
        "expanded plan stays inside the native upper right pane: " + JSON.stringify(geometry));
      await chrome.until("preparation overflow cue matches scrollable rows", "(() => { const area=document.querySelector('#spell-plan-content'); const overflow=area.scrollHeight > area.clientHeight + 1; return document.querySelector('#spell-plan-more').hidden === !overflow; })()");
      const lowerRows = await chrome.evaluate("(() => { const area=document.querySelector('#spell-plan-content'); area.scrollTop=area.scrollHeight; return area.scrollTop; })()");
      if (lowerRows > 0) {
        await chrome.until("More cue clears at the last spell", "document.querySelector('#spell-plan-more').hidden");
        await chrome.evaluate("document.querySelector('#spell-plan-content').scrollTop=0");
        await chrome.until("More cue shows earlier rows", "!document.querySelector('#spell-plan-more').hidden");
      }
      const preparation = await chrome.evaluate("state.spellPreparation");
      const rendered = await chrome.evaluate("[...document.querySelectorAll('#spell-plan-content tr[data-spell-id]')].map(row=>({id:Number(row.dataset.spellId),ready:Number(row.cells[1].textContent),queued:Number(row.cells[2].textContent),usual:Number(row.cells[3].textContent)}))");
      assert.deepEqual(rendered.toSorted((a,b)=>a.id-b.id), preparation.spells.map(({id,ready,queued,usual})=>({id,ready,queued,usual})).toSorted((a,b)=>a.id-b.id));
      for (const [pool, slots] of Object.entries(preparation.slots)) {
        assert.equal(preparation.spells.filter(spell=>spell.pool===pool).reduce((n,spell)=>n+spell.ready+spell.queued,0),slots.occupied);
      }
      writeFileSync(join(shots, "spell-plan-state.json"), JSON.stringify({preparation,rendered,geometry},null,2));
      await chrome.screenshot(join(shots, "spell-plan-expanded.png"));
    }
    const inspectionFrame = await chrome.evaluate("state.sequence");
    await chrome.evaluate("document.querySelector('#spell-plan-close').click()");
    assert.equal(await chrome.evaluate("spellPreparationPanel.open"), false);
    assert.equal(await chrome.evaluate("document.activeElement === spellPreparationPanel.querySelector('summary')"), true);
    await chrome.evaluate("spellPreparationPanel.querySelector('summary').click(); document.querySelector('#spell-plan-close').focus()");
    await chrome.key("escape");
    assert.equal(await chrome.evaluate("spellPreparationPanel.open"), false);
    assert.equal(await chrome.evaluate("document.activeElement === spellPreparationPanel.querySelector('summary')"), true);
    assert.equal(await chrome.evaluate("state.sequence"), inspectionFrame, "Return and Escape collapse only the host plan view");
    for (const [key, code, text, keyCode, opened] of [["Enter", "Enter", "\r", 13, true], [" ", "Space", " ", 32, false]]) {
      await chrome.command("Input.dispatchKeyEvent", {type:"keyDown",key,code,text,windowsVirtualKeyCode:keyCode});
      await chrome.command("Input.dispatchKeyEvent", {type:"keyUp",key,code,windowsVirtualKeyCode:keyCode});
      await chrome.until("summary activation stays in the plan", "spellPreparationPanel.open === " + opened);
      assert.equal(await chrome.evaluate("state.sequence"),inspectionFrame,"summary activation sends no native key");
    }
    await page.press("m");
    assert.equal(await chrome.evaluate("Boolean(state.spellPreparation)"), false, "native Memorize works with collapsed plan focus");
    await page.press("e", /Cast Memorize Scribe Display Rest Exit/);
    await chrome.evaluate("spellPreparationPanel.querySelector('summary').click()");
    const before = await page.text();
    await chrome.evaluate('[...document.querySelectorAll("#spell-plan-content button")].find(b=>b.textContent==="Remember current spells").click()');
    await page.settle();
    assert.equal(await page.text(), before, "remembering a plan leaves the native menu and record display unchanged");
    const plan = await chrome.evaluate("state.spellPreparation");
    assert.ok(plan.spells.some(spell=>spell.usual>0), "the remembered plan has copies");
    await chrome.evaluate('[...document.querySelectorAll("#spell-plan-content button")].find(b=>b.textContent==="Remember current spells").focus()');
    await chrome.key("f10");
    await chrome.until("Classic hides spell plan", '!enhanced && document.querySelector("#spell-preparation").hidden');
    await chrome.key("f10");
    await chrome.until("Enhanced restores spell plan", 'enhanced && !document.querySelector("#spell-preparation").hidden');
    assert.deepEqual(await chrome.evaluate("state.spellPreparation"), plan);
    await chrome.evaluate('[...document.querySelectorAll("#spell-plan-content button")].find(b=>b.textContent==="Restore usual spells").click()');
    await page.settle();
    assert.deepEqual(await chrome.evaluate("state.spellPreparation"), plan, "restoring prepared copies is idempotent");
    const subject = plan.spells.find(spell => spell.usual > 0);
    assert.ok(subject, "the fixture has a planned spell");
    const usual = async id => chrome.evaluate(`state.spellPreparation.spells.find(spell => spell.id === ${id}).usual`);
    const adjust = async (operation, id) => {
      await chrome.evaluate(`document.querySelector('#spell-plan-content button[data-command=":plan ${operation} ${id}"]').click()`);
      await page.settle();
    };
    // Empty the target pool so the final decrement and increment each disable
    // the button activated by keyboard, forcing a deliberate focus handoff.
    for (const spell of plan.spells.filter(spell => spell.pool === subject.pool)) {
      while (await usual(spell.id) > 0) await adjust("remove", spell.id);
    }
    await adjust("add", subject.id);
    const activate = async () => {
      await chrome.command("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
      await chrome.command("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
      await page.settle();
    };
    await chrome.evaluate(`document.querySelector('#spell-plan-content button[data-command=":plan remove ${subject.id}"]').focus()`);
    await activate();
    assert.equal(await usual(subject.id), 0);
    assert.equal(await chrome.evaluate("document.activeElement.dataset.command"), ":plan add " + subject.id,
      "removing the final copy keeps focus on the enabled control in the same row");
    const heldSequence = await chrome.evaluate("state.sequence");
    for (const [key, code, text, keyCode] of [["Enter", "Enter", "\r", 13], [" ", "Space", " ", 32]]) {
      await chrome.command("Input.dispatchKeyEvent", { type: "keyDown", key, code, text, windowsVirtualKeyCode: keyCode, autoRepeat: true });
      await chrome.command("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: keyCode });
      await page.settle();
      assert.equal(await usual(subject.id), 0, "held activation cannot add back the removed copy");
      assert.equal(await chrome.evaluate("state.sequence"), heldSequence, "repeated activation sends no command");
    }

    const capacity = plan.slots[subject.pool].capacity;
    while (await usual(subject.id) < capacity - 1) await adjust("add", subject.id);
    await chrome.evaluate(`document.querySelector('#spell-plan-content button[data-command=":plan add ${subject.id}"]').focus()`);
    await activate();
    assert.equal(await usual(subject.id), capacity);
    assert.equal(await chrome.evaluate("document.activeElement.dataset.command"), ":plan remove " + subject.id,
      "filling the pool moves focus to the enabled row control");
    assert.equal(await page.text(), before, "editing usual counts never sends a native game key");

  });
  process.exit(0);
}

if (process.env.POR_RANGER_PAGE) {
  const { makeRangerTrainingFixture } = await import("../acceptance/ranger-fixture.mjs");
  const folder = makeRangerTrainingFixture();
  try {
    fixtureOverride = pathToFileURL(folder + "/");
    await session("F10 preserves a ranger and permits readying his long sword in Classic", async (chrome, page) => {
      await page.press("v", /AELAR.*Ranger.*View:/i);
      const sheet = await page.text();
      await chrome.key("f10");
      await chrome.until("Classic display", "enhanced === false", 60);
      await page.settle();
      assert.equal(await page.text(), sheet);
      await page.press("i", /Ready Use Trade Drop/);
      const inventory = async () => items({ text: await chrome.evaluate("state.text") });
      for (let count = 0; !(await inventory()).some(item => item.selected && item.name === "Long Sword"); count++) {
        assert.ok(count < (await inventory()).length, "AELAR carries a selectable long sword");
        await page.press("end");
      }
      if ((await inventory()).find(item => item.selected).ready) await page.press("r", /No Long Sword/);
      await page.press("r", /Yes Long Sword/);
      await chrome.key("f10");
      await chrome.until("Enhanced display", "enhanced === true", 60);
      await page.settle();
      assert.ok((await inventory()).some(item => item.name === "Long Sword" && item.ready));
    });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
  process.exit(0);
}

if (process.env.POR_PALADIN_PAGE) {
  // The paladin's Heal on the character sheet (#380), qa/fixtures/paladin-at-gate slot H.
  fixtureOverride = new URL("../../qa/fixtures/paladin-at-gate/", import.meta.url);
  await session("paladin controls stay out of Classic; keyboard Cancel, double Heal and keyboard Cure submit only the intended actions", async (chrome, page) => {
    const panel = () => chrome.evaluate(`!document.querySelector("#paladin-powers").hidden`);
    for (let views = 0; views < 8; views++) {
      await page.press("v", /View:/);
      if (/ELSPETH/.test((await page.text()).slice(0, 200))) break;
      await page.press("e");
      await page.press("end");
    }
    await chrome.until("the paladin's buttons", `!document.querySelector("#paladin-powers").hidden`, 20);
    if (shots) await chrome.screenshot(join(shots, "paladin-sheet.png"));
    await chrome.key("f10");
    await chrome.until("Classic", "enhanced === false", 60);
    await page.settle();
    assert.equal(await panel(), false, "Classic shows no Heal or Cure");
    await chrome.key("f10");
    await chrome.until("Enhanced", "enhanced === true && state.ready", 60);
    await chrome.until("the paladin's buttons", `!document.querySelector("#paladin-powers").hidden`, 20);
    // Require a real, completed media element for each outcome. Repainting the
    // same action must leave a single playback entry and preserve the actor's name.
    const hear = async (outcome, caption) => {
      const entries = `porNarrationPlayback().lines.filter(line => line.unitId === ${JSON.stringify("por.voice.class-" + outcome)})`;
      await chrome.until(`completed ${outcome} narration`, `${entries}.some(line => line.outcome === "ended" && line.position > 0)`, 30);
      await chrome.evaluate("showScreen().then(() => true)");
      assert.deepEqual(await chrome.evaluate(`${entries}.map(line => line.caption)`), [caption]);
    };
    // Native HTML buttons activate on the character event; the game's ordinary
    // keyboard helper only needs the keydown that DOS consumes.
    const activate = async (key = "Enter") => {
      const space = key === " ";
      const detail = { key, code: space ? "Space" : "Enter", windowsVirtualKeyCode: space ? 32 : 13 };
      await chrome.command("Input.dispatchKeyEvent", { type: "keyDown", ...detail, text: space ? " " : "\r" });
      await chrome.command("Input.dispatchKeyEvent", { type: "keyUp", ...detail });
    };
    const initialFrame = await chrome.evaluate("state.sequence");
    const cureUses = await chrome.evaluate("state.paladinPowers.curesLeft");
    await chrome.evaluate('window.powerStatus = document.querySelector("#paladin-powers [role=status]"); document.querySelector("#paladin-cure").focus()');
    await activate();
    await chrome.until("first party member focused", 'document.activeElement === paladinTargets.firstElementChild && powerStatus.textContent === "Cure whom?"');
    if (shots) await chrome.screenshot(join(shots, "paladin-cure-whom.png"));
    await chrome.evaluate('window.firstPowerTarget = document.activeElement; renderPaladinPowers(state)');
    assert.equal(await chrome.evaluate("document.activeElement === firstPowerTarget"), true, "a frame leaves the target focused");
    // Repeat events from holding the opening Enter must not choose the first target.
    await chrome.command("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter",
      windowsVirtualKeyCode: 13, text: "\r", autoRepeat: true });
    await chrome.command("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    assert.equal(await chrome.evaluate('paladinChoosing === "cure" && !paladinPending'), true);
    await chrome.key("e");
    await chrome.key("down");
    await chrome.key("escape");
    await chrome.until("Escape restores Cure focus", 'document.activeElement === paladinCure && !paladinChoosing');
    assert.equal(await chrome.evaluate("state.sequence"), initialFrame, "target selection and Escape never reach the game");

    await chrome.evaluate("paladinHeal.focus()");
    await activate(" ");
    await chrome.until("Heal target keyboard focus", 'document.activeElement === paladinTargets.firstElementChild');
    await chrome.evaluate("paladinCancel.focus()");
    await activate();
    assert.equal(await chrome.evaluate("document.activeElement === paladinHeal && !paladinChoosing"), true);
    await activate();
    // Observe actual POSTs to /key during the two activations of the same target.
    await chrome.command("Network.enable");
    const commands = [];
    chrome.listeners.push(({ method, params }) => {
      if (method === "Network.requestWillBeSent" && new URL(params.request.url).pathname === "/key") commands.push(params.request.postData);
    });
    await chrome.evaluate(`(() => {
      const target = [...paladinTargets.children].find(b => b.textContent === "CAELUM");
      target.focus();
      target.click();
      target.click();
    })()`);
    await chrome.until("the Heal's answer", 'powerStatus.textContent === "CAELUM feels better." && !paladinPending', 30);
    assert.deepEqual(commands, [`:lay-on-hands ${await chrome.evaluate('state.paladinPowers.party.indexOf("CAELUM")')}`]);
    assert.equal(await chrome.evaluate('powerStatus === document.querySelector("#paladin-powers [role=status]")'), true, "the result updates the same live region");
    assert.equal(await chrome.evaluate("paladinHeal.disabled && document.activeElement === paladinCure"), true, "spent Heal returns focus to the available power");
    assert.equal(await chrome.evaluate("state.paladinPowers.curesLeft"), cureUses, "a double Heal activation spends no Cure");

    await hear("healed", "CAELUM feels better.");

    await activate();
    const targetIndex = await chrome.evaluate('state.paladinPowers.party.indexOf("CAELUM")');
    for (let i = 0; i < targetIndex; i++) {
      for (const type of ["keyDown", "keyUp"]) await chrome.command("Input.dispatchKeyEvent",
        { type, key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
    }
    assert.equal(await chrome.evaluate("document.activeElement.textContent"), "CAELUM");
    await activate();
    await chrome.until("the keyboard Cure result", 'powerStatus.textContent === "CAELUM is cured of disease." && !paladinPending');
    assert.equal(commands.at(-1), `:cure-disease ${targetIndex}`);
    assert.equal(commands.length, 2, "exactly one game command per use");
    assert.equal(await chrome.evaluate("state.paladinPowers.curesLeft"), cureUses - 1);
    await hear("cured", "CAELUM is cured of disease.");
    await chrome.evaluate("paladinCure.click()");
    await chrome.evaluate('[...paladinTargets.children].find(button => button.textContent === "CAELUM").click()');
    await hear("healthy", "CAELUM is not diseased.");
  });
  process.exit(0);
}

if (process.env.POR_FIX_PAGE_PROBE) {
  await session("an eight-hour Camp rest runs to its end on the page", async (chrome, page) => {
    await page.press("e", campMenu);
    await page.press("r");
    await page.press("h");
    for (let hours = 0; hours < 8; hours++) await page.press("i");
    assert.match(await page.text(), /Rest Time: 00:08:00/, "the rest is set to eight hours");
    await chrome.key("r");
    await chrome.until("the rest to end on the Camp menu", `/Camp: Save View Magic Rest Alter Exit\\s*$/.test(gameMenuText()) &&
      /18:25/.test(gameTextCells(state).join(""))`, 600);
  });
  process.exit(0);
}

await session("F in Classic does nothing, F in Enhanced heals, the button follows who is hurt", async (chrome, page) => {
  assert.equal(await chrome.evaluate("enhanced"), true, "the game starts in Enhanced");
  assert.equal(await chrome.evaluate("state.classicAvailable"), true, "POR_GAMEDATA gives Classic");
  assert.equal(await shown(chrome), false, "no Fix button while exploring");
  await page.press("e", campMenu);
  await chrome.until("the Fix button", `!document.querySelector("#fix-party").hidden`, 10);
  assert.equal(await shown(chrome), true, "Enhanced Camp shows Fix while someone is hurt");
  const left = await chrome.evaluate(`parseFloat(document.querySelector("#fix-party").style.left)`);
  assert.ok(left > 80, `the button stands after Exit (left ${left}%)`);
  if (shots) await chrome.screenshot(join(shots, "fix-enhanced-camp.png"));
  const before = [await hp(page, "ELSPETH"), await hp(page, "CURATE")];
  assert.deepEqual(before, [17, 22], "the fixture's party is hurt");

  await chrome.key("f10");
  await chrome.until("Classic", "enhanced === false", 60);
  assert.equal(await shown(chrome), false, "Classic Camp shows no Fix button");
  await chrome.key("f");
  await page.settle();
  assert.ok(campMenu.test(await page.text()), "F in Classic leaves the Camp menu up");
  assert.deepEqual([await hp(page, "ELSPETH"), await hp(page, "CURATE")], before, "F in Classic heals nobody");
  if (shots) await chrome.screenshot(join(shots, "fix-classic-camp.png"));

  await chrome.key("f10");
  await chrome.until("Enhanced", "enhanced === true && state.ready", 60);
  await chrome.until("the Fix button", `!document.querySelector("#fix-party").hidden`, 10);
  await chrome.key("f");
  await chrome.until("the healed party on the Camp menu", `/Camp: Save View Magic Rest Alter Exit\\s*$/.test(gameMenuText()) && !partyFix &&
    /ELSPETH\\s+-?\\d+\\s+26/.test(gameTextCells(state).join(""))`, 900);
  assert.deepEqual([await hp(page, "ELSPETH"), await hp(page, "CURATE")], [26, 26], "F heals the party");
  assert.equal(await shown(chrome), false, "with nobody hurt there is no Fix button");
  if (shots) await chrome.screenshot(join(shots, "fix-enhanced-healed.png"));
});

await session("clicking Fix heals", async (chrome, page) => {
  await page.press("e", campMenu);
  await chrome.until("the Fix button", `!document.querySelector("#fix-party").hidden`, 10);
  await chrome.evaluate(`document.querySelector("#fix-party").click()`);
  await chrome.until("the healed party on the Camp menu", `/Camp: Save View Magic Rest Alter Exit\\s*$/.test(gameMenuText()) && !partyFix &&
    /CURATE\\s+-?\\d+\\s+26/.test(gameTextCells(state).join(""))`, 900);
  assert.deepEqual([await hp(page, "ELSPETH"), await hp(page, "CURATE")], [26, 26], "the button heals the party");
});
log("all passed");
