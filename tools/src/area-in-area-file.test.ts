import { fileURLToPath } from "node:url";
import { tempDirForFile } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { type GritProbes, refusedProbes, reportedProbes } from "./lib/grit-probes.test-helper.js";

// Timeouts (#1052): the test runs Biome with the plugin over its probes, seconds alone and several
// times that on a busy machine, so it sets its own timeout.

const plugin = fileURLToPath(new URL("../biome/area-in-area-file.grit", import.meta.url));

/**
 * Each probe: the lines of a module, and whether the plugin refuses them. First an area declared,
 * each way; then what it leaves alone: the start screen's own kind, other values, and the type.
 */
const PROBES: GritProbes = [
  [['const notesArea: Area<WindowContext> = { id: "notes", register: () => () => {} };'], true],
  [['const canvasArea: Area<EditorContext> = { id: "canvas", register: () => () => {} };'], true],
  [['const plainArea: Area = { id: "plain", register: () => () => {} };'], true],
  [
    [
      "const multiline: Area<WindowContext> = {",
      '  id: "multiline",',
      "  register: () => () => {},",
      "};",
    ],
    true,
  ],
  [
    ['const viaSatisfies = { id: "s", register: () => () => {} } satisfies Area<WindowContext>;'],
    true,
  ],
  [['const shell: ShellArea<StartContext> = { id: "shell", register: () => () => {} };'], false],
  [['const area = "notes";'], false],
  [["const areas: readonly Area<WindowContext>[] = [];"], false],
  [['const register: Area<WindowContext>["register"] = () => () => {};'], false],
  [["const first: Area<WindowContext>[] = areas.filter((area) => area.id.length >= 1);"], false],
  [
    ["const pick: Area<WindowContext> | undefined = areas.find((area) => area.id.length >= 2);"],
    false,
  ],
  [["const areaOf = (id: string): string => id;"], false],
];

/** What the probes use, declared. */
const DECLARATIONS = [
  "type WindowContext = { readonly window: true };",
  "type EditorContext = { readonly editor: true };",
  "type StartContext = { readonly start: true };",
  "type Area<C = WindowContext> = { readonly id: string; readonly register: (ctx: C) => () => void };",
  "type ShellArea<C = StartContext> = Area<C>;",
  "export {};",
];

const folder = tempDirForFile("area-in-area-file-");

describe("the Biome plugin against an area declared outside area.ts (#2012)", () => {
  it("refuses an Area declared or checked with satisfies, and leaves other values alone", () => {
    expect(reportedProbes(plugin, PROBES, DECLARATIONS, folder)).toEqual(refusedProbes(PROBES));
  }, 30_000);
});
