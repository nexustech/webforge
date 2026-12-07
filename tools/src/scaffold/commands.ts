// `pnpm scaffold commands` (#1985): a command, its registration, test and strings, as an area.
// Imported as `@webforge/tools/scaffold/commands`.

import type { Names } from "@webforge/tools/lib/names";
import {
  areaExport,
  areaPlan,
  camelOf,
  merge,
  type Plan,
  RENDERER,
  refuseKeys,
  type Scope,
  stringsPlan,
} from "@webforge/tools/scaffold/plan";

/** `pnpm scaffold commands`: a command, its registration, test and strings, as an area. */
export function commandsPlanFor(root: string, names: Names, folder: string, scope: Scope): Plan {
  const { pascal, camel, file, label } = names;
  const dir = `${RENDERER}/${folder}`;
  const key = `command.${camel}`;
  refuseKeys(root, [key]);
  const register = `register${pascal}Commands`;
  const id = `${camelOf(folder)}.${camel}`;
  const name = `${camel}CommandsArea`;
  const body = areaExport(
    name,
    `${camel}Commands`,
    scope,
    `${label}, in the command box.`,
    `({ commands, session }) => ${register}(commands, session)`,
  );
  const area = areaPlan(root, folder, scope, [[`./${file}-commands.js`, register]], body, name);
  const strings = stringsPlan(root, folder, label, [`"${key}": "${label}",`]);
  return {
    files: {
      [`${dir}/${file}-commands.ts`]: [
        'import { t } from "@webforge/i18n";',
        'import type { EditorSession } from "../editor/editor-session.js";',
        'import type { CommandRegistry } from "../shell/commands.js";',
        "",
        "/**",
        ` * Registers ${label} in the command box: say what it does (docs/extending.md). A change to the`,
        ' * site goes through `session.history` as one undo step with a label ("Changed …"); a menu, a',
        " * shortcut or `enabled` go in the command too. Returns a function that removes it.",
        " */",
        `export function ${register}(registry: CommandRegistry, session: EditorSession): () => void {`,
        "  return registry.register({",
        `    id: "${id}",`,
        `    label: t("${key}"),`,
        "    // What it does; until it's filled in, it shows the home page.",
        "    run: () => session.showPage(session.history.document.getState().homePageId),",
        "  });",
        "}",
        "",
      ].join("\n"),
      [`${dir}/${file}-commands.test.ts`]: [
        'import { t } from "@webforge/i18n";',
        'import { describe, expect, it } from "vitest";',
        'import { registriesForTest, sessionWith } from "../testing/fixtures.js";',
        `import { ${register} } from "./${file}-commands.js";`,
        "",
        `describe("${label}", () => {`,
        '  it("is in the command box while it is registered", () => {',
        "    const { commands } = registriesForTest();",
        `    const remove = ${register}(commands, sessionWith());`,
        "",
        `    expect(commands.get("${id}")?.label).toBe(t("${key}"));`,
        "    remove();",
        `    expect(commands.get("${id}")).toBeUndefined();`,
        "  });",
        "});",
        "",
      ].join("\n"),
      ...area.files,
      ...strings.files,
    },
    edits: merge(area.edits, strings.edits),
    next: [`Fill in ${dir}/${file}-commands.ts: what ${label} does, and its test.`],
  };
}
