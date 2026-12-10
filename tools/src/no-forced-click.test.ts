import { fileURLToPath } from "node:url";
import { tempDirForFile } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { type GritProbes, refusedProbes, reportedProbes } from "./lib/grit-probes.test-helper.js";

// Timeouts (#1052): the test runs Biome with the plugin over its probes, seconds alone and several
// times that on a busy machine, so it sets its own timeout.

const plugin = fileURLToPath(new URL("../biome/no-forced-click.grit", import.meta.url));

/** Each probe: the lines of a spec, and whether the plugin refuses them. */
const PROBES: GritProbes = [
  [["await section.click({ force: true });"], true],
  [["await section.click({ position: { x: 10, y: 4 }, force: true });"], true],
  [["await link.dblclick({ force: true });"], true],
  [["await item.tap({ force: true });"], true],
  [["await section.click();"], false],
  [["await section.click({ position: { x: 10, y: 4 } });"], false],
  [["await section.click({ force: false });"], false],
  // A file's removal forces too, and isn't a click.
  [['await rm("folder", { recursive: true, force: true });'], false],
  // A click that must be forced, saying why on the line before.
  [
    [
      "// biome-ignore lint/plugin/no-forced-click: the probe's reason",
      "await section.click({ force: true });",
    ],
    false,
  ],
];

/** What the probes use, declared. */
const DECLARATIONS = [
  "type Target = { click(o?: object): Promise<void>; dblclick(o?: object): Promise<void>; tap(o?: object): Promise<void> };",
  "declare const section: Target, link: Target, item: Target;",
  "declare function rm(path: string, options: object): Promise<void>;",
];

const folder = tempDirForFile("forced-click-");

describe("the Biome plugin against forced clicks (#2238)", () => {
  it("refuses a forced click, double click or tap, and leaves the rest and a click that says why", () => {
    expect(reportedProbes(plugin, PROBES, DECLARATIONS, folder)).toEqual(refusedProbes(PROBES));
  }, 30_000);
});
