import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// Lucide's icons by name, from the two packages the app has (#1753), for the scripts that read
// icons' names. Imported as `@webforge/tools/lib/lucide`.

/** The app's packages: it has both of Lucide's, so tools needs neither of its own. */
const fromApp = createRequire(join(import.meta.dirname, "../../../apps/desktop/package.json"));

/** `chart-column` as `lucide-react` exports it: `ChartColumnIcon`. */
const exportOf = (name: string): string =>
  `${name
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("")}Icon`;

/** The current name of every icon Lucide has ("megaphone"), as a component's `icon` names it. */
export function lucideNames(): ReadonlySet<string> {
  const nodes: unknown = fromApp("lucide-static/icon-nodes.json");
  if (typeof nodes !== "object" || nodes === null) throw new Error("Can't read Lucide's icons");
  return new Set(Object.keys(nodes));
}

/**
 * The current name of the icon `lucide-react` exports as each name, old names included
 * (`HistoryIcon` is `rotate-ccw-clock`): Lucide exports one drawing under each of its names.
 */
export async function lucideExports(): Promise<ReadonlyMap<string, string>> {
  const path = pathToFileURL(fromApp.resolve("lucide-react")).href;
  const library = (await import(path)) as Readonly<Record<string, unknown>>;
  const names = new Map([...lucideNames()].map((name) => [library[exportOf(name)], name]));
  return new Map(
    Object.entries(library).flatMap(([exported, drawing]) => {
      const name = names.get(drawing);
      return name === undefined || drawing === undefined ? [] : [[exported, name] as const];
    }),
  );
}
