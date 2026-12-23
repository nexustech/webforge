import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { tempDirForFile } from "@webforge/test-utils/vitest";
import { pluginDiagnostics } from "@webforge/tools/lib/biome-plugin";
import { describe, expect, it } from "vitest";
import { type GritProbes, refusedProbes, reportedProbes } from "./lib/grit-probes.test-helper.js";

// Timeouts (#1052): the test runs Biome with the plugin over its probes, seconds alone and several
// times that on a busy machine, so it sets its own timeout.

const plugin = fileURLToPath(new URL("../biome/no-fixed-component-list.grit", import.meta.url));

/** Each probe: the lines of a function, and whether the plugin refuses them. */
const PROBES: GritProbes = [
  // A dynamic import that takes the fixed list, either way it's written.
  [['const { CATALOGUE } = await import("@webforge/site-components/catalogue-data");'], true],
  [['const { siteLibrary: all } = await import("@webforge/site-components");'], true],
  [
    [
      'const list = await import("@webforge/site-components/catalogue-data").then(',
      "  ({ CATALOGUE }) => CATALOGUE,",
      ");",
    ],
    true,
  ],
  [['var { siteLibrary } = await import("@webforge/site-components");'], true],
  [['const list = (await import("@webforge/site-components/catalogue-data")).CATALOGUE;'], true],
  [
    [
      'const list = await import("@webforge/site-components/catalogue-data").then(',
      "  (m) => m.CATALOGUE,",
      ");",
    ],
    true,
  ],
  // The whole module, which could read it through `m.` unseen.
  [['const m = await import("@webforge/site-components");'], true],
  // What else the package has, and the same names from another module.
  [['const draw = await import("@webforge/site-components").then((m) => m.renderPage);'], false],
  [['const draw = (await import("@webforge/site-components")).renderPage;'], false],
  [['const { renderPage } = await import("@webforge/site-components");'], false],
  [['const { CATALOGUE } = await import("./my-catalogue.js");'], false],
  // One that keeps the fixed list on purpose, saying why on the line before.
  [
    [
      "// biome-ignore lint/plugin/no-fixed-component-list: the probe's reason",
      'const { CATALOGUE } = await import("@webforge/site-components/catalogue-data");',
    ],
    false,
  ],
];

const folder = tempDirForFile("no-fixed-component-list-");

describe("the Biome plugin refusing Webforge's fixed list of components (#2158)", () => {
  it("refuses a dynamic import that takes it, and leaves the rest", () => {
    expect(reportedProbes(plugin, PROBES, [], folder)).toEqual(refusedProbes(PROBES));
  }, 30_000);

  it("refuses a static import or re-export that names it, renamed too, or takes the whole module, and leaves the package's other names", () => {
    reportedProbes(plugin, [], [], folder);
    writeFileSync(
      join(folder, "imports.ts"),
      [
        'import { siteLibrary } from "@webforge/site-components";',
        'import { renderPage, type ComponentLibrary } from "@webforge/site-components";',
        "import { CATALOGUE as fixed } from '@webforge/site-components/catalogue-data';",
        'import { CATALOGUE } from "./elsewhere.js";',
        'import * as whole from "@webforge/site-components";',
        'export { siteLibrary as again } from "@webforge/site-components";',
        "// biome-ignore lint/plugin/no-fixed-component-list: the probe's reason",
        'import { siteLibrary as kept } from "@webforge/site-components";',
        "export { siteLibrary, renderPage, fixed, CATALOGUE, kept, whole };",
        "export type { ComponentLibrary };",
        "",
      ].join("\n"),
    );
    expect(pluginDiagnostics(["imports.ts"], folder).map(({ line }) => line)).toEqual([1, 3, 5, 6]);
  }, 30_000);
});
