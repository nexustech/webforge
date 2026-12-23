// `pnpm scaffold field-kind` (#1985): a kind of field, in every place a kind touches. Imported as
// `@webforge/tools/scaffold/field-kind`.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Names } from "@webforge/tools/lib/names";
import { addEntry, addImport, insertAfter, insertBefore } from "@webforge/tools/lib/text-edits";
import { type Plan, RENDERER } from "@webforge/tools/scaffold/plan";

const FIELDS = `${RENDERER}/fields`;

/**
 * `pnpm scaffold field-kind`: a kind of field storing a string, drawn by the app as a text box, in
 * all nine places a kind touches (renderer/fields/field-kinds.ts). Then make it store and draw
 * what it should.
 */
export function fieldKindPlanFor(root: string, names: Names): Plan {
  const { pascal, camel: kind, label } = names;
  const schema = "packages/site-components/src/schema.ts";
  if (readFileSync(join(root, schema), "utf8").includes(`readonly kind: "${kind}"`)) {
    throw new Error(`FieldDef has a "${kind}" kind already: pick another name`);
  }
  const dir = `${FIELDS}/${kind}`;
  const story = `Edit/Fields/${pascal}`;
  return {
    files: {
      [`${dir}/${pascal}Field.tsx`]: [
        'import { type FieldRendererProps, Input } from "@webforge/editor-ui";',
        "",
        `/** The Edit panel's ${label.toLowerCase()} field: say in a sentence what it lets the person set. */`,
        `export function ${pascal}Field({`,
        "  id,",
        "  labelId,",
        "  helpId,",
        "  disabled,",
        "  value,",
        "  onChange,",
        "  onCommit,",
        `}: FieldRendererProps<"${kind}">) {`,
        "  return (",
        "    <Input",
        "      id={id}",
        "      aria-labelledby={labelId}",
        "      aria-describedby={helpId}",
        "      disabled={disabled}",
        '      value={typeof value === "string" ? value : ""}',
        "      onChange={(event) => onChange(event.target.value)}",
        "      onBlur={onCommit}",
        "    />",
        "  );",
        "}",
        "",
      ].join("\n"),
      [`${dir}/field.ts`]: [
        'import type { FieldRenderer } from "@webforge/editor-ui";',
        `import { ${pascal}Field } from "./${pascal}Field.js";`,
        "",
        `/** The Edit panel's ${label.toLowerCase()} fields. */`,
        `export const ${kind}Field = (): FieldRenderer<"${kind}"> => ${pascal}Field;`,
        "",
      ].join("\n"),
      [`${dir}/${pascal}Field.stories.tsx`]: [
        'import type { Meta, StoryObj } from "@storybook/react-vite";',
        `import { ${pascal}Field } from "./${pascal}Field.js";`,
        "",
        `// The Edit panel's ${label.toLowerCase()} field.`,
        "",
        "const meta = {",
        `  title: "${story}",`,
        `  component: ${pascal}Field,`,
        "  args: {",
        `    id: "field-${kind}",`,
        `    labelId: "field-${kind}-label",`,
        `    field: { kind: "${kind}", label: "${label}" },`,
        "    value: undefined,",
        "    onChange: () => undefined,",
        "    onCommit: () => undefined,",
        "  },",
        "  // As in the Edit panel: its label above, in the right column's width.",
        "  render: (args) => (",
        '    <div className="flex w-60 flex-col gap-1 border border-border-strong bg-panel p-2">',
        `      <span id="field-${kind}-label" className="text-xs text-muted-foreground">`,
        `        ${label}`,
        "      </span>",
        `      <${pascal}Field {...args} />`,
        "    </div>",
        "  ),",
        `} satisfies Meta<typeof ${pascal}Field>;`,
        "",
        "export default meta;",
        "type Story = StoryObj<typeof meta>;",
        "",
        "/** Nothing set yet. */",
        "export const Empty: Story = {};",
        "",
        "/** Filled in. */",
        `export const Filled: Story = { args: { value: "${label}" } };`,
        "",
      ].join("\n"),
      [`${dir}/${pascal}Field.test.tsx`]: [
        "// @vitest-environment happy-dom",
        'import { cleanup, fireEvent, render, screen } from "@testing-library/react";',
        'import { afterEach, describe, expect, it, vi } from "vitest";',
        `import { ${pascal}Field } from "./${pascal}Field.js";`,
        "",
        "afterEach(cleanup);",
        "",
        `describe("${pascal}Field", () => {`,
        '  it("reports what is typed, and that the person is done", () => {',
        "    const onChange = vi.fn();",
        "    const onCommit = vi.fn();",
        "    render(",
        "      <>",
        `        <span id="label">${label}</span>`,
        `        <${pascal}Field`,
        `          id="field"`,
        `          labelId="label"`,
        `          field={{ kind: "${kind}", label: "${label}" }}`,
        "          value={undefined}",
        "          onChange={onChange}",
        "          onCommit={onCommit}",
        "        />",
        "      </>,",
        "    );",
        "",
        `    const box = screen.getByRole("textbox", { name: "${label}" });`,
        '    fireEvent.change(box, { target: { value: "new" } });',
        "    fireEvent.blur(box);",
        "",
        '    expect(onChange).toHaveBeenCalledWith("new");',
        "    expect(onCommit).toHaveBeenCalledOnce();",
        "  });",
        "});",
        "",
      ].join("\n"),
    },
    edits: {
      // 1. What it is, stores and gives render (a string, until it's something else).
      [schema]: [
        (text) =>
          insertAfter(
            text,
            "      readonly button?: string;\n    }\n",
            `  /** ${label}: say what it stores. */\n  | { readonly kind: "${kind}"; readonly label: string }\n`,
          ),
        (text) =>
          insertBefore(
            text,
            ': Field extends { readonly kind: "list" }',
            `: Field extends { readonly kind: "${kind}" }\n ? string\n `,
          ),
      ],
      // 1. And what it may hold (#667): a string, like a text field. Its own, before rich text's,
      // whose description is about links in HTML (#1374).
      "packages/site-components/src/field-values.ts": [
        (text) => insertBefore(text, '        | "code";\n', `        | "${kind}"\n`),
        (text) =>
          insertBefore(
            text,
            '      case "richtext":\n',
            `      case "${kind}":\n        return z.string().max(MAX_TEXT_LENGTH);\n`,
          ),
      ],
      // 2. How render reads it.
      "packages/site-components/src/define.ts": [
        (text) =>
          insertBefore(
            text,
            '      case "link": {',
            `      case "${kind}":\n        return typeof value === "string" ? value : typeof fallback === "string" ? fallback : "";\n`,
          ),
      ],
      // 3. Its Puck field: one the Edit panel edits.
      "packages/engine/src/puck/config.tsx": [
        (text) => insertAfter(text, '    case "media":\n', `    case "${kind}":\n`),
      ],
      "packages/engine/src/puck/config.test.tsx": [
        (text) =>
          insertBefore(
            text,
            '      list: { kind: "list"',
            `      ${kind}: { kind: "${kind}", label: "${label}" },\n`,
          ),
      ],
      // 4. What its renderer needs.
      "packages/editor-ui/src/components/edit/field-spec.ts": [
        (text) =>
          insertBefore(
            text,
            "\n};",
            `\n  /** Drawn by the app: ${label.toLowerCase()} (fields/${kind}/). */\n  readonly ${kind}: Nothing;`,
            text.indexOf("type FieldSpecs = {"),
          ),
      ],
      // 5. Its renderer, listed.
      [`${FIELDS}/field-renderers.ts`]: [
        (text) => addImport(text, `./${kind}/field.js`, `${kind}Field`),
        (text) =>
          insertBefore(
            text,
            "  };\n}",
            `    ${kind}: ${kind}Field(),\n`,
            text.indexOf("export function fieldRenderers"),
          ),
      ],
      // 6. The Edit panel's spec for it.
      [`${RENDERER}/editor/editing/edit-panel-fields.ts`]: [
        (text) =>
          insertBefore(
            text,
            '    case "list":\n    case "richtext":\n    case "slot":\n      return undefined;',
            `    case "${kind}":\n      return { kind: "${kind}", label };\n`,
          ),
      ],
      // 7. The kind in the list, with its story.
      [`${FIELDS}/field-kinds.ts`]: [
        (text) =>
          insertBefore(
            text,
            '  list: { editPanel: "list"',
            `  ${kind}: { editPanel: "${kind}", story: "${story}" },\n`,
          ),
      ],
      // 4, still: the form engine's story shows a field of every kind (#979).
      "packages/editor-ui/src/components/form/form-engine.stories.tsx": [
        (text) =>
          insertBefore(
            text,
            "} satisfies { readonly [K in FieldKind]",
            `  ${kind}: { kind: "${kind}", name: "${kind}", label: "${names.label}" },\n`,
          ),
      ],
      // 8 and 9. Whether a form checks it key by key (#1756), and may mark it optional (#1757).
      // Every kind says which; a text box's value is typed and can be left empty, as text's is.
      "packages/editor-ui/src/components/form/form-engine.tsx": [
        (text) =>
          addEntry(
            text,
            "const TYPED: Readonly<Record<FieldKind, boolean>> = {",
            "\n};",
            `${kind}: true,`,
          ),
      ],
      "packages/editor-ui/src/components/form/use-form.ts": [
        (text) =>
          addEntry(
            text,
            "const EMPTIABLE: Readonly<Record<FieldKind, boolean>> = {",
            "\n};",
            `${kind}: true,`,
          ),
      ],
      // 11. Whether it holds a file: a string doesn't (#979). One that does gives a value there.
      [`${RENDERER}/media/field-kind-files.test.ts`]: [
        (text) =>
          addEntry(text, "const HOLDING_A_FILE = {", "} as const satisfies", `${kind}: null,`),
      ],
    },
    next: [
      `The "${kind}" kind stores a string and is drawn as a text box. Make it what it should be:`,
      "what it stores (schema.ts's StoredOne, define.ts's valueReader, field-values.ts's fieldValueSchema),",
      `what its renderer needs (field-spec.ts) and how it draws (${dir}/${pascal}Field.tsx).`,
      "It's true in form-engine.tsx's TYPED and use-form.ts's EMPTIABLE, as text is: make it false",
      "in TYPED if it isn't typed into, and in EMPTIABLE if it can't be left empty.",
      "Then the rest of field-kinds.ts's checklist, as it needs them: its Edit panel group, a file it",
      "holds (field-kind-files.test.ts lists it as holding none), the export, the model.",
    ],
  };
}
