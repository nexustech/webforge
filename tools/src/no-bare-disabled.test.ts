import { fileURLToPath } from "node:url";
import { tempDirForFile } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";
import { guardCoversAFile, guardsIn, trackedFiles } from "./lib/biome-plugin.js";
import { type GritProbes, refusedProbes, reportedProbes } from "./lib/grit-probes.test-helper.js";

// Timeouts (#1052): the test runs Biome with the plugin over its probes, seconds alone and several
// times that on a busy machine, so it sets its own timeout.

const root = fileURLToPath(new URL("../..", import.meta.url));
const plugin = fileURLToPath(new URL("../biome/no-bare-disabled.grit", import.meta.url));

/** Each probe: the lines of a component's body, and whether the plugin refuses them. */
const PROBES: GritProbes = [
  [["return <button type='button' disabled={off} />;"], true],
  [["return <button type='button' disabled />;"], true],
  [["return <select disabled={off || other} />;"], true],
  [["return <Check disabled={off} label='Home' />;"], true],
  [["return (", "<Menu.Control", "disabled={", "off", "}", "/>", ");"], true],
  // Off with a reason, each control's way.
  [["return <Button unavailable={off && why} />;"], false],
  [["return <Check disabledReason={why} label='Home' />;"], false],
  [["return <button type='button' aria-disabled={off} />;"], false],
  [["return <Menu.Control {...canvasOff(why)} />;"], false],
  // Names and text that only look alike.
  [["return <Tip disableable data-disabled={off} className='disabled:opacity-60' />;"], false],
  [["return <p>disabled</p>;"], false],
  [["const state = { disabled: off };", "return state;"], false],
  // One that must stay, saying where its reason shows on the line before.
  [
    [
      "return (",
      "<select",
      "// biome-ignore lint/plugin/no-bare-disabled: the probe's reason",
      "disabled={off}",
      "/>",
      ");",
    ],
    false,
  ],
];

/** What the probes use, declared. */
const DECLARATIONS = [
  "declare const off: boolean;",
  "declare const other: boolean;",
  "declare const why: string;",
  "declare const Button: any, Check: any, Tip: any, Menu: any;",
  "declare function canvasOff(why: string): object;",
];

const folder = tempDirForFile("bare-disabled-");

describe("the Biome plugin against a control off without a reason (#2801, UR-11)", () => {
  it("refuses a JSX `disabled`, and leaves the ways that say why and one that says where", () => {
    expect(reportedProbes(plugin, PROBES, DECLARATIONS, folder, "probe.tsx")).toEqual(
      refusedProbes(PROBES),
    );
  }, 30_000);

  it("runs on the renderer and the canvas, but not on the fields, whose props carry the reason", () => {
    const guard = guardsIn(root).find((each) => each.plugin.endsWith("/no-bare-disabled.grit"));
    if (guard === undefined) throw new Error("biome.json doesn't run no-bare-disabled.grit");
    const covers = (path: string) => guardCoversAFile(guard, [path]);
    expect(covers("apps/desktop/src/renderer/layers/LayerRow.tsx")).toBe(true);
    expect(covers("packages/engine/src/puck/rich-text.tsx")).toBe(true);
    // The fields are where biome.json leaves them out: moved, they need leaving out there instead.
    const fields = trackedFiles(root).filter(
      (path) => path.startsWith("apps/desktop/src/renderer/fields/") && path.endsWith(".tsx"),
    );
    expect(fields.length).toBeGreaterThan(5);
    expect(fields.filter(covers)).toEqual([]);
  });
});
