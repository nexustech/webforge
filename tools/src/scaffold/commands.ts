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
/** Where Help › Diagnostics… names a command's area (#1447). */
const DIAGNOSTICS_STRINGS = "packages/i18n/src/en/help.ts";
const AREA_NAMES = '  "diagnostics.name.commandArea.';

/**
 * Help › Diagnostics…'s words for a command of the area in `folder`: "A Bookings command". "An"
 * before a vowel, by its letter only, so a name such as "An Uploads command" needs rewording.
 */
function areaWords(folder: string): string {
  const words = folder.replaceAll("-", " ");
  const area = `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
  return `${/^[aeiou]/i.test(area) ? "An" : "A"} ${area} command`;
}

/**
 * Help › Diagnostics…'s name `words` for the area `prefix` of a command's id, which its strings
 * lack (#2382): a command it can't find registered (Advanced mode's, another version's) is named by
 * its area, or it shows as one this version doesn't list.
 */
function nameArea(text: string, prefix: string, words: string): string {
  const last = text.lastIndexOf(AREA_NAMES);
  if (last === -1) throw new Error("can't find the command areas' names");
  const end = text.indexOf("\n", last) + 1;
  return `${text.slice(0, end)}${AREA_NAMES}${prefix}": "${words}",\n${text.slice(end)}`;
}

/**
 * `pnpm scaffold commands`: a command, its registration, test and strings, as an area. Its id goes
 * in `COMMAND_IDS` (#2002), so the usage summary counts it, as it does every command (BD-1).
 */
export function commandsPlanFor(root: string, names: Names, folder: string, scope: Scope): Plan {
  const { pascal, camel, file, label } = names;
  const dir = `${RENDERER}/${folder}`;
  const key = `command.${camel}`;
  refuseKeys(root, [key]);
  const register = `register${pascal}Commands`;
  const prefix = camelOf(folder);
  const id = `${prefix}.${camel}`;
  const ids = readFileSync(join(root, COMMAND_IDS_FILE), "utf8");
  const named = readFileSync(join(root, DIAGNOSTICS_STRINGS), "utf8").includes(
    `${AREA_NAMES}${prefix}"`,
  );
  const words = areaWords(folder);
  if (ids.includes(`\n  ${camel}: "`)) {
    throw new Error(`COMMAND_IDS has ${camel} already: name the command another way`);
  }
  // A command's id is its own: a new one can't take one there is (`site.open`).
  if (ids.includes(`: "${id}",`)) {
    throw new Error(`COMMAND_IDS has the id ${id} already: name the command another way`);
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
      // Only for an area Diagnostics doesn't name yet, so another command in it changes nothing.
      ...(named
        ? {}
        : { [DIAGNOSTICS_STRINGS]: [(text: string) => nameArea(text, prefix, words)] }),
    }),
    next: [
      `Fill in ${dir}/${file}-commands.ts: what ${label} does, and its test.`,
      ...(named
        ? []
        : [
            `Check Help › Diagnostics…'s name for its area in i18n/en/help.ts reads right: "${words}".`,
          ]),
    ],
  };
}
