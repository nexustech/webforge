import { fileURLToPath } from "node:url";
import { tempDirForFile } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { type GritProbes, refusedProbes, reportedProbes } from "./lib/grit-probes.test-helper.js";

// Timeouts (#1052): the test runs Biome with the plugin over its probes, seconds alone and several
// times that on a busy machine, so it sets its own timeout.

const plugin = fileURLToPath(new URL("../biome/no-interface-zoom-pref.grit", import.meta.url));

/** Each probe: the lines of a spec, and whether the plugin refuses them. */
const PROBES: GritProbes = [
  // small-window.spec.ts' own, before #2274: the preferences reached through a cast, the key in
  // shorthand.
  [
    [
      "await page.evaluate(",
      "  (interfaceZoom) =>",
      "    (",
      "      window as unknown as { webforge: { prefs: { set(change: unknown): Promise<unknown> } } }",
      "    ).webforge.prefs.set({ interfaceZoom }),",
      "  zoom,",
      ");",
    ],
    true,
  ],
  [["await api.prefs.set({ interfaceZoom: 1.25 });"], true],
  // Beside other keys.
  [['await api.prefs.set({ theme: "dark", interfaceZoom: 1.5 });'], true],
  // Other preferences, and reading the zoom, are fine.
  [['await api.prefs.set({ theme: "dark" });'], false],
  [["const { interfaceZoom } = await api.prefs.get();"], false],
  // The zoom as fits.ts sets it, and a set() on something else.
  [["await sizeWindow(app, page, { width: 960, height: 600, zoom: 1.25 });"], false],
  [["levels.set({ interfaceZoom: 1.25 });"], false],
  // Its limit, written down: a change built beforehand, in a variable, isn't seen.
  [["const change = { interfaceZoom: 1.25 };", "await api.prefs.set(change);"], false],
  // One that must, saying why on the line before.
  [
    [
      "// biome-ignore lint/plugin/no-interface-zoom-pref: the probe's reason",
      "await api.prefs.set({ interfaceZoom: 1.25 });",
    ],
    false,
  ],
];

/** What the probes use, declared. */
const DECLARATIONS = [
  "type Prefs = { set(change: object): Promise<void>; get(): Promise<{ interfaceZoom: number }> };",
  "declare const api: { prefs: Prefs };",
  "declare const levels: { set(change: object): void };",
  "declare const page: { evaluate<A>(run: (arg: A) => unknown, arg: A): Promise<unknown> };",
  "declare const app: unknown;",
  "declare const zoom: number;",
  "declare function sizeWindow(app: unknown, page: unknown, size: object): Promise<void>;",
];

const folder = tempDirForFile("interface-zoom-pref-");

describe("the Biome plugin against zooming through the preferences (#2274)", () => {
  it("refuses interfaceZoom given to prefs.set(), however it's written, and leaves the rest", () => {
    expect(reportedProbes(plugin, PROBES, DECLARATIONS, folder)).toEqual(refusedProbes(PROBES));
  }, 30_000);
});
