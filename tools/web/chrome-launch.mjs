// Starts headless Chrome for chrome-check.mjs and waits for its DevTools port.
// A start that fails never leaves Chrome running: a live child process keeps node from exiting,
// which is how a failed start used to hang CI until the job timeout.
import { spawn } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const attempts = 2;
const startSeconds = 30;

function startOnce(chromePath, profile, args) {
  rmSync(join(profile, "DevToolsActivePort"), { force: true });
  const chrome = spawn(chromePath, args, { stdio: ["ignore", "ignore", "pipe"] });
  let stderr = "";
  chrome.stderr.on("data", (chunk) => { stderr = (stderr + chunk).slice(-4000); });
  chrome.on("error", (error) => { stderr += `\n${error.message}`; });
  return { chrome, stderr: () => stderr };
}

async function stop(chrome) {
  if (chrome.exitCode !== null || chrome.signalCode !== null) return;
  const exited = new Promise((done) => chrome.once("exit", done));
  chrome.kill("SIGKILL");
  await Promise.race([exited, delay(5000)]);
}

/** Launch Chrome on `profile` and return { chrome, port }, or throw with what Chrome said. */
export async function launchChrome(chromePath, profile, args) {
  let report = "";
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const started = Date.now();
    const { chrome, stderr } = startOnce(chromePath, profile, args);
    let port;
    for (const deadline = started + startSeconds * 1000; !port && Date.now() < deadline; await delay(50)) {
      if (chrome.exitCode !== null || chrome.signalCode !== null) break;
      try { port = readFileSync(join(profile, "DevToolsActivePort"), "utf8").split(/\r?\n/)[0]; } catch { /* not yet */ }
    }
    if (port) {
      // Chrome's stderr is only needed while it starts; keep the pipe from holding node open.
      chrome.stderr.destroy();
      return { chrome, port };
    }
    const exit = chrome.exitCode ?? chrome.signalCode;
    await stop(chrome);
    report = `attempt ${attempt}: ${exit !== null ? `Chrome exited (${exit})` : `no DevTools port after ${startSeconds} s`}`
      + ` in ${((Date.now() - started) / 1000).toFixed(1)} s\n${stderr().trim()}`;
    console.error(`Chrome did not start, ${report}`);
  }
  throw new Error(`Chrome did not start (${chromePath}), ${report}`);
}
