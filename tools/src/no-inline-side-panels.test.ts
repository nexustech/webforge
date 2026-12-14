import { fileURLToPath } from "node:url";
import { tempDirForFile } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { type GritProbes, refusedProbes, reportedProbes } from "./lib/grit-probes.test-helper.js";

// Timeouts (#1052): the test runs Biome with the plugin over its probes, seconds alone and several
// times that on a busy machine, so it sets its own timeout.

const plugin = fileURLToPath(new URL("../biome/no-inline-side-panels.grit", import.meta.url));

/** Each probe: the lines of a spec, and whether the plugin refuses them. */
const PROBES: GritProbes = [
  [['const left = page.getByRole("region", { name: LEFT_PANELS });'], true],
  [['const right = page.getByRole("region", { name: RIGHT_PANELS });'], true],
  [['const right = page.getByRole("region", { name: "Right panels" });'], true],
  [["const right = page.getByRole('region', { name: 'Left panels' });"], true],
  // biome-ignore lint/suspicious/noTemplateCurlyInString: the probe's source, a template literal.
  [['const strip = page.getByRole("navigation", { name: `${LEFT_PANELS}, collapsed` });'], true],
  [['const strip = page.getByRole("navigation", { name: "Left panels, collapsed" });'], true],
  [["const open = page.locator('section[aria-label=\"Left panels\"]');"], true],
  [["const name = `Right panels`;"], true],
  [["const names = [LEFT_PANELS];"], true],
  [['const left = page.getByRole("region", { name: /^Left panels$/ });'], true],
  [['import { RIGHT_PANELS as R } from "./selectors.js";', "void R;"], true],
  // A regex in any case with its i flag (#2456), as written without it.
  [['const right = page.getByRole("region", { name: /right panels/i });'], true],
  [['const right = page.getByRole("region", { name: /RIGHT PANELS/gi });'], true],
  // A string that is only a panel's name, in any case (#2456): Playwright ignores the case.
  [['const left = page.getByRole("region", { name: "left panels" });'], true],
  [["const left = page.getByRole('region', { name: 'Left Panels' });"], true],
  [['const strip = page.getByRole("navigation", { name: "right panels, collapsed" });'], true],
  [['const strip = page.getByRole("navigation", { name: "Right Panels, Collapsed" });'], true],
  [['const strip = page.getByRole("navigation", { name: "LEFT PANELS, COLLAPSED" });'], true],
  // Re-exported, aliased or not (#2456).
  [['export { LEFT_PANELS as L } from "./selectors.js";'], true],
  [['export { RIGHT_PANELS } from "./selectors.js";'], true],
  // A test's title or step naming them is refused too (#2456): reworded, or kept with its reason.
  [['test("folds the Left panels", () => undefined);'], true],
  // editor(page)'s locators, other regions, and words that only look alike.
  [["const left = editor(page).left;"], false],
  [["const strip = editor(page).leftStrip;"], false],
  [['const drawer = page.getByRole("region", { name: "Bottom panel" });'], false],
  [['const hint = "Show the left panels";'], false],
  [['const text = "Left panelsBox";'], false],
  [["const LEFT_PANELS_SHOWN = true;"], false],
  [["const rx = /left panelsBox/i;"], false],
  // Other controls' names, by a case-sensitive regex or a longer string (#2456).
  [['const hide = page.getByRole("button", { name: /^Hide Right Panels$/ });'], false],
  [['const resize = page.getByRole("separator", { name: /Resize the left panels/ });'], false],
  [["const rx = /right panels/g;"], false],
  [['const hide = page.getByRole("button", { name: "Hide Right Panels" });'], false],
  // The Panels menu's own item, by a case-sensitive regex: its exact name is refused (#2456).
  [['const item = page.getByRole("menuitemcheckbox", { name: /^Left Panels$/ });'], false],
  [['export { LEFT_PANELS_SHOWN } from "./other.js";'], false],
  // One that must stay, saying why on the line before.
  [
    [
      "// biome-ignore lint/plugin/no-inline-side-panels: the probe's reason",
      'const left = page.getByRole("region", { name: LEFT_PANELS });',
    ],
    false,
  ],
];

/** What the probes use, declared. */
const DECLARATIONS = [
  "type Found = { left: unknown; leftStrip: unknown };",
  "declare const page: { getByRole(role: string, o: object): unknown; locator(s: string): unknown };",
  "declare function editor(page: unknown): Found;",
  "declare function test(title: string, body: () => void): void;",
];

const folder = tempDirForFile("inline-side-panels-");

describe("the Biome plugin against finding the side panels by name (#2441)", () => {
  it("refuses the panels' names and their constants, and leaves editor(page), other names and one that says why", () => {
    expect(reportedProbes(plugin, PROBES, DECLARATIONS, folder)).toEqual(refusedProbes(PROBES));
  }, 30_000);
});
