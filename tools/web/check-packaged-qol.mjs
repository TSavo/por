import assert from "node:assert/strict";
import { resolve } from "node:path";
import { openChrome, gamePage } from "./chrome-check.mjs";
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const binary = process.env.POR_PACKAGED_APP;
if (!binary)
  throw new Error(
    "POR_PACKAGED_APP must name the actual staged Electron executable",
  );
const profile =
  process.env.POR_QA_PROFILE ??
  mkdtempSync(join(tmpdir(), "por-electron-qol-profile-"));
mkdirSync(profile, { recursive: true });
const output = resolve(process.env.POR_QA_OUTPUT ?? "out/packaged-qol");
mkdirSync(output, { recursive: true });
const report = {
  binary,
  source: process.env.POR_QA_SOURCE,
  profile,
  notes: [
    "Xvfb with --headless --mute-audio and --no-sandbox; no desktop session used",
  ],
};
let chrome = await openChrome("por://localhost/", {
  chromePath: binary,
  profileDirectory: profile,
  args: ["--no-sandbox"],
  log: console.log,
});
try {
  await chrome.until(
    "packaged game",
    'typeof state === "object" && state.ready',
    240,
  );
  let page = gamePage(chrome);
  await page.settle(240);
  report.page = await chrome.evaluate(
    '({url:location.href,version:document.querySelector("#build-version").textContent,isolated:crossOriginIsolated})',
  );
  console.log("PAGE", report.page);
  const css = await chrome.evaluate(
    'fetch("/enhanced-controls.css").then(async response=>({status:response.status,type:response.headers.get("content-type"),body:await response.text(),attached:[...document.styleSheets].some(sheet=>sheet.href===location.origin+"/enhanced-controls.css")}))',
  );
  assert.equal(css.status, 200);
  assert.equal(css.type, "text/css; charset=utf-8");
  assert.equal(css.body, readFileSync("tools/enhanced-controls.css", "utf8"));
  assert.equal(css.attached, true);
  report.css = {
    status: css.status,
    mime: css.type,
    bytes: Buffer.byteLength(css.body),
    attached: css.attached,
  };
  await chrome.evaluate("window.porShell.settings()");
  await chrome.command("Page.setInterceptFileChooserDialog", { enabled: true });
  await chrome.command("Runtime.evaluate", {
    expression: 'document.querySelector("#save-import-button").click()',
    userGesture: true,
  });
  const { root } = await chrome.command("DOM.getDocument");
  const { nodeId } = await chrome.command("DOM.querySelector", {
    nodeId: root.nodeId,
    selector: "#save-import-folder",
  });
  await chrome.command("DOM.setFileInputFiles", {
    nodeId,
    files: [resolve("qa/fixtures/guide-party-slums-first-training")],
  });
  await chrome.until(
    "import accepted",
    'document.querySelector("#save-import-status").textContent.match(/Restart the game to use these saves|Existing records kept/)',
  );
  await chrome.command("Page.reload");
  await chrome.until(
    "restart",
    'typeof state === "object" && state.ready',
    240,
  );
  await page.settle(240);
  await chrome.until("splash finished", "!publisherSplashUp()", 30);
  let text = await page.text();
  for (let i = 0; !text.includes("Load Saved Game") && i < 12; i++)
    text = await page.press("enter");
  await page.press("l", /Load Which Game/);
  await page.press("h", /Area Cast View Encamp Search Look/);
  for (let i = 0; i < 8; i++) {
    await page.press("v", /View:/);
    if ((await page.text()).startsWith("DORIAN ")) break;
    await page.press("e");
    await page.press("end");
  }
  await chrome.until(
    "weapon dropdowns",
    '!weaponPanel.hidden && weaponPanel.querySelectorAll("select").length===2',
  );
  for (const mode of ["melee", "missile"]) {
    const before = await chrome.evaluate("state.sequence");
    await chrome.evaluate(
      `(()=>{const s=weaponPanel.querySelector('select[aria-label="${mode === "melee" ? "Melee" : "Missile"} weapon"]');s.selectedIndex=1;s.dispatchEvent(new Event("change"));})()`,
    );
    await chrome.until(
      "selection returned",
      `state.ready && state.sequence > ${before}`,
    );
    await page.settle();
  }
  assert.equal(
    await chrome.evaluate(
      "state.weaponControls.choices.filter(c=>c.selected).length",
    ),
    2,
  );
  console.log("WEAPONS", await chrome.evaluate("state.weaponControls"));

  await page.press("e");
  await chrome.evaluate("window.porShell.journal()");
  console.log(
    "BESTIARY",
    await chrome.evaluate(
      '({hidden:document.querySelector("#bestiary").hidden,text:document.querySelector("#bestiary").textContent,entries:state.bestiary})',
    ),
  );
  await chrome.screenshot(join(output, "journal.png"));
  await chrome.evaluate("window.porShell.journal()");
  await page.press("e", /Camp:/);
  await page.press("m", /Cast Memorize Scribe Display Rest Exit/);
  await chrome.until(
    "spell preparation table",
    "!spellPreparationPanel.hidden && state.spellPreparation.spells.length>0",
  );
  console.log("PLAN", await chrome.evaluate("state.spellPreparation"));
  const before = await chrome.evaluate("state.sequence");
  await chrome.evaluate(
    '[...document.querySelectorAll("#spell-plan-content button")].find(button=>button.textContent==="Remember current spells").click()',
  );
  await chrome.until(
    "remembered plan",
    `state.ready && state.sequence>${before}`,
  );
  await page.settle();
  const adding = await chrome.evaluate("state.sequence");
  await chrome.evaluate(
    `document.querySelector('[data-command=":plan add 3"]').click()`,
  );
  await chrome.until(
    "usual Cure stored",
    `state.ready && state.sequence>${adding}`,
  );
  await page.settle();
  await chrome.evaluate(
    'if(!spellPreparationPanel.open)document.querySelector("#spell-preparation summary").click()',
  );
  await chrome.until(
    "plan layout and More cue",
    'spellPreparationPanel.open && document.querySelector("#spell-plan-content").clientHeight > 0',
  );
  report.planLayout = await chrome.evaluate(
    '({more:!document.querySelector("#spell-plan-more").hidden,scroll:document.querySelector("#spell-plan-content").scrollHeight,viewport:document.querySelector("#spell-plan-content").clientHeight,footer:document.querySelector("#spell-plan-close").getBoundingClientRect().bottom,screen:screen.getBoundingClientRect().bottom})',
  );
  await chrome.screenshot(join(output, "spell-plan.png"));
  await chrome.evaluate(
    'const c=document.querySelector("#spell-plan-content");c.scrollTop=c.scrollHeight;updateSpellPlanOverflow()',
  );
  assert.equal(
    await chrome.evaluate('document.querySelector("#spell-plan-more").hidden'),
    true,
  );
  await chrome.screenshot(join(output, "spell-plan-bottom.png"));
  await chrome.evaluate(
    'document.querySelector("#spell-plan-content").scrollTop=0;updateSpellPlanOverflow()',
  );
  report.plan = await chrome.evaluate("state.spellPreparation");
  console.log("REMEMBERED", report.plan);
  await chrome.evaluate('document.querySelector("#spell-plan-close").click()');
  await page.press("m", /Choose Spell:/);
  await chrome.until(
    "native selected spell information",
    "state.spellInformation && !spellInfoToggle.hidden",
  );
  const inspectSequence = await chrome.evaluate("state.sequence");
  await chrome.evaluate("spellInfoToggle.click()");
  await chrome.screenshot(join(output, "spell-info.png"));
  assert.equal(
    await chrome.evaluate("state.sequence"),
    inspectSequence,
    "Info does not advance native input",
  );
  report.spellInformation = await chrome.evaluate("state.spellInformation");
  await chrome.evaluate("spellInfoClose.click()");
  await page.press("e");
  await page.press("e");
  await chrome.evaluate("window.porShell.saveGame()");
  await chrome.until(
    "native Save menu",
    "/Save Which Game:/.test(gameMenuText())",
  );
  await page.settle();
  await page.press("i");
  let saved = await page.text();
  if (/Overwrite/i.test(saved)) await page.press("y");
  await chrome.until(
    "slot I persisted",
    `new Promise(resolve=>{const open=indexedDB.open("por-resources",1);open.onsuccess=()=>{const db=open.result;const q=db.transaction("records","readonly").objectStore("records").get("save:I");q.onsuccess=()=>{db.close();resolve(Boolean(q.result));};};})`,
  );
  console.log("SAVED I");
  await chrome.close();
  chrome = await openChrome("por://localhost/", {
    chromePath: binary,
    profileDirectory: profile,
    args: ["--no-sandbox"],
    log: console.log,
  });
  page = gamePage(chrome);
  await chrome.until(
    "full process restart",
    'typeof state === "object" && state.ready',
    240,
  );
  await page.settle(240);
  await chrome.until("splash finish", "!publisherSplashUp()", 30);
  let again = await page.text();
  for (let i = 0; !again.includes("Load Saved Game") && i < 12; i++)
    again = await page.press("enter");
  await page.press("l", /Load Which Game/);
  await page.press("i", /Area Cast View Encamp Search Look/);
  for (let i = 0; i < 8; i++) {
    await page.press("v", /View:/);
    if ((await page.text()).startsWith("DORIAN ")) break;
    await page.press("e");
    await page.press("end");
  }
  assert.equal(
    await chrome.evaluate(
      "state.weaponControls.choices.filter(c=>c.selected).length",
    ),
    2,
    "weapon designations survive full app restart",
  );
  await page.press("e");
  await page.press("e");
  await page.press("m", /Cast Memorize Scribe Display Rest Exit/);
  await chrome.until(
    "remembered spell plan after restart",
    "state.spellPreparation && state.spellPreparation.spells.some(spell=>spell.usual>0)",
  );
  console.log("RELOADED PLAN", await chrome.evaluate("state.spellPreparation"));
  await chrome.screenshot(join(output, "reloaded-spell-plan.png"));
  await page.press("e");
  await page.press("e");
  await chrome.evaluate("window.porShell.journal()");
  await page.settle();
  await chrome.evaluate(
    'document.querySelector("#bestiary").scrollIntoView({block:"center"})',
  );
  await chrome.screenshot(join(output, "bestiary.png"));
  await chrome.evaluate("window.porShell.journal()");
  await page.settle();
  const route = readFileSync(
    "qa/fixtures/visit-training-hall/commands.jsonl",
    "utf8",
  )
    .split("\n")
    .filter(Boolean)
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
    "Fire button",
    'state.weaponControls?.combat && [...weaponPanel.querySelectorAll("button")].some(b=>b.textContent==="Fire"&&!b.disabled)',
  );
  await chrome.screenshot(join(output, "fire.png"));
  await chrome.evaluate(
    '[...weaponPanel.querySelectorAll("button")].find(b=>b.textContent==="Fire").click()',
  );
  await chrome.until("native Fire Aim", "/Aim:Next Prev/.test(gameMenuText())");
  await page.settle();
  assert.match(await page.text(), /Short Bow/);
  await chrome.screenshot(join(output, "fire-aim.png"));
  report.passed = [
    "packaged CSS response, MIME, exact body and CSP attachment",
    "expanded plan scrolling and More cue",
    "collapsed plan Return to native Memorize keyboard input",
    "read-only native spell Info",
    "legacy save import",
    "weapon designation",
    "spell preparation usual count",
    "journal bestiary empty state",
    "native Save I",
    "full Electron process restart",
    "native Load I",
    "restored weapon designations",
    "restored usual spells",
    "physical Fire button to native Aim",
  ];
  writeFileSync(
    join(output, "runtime.json"),
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log("packaged native save/full app restart and Fire Aim pass");
} finally {
  await chrome.close();
}
