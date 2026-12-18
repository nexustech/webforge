import { fileURLToPath } from "node:url";
import { tempDirForFile } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { type GritProbes, refusedProbes, reportedProbes } from "./lib/grit-probes.test-helper.js";

// Timeouts (#1052): the test runs Biome with the plugin over its probes, seconds alone and several
// times that on a busy machine, so it sets its own timeout.

const plugin = fileURLToPath(new URL("../biome/app-specs-use-fixture.grit", import.meta.url));

/** Each probe: the lines of a spec, and whether the plugin refuses them. */
const PROBES: GritProbes = [
  // A spec launching the app, or Electron, itself.
  [["const app = await launchDesktopApp();"], true],
  [['const app = await launchDesktopApp({ args: ["site.wforge"] });'], true],
  [["const app = await _electron.launch({ args: ['.'] });"], true],
  // The same through a namespace import.
  [["const app = await launch.launchDesktopApp();"], true],
  [["const app = await pw._electron.launch({ args: ['.'] });"], true],
  // A spec typing the canvas's selectors.
  [['const frame = page.frameLocator(".editor__canvas iframe");'], true],
  [['const area = page.locator(".editor__canvas");'], true],
  [["const frame = page.locator(`.editor__canvas iframe`);"], true],
  // The fixture's app, the selectors' constants, and another element whose class starts the same.
  [["const frame = page.frameLocator(CANVAS_FRAME);"], false],
  // biome-ignore lint/suspicious/noTemplateCurlyInString: the probe is a line of a spec, template and all.
  [["const frame = page.locator(`${CANVAS_AREA} iframe`);"], false],
  [['const cover = page.locator(".editor__canvas-cover");'], false],
  [["const next = await relaunch({ freshUserData: true });"], false],
  [["const other = await browser.launch({ headless: true });"], false],
  // One that must, saying why on the line before.
  [
    [
      "// biome-ignore lint/plugin/app-specs-use-fixture: the probe's reason",
      "const app = await launchDesktopApp();",
    ],
    false,
  ],
];

/** What the probes use, declared. */
const DECLARATIONS = [
  "declare function launchDesktopApp(options?: object): Promise<unknown>;",
  "declare function relaunch(options?: object): Promise<unknown>;",
  "declare const _electron: { launch(options: object): Promise<unknown> };",
  "declare const launch: { launchDesktopApp(options?: object): Promise<unknown> };",
  "declare const pw: { _electron: { launch(options: object): Promise<unknown> } };",
  "declare const browser: { launch(options: object): Promise<unknown> };",
  "declare const page: { locator(s: string): unknown; frameLocator(s: string): unknown };",
  "declare const CANVAS_FRAME: string, CANVAS_AREA: string;",
];

const folder = tempDirForFile("app-specs-use-fixture-");

describe("the Biome plugin keeping app specs on the fixture (#1979)", () => {
  it("refuses a spec's own launch and a typed canvas selector, and leaves the rest and one that says why", () => {
    expect(reportedProbes(plugin, PROBES, DECLARATIONS, folder)).toEqual(refusedProbes(PROBES));
  }, 30_000);
});
