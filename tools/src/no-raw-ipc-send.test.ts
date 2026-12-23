import { fileURLToPath } from "node:url";
import { tempDirForFile } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { type GritProbes, refusedProbes, reportedProbes } from "./lib/grit-probes.test-helper.js";

// Timeouts (#1052): the test runs Biome with the plugin over its probes, seconds alone and several
// times that on a busy machine, so it sets its own timeout.

const plugin = fileURLToPath(new URL("../biome/no-raw-ipc-send.grit", import.meta.url));

/** Each form of a raw send the plugin reports, and the methods it reports on it. */
const SEND_FORMS: readonly (readonly [string, readonly string[]])[] = [
  ["win.webContents.", ["send", "sendToFrame", "postMessage"]],
  ["win?.webContents.", ["send", "sendToFrame", "postMessage"]],
  ["win.webContents?.", ["send", "sendToFrame", "postMessage"]],
  ["win?.webContents?.", ["send", "sendToFrame", "postMessage"]],
  ['win["webContents"].', ["send", "sendToFrame", "postMessage"]],
  ['win?.["webContents"].', ["send", "sendToFrame", "postMessage"]],
  ["webContents.", ["send", "sendToFrame", "postMessage"]],
  ["webContents?.", ["send", "sendToFrame", "postMessage"]],
  ["event.sender.", ["send", "sendToFrame", "postMessage"]],
  ["event?.sender.", ["send", "sendToFrame", "postMessage"]],
  ["event.sender?.", ["send", "sendToFrame", "postMessage"]],
  ["event?.sender?.", ["send", "sendToFrame", "postMessage"]],
  ["win.webContents.mainFrame.", ["send", "postMessage"]],
  ["win.webContents?.mainFrame.", ["send", "postMessage"]],
  ["win.webContents.mainFrame?.", ["send", "postMessage"]],
  ["event.senderFrame.", ["send", "postMessage"]],
  ["event?.senderFrame.", ["send", "postMessage"]],
  ["event.senderFrame?.", ["send", "postMessage"]],
  ['win["webContents"]?.', ["send", "sendToFrame", "postMessage"]],
  ['win?.["webContents"]?.', ["send", "sendToFrame", "postMessage"]],
  ["win.webContents?.mainFrame?.", ["send", "postMessage"]],
  ["event?.senderFrame?.", ["send", "postMessage"]],
];

/** Each probe: the lines of a main or preload file, and whether the plugin refuses them. */
const PROBES: GritProbes = [
  // Every form with every method it reports (#1986, and the merge reviews of PRs 2300 and 2302).
  ...SEND_FORMS.flatMap(([form, methods]) =>
    methods.map((method): GritProbes[number] => [[`${form}${method}("app:flush", 1);`], true]),
  ),
  // The targets main's code had.
  [['mainWindow()?.webContents.send("app:flush", 1);'], true],
  [['BrowserWindow.getFocusedWindow()?.webContents.send("app:flush");'], true],
  [['self.window.webContents.send("app:flush");'], true],
  // An IPC event's reply.
  [['event.reply("app:flush", 1);'], true],
  [['event?.reply("app:flush", 1);'], true],
  // The preload's raw listeners.
  [['ipcRenderer.on("app:flush", () => undefined);'], true],
  [['ipcRenderer.once("app:flush", () => undefined);'], true],
  [['ipcRenderer.addListener("app:flush", () => undefined);'], true],
  [['ipcRenderer.prependListener("app:flush", () => undefined);'], true],
  [['ipcRenderer.prependOnceListener("app:flush", () => undefined);'], true],
  // What isn't a raw message: a stream's send, a utility process's postMessage, another webContents
  // method, a call, a listener's removal, the typed send.
  [['stream.send("data");'], false],
  [["worker.postMessage({ kind: 'build' });"], false],
  [["win.webContents.sendInputEvent({});"], false],
  [['ipcRenderer.invoke("app:get-info");'], false],
  [['ipcRenderer.removeListener("app:flush", () => undefined);'], false],
  [["sendEvent(win, appEvents.flushRequest, 1);"], false],
];

/** What the probes use, declared loosely: Biome lints the file, and nothing type-checks it. */
const DECLARATIONS = [
  "type Loose = { [key: string]: Loose } & ((...a: unknown[]) => Loose);",
  "declare const win: Loose;",
  "declare const event: Loose;",
  "declare const worker: Loose;",
  "declare const self: Loose;",
  "declare const webContents: Loose;",
  "declare const mainWindow: Loose;",
  "declare const BrowserWindow: Loose;",
  "declare const ipcRenderer: Loose;",
  "declare const stream: Loose;",
  "declare const sendEvent: Loose;",
  "declare const appEvents: Loose;",
];

const folder = tempDirForFile("no-raw-ipc-send-");

describe("the Biome plugin against raw IPC messages (#1986)", () => {
  it("reports every written-out raw send in main and raw listener in the preload, and nothing like them", () => {
    expect(reportedProbes(plugin, PROBES, DECLARATIONS, folder)).toEqual(refusedProbes(PROBES));
  }, 30_000);
});
