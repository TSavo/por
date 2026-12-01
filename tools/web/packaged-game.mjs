// The staged Electron app for a packaged check: launched with a private profile, its saves imported
// through Settings' own import, and the engine worker's lines (its reports and its console's POR_
// traces) collected as they arrive. `env` adds
// engine settings (POR_TRACE_ROUTE, ...) to the worker's start, as a launcher's settings would be; the
// app itself is not changed.
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gamePage, openChrome } from "./chrome-check.mjs";

export async function openPackagedGame({ saves, env = {}, log } = {}) {
  const binary = process.env.POR_PACKAGED_APP;
  if (!binary) throw new Error("POR_PACKAGED_APP must name the actual staged Electron executable");
  const profile = mkdtempSync(join(tmpdir(), "por-electron-profile-"));
  mkdirSync(profile, { recursive: true });
  const chrome = await openChrome("por://localhost/", { chromePath: binary, profileDirectory: profile, args: ["--no-sandbox"], log });
  const page = gamePage(chrome);
  const ready = async () => {
    await chrome.until("packaged game", 'typeof state === "object" && state.ready', 240);
    await page.settle(240);
    await chrome.until("splash finished", "!publisherSplashUp()", 30);
  };
  const restart = async () => { await chrome.command("Page.reload"); await ready(); };
  try {
    await chrome.command("Page.addScriptToEvaluateOnNewDocument", { source: `window.__engineLines = [];
      const EngineWorker = Worker;
      window.Worker = class extends EngineWorker {
        constructor(...args) {
          super(...args);
          this.addEventListener("message", ({ data }) => {
            if (data?.type === "lines") for (const line of data.lines) if (/^POR_(?!FRAME|SOUND|PICTURE)/.test(line)) window.__engineLines.push(line);
          });
        }
        postMessage(message, ...rest) {
          if (message?.type === "start") message = { ...message, env: { ...message.env, ...${JSON.stringify(env)} } };
          return super.postMessage(message, ...rest);
        }
      };` });
    // The engine worker's console (its POR_KEY and POR_AI_ trace lines go to console.error there).
    chrome.listeners.push((message) => {
      if (message.method !== "Target.attachedToTarget" || message.params.targetInfo.type !== "worker") return;
      const { sessionId } = message.params;
      void chrome.command("Runtime.enable", {}, sessionId).then(() => chrome.command("Runtime.runIfWaitingForDebugger", {}, sessionId)).catch(() => {});
    });
    await chrome.command("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
    await ready();
    if (saves) {
      await chrome.evaluate("window.porShell.settings()");
      await chrome.command("Page.setInterceptFileChooserDialog", { enabled: true });
      await chrome.command("Runtime.evaluate", { expression: 'document.querySelector("#save-import-button").click()', userGesture: true });
      const { root } = await chrome.command("DOM.getDocument");
      const { nodeId } = await chrome.command("DOM.querySelector", { nodeId: root.nodeId, selector: "#save-import-folder" });
      await chrome.command("DOM.setFileInputFiles", { nodeId, files: [saves] });
      await chrome.until("import accepted", 'document.querySelector("#save-import-status").textContent.match(/Restart the game to use these saves|Existing records kept/)');
    }
    await restart();
  } catch (error) {
    await chrome.close().catch(() => {});
    throw error;
  }
  return {
    chrome, page, profile, restart,
    /** The engine's report lines so far (not frames or sounds), optionally only those matching. */
    lines: async (pattern) => [...await chrome.evaluate("JSON.stringify(window.__engineLines)").then(JSON.parse),
      ...chrome.consoleLines.filter((line) => /^POR_/.test(line))].filter((line) => !pattern || pattern.test(line)),
    async loadSlot(slot, until) {
      let text = await page.text();
      for (let i = 0; !text.includes("Load Saved Game") && i < 12; i++) text = await page.press("enter");
      await page.press("l", /Load Which Game/);
      await page.press(slot, until);
    },
    close: () => chrome.close(),
  };
}
