import { readFileSync } from "node:fs";
import { join } from "node:path";

// The site components' names and icons (#1753), for the check that no two share one and the
// scaffold that gives a new one its own. Imported as `@webforge/tools/lib/component-kinds`.

const CATALOGUE = "packages/site-components/src/catalogue-data.json";

/** A kind of section or element, or a preset of one, and its icon. */
export type ComponentKind = { readonly label: string; readonly icon: string };

/** The kinds in the catalogue at `root`, and their presets. */
export function componentKinds(root: string): ComponentKind[] {
  const { components } = JSON.parse(readFileSync(join(root, CATALOGUE), "utf8")) as {
    readonly components: Readonly<
      Record<string, ComponentKind & { readonly presets?: readonly ComponentKind[] }>
    >;
  };
  return Object.values(components).flatMap((kind) => [kind, ...(kind.presets ?? [])]);
}
