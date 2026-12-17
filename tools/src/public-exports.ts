// A workspace package's entry offers only what another file imports (knip's `includeEntryExports`,
// #1994), except an export tagged `@public`. Each tag names the doc that teaches the name and its
// section, `/** @public: docs/extending.md, "Work under way" */`, and the test beside this file
// checks that section still names it: a doc that stops teaching one lets the gate take it out.

/** One `@public` tag on an entry's export: the name and where it's taught. */
export type PublicExport = {
  readonly name: string;
  readonly line: number;
  /** The doc and section the tag cites, or `undefined` for a tag that cites none. */
  readonly taughtIn: { readonly doc: string; readonly section: string } | undefined;
};

const TAG = /\/\*\*\s*@public\b(.*?)\*\//;
const CITATION = /^:\s*(docs\/[\w./-]+\.md),\s*"([^"]+)"\s*$/;
const EXPORTED = /^\s*(?:type\s+)?([A-Za-z_$][\w$]*)\s*,?\s*$/;

/** Every `@public` tag in an entry's source, with the export on the line after it. */
export function publicExports(source: string): PublicExport[] {
  const lines = source.split(/\r?\n/);
  return lines.flatMap((text, index) => {
    const tag = TAG.exec(text);
    if (tag === null) return [];
    const name = EXPORTED.exec(lines[index + 1] ?? "")?.[1] ?? "";
    const cited = CITATION.exec((tag[1] ?? "").trim());
    return [
      {
        name,
        line: index + 1,
        taughtIn: cited === null ? undefined : { doc: cited[1] ?? "", section: cited[2] ?? "" },
      },
    ];
  });
}

/**
 * The text of the section of `markdown` whose heading reads `section` (its words, after any `#`s
 * and a leading number such as `3.`), up to the next heading of its level or above, or `undefined`
 * when no heading reads so.
 */
export function sectionText(markdown: string, section: string): string | undefined {
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex((line) => headingOf(line)?.text === section);
  if (start === -1) return undefined;
  const level = headingOf(lines[start] ?? "")?.level ?? 0;
  const end = lines.findIndex((line, index) => {
    const heading = index > start ? headingOf(line) : undefined;
    return heading !== undefined && heading.level <= level;
  });
  return lines.slice(start + 1, end === -1 ? undefined : end).join("\n");
}

function headingOf(line: string): { readonly level: number; readonly text: string } | undefined {
  const heading = /^(#{1,6})\s+(?:\d+\.\s+)?(.+?)\s*$/.exec(line);
  return heading === null ? undefined : { level: heading[1]?.length ?? 0, text: heading[2] ?? "" };
}

/** Whether `text` names `name` as code: `` `name` ``, `` `name(…)` `` or `` `name<…>` ``. */
export function namesInCode(text: string, name: string): boolean {
  return new RegExp(`\`${name.replace(/\$/g, "\\$")}(?:[(<][^\`]*)?\``).test(text);
}
