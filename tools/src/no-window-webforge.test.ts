import { fileURLToPath } from "node:url";
import { tempDirForFile } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { type GritProbes, refusedProbes, reportedProbes } from "./lib/grit-probes.test-helper.js";

// Timeouts (#1052): the test runs Biome with the plugin over its probes, seconds alone and several
// times that on a busy machine, so it sets its own timeout.

const plugin = fileURLToPath(new URL("../biome/no-window-webforge.grit", import.meta.url));

/** Each probe: the lines of a module, and whether the plugin refuses them. */
const PROBES: GritProbes = [
  [["void window.webforge.project.open();"], true],
  [["const project = window.webforge.project;"], true],
  [["void (project ?? window.webforge.project).open();"], true],
  [["const ai = window.webforge?.ai;"], true],
  [["const api = window?.webforge;"], true],
  [["const api = window.webforge;"], true],
  [["void api.project.open();"], false],
  [["const width = window.innerWidth;"], false],
  [["const name = webforge.name;"], false],
];

/** What the probes use, declared. */
const DECLARATIONS = [
  "type Api = { project: { open(): Promise<void> }; ai?: object };",
  "declare global { interface Window { webforge: Api } }",
  "declare const api: Api, project: Api['project'] | undefined, webforge: { name: string };",
  "export {};",
];

const folder = tempDirForFile("window-webforge-");

describe("the Biome plugin against window.webforge on the start screen (#2008)", () => {
  it("refuses window.webforge however it's reached, and leaves the api and other globals", () => {
    expect(reportedProbes(plugin, PROBES, DECLARATIONS, folder)).toEqual(refusedProbes(PROBES));
  }, 30_000);
});
