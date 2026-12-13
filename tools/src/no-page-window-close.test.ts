import { fileURLToPath } from "node:url";
import { tempDirForFile } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { type GritProbes, refusedProbes, reportedProbes } from "./lib/grit-probes.test-helper.js";

// Timeouts (#1052): the test runs Biome with the plugin over its probes, seconds alone and several
// times that on a busy machine, so it sets its own timeout.

const plugin = fileURLToPath(new URL("../biome/no-page-window-close.grit", import.meta.url));

/** Each probe: the lines of a file, and whether the plugin refuses them. */
const PROBES: GritProbes = [
  [["window.close();"], true],
  [["setTimeout(() => window.close(), 0);"], true],
  [["window?.close();"], true],
  [["self.close();"], true],
  [["top?.close();"], true],
  [["globalThis.close();"], true],
  [["window.top?.close();"], true],
  [["(window.top ?? window).close();"], true],
  [["parent.close();"], true],
  [["window.parent.close();"], true],
  [["window.self.close();"], true],
  [["(parent).close();"], true],
  [["(globalThis).close();"], true],
  [["globalThis.window.close();"], true],
  [["window!.close();"], true],
  [["window.opener?.close();"], true],
  [["window.close?.();"], true],
  [["window?.close?.();"], true],
  [["window?.top?.close();"], true],
  [["document.defaultView?.close();"], true],
  [["globalThis.self.close();"], true],
  [["window.window.close();"], true],
  [["top!.close();"], true],
  // A known false positive, named in the rule: a member in parentheses that names one of them.
  [["(o.window).close();"], true],
  [["window.top!.close();"], true],
  // Main's window, a store, an app or a dialog closing is not the page closing its window.
  [["main.close();"], false],
  [["BrowserWindow.getAllWindows()[0]?.close();"], false],
  [["store.close();"], false],
  [["await app.close();"], false],
  [["dialog.close();"], false],
  [["(store).close();"], false],
  [["(main).close();"], false],
  // One that must stay, saying why on the line before.
  [
    ["// biome-ignore lint/plugin/no-page-window-close: the probe's reason", "window.close();"],
    false,
  ],
];

/** What the probes use, declared. */
const DECLARATIONS = [
  "type Closes = { close(): void };",
  "declare const main: Closes, store: Closes, dialog: Closes, o: { window: Closes };",
  "declare const app: { close(): Promise<void> };",
  "declare const BrowserWindow: { getAllWindows(): (Closes | undefined)[] };",
];

const folder = tempDirForFile("page-window-close-");

describe("the Biome plugin against a page closing its window (#2433)", () => {
  it("refuses window.close() and its kin from the page, and leaves other closes and one that says why", () => {
    expect(reportedProbes(plugin, PROBES, DECLARATIONS, folder)).toEqual(refusedProbes(PROBES));
  }, 30_000);
});
