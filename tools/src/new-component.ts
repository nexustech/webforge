// New site component scaffold (2.19): writes a component family's module, story, test and
// strings, registers the family with the catalogue and the strings, gives it a heading on a help
// page and regenerates the catalogue's data. What it writes passes `pnpm check` and renders in
// Storybook as it is; then fill it in (docs/components.md).
//
// Usage:
//   pnpm new-component <Name> --place section|element|child --help-page <page> --icon <icon> [--category <name>]
//
//   <Name>        the component type, in PascalCase, stored in every site file: never renamed later
//   --place       a page band (section), something inside one (element), or an item of another's
//                 repeating list (child)
//   --help-page   the page in docs/help that explains it, such as sections or elements (HP-4)
//   --icon        the Lucide icon it is known by in the Add panel and Layers, such as megaphone, by
//                 its current name at lucide.dev/icons; no other component's (#1753)
//   --category    the Add panel's group it joins, one there is already, such as text or media
//                 (`category.text`); a section's or an element's, not a child's (#979)
//
// This file has no relative imports so Node can run it directly with type stripping.

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { optionIn } from "@webforge/tools/lib/args";
import { lucideNames } from "@webforge/tools/lib/lucide";
import { type Names, namesOf } from "@webforge/tools/lib/names";
import { formatWritten } from "@webforge/tools/lib/run";
import { addEntry, addImportLine } from "@webforge/tools/lib/text-edits";

/** Where a component goes: see `ComponentPlace` in site-components. */
export type Place = "section" | "element" | "child";

/** What a component's name is: in the refusal of one that isn't PascalCase. */
const COMPONENT_TYPE = { what: "a component type", example: "PriceList" } as const;

/** The content width a new section starts at, which content-width.test.tsx lists (#2381). */
const SECTION_WIDTH = "narrow";

/** The strings key of a component's name: `section.priceList`, `element.priceList`. */
function labelKey(names: Names, place: Place): string {
  return `${place === "section" ? "section" : "element"}.${names.camel}`;
}

/** The family's strings file: its name and its starter text. Its Add-panel group is another's. */
export function stringsFile(names: Names, place: Place): string {
  const lines = [
    "/**",
    ` * The ${names.file} family (\`catalogue/${names.file}.tsx\`): the ${names.label}.`,
    " */",
    `export const ${names.camel} = {`,
    `  "${labelKey(names, place)}": "${names.label}",`,
    ...(place === "section" ? [`  "starter.${names.camel}Title": "${names.label}",`] : []),
    `  "starter.${names.camel}Text": "Say what this ${names.label.toLowerCase()} shows.",`,
    "} as const;",
    "",
  ];
  return lines.join("\n");
}

/**
 * The family's module: the component, defined by its place, drawn with the primitives; a section or
 * an element in the Add panel's `category` (`text`, for `category.text`).
 */
export function moduleFile(names: Names, place: Place, icon: string, category = ""): string {
  const { camel, file, pascal } = names;
  const doc = `/** The ${names.label}. Say in a sentence what it shows, and how (docs/components.md). */`;
  const family = [
    "",
    `/** The ${names.label} family. */`,
    `export const ${camel}Components: Readonly<Record<string, ComponentDef>> = {`,
    `  ${pascal}: ${camel},`,
    "};",
    "",
  ];
  if (place === "section") {
    return [
      'import { t } from "@webforge/i18n/components";',
      'import { contentWidthClass, defineSection, TEXT_FIELD, TITLE_FIELD } from "../frame.js";',
      'import type { ComponentDef } from "../component-def.js";',
      'import { SectionHeader } from "../typography.js";',
      "",
      doc,
      `const ${camel} = defineSection({`,
      `  label: t("${labelKey(names, place)}"),`,
      `  icon: "${icon}",`,
      `  name: "${file}",`,
      `  category: t("category.${category}"),`,
      "  fields: {",
      "    title: TITLE_FIELD,",
      "    text: TEXT_FIELD,",
      "  },",
      "  defaults: {",
      `    title: t("starter.${camel}Title"),`,
      `    text: \`<p>\${t("starter.${camel}Text")}</p>\`,`,
      `    contentWidth: "${SECTION_WIDTH}",`,
      "  },",
      '  // Its background: the page\'s, as a section has without this line; `() => ""` for none.',
      '  frame: () => "bg-base-100",',
      "  render: ({ values }) => (",
      `    <div className={\`mx-auto \${contentWidthClass(values.contentWidth)}\`}>`,
      "      <SectionHeader title={values.title} text={values.text} bare />",
      "    </div>",
      "  ),",
      "});",
      ...family,
    ].join("\n");
  }
  if (place === "element") {
    return [
      'import { t } from "@webforge/i18n/components";',
      'import { defineComponent } from "../define.js";',
      'import { MARGIN_FIELD, marginClasses, TEXT_FIELD } from "../frame.js";',
      'import type { ComponentDef } from "../component-def.js";',
      'import { BodyText } from "../typography.js";',
      "",
      doc,
      `const ${camel} = defineComponent({`,
      `  label: t("${labelKey(names, place)}"),`,
      `  icon: "${icon}",`,
      `  category: t("category.${category}"),`,
      "  fields: {",
      "    text: TEXT_FIELD,",
      "    margin: MARGIN_FIELD,",
      "  },",
      `  defaults: { text: \`<p>\${t("starter.${camel}Text")}</p>\` },`,
      "  render: ({ values }) => (",
      `    <div className={\`site-${file}\${marginClasses(values.margin)}\`}>`,
      "      <BodyText>{values.text}</BodyText>",
      "    </div>",
      "  ),",
      "});",
      ...family,
    ].join("\n");
  }
  return [
    'import { t } from "@webforge/i18n/components";',
    'import { defineComponent } from "../define.js";',
    'import { PLAIN_TEXT_FIELD } from "../frame.js";',
    'import type { ComponentDef } from "../component-def.js";',
    "",
    `/** One item of another component's repeating list: add "${pascal}" to that slot's \`allow\`. */`,
    `const ${camel} = defineComponent({`,
    `  label: t("${labelKey(names, place)}"),`,
    `  icon: "${icon}",`,
    '  place: "child",',
    "  fields: {",
    "    text: PLAIN_TEXT_FIELD,",
    "  },",
    `  defaults: { text: t("starter.${camel}Text") },`,
    `  render: ({ values }) => <div className="site-${file}">{values.text}</div>,`,
    "});",
    ...family,
  ].join("\n");
}

/** The family's story, rendered with the export's renderer like every other. */
export function storyFile(names: Names): string {
  return [
    'import type { Meta, StoryObj } from "@storybook/react-vite";',
    'import { SiteNodes } from "../stories/site-nodes.js";',
    'import { siteLibrary } from "./index.js";',
    "",
    "const meta = {",
    `  title: "Site components/${names.label}",`,
    "  component: SiteNodes,",
    "} satisfies Meta<typeof SiteNodes>;",
    "export default meta;",
    "type Story = StoryObj<typeof meta>;",
    "",
    `/** The ${names.label} as it starts. Add a story for each of its layouts. */`,
    `export const ${names.pascal}: Story = {`,
    "  args: {",
    "    nodes: [",
    "      {",
    `        type: "${names.pascal}",`,
    `        props: { id: "${names.file}", ...siteLibrary.components.${names.pascal}?.defaults },`,
    "      },",
    "    ],",
    "  },",
    "};",
    "",
  ].join("\n");
}

/**
 * The family's test: it renders, with its starter text. Test what its render works out; the site
 * components' test kit (`component-test-kit.test-helper.ts`, #1982) has the page and behaviour helpers.
 */
export function testFile(names: Names): string {
  return [
    'import { t } from "@webforge/i18n/components";',
    'import { describe, expect, it } from "vitest";',
    'import { renderComponent } from "../component-test-kit.test-helper.js";',
    "",
    `describe("the ${names.label}", () => {`,
    '  it("renders with its starter text, as the Add panel places it", () => {',
    `    const html = renderComponent("${names.pascal}");`,
    "",
    `    expect(html).toContain('class="site-${names.file}');`,
    `    expect(html).toContain(t("starter.${names.camel}Text"));`,
    "  });",
    "});",
    "",
  ].join("\n");
}

/**
 * `index` (the catalogue's `src/catalogue/index.ts`) with the family registered: imported, and
 * listed last in `createLibrary`.
 */
export function registerInCatalogue(index: string, names: Names): string {
  const text = addImportLine(
    index,
    `import { ${names.camel}Components } from "./${names.file}.js";`,
  );
  return addEntry(text, "createLibrary(", ");", `${names.camel}Components,`);
}

/**
 * `index` (the strings' `en/components/index.ts`) with the family registered: imported, in
 * `componentFamilies` and in `components`.
 */
export function registerInStrings(index: string, names: Names): string {
  let text = addImportLine(index, `import { ${names.camel} } from "./${names.camel}.js";`);
  // On one line or wrapped by the formatter: rebuilt from its names, with the new one last.
  const families = /export const componentFamilies = \{([^}]*)\} as const;/;
  if (!families.test(text)) throw new Error(`can't find "export const componentFamilies = {"`);
  text = text.replace(families, (_declaration, inside: string) => {
    const listed = inside
      .split(",")
      .map((name) => name.trim())
      .filter((name) => name !== "");
    return `export const componentFamilies = { ${[...listed, names.camel].join(", ")} } as const;`;
  });
  return addEntry(text, "export const components = {", "} as const;", `...${names.camel},`);
}

const CATALOGUE = "packages/site-components/src/catalogue";
/** The test that lists every section with its default content width (3.21). */
const WIDTHS = "packages/site-components/src/content-width.test.tsx";
const STRINGS = "packages/i18n/src/en/components";

/** The text of each of the catalogue's modules at `root`, its tests and stories aside. */
function catalogueModules(root: string): string[] {
  const folder = join(root, CATALOGUE);
  return readdirSync(folder)
    .filter((file) => file.endsWith(".tsx") && !/\.(test|stories)\.tsx$/.test(file))
    .map((file) => readFileSync(join(folder, file), "utf8"));
}

/**
 * The component types the catalogue's modules at `root` define: the keys of each family's record
 * (`export const heroComponents … = { Hero: hero }`).
 */
function catalogueTypes(root: string): Set<string> {
  const types = new Set<string>();
  for (const text of catalogueModules(root)) {
    for (const record of text.matchAll(/export const \w+Components\b[^=]*=\s*\{([^}]*)\}/g)) {
      for (const key of (record[1] ?? "").matchAll(/(\w+)\s*:/g)) {
        if (key[1] !== undefined) types.add(key[1]);
      }
    }
  }
  return types;
}

/** The icons the catalogue's modules at `root` give components and presets, each with whose it is. */
function iconsIn(root: string): Map<string, string> {
  const icons = new Map<string, string>();
  for (const text of catalogueModules(root)) {
    for (const [, key, icon] of text.matchAll(/label: t\("([\w.]+)"\),\s*icon: "([\w-]+)"/g)) {
      if (key !== undefined && icon !== undefined) icons.set(icon, key);
    }
  }
  return icons;
}

/**
 * The Add panel's groups the strings at `root` have: `text` for `category.text`, from every
 * family's strings file.
 */
export function categoriesIn(root: string): Set<string> {
  const categories = new Set<string>();
  const folder = join(root, STRINGS);
  for (const file of readdirSync(folder)) {
    if (!file.endsWith(".ts") || file.endsWith(".test.ts")) continue;
    for (const key of readFileSync(join(folder, file), "utf8").matchAll(/"category\.(\w+)"\s*:/g)) {
      if (key[1] !== undefined) categories.add(key[1]);
    }
  }
  return categories;
}

const HELP = "docs/help";

/** The heading a help page gets for a new component, and a line to word in its place (HP-4). */
function helpStub(names: Names): string {
  const name = names.label.toLowerCase();
  return `## ${names.label}\n\nSay what the ${name} is for, and what you can change in it.\n`;
}

/**
 * `page`, a help page's Markdown, with component `names` on it (HP-4): its type in the front
 * matter's `components`, a heading named after it at the end for *Help for this element*, and
 * `updated` set to `today`.
 */
export function registerInHelpPage(page: string, names: Names, today: string): string {
  const end = page.indexOf("\n---", 3);
  if (!page.startsWith("---") || end === -1) throw new Error("The help page has no front matter");
  let front = page.slice(0, end);
  const listed = /^components: \[(.*)\]$/m;
  front = listed.test(front)
    ? front.replace(listed, (_line, inside: string) => {
        const types = inside
          .split(",")
          .map((type) => type.trim())
          .filter((type) => type !== "");
        return `components: [${[...types, names.pascal].join(", ")}]`;
      })
    : `${front}\ncomponents: [${names.pascal}]`;
  front = front.replace(/^updated: .*$/m, `updated: ${today}`);
  return `${front}${page.slice(end).trimEnd()}\n\n${helpStub(names)}`;
}

/** What {@link newComponent} writes: the component and where it goes. */
export type NewComponentRequest = {
  /** Its type, in PascalCase: `PriceList`. */
  readonly type: string;
  readonly place: Place;
  /** The help page that explains it, by its id: `sections` (`docs/help/sections.md`). */
  readonly helpPage: string;
  /** Its Lucide icon, by its current name, no other component's: `megaphone` (#1753). */
  readonly icon: string;
  /** The Add panel's group it joins, one there is already: `text`. Not for a child. */
  readonly category?: string | undefined;
};

/** What {@link newComponent} does after writing, in the repository at `root`. */
export type NewComponentSteps = {
  /** Formats the files written as the repository formats its files; whether it could. */
  readonly format: ((files: readonly string[], root: string) => boolean) | false;
  /** Regenerates `catalogue-data.json` from the catalogue with the new family; whether it could. */
  readonly catalogueData: ((root: string) => boolean) | false;
  /** Today, `2026-11-14`, for the help page's `updated`. */
  readonly today: string;
};

/** What {@link newComponent} did: the files it wrote, and whether each step after worked. */
export type NewComponentResult = {
  readonly written: string[];
  readonly formatted: boolean;
  readonly catalogueData: boolean;
};

/** Runs `pnpm <args>` in the repository at `root`; false if it failed. */
function pnpm(args: readonly string[], root: string): boolean {
  return spawnSync("pnpm", args, { cwd: root, stdio: "ignore", shell: true }).status === 0;
}

const STEPS: NewComponentSteps = {
  format: formatWritten,
  catalogueData: (root) => pnpm(["catalogue-data"], root),
  today: new Date().toISOString().slice(0, 10),
};

/**
 * Writes the family of component `request.type` in the repository at `root` and puts it on its
 * help page, then formats what it wrote and regenerates the catalogue's data (`steps`; `false`
 * skips one). Everything is worked out before anything is written, so a refusal leaves nothing
 * behind.
 */
export function newComponent(
  request: NewComponentRequest,
  root = ".",
  steps: Partial<NewComponentSteps> = {},
): NewComponentResult {
  const { place, helpPage, icon } = request;
  const { format, catalogueData, today } = { ...STEPS, ...steps };
  const names = namesOf(request.type, COMPONENT_TYPE);
  if (typeof names === "string") throw new Error(names);
  if (catalogueTypes(root).has(names.pascal)) {
    throw new Error(`The catalogue has a ${names.pascal} already: pick another name`);
  }
  if (!lucideNames().has(icon)) {
    throw new Error(`--icon must be a Lucide icon's name now (lucide.dev/icons): no ${icon}`);
  }
  const taken = iconsIn(root).get(icon);
  if (taken !== undefined) {
    throw new Error(
      `--icon ${icon} is ${taken}'s already: pick another (docs/extending.md, Icons)`,
    );
  }
  const category = request.category ?? "";
  if (place === "child" && category !== "") {
    throw new Error("A child has no --category: it's added inside its parent, not from Add");
  }
  const categories = categoriesIn(root);
  if (place !== "child" && !categories.has(category)) {
    const known = [...categories].toSorted().join(", ");
    throw new Error(`--category must be a group the Add panel has: ${known}`);
  }
  const page = `${HELP}/${helpPage}.md`;
  if (!/^[a-z0-9-]+$/.test(helpPage) || !existsSync(join(root, page))) {
    throw new Error(`--help-page must be a page in ${HELP}, such as sections: no ${page}`);
  }
  const catalogue = `${CATALOGUE}/index.ts`;
  const strings = `${STRINGS}/index.ts`;
  const files: Record<string, string> = {
    [`${CATALOGUE}/${names.file}.tsx`]: moduleFile(names, place, icon, category),
    [`${CATALOGUE}/${names.file}.stories.tsx`]: storyFile(names),
    [`${CATALOGUE}/${names.file}.test.tsx`]: testFile(names),
    [`${STRINGS}/${names.camel}.ts`]: stringsFile(names, place),
  };
  for (const path of Object.keys(files)) {
    if (existsSync(join(root, path))) throw new Error(`${path} exists already: pick another name`);
  }
  // The indexes and the help page too, before anything is written.
  files[catalogue] = registerInCatalogue(readFileSync(join(root, catalogue), "utf8"), names);
  files[strings] = registerInStrings(readFileSync(join(root, strings), "utf8"), names);
  // A section's content width, which a test lists for every section with its default (#2381).
  if (place === "section") {
    files[WIDTHS] = addEntry(
      readFileSync(join(root, WIDTHS), "utf8"),
      "const DEFAULTS: Readonly<Record<string, ContentWidth>> = {",
      "\n};",
      `${names.pascal}: "${SECTION_WIDTH}",`,
    );
  }
  const help = registerInHelpPage(readFileSync(join(root, page), "utf8"), names, today);
  for (const [path, text] of Object.entries(files)) writeFileSync(join(root, path), text);
  writeFileSync(join(root, page), help);
  const code = Object.keys(files);
  // As the repository formats them: imports sorted, long lines wrapped. Then the catalogue's data,
  // which help-check and a site-components test read, with the family in it.
  const formatted = format !== false && format(code, root);
  return {
    written: [...code, page],
    formatted,
    catalogueData: catalogueData !== false && catalogueData(root),
  };
}

/** `--place`'s value in `args`, if it is one. */
function placeIn(args: readonly string[]): Place | undefined {
  const value = optionIn(args, "--place");
  return value === "section" || value === "element" || value === "child" ? value : undefined;
}

const USAGE =
  "Usage: pnpm new-component <Name> --place section|element|child --help-page <page> --icon <icon> [--category <name>]\n";

/** The command: writes the component `args` describe, setting the exit code when it fails. */
export function main(
  args: readonly string[] = process.argv.slice(2),
  { root = ".", steps = {} }: { root?: string; steps?: Partial<NewComponentSteps> } = {},
): void {
  const [type] = args;
  const place = placeIn(args);
  const helpPage = optionIn(args, "--help-page");
  const icon = optionIn(args, "--icon");
  if (type === undefined || type.startsWith("--") || place === undefined || !helpPage || !icon) {
    process.stderr.write(USAGE);
    process.exitCode = 1;
    return;
  }
  try {
    const category = optionIn(args, "--category");
    const result = newComponent({ type, place, helpPage, icon, category }, root, steps);
    for (const path of result.written) process.stdout.write(`wrote ${path}\n`);
    if (!result.formatted) process.stderr.write("formatting failed: run pnpm format\n");
    if (!result.catalogueData) process.stderr.write("its data failed: run pnpm catalogue-data\n");
    if (result.formatted && result.catalogueData) {
      process.stdout.write(
        "Next: fill it in (docs/components.md) and word its help page's heading, then pnpm check:quick.\n" +
          "If it writes the page's main heading (<h1>), give it a mainHeading, so Site Check counts it.\n" +
          "If it collects a message or a sign-up, give it collects, so Site Check checks it as a form.\n" +
          (place === "section"
            ? "Give its entry in content-width.test.tsx's DEFAULTS a // New in <item> comment, " +
              "as each since 3.21 has.\n"
            : ""),
      );
    } else {
      process.exitCode = 1;
    }
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}

if (import.meta.main) {
  main();
}
