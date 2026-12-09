import { spawnSync } from "node:child_process";
import { copyFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { tempDirForFile } from "@webforge/test-utils/vitest";
import { describe, expect, it } from "vitest";

// Timeouts (#1052): the test runs Biome with the plugin over its probes, seconds alone and several
// times that on a busy machine, so it sets its own timeout.

const plugin = fileURLToPath(new URL("../biome/no-forced-click.grit", import.meta.url));
const biome = fileURLToPath(
  new URL("../../node_modules/@biomejs/biome/bin/biome", import.meta.url),
);

/** Each probe: the lines of a spec, and whether the plugin refuses them. */
const PROBES: readonly (readonly [readonly string[], boolean])[] = [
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

/** The probes the plugin reports, by index, linting them with only the plugin's config. */
function reportedProbes(): number[] {
  copyFileSync(plugin, join(folder, "no-forced-click.grit"));
  writeFileSync(
    join(folder, "biome.json"),
    JSON.stringify({ root: true, plugins: ["./no-forced-click.grit"] }),
  );
  // Each probe in a function of its own, and which probe each line of the file holds (from 1).
  const lines = [...DECLARATIONS];
  const probeOfLine: (number | undefined)[] = [undefined, ...DECLARATIONS.map(() => undefined)];
  for (const [index, [probe]] of PROBES.entries()) {
    lines.push(`export async function probe${index}() {`);
    probeOfLine.push(undefined);
    for (const line of probe) {
      lines.push(`  ${line}`);
      probeOfLine.push(index);
    }
    lines.push("}");
    probeOfLine.push(undefined);
  }
  writeFileSync(join(folder, "probe.ts"), `${lines.join("\n")}\n`);
  const run = spawnSync(process.execPath, [biome, "lint", "--reporter=json", "probe.ts"], {
    cwd: folder,
    encoding: "utf8",
  });
  const report = JSON.parse(run.stdout) as {
    diagnostics: { category: string; location: { start: { line: number } } }[];
  };
  return report.diagnostics
    .filter((diagnostic) => diagnostic.category === "plugin")
    .map((diagnostic) => probeOfLine[diagnostic.location.start.line] ?? -1);
}

describe("the Biome plugin against forced clicks (#2238)", () => {
  it("refuses a forced click, double click or tap, and leaves the rest and a click that says why", () => {
    const refused = PROBES.flatMap(([, expected], index) => (expected ? [index] : []));

    expect(reportedProbes()).toEqual(refused);
  }, 30_000);
});
