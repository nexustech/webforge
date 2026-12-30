import type { DefaultTreeAdapterMap, DefaultTreeAdapterTypes } from "parse5";
import { minify as minifyJs } from "terser";

/**
 * The exported files made as small as is safe, for *Minify output* (X4, off by default). Exports
 * are readable unless the person asks for this.
 */

type HtmlNode = DefaultTreeAdapterTypes.Node;
type HtmlElement = DefaultTreeAdapterTypes.Element;

/** A piece of the source: from `start` to before `end`. */
type Span = { readonly start: number; readonly end: number };

/** What a browser takes as written, whitespace and all; and what isn't read as HTML. */
const KEPT_AS_WRITTEN: ReadonlySet<string> = new Set([
  "pre",
  "textarea",
  "script",
  "style",
  "listing",
  "xmp",
  "plaintext",
  "iframe",
  "noembed",
  "noframes",
]);

/** What may hold only parts of a table: a browser puts text in one of these before the table. */
const TABLE_PARTS: ReadonlySet<string> = new Set(["table", "tbody", "thead", "tfoot", "tr"]);

/** Mistakes in the HTML after which what the person meant can't be told: a broken tag or comment. */
const UNREADABLE: ReadonlySet<string> = new Set([
  "unexpected-character-in-attribute-name",
  "eof-in-tag",
  "eof-in-comment",
]);

/** How many elements may be inside one another: as many as Chromium nests. */
const MAX_DEPTH = 512;

/**
 * `html` without comments and with runs of whitespace collapsed to one space or line break (never
 * removed, so inline text keeps its spacing). Everything else is copied as it is, tags and
 * attributes included, and so is what's in `script`, `style`, `pre` and `textarea`: Custom Code
 * runs as written (F-ED-15). Only the elements' names tell what keeps its whitespace: text that
 * CSS lays out as written (`white-space: pre-wrap`) is collapsed too.
 *
 * Throws for HTML with a broken tag or comment, or with too many elements inside one another.
 */
export async function minifiedHtml(html: string): Promise<string> {
  // Loaded only for a build that minifies.
  const { defaultTreeAdapter, parse } = await import("parse5");
  // A browser's own rules say which element each text is in, however the tags are nested.
  let depth = 0;
  const page = parse<DefaultTreeAdapterMap>(html, {
    sourceCodeLocationInfo: true,
    onParseError: ({ code }) => {
      if (UNREADABLE.has(code)) throw new Error(`The HTML can't be read: ${code}`);
    },
    treeAdapter: {
      ...defaultTreeAdapter,
      // Stopped as it's read: the time to read each element grows with how many it is in.
      onItemPush: () => {
        depth += 1;
        if (depth > MAX_DEPTH) throw new Error("The HTML has too many elements inside another");
      },
      onItemPop: () => {
        depth -= 1;
      },
    },
  });

  const edits: (Span & { readonly text: string })[] = [];
  // Not by calling itself, as other walks of a page's HTML.
  const left: HtmlNode[] = [page];
  for (let node = left.pop(); node !== undefined; node = left.pop()) {
    if ("tagName" in node && keepsWhitespace(node)) continue;
    const children = "content" in node ? node.content.childNodes : childrenOf(node);
    let run: HtmlNode[] = [];
    const endRun = () => {
      const edit = run.length === 0 ? undefined : collapsed(run, html);
      const isInTable = TABLE_PARTS.has(node.nodeName);
      if (edit !== undefined && (!isInTable || standsApart(run, edit, html))) edits.push(edit);
      run = [];
    };
    for (const child of children) {
      if (!isEditable(child, html)) {
        left.push(child);
        continue;
      }
      // Text and comments that follow one another in the source are made smaller as one.
      if (spanOf(run.at(-1))?.end !== spanOf(child)?.start) endRun();
      run.push(child);
    }
    endRun();
  }

  let out = "";
  let at = 0;
  for (const { start, end, text } of edits.toSorted((a, b) => a.start - b.start)) {
    out += html.slice(at, start) + text;
    at = end;
  }
  return out + html.slice(at);
}

const childrenOf = (node: HtmlNode): readonly HtmlNode[] =>
  "childNodes" in node ? node.childNodes : [];

/** Whether what's in `element` stays as written: by its name, or an SVG's `xml:space`. */
function keepsWhitespace(element: HtmlElement): boolean {
  return (
    KEPT_AS_WRITTEN.has(element.tagName) ||
    element.attrs.some(
      ({ prefix, name, value }) => prefix === "xml" && name === "space" && value === "preserve",
    )
  );
}

function spanOf(node: HtmlNode | undefined): Span | undefined {
  const at = node?.sourceCodeLocation;
  return at ? { start: at.startOffset, end: at.endOffset } : undefined;
}

/**
 * Whether `node` is a comment to leave out, or text whose whitespace can be collapsed. A comment
 * for old browsers (`[if IE]`) or a server (`#include`), or a notice (`!`), stays. So does text with
 * a `<` in its source: a tag is in the middle of it, which a browser moved or passed over.
 */
function isEditable(node: HtmlNode, html: string): boolean {
  const span = spanOf(node);
  if (span === undefined) return false;
  if (node.nodeName === "#text") return !html.slice(span.start, span.end).includes("<");
  if (!("data" in node) || !html.startsWith("<!--", span.start)) return false;
  return !/^(?:!|\s*#|\[if\s)/.test(node.data) && !node.data.endsWith("[endif]");
}

/**
 * Whether `run`, in a table, has no text just before or after it. Without a comment between them,
 * its whitespace would join that text, and a browser would move it before the table too. A run that
 * starts with whitespace has none before, or that whitespace would have been moved.
 */
const standsApart = (run: readonly HtmlNode[], { end }: Span, html: string): boolean =>
  run[0]?.nodeName === "#text" && /^<[a-z/!?]/i.test(html.slice(end, end + 2));

/** HTML's whitespace. Not `\s`: a non-breaking space, say, is text. */
const WHITESPACE = /[ \t\n\f\r]+/g;

/** What's left of a comment that keeps apart the text either side of it. */
const SEPARATOR = "<!---->";

/**
 * Whether text that ends in `before` and text that starts with `after`, a comment between them left
 * out, could be read as something else: a tag, or a character (`&am` and `p;`).
 */
const couldJoin = (before: string, after: string): boolean =>
  /[^ \t\n\f\r>]/.test(before) && /[^ \t\n\f\r<]/.test(after);

/** `run`, texts and comments that follow one another in `html`, as one edit. */
function collapsed(run: readonly HtmlNode[], html: string): Span & { readonly text: string } {
  const start = spanOf(run[0])?.start ?? 0;
  const end = spanOf(run.at(-1))?.end ?? start;
  // Put together at the end: reading the end of a text as it grows takes longer each time.
  const pieces: string[] = [];
  // The character before, and whether a comment between it and here was left out.
  let before = html.charAt(start - 1);
  let leftOut = false;
  for (const node of run) {
    const span = spanOf(node);
    if (span === undefined || node.nodeName !== "#text") {
      leftOut = true;
      continue;
    }
    const next = html
      .slice(span.start, span.end)
      .replace(WHITESPACE, (spaces) => (/[\n\r]/.test(spaces) ? "\n" : " "));
    const last = pieces.at(-1);
    if (last !== undefined && /[ \n]/.test(before) && /^[ \n]/.test(next)) {
      // The whitespace either side of a comment is one run without it.
      const space = before === "\n" || next.startsWith("\n") ? "\n" : " ";
      pieces[pieces.length - 1] = last.slice(0, -1);
      pieces.push(space + next.slice(1));
    } else {
      if (leftOut && couldJoin(before, next.charAt(0))) pieces.push(SEPARATOR);
      pieces.push(next);
    }
    before = pieces.at(-1)?.slice(-1) ?? before;
    leftOut = false;
  }
  if (leftOut && couldJoin(before, html.charAt(end))) pieces.push(SEPARATOR);
  return { start, end, text: pieces.join("") };
}

/** `script`, a classic script, compressed and with its local names shortened; its globals kept. */
export async function minifiedJs(script: string): Promise<string> {
  const result = await minifyJs(script, {
    compress: true,
    mangle: true,
    module: false,
    toplevel: false,
    // Licence notices (`/*!`, `@license`) stay.
    format: { comments: "some" },
  });
  return result.code ?? script;
}

/** After these, and before these, whitespace never matters. */
const NO_SPACE_AFTER = new Set(["{", "}", ";", ",", ">", "(", ":", " "]);
const NO_SPACE_BEFORE = new Set(["{", "}", ";", ",", ">", ")", "!"]);

/**
 * `css` without comments (but licence notices) or whitespace that changes nothing. A
 * whitespace-only minifier: Tailwind's output nests rules, which CSS optimisers that rewrite rules
 * don't all read. Whitespace before a `:` or `(` is kept (`.a :hover`, `and (min-width…)`). A custom
 * property's value is kept as written but for its ends, each run of whitespace in it one space
 * (`--font: "Inter", sans-serif`), and so is the space of an empty one (`--x: ;`).
 */
export function minifiedCss(css: string): string {
  let out = "";
  let at = 0;
  // In a custom property's value, and how deep in brackets there; how deep in a `var(…)`.
  let custom = false;
  let depth = 0;
  let inVar = 0;
  while (at < css.length) {
    const char = css.charAt(at);
    if (char === '"' || char === "'") {
      const end = stringEnd(css, at);
      out += css.slice(at, end);
      at = end;
    } else if (char === "/" && css.charAt(at + 1) === "*") {
      const end = css.indexOf("*/", at + 2);
      let after = end === -1 ? css.length : end + 2;
      // A `/*!` comment is a licence notice (Tailwind's, daisyUI's): it stays, the whitespace
      // after it doesn't.
      if (css.charAt(at + 2) === "!") {
        out += css.slice(at, after);
        while (/\s/.test(css.charAt(after))) after += 1;
      }
      at = after;
    } else if (/\s/.test(char)) {
      let next = at;
      while (next < css.length && /\s/.test(css.charAt(next))) next += 1;
      // After a licence notice, as after whitespace, none is needed.
      const before = out.endsWith("*/") ? " " : (out.at(-1) ?? "");
      const after = css.charAt(next);
      if (keepsSpace(before, after, custom, depth, inVar)) out += " ";
      at = next;
    } else {
      if (inVar > 0) {
        if (char === "(") inVar += 1;
        else if (char === ")") inVar -= 1;
      } else if (char === "(" && out.endsWith("var")) {
        // A fallback is kept as written, like a custom property's value.
        inVar = 1;
      }
      if (custom) {
        if (char === "(" || char === "[") depth += 1;
        else if (char === ")" || char === "]") depth -= 1;
        else if ((char === ";" || char === "}") && depth <= 0) custom = false;
      } else if (char === ":") {
        // A declaration whose name starts with `--`: what follows is a custom property's value.
        const start = Math.max(out.lastIndexOf("{"), out.lastIndexOf(";")) + 1;
        if (out.slice(start).trimStart().startsWith("--")) {
          custom = true;
          depth = 0;
        }
      }
      // The last declaration of a block needs no `;`.
      if (char === "}" && out.endsWith(";")) out = out.slice(0, -1);
      out += char;
      at += 1;
    }
  }
  return out;
}

/**
 * Whether a run of whitespace between `before` and `after` (the characters either side of it) must
 * stay, as one space. In a custom property's value or a `var(…)` it does but at the value's ends.
 */
function keepsSpace(
  before: string,
  after: string,
  custom: boolean,
  depth: number,
  inVar: number,
): boolean {
  // An empty custom property keeps its space: `--x: ;`.
  if (before === ":" && (after === ";" || after === "}")) return true;
  if (before === "" || before === " " || after === "") return false;
  if (inVar > 0 || (custom && depth > 0)) return true;
  if (custom) return before !== ":" && after !== ";" && after !== "}";
  return !NO_SPACE_AFTER.has(before) && !NO_SPACE_BEFORE.has(after);
}

/** Where the string starting at `start` (at its quote) ends, after its closing quote. */
function stringEnd(css: string, start: number): number {
  const quote = css.charAt(start);
  let at = start + 1;
  while (at < css.length) {
    const char = css.charAt(at);
    if (char === "\\") at += 2;
    else if (char === quote) return at + 1;
    else at += 1;
  }
  return css.length;
}
