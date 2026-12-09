// Templates at the current site format (#1998): rewrites each `template.json` in
// `packages/templates/templates/` as the app reads it, its site migrated to the current format, so
// a template shows the shape its components' props have today and is read without a migration. A
// test in the templates package fails when one falls behind.
//
// Usage, after a change to the site format (a new migration in `packages/model/src/migrations.ts`):
//   pnpm templates-upgrade
//
// Run it through `pnpm templates-upgrade`, never with node directly: the root script imports
// `./tools/src/ts-imports.ts` for the packages' relative imports, and formats the files with Biome
// afterwards, which this file doesn't. A second run changes nothing.

import { upgradeTemplates } from "@webforge/templates/node";

if (import.meta.main) {
  const changed = upgradeTemplates();
  console.log(
    changed.length === 0
      ? "Every template is at the current site format."
      : `Rewritten at the current site format: ${changed.join(", ")}.`,
  );
}
