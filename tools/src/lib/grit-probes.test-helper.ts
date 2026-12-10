import { spawnSync } from "node:child_process";
import { copyFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

/** Biome's command, as the repository has it. */
const BIOME = fileURLToPath(
  new URL("../../../node_modules/@biomejs/biome/bin/biome", import.meta.url),
);

/** Each probe: the lines of a file, and whether the plugin reports them. */
export type GritProbes = readonly (readonly [readonly string[], boolean])[];

/**
 * The probes a Biome grit plugin (`tools/biome/<name>.grit`) reports, by index (#2238, #1981):
 * linted in `folder` with only the plugin in its config, each probe in a function of its own after
 * `declarations`, which declare what the probes use.
 */
export function reportedProbes(
  plugin: string,
  probes: GritProbes,
  declarations: readonly string[],
  folder: string,
): number[] {
  copyFileSync(plugin, join(folder, basename(plugin)));
  writeFileSync(
    join(folder, "biome.json"),
    JSON.stringify({ root: true, plugins: [`./${basename(plugin)}`] }),
  );
  // Which probe each line of the file holds (from 1).
  const lines = [...declarations];
  const probeOfLine: (number | undefined)[] = [undefined, ...declarations.map(() => undefined)];
  for (const [index, [probe]] of probes.entries()) {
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
  const run = spawnSync(process.execPath, [BIOME, "lint", "--reporter=json", "probe.ts"], {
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

/** The indexes of the probes `probes` says a plugin reports. */
export const refusedProbes = (probes: GritProbes): number[] =>
  probes.flatMap(([, refused], index) => (refused ? [index] : []));
