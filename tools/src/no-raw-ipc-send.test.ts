import { fileURLToPath } from "node:url";
import { tempDirForFile } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { type GritProbes, refusedProbes, reportedProbes } from "./lib/grit-probes.test-helper.js";

// Timeouts (#1052): the test runs Biome with the plugin over its probes, seconds alone and several
// times that on a busy machine, so it sets its own timeout.

const plugin = fileURLToPath(new URL("../biome/no-raw-ipc-send.grit", import.meta.url));

/** Each probe: the lines of a main or preload file, and whether the plugin refuses them. */
const PROBES: GritProbes = [
  // Main's raw sends, every way the code had them (#1986).
  [['win.webContents.send("app:flush", 1);'], true],
  [['win?.webContents.send("app:flush", 1);'], true],
  [['mainWindow()?.webContents.send("app:flush", 1);'], true],
  [['BrowserWindow.getFocusedWindow()?.webContents.send("app:flush");'], true],
  [['self.window.webContents.send("app:flush");'], true],
  [['webContents.send("app:flush");'], true],
  [['win.webContents.sendToFrame(1, "app:flush");'], true],
  [['webContents.sendToFrame([1, 2], "app:flush");'], true],
  // The other ways a raw send could come back (merge review of PR 2300).
  [['event.sender.send("app:flush", 1);'], true],
  [['win.webContents?.send("app:flush", 1);'], true],
  // Grit can't take a metavariable after `?.`, so each optional form is a branch of its own.
  [['win?.webContents?.send("app:flush", 1);'], true],
  [['win.webContents?.sendToFrame(1, "app:flush");'], true],
  [['win?.webContents?.sendToFrame(1, "app:flush");'], true],
  [['win.webContents?.postMessage("app:flush", 1);'], true],
  [['win?.webContents?.postMessage("app:flush", 1);'], true],
  [['win["webContents"].send("app:flush", 1);'], true],
  [['win.webContents.mainFrame.send("app:flush", 1);'], true],
  [['win.webContents.postMessage("app:flush", 1);'], true],
  // The preload's raw listeners.
  [['ipcRenderer.on("app:flush", () => undefined);'], true],
  [['ipcRenderer.once("app:flush", () => undefined);'], true],
  [['ipcRenderer.addListener("app:flush", () => undefined);'], true],
  [['ipcRenderer.prependListener("app:flush", () => undefined);'], true],
  [['ipcRenderer.prependOnceListener("app:flush", () => undefined);'], true],
  // What isn't a raw message: a stream's send, another webContents method, a call, the typed send.
  [['stream.send("data");'], false],
  [["worker.postMessage({ kind: 'build' });"], false],
  [["win.webContents.sendInputEvent({});"], false],
  [['ipcRenderer.invoke("app:get-info");'], false],
  [['ipcRenderer.removeListener("app:flush", () => undefined);'], false],
  [["sendEvent(win, appEvents.flushRequest, 1);"], false],
];

/** What the probes use, declared, so each is a file of its own that type-checks as it reads. */
const DECLARATIONS = [
  "declare const win: { webContents: { send(...a: unknown[]): void; sendToFrame(...a: unknown[]): void; postMessage(...a: unknown[]): void; sendInputEvent(e: unknown): void; mainFrame: { send(...a: unknown[]): void } } };",
  "declare const event: { sender: typeof win.webContents };",
  "declare const worker: { postMessage(message: unknown): void };",
  "declare const self: { window: typeof win };",
  "declare const webContents: typeof win.webContents;",
  "declare function mainWindow(): typeof win | undefined;",
  "declare const BrowserWindow: { getFocusedWindow(): typeof win | null };",
  "declare const ipcRenderer: { on(...a: unknown[]): void; once(...a: unknown[]): void; addListener(...a: unknown[]): void; prependListener(...a: unknown[]): void; prependOnceListener(...a: unknown[]): void; invoke(...a: unknown[]): void; removeListener(...a: unknown[]): void };",
  "declare const stream: { send(data: string): void };",
  "declare function sendEvent(...a: unknown[]): void;",
  "declare const appEvents: { flushRequest: unknown };",
];

const folder = tempDirForFile("no-raw-ipc-send-");

describe("the Biome plugin against raw IPC messages (#1986)", () => {
  it("reports main's webContents.send and the preload's ipcRenderer.on and once, and nothing like them", () => {
    expect(reportedProbes(plugin, PROBES, DECLARATIONS, folder)).toEqual(refusedProbes(PROBES));
  }, 30_000);
});
