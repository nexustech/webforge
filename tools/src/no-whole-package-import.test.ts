import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { tempDirForFile } from "@webforge/test-utils/vitest";
import { pluginDiagnostics } from "@webforge/tools/lib/biome-plugin";
import { describe, expect, it } from "vitest";
import { type GritProbes, refusedProbes, reportedProbes } from "./lib/grit-probes.test-helper.js";

// Timeouts (#1052): the test runs Biome with the plugin over its probes, seconds alone and several
// times that on a busy machine, so it sets its own timeout.

const plugin = fileURLToPath(new URL("../biome/no-whole-package-import.grit", import.meta.url));

/** Each probe: the lines of a function, and whether the plugin refuses them. */
const PROBES: GritProbes = [
  // A package's dynamic import that names what it takes.
  [['const { publisherFor } = await import("@webforge/publish");'], false],
  [['const { a, b: c } = await import("@webforge/publish/light");'], false],
  [['const rules = await import("@webforge/site-check").then(({ A }) => A.length);'], false],
  [
    [
      "const [one, two] = await Promise.all([",
      '  import("@webforge/site-check").then(({ A }) => A),',
      '  import("@webforge/commands").then(({ B }) => B),',
      "]);",
    ],
    false,
  ],
  // One that takes the whole package: awaited alone, kept, returned, passed on or used whole.
  [['await import("@webforge/publish");'], true],
  [['const publishing = await import("@webforge/publish");'], true],
  [['const load = () => import("@webforge/publish");'], true],
  [['return import("@webforge/site-check");'], true],
  [['const [all] = await Promise.all([import("@webforge/commands")]);'], true],
  [['const a = await import("@webforge/publish").then((m) => m.a);'], true],
  [["const m = await import('@webforge/publish');"], true],
  // Another module, and a type.
  [['const { readFile } = await import("node:fs/promises");'], false],
  [['const local = await import("./local.js");'], false],
  [['const t: typeof import("@webforge/publish") | undefined = undefined;'], false],
  // One that must, saying why on the line before.
  [
    [
      "// biome-ignore lint/plugin/no-whole-package-import: the probe's reason",
      'await import("@webforge/publish");',
    ],
    false,
  ],
];

const folder = tempDirForFile("no-whole-package-import-");

describe("the Biome plugin refusing an import of a whole package (#1994)", () => {
  it("refuses a dynamic import that doesn't name what it takes, and leaves the rest", () => {
    expect(reportedProbes(plugin, PROBES, [], folder)).toEqual(refusedProbes(PROBES));
  }, 30_000);

  it("refuses a namespace import of a package, and leaves named ones and other modules", () => {
    reportedProbes(plugin, [], [], folder);
    writeFileSync(
      join(folder, "imports.ts"),
      [
        'import * as publish from "@webforge/publish";',
        'import { publisherFor } from "@webforge/publish";',
        'import * as path from "node:path";',
        "import * as schema from '@webforge/site-components/schema';",
        "export { publish, publisherFor, path, schema };",
        "",
      ].join("\n"),
    );
    expect(pluginDiagnostics(["imports.ts"], folder).map(({ line }) => line)).toEqual([1, 4]);
  }, 30_000);
});
