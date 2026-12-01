import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { createServer } from "node:net";
import { makeSpellAimFixture } from "../acceptance/spell-info-fixture.mjs";
import { gamePage, openChrome } from "./chrome-check.mjs";
const saves=makeSpellAimFixture();
const probe=createServer();
await new Promise(done=>probe.listen(0,"127.0.0.1",done));
const port=probe.address().port;
await new Promise(done=>probe.close(done));
const server=spawn(process.execPath,["--import","tsx","tools/browser-play.ts"],{env:{...process.env,POR_PLAY_PORT:String(port),POR_SAVE_DIR:saves,POR_CLOCK:"fixed",POR_TRACE_KEYS:"1"},stdio:["ignore","pipe","pipe"]});
let output="";
const url=await new Promise((resolve,reject)=>{
 server.stdout.on("data",chunk=>{output+=chunk;const match=output.match(/http:\/\/127\.0\.0\.1:\d+/);if(match)resolve(match[0]);});
 server.stderr.on("data",chunk=>{output+=chunk;});
 server.on("exit",code=>reject(new Error(`Server exited ${code}: ${output}`)));
});
let chrome;
try {
 chrome=await openChrome(url);
 await chrome.until("first frame","typeof state === 'object' && state.sequence>0 && state.ready",240);
 const page=gamePage(chrome);await page.settle(240);
 await chrome.until("publisher finishes","!publisherSplashUp()",40);
 await page.pressUntil("enter",/Load Saved Game/);
 await page.press("l",/Load Which Game/);await page.press("b",/Area Cast View/);
 await page.press("up");if(/Locked/.test(await page.text()))await page.press("b");
 await page.pressUntil("enter",/Move View Aim Use Cast Quick Done/);
 await page.press("c",/Choose Spell: Cast/);
 await chrome.until("selected spell summary","state.spellInformation?.spell.id===21 && !spellInformationPanel.hidden",20);
 const sequence=await chrome.evaluate("state.sequence");
 await chrome.evaluate('spellInfoToggle.click()');
 assert.match(await chrome.evaluate("spellInformationPanel.textContent"),/Sleep.*Range/s);
 assert.equal(await chrome.evaluate("state.sequence"),sequence);
 if(await chrome.evaluate("state.classicAvailable")) {
  await chrome.key("f10");
  await chrome.until("F10 switches with Info open","!enhanced && spellInfoPage.hidden",20);
  assert.equal(await chrome.evaluate("state.sequence"),sequence);
  await chrome.key("f10");
  await chrome.until("Enhanced returns","enhanced",20);
 }
 await chrome.evaluate("spellInfoClose.click()");
 await page.press("enter",/Aim:Next/);
 if(process.env.POR_SPELL_PREVIEW !== "off") await chrome.until("native preview overlay","state.spellPreview?.spell.id===21 && !spellPreviewCanvas.hidden",20);
 if(process.env.POR_SPELL_PREVIEW !== "off") assert.ok((await chrome.evaluate("state.spellPreview.cells")).length);
 await page.press("m");await page.press("right");
 if(process.env.POR_SPELL_PREVIEW !== "off") assert.equal(await chrome.evaluate("state.spellPreview.spell.id"),21);
 if(await chrome.evaluate("state.classicAvailable ?? false")) {
  const nativeFrame = await chrome.evaluate("state.frame");
  const aim = await chrome.evaluate("state.spellPreview.aim");
  await chrome.key("f10");await chrome.until("Classic hides preview","!enhanced && spellPreviewCanvas.hidden && state.ready",20);
  await chrome.key("f10");await chrome.until("Enhanced restores preview","enhanced && !spellPreviewCanvas.hidden && state.ready",20);
  assert.equal(await chrome.evaluate("state.frame"),nativeFrame);
  assert.deepEqual(await chrome.evaluate("state.spellPreview.aim"),aim);
 }
 console.log("Chrome native spell summary/Info and graphical targeting preview passed; inspection consumed no input.");
} catch(error) {console.error(output);throw error;} finally {if(chrome)await chrome.close();server.kill();rmSync(saves,{recursive:true,force:true});}
