/**
 * The Electron preload (#108): the page asks the main process for the player's original files,
 * picked from File > Use Original Files… or restored from original-files.json.
 */
import { contextBridge, ipcRenderer } from "electron";

export type HostOriginalFiles = {
  folder: string;
  release: "1.3" | "first";
  files: { name: string; data: Uint8Array }[];
};

contextBridge.exposeInMainWorld("porElectron", {
  quitGame: (): Promise<void> => ipcRenderer.invoke("game:quit"),
  // Update notice (#532): a newer release, or null (dev build, no network, up to date).
  checkUpdate: (): Promise<{ version: string; notes: string[]; url: string } | null> => ipcRenderer.invoke("update:check"),
  openUpdate: (url: string): Promise<void> => ipcRenderer.invoke("update:open", url),
  getOriginalFiles: (): Promise<HostOriginalFiles | { problem: string } | null> => ipcRenderer.invoke("original-files:get"),
  forgetOriginalFiles: (): Promise<void> => ipcRenderer.invoke("original-files:forget"),
  writeCrashReport: (name: string, report: string): Promise<string> => ipcRenderer.invoke("crash:write", name, report),
  onOriginalFiles: (callback: (payload: HostOriginalFiles) => void) => {
    ipcRenderer.on("original-files:used", (_event, payload: HostOriginalFiles) => callback(payload));
  },
});
