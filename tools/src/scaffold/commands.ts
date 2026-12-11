// `pnpm scaffold commands` (#1985): a command, its registration, test and strings, as an area.
// Imported as `@webforge/tools/scaffold/commands`.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Names } from "@webforge/tools/lib/names";
import { addEntry } from "@webforge/tools/lib/text-edits";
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

/** Every command's id (#2002), which a new command's goes in. */
const COMMAND_IDS_FILE = "apps/desktop/src/shared/command-ids.ts";
/** The usage summary's commands, which a new one isn't counted among until decided (BD-1). */
const USAGE_FILE = "apps/desktop/src/shared/usage.ts";

/**
 * `pnpm scaffold commands`: a command, its registration, test and strings, as an area. Its id goes
 * in `COMMAND_IDS` (#2002), and in the usage summary's `UNCOUNTED`: counting it is the product
 * owner's decision (BD-1).
 */
export function commandsPlanFor(root: string, names: Names, folder: string, scope: Scope): Plan {
  const { pascal, camel, file, label } = names;
  const dir = `${RENDERER}/${folder}`;
  const key = `command.${camel}`;
  refuseKeys(root, [key]);
  const register = `register${pascal}Commands`;
  const id = `${camelOf(folder)}.${camel}`;
  if (readFileSync(join(root, COMMAND_IDS_FILE), "utf8").includes(`\n  ${camel}: "`)) {
    throw new Error(`COMMAND_IDS has ${camel} already: name the command another way`);
  }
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
        'import { COMMAND_IDS } from "../shell/command-ids.js";',
        'import type { CommandRegistry } from "../shell/commands.js";',
        "",
        "/**",
        ` * Registers ${label} in the command box: say what it does (docs/extending.md). A change to the`,
        ' * site goes through `session.history` as one undo step with a label ("Changed …"); a menu, a',
        " * shortcut or `enabled` go in the command too. Returns a function that removes it.",
        " */",
        `export function ${register}(registry: CommandRegistry, session: EditorSession): () => void {`,
        "  return registry.register({",
        `    id: COMMAND_IDS.${camel},`,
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
        'import { COMMAND_IDS } from "../shell/command-ids.js";',
        'import { registriesForTest, sessionWith } from "../testing/fixtures.js";',
        `import { ${register} } from "./${file}-commands.js";`,
        "",
        `describe("${label}", () => {`,
        '  it("is in the command box while it is registered", () => {',
        "    const { commands } = registriesForTest();",
        `    const remove = ${register}(commands, sessionWith());`,
        "",
        `    expect(commands.get(COMMAND_IDS.${camel})?.label).toBe(t("${key}"));`,
        "    remove();",
        `    expect(commands.get(COMMAND_IDS.${camel})).toBeUndefined();`,
        "  });",
        "});",
        "",
      ].join("\n"),
      ...area.files,
      ...strings.files,
    },
    edits: merge(merge(area.edits, strings.edits), {
      [COMMAND_IDS_FILE]: [
        (text: string) =>
          addEntry(
            text,
            "export const COMMAND_IDS = {",
            "\n} as const;",
            `// ${label} (pnpm scaffold commands).\n  ${camel}: "${id}",`,
          ),
      ],
      [USAGE_FILE]: [
        (text: string) =>
          addEntry(
            text,
            "const UNCOUNTED",
            "\n]);",
            `// ${label}: not counted until the product owner decides (BD-1).\n  COMMAND_IDS.${camel},`,
          ),
      ],
    }),
    next: [
      `Fill in ${dir}/${file}-commands.ts: what ${label} does, and its test.`,
      `The usage summary doesn't count ${label} (UNCOUNTED in ${USAGE_FILE}): counting it is the product owner's decision (BD-1).`,
    ],
  };
}
