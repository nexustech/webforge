// What `pnpm scaffold`'s kinds share (#1985): the plan a scaffold makes, the renderer's folders,
// and the parts of a plan that write an area's strings, its area.ts and its help page. Imported as
// `@webforge/tools/scaffold/plan`.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Names } from "@webforge/tools/lib/names";
import { addEntry, addImport, addImportLine, insertBefore } from "@webforge/tools/lib/text-edits";

/** The camelCase name of folder `folder`: "opening-times" → "openingTimes". */
export const camelOf = (folder: string) =>
  folder.replace(/-([a-z0-9])/g, (_, letter: string) => letter.toUpperCase());

/** Folders every area builds on (renderer/shell, editor, testing): not an area's own. */
const BASE = new Set(["shell", "editor", "testing"]);

/** Why `folder` can't hold an area, if it can't. */
export function folderProblem(folder: string): string | undefined {
  if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(folder)) {
    return `"${folder}" isn't a renderer folder: use lower case and hyphens, such as opening-times`;
  }
  if (BASE.has(folder))
    return `renderer/${folder} is what every area builds on, not an area: pick an area's folder`;
  // Vite's public folder: files the page loads as they are, such as startup-theme.js (#887).
  if (folder === "public")
    return "renderer/public holds files served as they are, not an area: pick an area's folder";
  return undefined;
}

export const RENDERER = "apps/desktop/src/renderer";
const ROOT_LIST = `${RENDERER}/areas.ts`;
const STRINGS = "packages/i18n/src/en";
const STRINGS_INDEX = "packages/i18n/src/en.ts";

/**
 * What a scaffold does: files it writes, changes to files that exist, and what to do next. Each
 * change takes the file's text and returns the new text, or throws when it can't find its place.
 */
export type Plan = {
  readonly files: Readonly<Record<string, string>>;
  readonly edits: Readonly<Record<string, readonly ((text: string) => string)[]>>;
  readonly next: readonly string[];
};

// Strings: each area's in packages/i18n/src/en/<area>.ts, registered in en.ts.

/** The strings file of renderer folder `folder`, and the name it exports. */
function stringsOf(folder: string) {
  const name = camelOf(folder);
  return { path: `${STRINGS}/${name}.ts`, name };
}

/**
 * Where an area's strings are (packages/i18n/src/en/), when it isn't `<area>.ts`: the areas from
 * before the scaffold share files. An area that keeps none (`fields`, `perf`) isn't listed, and is
 * refused. A scaffolded area gets a file of its own. docs/extending.md lists the same.
 */
export const STRINGS_FILES: Readonly<Record<string, string>> = {
  add: "panels",
  clipboard: "site",
  "code-trust": "site",
  "component-problems": "componentImport",
  "edit-panel": "canvas",
  "own-drawings": "canvas",
  "element-menu": "panels",
  layers: "panels",
  links: "panels",
  media: "site",
  menu: "panels",
  preview: "shell",
  settings: "shell",
  "shared-sections": "canvas",
  site: "panels",
  "site-settings": "site",
  start: "site",
  toolbars: "shell",
  "undo-history": "shell",
};

/** A new strings file, for renderer folder `folder`, with `entries`. */
function stringsFile(folder: string, label: string, entries: readonly string[]): string {
  const { name } = stringsOf(folder);
  return [
    `/** The ${label} area (\`apps/desktop/src/renderer/${folder}/\`). */`,
    `export const ${name} = {`,
    ...entries.map((entry) => `  ${entry}`),
    "} as const;",
    "",
  ].join("\n");
}

/** en.ts with the strings of renderer folder `folder` registered: imported, in `areas` and `en`. */
export function registerStrings(index: string, folder: string): string {
  const { name } = stringsOf(folder);
  let text = addImportLine(index, `import { ${name} } from "./en/${name}.js";`);
  text = addEntry(text, "export const areas = {", "} as const;", `${name},`);
  return addEntry(text, "export const en = {", "} as const;", `...${name},`);
}

/** A strings file with `entries` added last. */
const addStrings = (entries: readonly string[]) => (text: string) =>
  insertBefore(
    text,
    "} as const;",
    entries.map((entry) => `  ${entry}\n`).join(""),
    text.lastIndexOf("} as const;"),
  );

/**
 * The strings part of a plan for renderer folder `folder`: a new file, registered, or `entries`
 * added to the folder's file.
 */
export function stringsPlan(
  root: string,
  folder: string,
  label: string,
  entries: readonly string[],
) {
  const shared = STRINGS_FILES[folder];
  if (shared !== undefined) {
    return { files: {}, edits: { [`${STRINGS}/${shared}.ts`]: [addStrings(entries)] } };
  }
  const { path } = stringsOf(folder);
  if (existsSync(join(root, path))) return { files: {}, edits: { [path]: [addStrings(entries)] } };
  // An area there is, whose strings are somewhere this doesn't know: never split them.
  if (existsSync(join(root, RENDERER, folder))) {
    throw new Error(
      `renderer/${folder} keeps its strings in a file the scaffold doesn't know: add it to ` +
        "STRINGS_FILES in tools/src/scaffold/plan.ts (and docs/extending.md's list)",
    );
  }
  return {
    files: { [path]: stringsFile(folder, label, entries) },
    edits: { [STRINGS_INDEX]: [(text: string) => registerStrings(text, folder)] },
  };
}

/** The keys the English strings define, in the repository at `root`. */
export function stringKeys(root: string): Set<string> {
  const keys = new Set<string>();
  const folder = join(root, STRINGS);
  for (const entry of readdirSync(folder, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".ts") || entry.name.endsWith(".test.ts")) continue;
    const text = readFileSync(join(entry.parentPath, entry.name), "utf8");
    for (const [, key] of text.matchAll(/^\s+"([\w.]+)":/gm)) if (key !== undefined) keys.add(key);
  }
  return keys;
}

// Areas: each folder's area.ts, listed in the composition root (renderer/areas.ts).

/** Which list an area goes in, and the context it registers with. */
export type Scope = "editor" | "window";

const CONTEXT: Record<Scope, string> = { editor: "EditorContext", window: "WindowContext" };
export const LIST: Record<Scope, string> = { editor: "EDITOR_AREAS", window: "WINDOW_AREAS" };

/** One area: the export a folder's area.ts adds. */
export function areaExport(
  name: string,
  id: string,
  scope: Scope,
  doc: string,
  register: string,
): string {
  return [
    "",
    `/** ${doc} */`,
    `export const ${name}: Area<${CONTEXT[scope]}> = {`,
    `  id: "${id}",`,
    // What areas share goes through services, not a new field on the context (#984, #2006).
    "  // State shared with other areas: `provides` and `uses` (editor/window-services.ts).",
    `  register: ${register},`,
    "};",
    "",
  ].join("\n");
}

/** A folder's area.ts, with `imports` and `body`. */
function areaFile(scope: Scope, imports: readonly string[], body: string): string {
  return [
    `import type { Area, ${CONTEXT[scope]} } from "../editor/areas.js";`,
    ...imports,
    body,
  ].join("\n");
}

/** A folder's area.ts with `name` added: imports, and the export last. */
const addArea =
  (scope: Scope, imports: readonly [string, string][], body: string) => (text: string) => {
    let next = addImport(text, "../editor/areas.js", "Area", true);
    next = addImport(next, "../editor/areas.js", CONTEXT[scope], true);
    for (const [module, name] of imports) next = addImport(next, module, name);
    return `${next.trimEnd()}\n${body}`;
  };

/** The composition root with area `name` from renderer folder `folder` listed last in its list. */
const listArea = (folder: string, name: string, scope: Scope) => (text: string) =>
  addEntry(
    addImport(text, `./${folder}/area.js`, name),
    `export const ${LIST[scope]}`,
    "];",
    `${name},`,
  );

/** The area part of a plan: the folder's area.ts written or added to, and the area listed. */
export function areaPlan(
  root: string,
  folder: string,
  scope: Scope,
  imports: readonly [string, string][],
  body: string,
  name: string,
) {
  const path = `${RENDERER}/${folder}/area.ts`;
  const listed = { [ROOT_LIST]: [listArea(folder, name, scope)] };
  if (existsSync(join(root, path))) {
    return { files: {}, edits: { [path]: [addArea(scope, imports, body)], ...listed } };
  }
  const lines = imports.map(([module, imported]) => `import { ${imported} } from "${module}";`);
  return { files: { [path]: areaFile(scope, lines, body) }, edits: listed };
}

// Help: something people see has a page in docs/help, listed in the Help window's contents, and a
// **?** topic (HP-4, #979).

const HELP = "docs/help";
const HELP_README = `${HELP}/README.md`;
const HELP_LINKS = `${RENDERER}/help/help-links.json`;

/** Whether a plan that touches `files` changes what `pnpm help-index` makes the index from (#3004). */
export const touchesHelp = (files: readonly string[]): boolean =>
  files.some((path) => path.startsWith(`${HELP}/`) || path === HELP_LINKS);

/** `links`, the **?** topics' table, with `topic` opening page `page`. */
export function addHelpTopic(links: string, topic: string, page: string): string {
  if (Object.hasOwn(JSON.parse(links) as object, topic)) {
    throw new Error(`a ? topic ${topic} is there already: pick another name`);
  }
  const end = links.lastIndexOf("}");
  if (end === -1) throw new Error("can't find the table's end");
  const before = links.slice(0, end).trimEnd();
  const comma = before.endsWith("{") ? "" : ",";
  return `${before}${comma}\n  ${JSON.stringify(topic)}: { "page": ${JSON.stringify(page)} }\n}\n`;
}

/**
 * The help part of a plan: a page for `names` to write in the app's words, listed last in the Help
 * window's contents, and a **?** topic, `topic`, that opens it. An area's page is its own, named
 * after it; a panel's is its area's, `area` (its folder), shared when it's there already.
 */
export function helpPlan(root: string, names: Names, today: string, topic: string, area?: string) {
  const id = area ?? names.file;
  const page = `${HELP}/${id}.md`;
  const there = existsSync(join(root, page));
  if (there && area === undefined) throw new Error(`${page} exists already: pick another name`);
  const opens = { [HELP_LINKS]: [(text: string) => addHelpTopic(text, topic, id)] };
  const button = `its ? topic is "${topic}" (<HelpButton topic="${topic}" />).`;
  if (there) return { files: {}, edits: opens, next: [`Say what it adds in ${page}; ${button}`] };
  const name = names.label.toLowerCase();
  return {
    files: {
      [page]: [
        "---",
        `id: ${id}`,
        `title: ${names.label}`,
        `summary: Say in a line what the ${name} is for.`,
        "related: []",
        `updated: ${today}`,
        "---",
        "",
        `# ${names.label}`,
        "",
        `Say what the ${name} shows and what you can do with it, in the words the app uses (docs/help/README.md).`,
        "",
      ].join("\n"),
    },
    edits: {
      [HELP_README]: [
        (text: string) =>
          insertBefore(
            text,
            "\n## Writing a help page",
            `- [${names.label}](${id}.md): say what it's for\n`,
          ),
      ],
      ...opens,
    },
    next: [`Write ${page} and its line in ${HELP_README}, then run pnpm help-index; ${button}`],
  };
}

/** Refuses string keys the English strings define already. */
export function refuseKeys(root: string, keys: readonly string[]): void {
  const defined = stringKeys(root);
  const taken = keys.filter((key) => defined.has(key));
  if (taken.length > 0)
    throw new Error(`The strings have ${taken.join(", ")} already: pick another name`);
}

/** Two plans' edits together, each file's in order. */
export function merge(
  a: Readonly<Record<string, readonly ((text: string) => string)[]>>,
  b: Readonly<Record<string, readonly ((text: string) => string)[]>>,
): Record<string, readonly ((text: string) => string)[]> {
  const merged: Record<string, readonly ((text: string) => string)[]> = { ...a };
  for (const [path, edits] of Object.entries(b)) merged[path] = [...(merged[path] ?? []), ...edits];
  return merged;
}
