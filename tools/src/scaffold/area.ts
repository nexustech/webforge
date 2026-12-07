// `pnpm scaffold area` (#1985): a new renderer folder, its area listed, its strings and its help
// page. Imported as `@webforge/tools/scaffold/area`.

import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Names } from "@webforge/tools/lib/names";
import {
  areaExport,
  areaPlan,
  helpPlan,
  LIST,
  type Plan,
  RENDERER,
  type Scope,
  stringsPlan,
} from "@webforge/tools/scaffold/plan";

/** `pnpm scaffold area`: a new renderer folder, its area listed, and its strings. */
export function areaPlanFor(root: string, names: Names, scope: Scope, today: string): Plan {
  const folder = names.file;
  if (existsSync(join(root, RENDERER, folder)))
    throw new Error(`${RENDERER}/${folder} exists already: pick another name`);
  const name = `${names.camel}Area`;
  const body = areaExport(
    name,
    names.camel,
    scope,
    `The ${names.label} area: say what it adds to the editor (docs/extending.md).`,
    "() => {\n    // Register what the area adds (panels, commands, toolbars), and return how to remove it.\n    return () => undefined;\n  }",
  );
  const area = areaPlan(root, folder, scope, [], body, name);
  const strings = stringsPlan(root, folder, names.label, []);
  const help = helpPlan(root, names, today, names.camel);
  return {
    files: {
      ...area.files,
      [`${RENDERER}/${folder}/area.test.ts`]: areaTestFile(names, scope),
      ...strings.files,
      ...help.files,
    },
    edits: { ...area.edits, ...strings.edits, ...help.edits },
    next: [
      ...help.next,
      `Say what the ${names.label} area adds, then register it in ${RENDERER}/${folder}/area.ts,`,
      `or add its parts: pnpm scaffold panel|commands <Name> --area ${folder}${scope === "window" ? " --window" : ""}.`,
    ],
  };
}

function areaTestFile(names: Names, scope: Scope): string {
  return [
    'import { describe, expect, it } from "vitest";',
    `import { ${LIST[scope]} } from "../areas.js";`,
    `import { ${names.camel}Area } from "./area.js";`,
    "",
    `describe("the ${names.label} area", () => {`,
    '  it("is listed in the composition root", () => {',
    `    expect(${LIST[scope]}).toContain(${names.camel}Area);`,
    "  });",
    "});",
    "",
  ].join("\n");
}
