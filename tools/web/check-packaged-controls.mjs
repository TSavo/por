// Targeted actual staged Electron smoke for final control visibility and focus fixes.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { openChrome, gamePage } from "./chrome-check.mjs";
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
const binary = process.env.POR_PACKAGED_APP;
if (!binary)
  throw new Error(
    "POR_PACKAGED_APP must name the actual staged Electron executable",
  );
if (!process.env.POR_QA_ORIGINAL_FOLDER)
  throw new Error(
    "POR_QA_ORIGINAL_FOLDER must name a valid original folder for the Classic F10 check",
  );
const profile =
  process.env.POR_QA_PROFILE ??
  mkdtempSync(join(tmpdir(), "por-electron-qol-profile-"));
mkdirSync(profile, { recursive: true });
writeFileSync(
  join(profile, "original-files.json"),
  JSON.stringify({ path: process.env.POR_QA_ORIGINAL_FOLDER }),
);
const output = resolve(process.env.POR_QA_OUTPUT ?? "out/packaged-controls");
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
  report.served = {};
  for (const name of ["play.js", "enhanced-controls.css"]) {
    const served = await chrome.evaluate(
      `fetch(${JSON.stringify("/" + name)}).then(async r=>({status:r.status,type:r.headers.get("content-type"),body:await r.text()}))`,
    );
    assert.equal(served.status, 200);
    assert.equal(served.body, readFileSync("dist/web/" + name, "utf8"));
    report.served[name] = {
      status: served.status,
      mime: served.type,
      sha256: createHash("sha256").update(served.body).digest("hex"),
    };
  }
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
  await chrome.evaluate('weaponPanel.querySelector("select").focus()');
  await chrome.key("f10");
  await chrome.until(
    "focused weapon F10 to Classic",
    "!enhanced && weaponPanel.hidden",
  );
  await chrome.key("f10");
  await chrome.until(
    "focused weapon F10 to Enhanced",
    "enhanced && !weaponPanel.hidden",
  );
  assert.equal(
    await chrome.evaluate(
      "state.weaponControls.choices.filter(c=>c.selected).length",
    ),
    2,
  );
  await chrome.screenshot(join(output, "focused-weapon-return.png"));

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

  await chrome.evaluate("screen.focus()");
  await page.press("e", /Camp:/);
  assert.equal(
    await chrome.evaluate("spellPreparationPanel.hidden"),
    true,
    "expanded Plan hides outside native Magic",
  );
  await chrome.screenshot(join(output, "native-camp-plan-hidden.png"));
  await page.press("m", /Cast Memorize Scribe Display Rest Exit/);
  await chrome.until("plan available again", "!spellPreparationPanel.hidden");
  await chrome.evaluate('document.querySelector("#spell-plan-close").click()');
  await page.press("m", /Choose Spell:/);
  await chrome.until(
    "native spell Info",
    "state.spellInformation && !spellInfoToggle.hidden",
  );
  const sequence = await chrome.evaluate("state.sequence");
  await chrome.evaluate("spellInfoToggle.click()");
  assert.equal(await chrome.evaluate("state.sequence"), sequence);
  await chrome.screenshot(join(output, "spell-info.png"));
  await chrome.evaluate("window.porShell.journal()");
  await chrome.until(
    "journal hides spell surfaces",
    "state.journal && spellInformationPanel.hidden && spellPreviewCanvas.hidden",
  );
  await chrome.screenshot(join(output, "journal-spell-info-hidden.png"));
  await chrome.evaluate("window.porShell.journal()");
  await chrome.until(
    "journal return",
    "!state.journal && !spellInformationPanel.hidden",
  );
  assert.equal(
    await chrome.evaluate("spellInfoPage.hidden"),
    true,
    "Info returns collapsed after Journal",
  );
  await chrome.screenshot(join(output, "returned-spell-info.png"));
  report.passed = [
    "actual final compiled JS/CSS response hashes",
    "focused weapon F10 roundtrip",
    "expanded Plan hides on native Magic Exit",
    "Plan Return allows native Memorize",
    "read-only spell Info",
    "Journal hides spell Info/preview",
    "Journal return leaves Info collapsed",
  ];
  writeFileSync(
    join(output, "runtime.json"),
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log("packaged final control visibility and F10 pass");
} finally {
  await chrome.close();
}
