// `pnpm scaffold panel` (#1985): a panel, its registration, story, test, strings and help topic,
// as an area, and the editor's test listing it. Imported as `@webforge/tools/scaffold/panel`.

import type { Names } from "@webforge/tools/lib/names";
import {
  areaExport,
  areaPlan,
  helpPlan,
  merge,
  type Plan,
  RENDERER,
  refuseKeys,
  type Scope,
  stringsPlan,
} from "@webforge/tools/scaffold/plan";

/** `pnpm scaffold panel`: a panel, its registration, story, test and strings, as an area. */
export function panelPlanFor(
  root: string,
  names: Names,
  folder: string,
  scope: Scope,
  today: string,
): Plan {
  const { pascal, camel, file, label } = names;
  const dir = `${RENDERER}/${folder}`;
  const keys = { title: `${camel}.panelTitle`, empty: `${camel}.panelEmpty` };
  refuseKeys(root, Object.values(keys));
  const register = `register${pascal}Panel`;
  const name = `${camel}PanelArea`;
  const body = areaExport(
    name,
    `${camel}Panel`,
    scope,
    `The ${label} panel.`,
    `({ panels, session }) => ${register}(panels, session)`,
  );
  const area = areaPlan(
    root,
    folder,
    scope,
    [[`./register-${file}-panel.js`, register]],
    body,
    name,
  );
  const strings = stringsPlan(root, folder, label, [
    `"${keys.title}": "${label}",`,
    // A site's name in running text takes T7's quotes, which `pnpm ui-strings` checks (#2378).
    `"${keys.empty}": "Nothing in “{site}” to show here yet.",`,
  ]);
  // Its area's page, and its own topic: the area has the area's name's.
  const help = helpPlan(root, names, today, `${camel}Panel`, folder);
  return {
    files: {
      [`${dir}/${pascal}Panel.tsx`]: [
        'import { t } from "@webforge/i18n";',
        'import type { EditorSession } from "../editor/editor-session.js";',
        'import { useDocument } from "../editor/use-document.js";',
        'import { HelpButton } from "../help/index.js";',
        "",
        `/** The ${label} panel: say in a sentence what it shows, and what it lets the person do. */`,
        `export function ${pascal}Panel({ session }: { readonly session: EditorSession }) {`,
        "  const site = useDocument(session, (doc) => doc.settings.general.name);",
        "  return (",
        '    <div className="flex items-start gap-2 p-3">',
        '      <p className="m-0 flex-1 text-sm text-muted-foreground">' +
          `{t("${keys.empty}", { site })}</p>`,
        `      <HelpButton topic="${camel}Panel" />`,
        "    </div>",
        "  );",
        "}",
        "",
      ].join("\n"),
      [`${dir}/register-${file}-panel.tsx`]: [
        'import { t } from "@webforge/i18n";',
        'import type { EditorSession } from "../editor/editor-session.js";',
        'import type { PanelRegistry } from "../shell/panels.js";',
        `import { ${pascal}Panel } from "./${pascal}Panel.js";`,
        "",
        `/** Adds the ${label} panel to the right column's bottom. Returns a function that removes it. */`,
        `export function ${register}(panels: PanelRegistry, session: EditorSession): () => void {`,
        `  function ${pascal}() {`,
        `    return <${pascal}Panel session={session} />;`,
        "  }",
        "  return panels.register({",
        `    id: "${camel}",`,
        '    slot: "right.bottom",',
        `    title: t("${keys.title}"),`,
        `    component: ${pascal},`,
        "  });",
        "}",
        "",
      ].join("\n"),
      [`${dir}/register-${file}-panel.stories.tsx`]: [
        'import type { Meta, StoryObj } from "@storybook/react-vite";',
        'import { panelStory } from "../testing/stories.js";',
        `import { ${register} } from "./register-${file}-panel.js";`,
        "",
        `// The ${label} panel as ${register} adds it.`,
        `const meta = { title: "Panels/Registered/${pascal}" } satisfies Meta;`,
        "export default meta;",
        "type Story = StoryObj<typeof meta>;",
        "",
        "/** As the area registers it, on a new site's starter page. */",
        `export const ${pascal}: Story = panelStory((panels, session) => ${register}(panels, session));`,
        "",
      ].join("\n"),
      [`${dir}/${pascal}Panel.test.tsx`]: [
        "// @vitest-environment happy-dom",
        'import { cleanup, render, screen } from "@testing-library/react";',
        'import { t } from "@webforge/i18n";',
        'import { afterEach, describe, expect, it } from "vitest";',
        'import { registriesForTest, sessionWith } from "../testing/fixtures.js";',
        `import { ${pascal}Panel } from "./${pascal}Panel.js";`,
        `import { ${register} } from "./register-${file}-panel.js";`,
        "",
        "afterEach(cleanup);",
        "",
        `describe("the ${label} panel", () => {`,
        `  it("is added to the right column's bottom, and removed again", () => {`,
        "    const { panels } = registriesForTest();",
        `    const remove = ${register}(panels, sessionWith());`,
        "",
        "    expect(panels.list()).toEqual([",
        `      expect.objectContaining({ id: "${camel}", slot: "right.bottom", title: t("${keys.title}") }),`,
        "    ]);",
        "    remove();",
        "    expect(panels.list()).toEqual([]);",
        "  });",
        "",
        '  it("says there is nothing to show yet", () => {',
        "    const session = sessionWith();",
        `    render(<${pascal}Panel session={session} />);`,
        "",
        "    const site = session.history.document.getState().settings.general.name;",
        `    expect(screen.getByText(t("${keys.empty}", { site }))).toBeTruthy();`,
        "  });",
        "});",
        "",
      ].join("\n"),
      ...area.files,
      ...strings.files,
      ...help.files,
    },
    edits: merge(
      merge(merge(area.edits, strings.edits), help.edits),
      // The editor's test lists its panels exactly, so one added by mistake fails it: this one
      // joins the list.
      scope === "editor" ? { [EDITOR_TEST]: [(text: string) => listEditorPanel(text, camel)] } : {},
    ),
    next: [
      `Fill in ${dir}/${pascal}Panel.tsx; its story shows it in Storybook (Panels/Registered/${pascal}).`,
      ...help.next,
    ],
  };
}

const EDITOR_TEST = `${RENDERER}/editor/Editor.test.tsx`;

/** The editor's test with panel `id` in the sorted list of panels it expects. */
export function listEditorPanel(text: string, id: string): string {
  const list = /(\.toSorted\(\),\s*\)\.toEqual\(\[)([^\]]*)(\]\);)/.exec(text);
  if (list === null) throw new Error("can't find the editor's list of panels");
  const ids = [...(list[2] ?? "").matchAll(/"([^"]+)"/g)].map(([, each]) => each ?? "");
  const listed = [...ids, id]
    .toSorted()
    .map((each) => `"${each}"`)
    .join(", ");
  return text.replace(list[0], `${list[1]}${listed}${list[3]}`);
}
