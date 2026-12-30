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

/** Text whose whitespace can be collapsed, or a comment to leave out. */
type Piece = Span & { readonly isText: boolean };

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

/** The elements every page has, in its source or not: `html`, `head` and `body`. */
const ALWAYS_THERE = 3;

/** How many elements may be inside one another: as many as Chromium nests. */
const MAX_DEPTH = 512;

/**
 * `html` without comments and with runs of whitespace collapsed to one space or line break (never
 * removed, so inline text keeps its spacing). Everything else is copied as it is, tags and
 * attributes included, and so is what's in `script`, `style`, `pre` and `textarea`: Custom Code
 * runs as written (F-ED-15). Only the elements' names tell what keeps its whitespace: text that
 * CSS lays out as written (`white-space: pre-wrap`) is collapsed too, and so is what's in a `pre`
 * or `style` inside a `select`, where parse5 passes over those tags.
 *
 * Throws for HTML with a broken tag or comment, or with too many elements inside one another.
 */
export async function minifiedHtml(html: string): Promise<string> {
  // Loaded only for a build that minifies.
  const { defaultTreeAdapter, parse } = await import("parse5");
  // A browser's own rules say which element each text is in, however the tags are nested.
  let depth = 0;
  let opened = 0;
  const page = parse<DefaultTreeAdapterMap>(html, {
    sourceCodeLocationInfo: true,
    onParseError: ({ code }) => {
      if (UNREADABLE.has(code)) throw new Error(`The HTML can't be read: ${code}`);
    },
    treeAdapter: {
      ...defaultTreeAdapter,
      // Past this, Chromium puts elements beside one another that parse5 still nests, so which
      // element a text is in can't be told from parse5's page.
      onItemPush: () => {
        depth += 1;
        if (depth > MAX_DEPTH) throw new Error("The HTML has too many elements inside another");
        // Formatting tags left open are opened again in each paragraph after them, all of them.
        opened += 1;
        if (opened > html.length + ALWAYS_THERE)
          throw new Error("The HTML opens too many elements");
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
    const parent = "content" in node ? node.content : node;
    if (!("childNodes" in parent)) continue;
    const isInTable = TABLE_PARTS.has(node.nodeName);
    let run: Piece[] = [];
    const endRun = () => {
      const [first] = run;
      const end = run.at(-1)?.end;
      if (first === undefined || end === undefined) return;
      if (!isInTable || (first.isText && isTagAt(html, end)))
        edits.push({ start: first.start, end, text: collapsed(run, html) });
      run = [];
    };
    for (const child of parent.childNodes) {
      const piece = editable(child, html);
      if (piece === undefined) {
        left.push(child);
        continue;
      }
      // Text and comments that follow one another in the source are made smaller as one.
      if (run.at(-1)?.end !== piece.start) endRun();
      run.push(piece);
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

/** Whether what's in `element` stays as written: by its name, or an SVG's `xml:space`. */
function keepsWhitespace(element: HtmlElement): boolean {
  return (
    KEPT_AS_WRITTEN.has(element.tagName) ||
    element.attrs.some(
      ({ prefix, name, value }) => prefix === "xml" && name === "space" && value === "preserve",
    )
  );
}

/**
 * `node` as a piece to make smaller, if it is one. A comment for old browsers (`[if IE]`) or a
 * server (`#include`), or a notice (`!`), stays as it is. So does text with a `<` in its source: a
 * tag is in the middle of it, which a browser moved or passed over.
 */
function editable(node: HtmlNode, html: string): Piece | undefined {
  const at = node.sourceCodeLocation;
  if (!at) return undefined;
  const { startOffset: start, endOffset: end } = at;
  if (node.nodeName === "#text") {
    return html.slice(start, end).includes("<") ? undefined : { start, end, isText: true };
  }
  if (!("data" in node) || !html.startsWith("<!--", start)) return undefined;
  const isKept = /^(?:!|\s*#|\[if\s)/.test(node.data) || node.data.endsWith("[endif]");
  return isKept ? undefined : { start, end, isText: false };
}

/**
 * Whether a tag or a comment starts at `at` (`</>` is neither: a browser drops it). In a table,
 * pieces are made smaller only when they start with whitespace and a tag follows them. Without a
 * comment between them, whitespace would join the text beside it, and a browser would move it
 * before the table too; whitespace that starts them has no text before it, or it would have been
 * moved.
 */
const isTagAt = (html: string, at: number): boolean =>
  /^<(?:\/?[a-z]|[!?])/i.test(html.slice(at, at + 3));

/**
 * What's left of a comment that keeps apart the text either side of it. The shortest that is always
 * right to write; the page's own `<!-->`, a mistake that browsers read, comes out two longer.
 */
const SEPARATOR = "<!---->";

/**
 * Whether text that ends in `before` and text that starts with `after`, a comment between them left
 * out, could be read as something else: a tag, or a character (`&am` and `p;`).
 */
const couldJoin = (before: string, after: string): boolean =>
  /[^ \t\n\f\r>]/.test(before) && /[^ \t\n\f\r<]/.test(after);

/** HTML's whitespace and comments left out. Not `\s`: a non-breaking space, say, is text. */
const GAP = /(?:[ \t\n\f\r]|<!---->)+/g;

/** `run`, texts and comments that follow one another in `html`, made smaller. */
function collapsed(run: readonly Piece[], html: string): string {
  // No text here has a `<` of its own, so each of these is a comment's place.
  const all = run
    .map(({ start, end, isText }) => (isText ? html.slice(start, end) : SEPARATOR))
    .join("");
  return all.replace(GAP, (gap, at: number) => {
    if (/[\n\r]/.test(gap)) return "\n";
    if (/[ \t\f]/.test(gap)) return " ";
    const before = all.charAt(at - 1) || html.charAt((run[0]?.start ?? 0) - 1);
    const after = all.charAt(at + gap.length) || html.charAt(run.at(-1)?.end ?? html.length);
    return couldJoin(before, after) ? SEPARATOR : "";
  });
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
