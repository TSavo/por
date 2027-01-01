/**
 * The Electron shell (#108): a window on the packaged game's loose files (#229). The main process
 * registers `looseResponse` (tools/web/loose-files.ts) as the `por:` protocol, with the COOP/COEP
 * headers the engine's worker needs for its shared command buffer, and loads the browser build's
 * page in the window. The game runs in the page, not in Node.
 *
 *   npm run play:electron     builds the loose files and this main process, then opens the window
 *
 * A packaged app reads the files from `process.resourcesPath`. A checkout names them in
 * POR_LOOSE_DIR, or uses out/loose/ under the working directory.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { app, BrowserWindow, Menu, dialog, ipcMain, net, protocol, shell } from "electron";
import type { IpcMainInvokeEvent, MenuItemConstructorOptions } from "electron";
import {
  inspectOriginalFiles, originalFilesSettingName, readOriginalFilesSetting, writeOriginalFilesSetting,
} from "../release/original-files.js";
import { looseResponse, openLooseFiles, type LooseFiles } from "../web/loose-files.js";
import type { HostOriginalFiles } from "./preload.js";
import { newerRelease } from "../update-check.mjs";

const scheme = "por";
const gameOrigin = `${scheme}://localhost`;
function isGamePage(url: string): boolean {
  const { protocol, host, pathname } = new URL(url);
  return protocol === `${scheme}:` && host === "localhost" && (pathname === "/" || pathname === "/play.html");
}

protocol.registerSchemesAsPrivileged([{
  scheme,
  // allowServiceWorkers: art packs (#531) are served by a service worker (tools/art-pack-worker.mjs).
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, allowServiceWorkers: true },
}]);

app.setName("Pool of Radiance");
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");

/** The folder of loose files: a packaged app's Resources, or the checkout's out/loose. */
function looseRoot(): string {
  if (process.env.POR_LOOSE_DIR) return resolve(process.env.POR_LOOSE_DIR);
  if (app.isPackaged) return process.resourcesPath;
  const candidates = [
    join(process.cwd(), "out", "loose"),
    // When this file is run unbundled from the checkout (tools/electron/main.ts).
    join(fileURLToPath(new URL("../..", import.meta.url)), "out", "loose"),
  ];
  const found = candidates.find((path) => existsSync(join(path, "web", "play.html")));
  if (!found) {
    throw new Error("The packaged game's loose files are missing. Run npm run web:build-loose, or set POR_LOOSE_DIR.");
  }
  return found;
}

const isolation: Record<string, string> = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-embedder-policy": "require-corp",
  "cross-origin-resource-policy": "same-origin",
};

function registerProtocol(loose: LooseFiles): void {
  const written = JSON.parse(readFileSync(join(loose.root, "web", "resource-index.json"), "utf8")) as { engineEnv: Record<string, string> };
  const passed = Object.fromEntries(["POR_CLOCK", "POR_PREGEN_PARTY", "POR_TRACE_KEYS"]
    .flatMap((name) => process.env[name] ? [[name, process.env[name]!]] : []));
  const index = JSON.stringify({ ...written, engineEnv: { ...written.engineEnv, ...passed } });

  protocol.handle(scheme, (request) => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response(null, { status: 403, headers: isolation });
    }
    let path: string;
    try { path = decodeURI(new URL(request.url).pathname); } catch {
      return new Response(null, { status: 400, headers: isolation });
    }
    if (path === "/resource-index.json") {
      return new Response(index, { headers: { ...isolation, "content-type": "application/json; charset=utf-8" } });
    }
    const answer = looseResponse(loose, path);
    if ("status" in answer) return new Response(null, { status: answer.status, headers: isolation });
    const headers: Record<string, string> = { ...isolation, "content-type": answer.type };
    if (path === "/" || path === "/play.html") {
      headers["content-security-policy"] = "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'";
      // Size the native game window on its first paint, including before scripts load.
      const html = readFileSync(answer.file, "utf8").replace('<html lang="en">', '<html lang="en" class="electron-app">');
      return new Response(request.method === "HEAD" ? null : html, { headers });
    }
    const range = request.headers.get("range");
    return net.fetch(pathToFileURL(answer.file).href, range ? { headers: { range } } : undefined).then((response) => {
      for (const name of ["content-range", "accept-ranges", "content-length"]) {
        const value = response.headers.get(name);
        if (value) headers[name] = value;
      }
      return new Response(response.body, { status: response.status, headers });
    });
  });
}


function originalSettingPath(): string {
  return join(app.getPath("userData"), originalFilesSettingName);
}

/** The game's files in a named folder, through inspectOriginalFiles (#74, #226). */
function loadOriginalFiles(named: string): HostOriginalFiles | { problem: string } {
  const found = inspectOriginalFiles(named);
  if ("problem" in found) return found;
  try {
    const files = readdirSync(found.folder, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => ({ name: entry.name.toUpperCase(), data: new Uint8Array(readFileSync(join(found.folder, entry.name))) }));
    return { folder: found.folder, release: found.release, files };
  } catch (error) {
    return { problem: `Cannot read ${found.folder} (${(error as Error).message})` };
  }
}

function currentOriginalFiles(): HostOriginalFiles | { problem: string } | null {
  const { path, problem } = readOriginalFilesSetting(originalSettingPath());
  if (problem) return { problem };
  return path ? loadOriginalFiles(path) : null;
}

async function pickOriginalFiles(): Promise<void> {
  const win = gameWindow;
  if (!win) return;
  const picked = await dialog.showOpenDialog(win, {
    title: "Use Original Files",
    properties: ["openDirectory"],
    defaultPath: readOriginalFilesSetting(originalSettingPath()).path,
  });
  if (picked.canceled || !picked.filePaths[0] || win.isDestroyed()) return;
  const loaded = loadOriginalFiles(picked.filePaths[0]);
  if ("problem" in loaded) {
    await dialog.showMessageBox(win, { type: "warning", title: "Use Original Files", message: loaded.problem });
    return;
  }
  const confirmRestart = await win.webContents.executeJavaScript("window.porShell?.originalFilesNeedConfirmation() ?? true");
  if (win.isDestroyed()) return;
  if (confirmRestart) {
    const confirmation = await dialog.showMessageBox(win, {
      type: "warning", title: "Use Original Files", message: "Restart the game?",
      detail: "Changing the original files restarts the game. Cancel and save first to keep your progress.",
      buttons: ["Restart game", "Cancel"], defaultId: 1, cancelId: 1,
    });
    if (confirmation.response !== 0 || win.isDestroyed()) return;
  }
  writeOriginalFilesSetting(originalSettingPath(), loaded.folder);
  win.webContents.send("original-files:used", loaded);
}

function requireGameWindow(event: IpcMainInvokeEvent): void {
  const frame = event.senderFrame;
  if (!frame || event.sender !== gameWindow?.webContents || frame !== event.sender.mainFrame || !isGamePage(frame.url)) {
    throw new Error("Original files are available only to the game window.");
  }
}

ipcMain.handle("original-files:get", (event) => {
  requireGameWindow(event);
  return currentOriginalFiles();
});
ipcMain.handle("original-files:forget", (event) => {
  requireGameWindow(event);
  writeOriginalFilesSetting(originalSettingPath(), undefined);
});

// Update notice (#532): one request to GitHub's releases at start, from a packaged app only; no network,
// a slow answer or a dev build means no notice. The page shows it at the title (tools/play.js).
const releasesUrl = "https://api.github.com/repos/TSavo/por/releases?per_page=10";
const releasePage = /^https:\/\/github\.com\/TSavo\/por\/releases(?:\/|$)/;
let updateAnswer: Promise<unknown> | undefined;
ipcMain.handle("update:check", (event) => {
  requireGameWindow(event);
  if (!app.isPackaged) return null;
  updateAnswer ??= (async () => {
    try {
      const response = await net.fetch(releasesUrl, { headers: { accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(6000) });
      return response.ok ? newerRelease(await response.json(), app.getVersion()) ?? null : null;
    } catch { return null; }
  })();
  return updateAnswer;
});
ipcMain.handle("update:open", (event, url: unknown) => {
  requireGameWindow(event);
  if (typeof url === "string" && releasePage.test(url)) void shell.openExternal(url);
});

ipcMain.handle("game:quit", (event) => {
  requireGameWindow(event);
  app.quit();
});
ipcMain.handle("crash:write", (event, name: unknown, report: unknown) => {
  requireGameWindow(event);
  if (typeof name !== "string" || !/^por-crash-[\w.-]+\.txt$/.test(name) || typeof report !== "string" || report.length > 2_000_000) {
    throw new Error("Invalid crash report.");
  }
  const directory = join(app.getPath("userData"), "crash-reports");
  mkdirSync(directory, { recursive: true });
  const path = join(directory, name);
  writeFileSync(path, report);
  return path;
});

function runInPage(script: string): void {
  void gameWindow?.webContents.executeJavaScript(script);
}

function applicationMenu(): Menu {
  const mac = process.platform === "darwin";
  // J and M are shown on the items but not registered as accelerators: those letters also belong to
  // the game (Move, Magic, Join, …), and the page already applies the shortcuts only at menus that
  // do not use the letter (tools/play.js hostShortcutFree).
  const gameMenu: MenuItemConstructorOptions = {
    label: "Game",
    submenu: [
      { label: "Settings", click: () => runInPage("window.porShell?.settings()") },
      { label: "Journal", accelerator: "J", registerAccelerator: false, click: () => runInPage("window.porShell?.journal()") },
      { label: "Map", accelerator: "M", registerAccelerator: false, click: () => runInPage("window.porShell?.map()") },
    ],
  };
  const fileMenu: MenuItemConstructorOptions = {
    label: "File",
    submenu: [
      { label: "Save Game…", accelerator: "CmdOrCtrl+S", click: () => runInPage("window.porShell?.saveGame()") },
      { label: "Load Game…", accelerator: "CmdOrCtrl+O", click: () => runInPage("window.porShell?.loadGame()") },
      { label: "Restart Game…", click: () => runInPage("window.porShell?.restartGame()") },
      { type: "separator" },
      { label: "Use Original Files…", click: () => { void pickOriginalFiles(); } },
      ...(!mac ? [{ type: "separator" as const }, { role: "quit" as const }] : []),
    ],
  };
  const template: MenuItemConstructorOptions[] = [
    ...(mac ? [{ role: "appMenu" as const }] : []),
    fileMenu,
    gameMenu,
    { role: "editMenu" },
    { label: "View", submenu: [{ role: "togglefullscreen", accelerator: mac ? "Control+Command+F" : "F11" }] },
    ...(mac ? [{ role: "windowMenu" as const }] : []),
  ];
  return Menu.buildFromTemplate(template);
}

let gameWindow: BrowserWindow | undefined;

function openWindow(): void {
  if (gameWindow) {
    if (gameWindow.isMinimized()) gameWindow.restore();
    gameWindow.focus();
    return;
  }
  const win = new BrowserWindow({
    title: "Pool of Radiance",
    width: 1280,
    height: 960,
    useContentSize: true,
    backgroundColor: "#000000",
    autoHideMenuBar: false,
    webPreferences: {
      preload: join(dirname(fileURLToPath(import.meta.url)), "preload.cjs"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      spellcheck: false,
    },
    show: false,
  });
  const icon = [process.resourcesPath, dirname(app.getAppPath()), process.cwd()]
    .map((directory) => join(directory, "pool-of-radiance.png")).find((path) => existsSync(path));
  if (icon) win.setIcon(icon);
  gameWindow = win;
  win.once("ready-to-show", () => win.show());
  win.on("closed", () => { gameWindow = undefined; });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-prevent-unload", (event) => {
    const choice = dialog.showMessageBoxSync(win, {
      type: "warning",
      title: "Save in progress",
      message: "A save is still pending.",
      detail: "Stay to finish saving, or leave and keep your last completed save.",
      buttons: ["Stay", "Leave"], defaultId: 0, cancelId: 0,
    });
    if (choice === 1) event.preventDefault();
  });
  win.webContents.on("will-navigate", (event, url) => {
    if (!isGamePage(url)) event.preventDefault();
  });
  void win.loadURL(`${gameOrigin}/`);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => openWindow());
  app.on("window-all-closed", () => app.quit());
  app.whenReady().then(() => {
    if (process.platform === "win32") app.setAppUserModelId("io.github.tsavo.pool-of-radiance");
    Menu.setApplicationMenu(applicationMenu());
    registerProtocol(openLooseFiles(looseRoot()));
    openWindow();
  });
}
