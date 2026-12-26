import { copyFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { pluginDiagnostics } from "@webforge/tools/lib/biome-plugin";

/** Each probe: the lines of a file, and whether the plugin reports them. */
export type GritProbes = readonly (readonly [readonly string[], boolean])[];

/**
 * The probes a Biome grit plugin (`tools/biome/<name>.grit`) reports, by index (#2238, #1981):
 * linted in `folder` with only the plugin in its config, each probe in a function of its own after
 * `declarations`, which declare what the probes use. `file` is `probe.tsx` for probes of JSX.
 */
export function reportedProbes(
  plugin: string,
  probes: GritProbes,
  declarations: readonly string[],
  folder: string,
  file: "probe.ts" | "probe.tsx" = "probe.ts",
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
  writeFileSync(join(folder, file), `${lines.join("\n")}\n`);
  return (
    pluginDiagnostics([file], folder)
      .map((diagnostic) => probeOfLine[diagnostic.line] ?? -1)
      // In the file's order: Biome's report orders a plugin's errors otherwise than its warnings.
      .sort((a, b) => a - b)
  );
}

/** The indexes of the probes `probes` says a plugin reports. */
export const refusedProbes = (probes: GritProbes): number[] =>
  probes.flatMap(([, refused], index) => (refused ? [index] : []));
