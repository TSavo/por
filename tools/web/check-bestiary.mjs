import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, copyFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { openChrome, gamePage } from "./chrome-check.mjs";
const dir = mkdtempSync(join(tmpdir(), "por-bestiary-ui-"));
copyFileSync(process.argv[2] ?? "/tmp/por-bestiary-browser/I.json", join(dir, "I.json"));
const probe = createServer();
await new Promise(resolve => probe.listen(0,"127.0.0.1",resolve));
const port = probe.address().port;
await new Promise(resolve => probe.close(resolve));
const env = {...process.env,POR_PLAY_PORT:String(port),POR_SAVE_DIR:dir,POR_CLOCK:"fixed",POR_TRACE_KEYS:"1"};
const server=spawn(process.execPath,["--import","tsx","tools/browser-play.ts"],{env,stdio:["ignore","pipe","pipe"]});
let output="";
const url=await new Promise((resolve,reject)=>{
 server.stdout.on("data",chunk=>{output+=chunk;const match=/(http:\/\/127\.0\.0\.1:\d+)/.exec(output);if(match)resolve(match[1]);});
 server.stderr.on("data",chunk=>{output+=chunk;});
 server.on("exit",code=>reject(new Error("Server exited "+code+" "+output)));
});
const chrome=await openChrome(url);
try {
 await chrome.until("ready game","typeof state === 'object' && state.ready",240);
 const page=gamePage(chrome);
 await page.settle(240);
 for(let n=0; !/Load Saved Game/.test(await page.text());n++){assert.ok(n<12);await page.press("enter");}
 await page.press("l");await page.press("i");
 await page.press("up");
 await page.press("enter",/I WILL TELL YOUR FORTUNE/i);
 await chrome.evaluate("journalToggle.click()");
 await page.settle();
 await chrome.until("journal bestiary","!journal.hidden && document.querySelector('#bestiary-entries').children.length === 2",30);
 if (await chrome.evaluate("state.classicAvailable")) {
   const before = await chrome.evaluate("JSON.stringify(state.bestiary)");
   await chrome.key("f10");
   await chrome.until("Classic hides bestiary", "!enhanced && document.querySelector('#bestiary').hidden");
   assert.equal(await chrome.evaluate("JSON.stringify(state.bestiary)"), before);
   await chrome.key("f10");
   await chrome.until("Enhanced restores bestiary", "enhanced && !document.querySelector('#bestiary').hidden");
 }
 if (process.env.POR_UI_SHOTS) {
   mkdirSync(process.env.POR_UI_SHOTS, { recursive: true });
   await chrome.until("native bestiary font", 'getComputedStyle(document.querySelector("#bestiary")).fontFamily.includes("Game Web Font")');
   await chrome.evaluate('document.querySelector("#bestiary").scrollIntoView({block:"nearest"})');
   await chrome.screenshot(join(process.env.POR_UI_SHOTS, "bestiary.png"));
 }
 const sequence=await chrome.evaluate("state.sequence");
 const known=await chrome.evaluate("JSON.stringify(state.bestiary.entries)");
 await chrome.evaluate("document.querySelector('#bestiary-entries button').click()");
 await chrome.until("purchase confirmation","[...document.querySelectorAll('#bestiary-entries button')].some(b=>b.textContent==='Cancel')");
 await chrome.evaluate("[...document.querySelectorAll('#bestiary-entries button')].find(b=>b.textContent==='Cancel').click()");
 assert.equal(await chrome.evaluate("state.sequence"),sequence);
 assert.equal(await chrome.evaluate("JSON.stringify(state.bestiary.entries)"),known);
 await chrome.evaluate("document.querySelector('#bestiary-entries button').click()");
 await chrome.evaluate("[...document.querySelectorAll('#bestiary-entries button')].find(b=>b.textContent==='Pay 20 gold').click()");
 await chrome.until("purchased lore","state.bestiary.entries.some(e=>e.lore) && document.querySelector('#bestiary-entries').textContent.includes('Purchased lore')",30);
 assert.match(await chrome.evaluate("document.querySelector('#bestiary-status').textContent"),/shares/);
 const voice = "porNarrationPlayback().lines.filter(line => line.unitId === 'por.voice.bestiary-purchased')";
 await chrome.until("completed lore narration",voice + ".some(line => line.outcome === 'ended' && line.position > 0)",30);
 await chrome.evaluate("showScreen().then(() => true)");
 assert.equal(await chrome.evaluate(voice + ".length"),1);
 console.log("Chrome journal shows discovered creatures, cancellation is inert, confirmed teller payment reveals lore and status.");
} finally {console.log(output.split("\n").filter(line=>/POR_KEY|rror/.test(line)).slice(-20).join("\n"));await chrome.close();server.kill();rmSync(dir,{recursive:true,force:true});}
