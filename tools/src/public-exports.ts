// A workspace package's entry offers only what another file imports (knip's `includeEntryExports`,
// #1994), except an export with a tag knip honours: `@public`, `@beta` or `@alias`, in any comment
// before it. Only `@public` is allowed, and it names the doc that teaches the name and its section,
// `/** @public: docs/extending.md, "Work under way" */`. The test beside this file checks that each
// section still names it: a doc that stops teaching one lets the gate take it out.

/** One tag knip honours on an export: the name, the tag and where it's taught. */
export type PublicExport = {
  readonly name: string;
  /** The line the comment starts on, from 1. */
  readonly line: number;
  readonly tag: "public" | "beta" | "alias";
  /** The doc and section a `@public` cites, or `undefined` for a tag that cites none. */
  readonly taughtIn: { readonly doc: string; readonly section: string } | undefined;
};

// A comment, block or line. A `//` inside a string can pass for one, which only matters when the
// rest of its line holds a tag.
const COMMENT = /\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;
// knip reads a tag as `@` and word characters, anywhere in the comment: `@public:` is `@public`.
const TAG = /@(public|beta|alias)(?!\w)/;
const CITATION = /@public:\s*(docs\/[\w./-]+\.md),\s*"([^"]+)"/;
// The name the next line exports or declares: `Name,` or `type Name,` in an export list, or a
// declaration such as `export function Name`.
const EXPORTED =
  /^\s*(?:export\s+)?(?:declare\s+)?(?:default\s+)?(?:async\s+)?(?:(?:function\*?|const|let|var|class|interface|type|enum|namespace)\s+)?([A-Za-z_$][\w$]*)/;

/** Every tag knip honours in a package's source, with the export the comment sits before. */
export function publicExports(source: string): PublicExport[] {
  const text = source.replace(/\r\n?/g, "\n");
  return [...text.matchAll(COMMENT)].flatMap((comment) => {
    const tag = TAG.exec(comment[0])?.[1];
    if (tag !== "public" && tag !== "beta" && tag !== "alias") return [];
    const start = comment.index;
    const after = text.slice(start + comment[0].length).replace(/^\s*\n?/, "");
    const cited = tag === "public" ? CITATION.exec(comment[0]) : null;
    return [
      {
        name: EXPORTED.exec(after.split("\n")[0] ?? "")?.[1] ?? "",
        line: text.slice(0, start).split("\n").length,
        tag,
        taughtIn: cited === null ? undefined : { doc: cited[1] ?? "", section: cited[2] ?? "" },
      },
    ];
  });
}

type Heading = { readonly level: number; readonly text: string };

/** Each line's heading, or `undefined`: none in a fenced code block. */
function headingsOf(lines: readonly string[]): (Heading | undefined)[] {
  let fence: string | undefined;
  return lines.map((line) => {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker !== undefined && (fence === undefined || marker.startsWith(fence))) {
      fence = fence === undefined ? marker : undefined;
      return undefined;
    }
    if (fence !== undefined) return undefined;
    // `## 3. Words`, `### 2.1 Words` and `## Words ##` are all read as their words.
    const heading = /^(#{1,6})\s+(?:\d+(?:\.\d+)*\.?\s+)?(.+?)(?:\s+#+)?\s*$/.exec(line);
    return heading === null
      ? undefined
      : { level: heading[1]?.length ?? 0, text: heading[2] ?? "" };
  });
}

/**
 * The text of the section of `markdown` whose heading reads `section` (its words, without the
 * `#`s, a leading number such as `3.` or closing `#`s), up to the next heading of its level or
 * above, or `undefined` when no heading reads so.
 */
export function sectionText(markdown: string, section: string): string | undefined {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const headings = headingsOf(lines);
  const start = headings.findIndex((heading) => heading?.text === section);
  if (start === -1) return undefined;
  const level = headings[start]?.level ?? 0;
  const end = headings.findIndex(
    (heading, index) => index > start && heading !== undefined && heading.level <= level,
  );
  return lines.slice(start + 1, end === -1 ? undefined : end).join("\n");
}

/**
 * Whether `text` names `name` as code: in an inline code span (`` `name` ``, `` `name(busy)` ``,
 * `` `<name>` ``, `` `name.Root` ``) or a fenced code block, as a whole word.
 */
export function namesInCode(text: string, name: string): boolean {
  const word = new RegExp(`(?<![\\w$])${name.replace(/\$/g, "\\$")}(?![\\w$])`);
  const fenced = [...text.matchAll(/^\s*(`{3,}|~{3,})[^\n]*\n([\s\S]*?)^\s*\1/gm)];
  const spans = [...text.matchAll(/`([^`\n]+)`/g)];
  return [...fenced.map((block) => block[2] ?? ""), ...spans.map((span) => span[1] ?? "")].some(
    (code) => word.test(code),
  );
}
