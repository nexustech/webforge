import { commands, Extension } from "@tiptap/core";
import { type Node, type Schema, DOMParser as SchemaParser } from "@tiptap/pm/model";

/** The elements stored rich text has on lines of their own, and those an AI app may add to them. */
const BLOCKS = "p, ul, ol, li, blockquote, div, h1, h2, h3, h4, h5, h6, hr, pre, table";

const isBlock = (node: ChildNode | null): boolean =>
  node !== null && "matches" in node && (node as Element).matches(BLOCKS);

/**
 * Whether `text` only lays the HTML out: blank, and in a list or beside a block, as in HTML with
 * each item on an indented line of its own. A page shows nothing for it. Between words, or alone in
 * a paragraph, a space was typed.
 */
const laysOut = (text: ChildNode): boolean =>
  /^[ \t\r\n\f]*$/.test(text.textContent ?? "") &&
  (text.parentElement?.matches("ul, ol") === true ||
    isBlock(text.previousSibling) ||
    isBlock(text.nextSibling));

/** Spaces and line ends as a page reads them: a fixed space (`&nbsp;`) isn't one. */
const SPACES = /[ \t\r\n\f]+/g;

/** Stands for a character taken out, as an HTML parser never leaves one in a text. */
const GONE = "\0";

/**
 * Makes each line end in `line`, the texts of one line of the page, a single space with the spaces
 * round it, whichever of the texts they're in, and nothing at the line's start or end, as a page
 * draws it (#3056). Spaces with no line end among them were typed, and stay.
 */
function joinLineEnds(line: readonly Text[]): void {
  const whole = line.map((text) => text.data).join("");
  const joined = whole.replace(SPACES, (spaces, at: number) => {
    if (!/[\r\n]/.test(spaces)) return spaces;
    const atEdge = at === 0 || at + spaces.length === whole.length;
    return (atEdge ? "" : " ").padEnd(spaces.length, GONE);
  });
  if (joined === whole) return;
  let from = 0;
  for (const text of line) {
    const to = from + text.data.length;
    text.data = joined.slice(from, to).replaceAll(GONE, "");
    from = to;
  }
}

/** The texts in `body`, a list for each line a page shows: a block or a `<br>` starts another. */
function linesOf(body: HTMLElement): readonly (readonly Text[])[] {
  const nodes = body.ownerDocument.createTreeWalker(
    body,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
  );
  const lines: Text[][] = [];
  let block: Element | null | undefined;
  while (nodes.nextNode() !== null) {
    const node = nodes.currentNode;
    if (node.nodeType !== node.TEXT_NODE) {
      if ((node as Element).matches(`br, ${BLOCKS}`)) block = undefined;
      continue;
    }
    // Text after a block that has ended is in the block round it: on another line too.
    const own = node.parentElement?.closest(BLOCKS) ?? null;
    if (own !== block) lines.push([]);
    block = own;
    lines.at(-1)?.push(node as Text);
  }
  return lines;
}

/**
 * Stored rich text as a document of `schema`: every space someone typed kept, a line's end in the
 * HTML one space ({@link joinLineEnds}), and the spaces that only lay the HTML out dropped, which
 * would each be a blank paragraph or list item. Read here, not by Tiptap: it drops a line's end
 * between two formatted words, joining them, and its `setContent` drops one of two spaces beside
 * formatting, and puts text without any in as it's written, `&amp;` and all.
 */
export function parseRichText(html: string, schema: Schema): Node {
  const { body } = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const lines = linesOf(body);
  // All found before any is taken out: each is told by what's beside it.
  for (const text of lines.flat().filter(laysOut)) text.remove();
  for (const line of lines) joinLineEnds(line.filter((text) => text.isConnected));
  return SchemaParser.fromSchema(schema).parse(body, { preserveWhitespace: "full" });
}

/**
 * Has a rich-text editor read HTML with {@link parseRichText}: the text it starts with, and any
 * put in with `setContent`. The canvas's editor and the Edit panel's both take it, so a stored text
 * reads the same in each. Puck does both on the canvas: it starts its editor with the text, then
 * sets that again where the editor would write it differently.
 */
export const StoredText = Extension.create({
  name: "webforgeStoredText",
  onBeforeCreate() {
    const { options, schema } = this.editor;
    if (typeof options.content === "string") {
      options.content = parseRichText(options.content, schema).toJSON();
    }
  },
  addCommands() {
    return {
      // Every option goes on: `emitUpdate: false` keeps opening a text from being a change. HTML
      // that is to be refused when it's invalid is left to Tiptap, which tells by reading it.
      setContent: (content, options) => (props) =>
        commands.setContent(
          typeof content === "string" && options?.errorOnInvalidContent !== true
            ? parseRichText(content, props.editor.schema).content
            : content,
          options,
        )(props),
    };
  },
});
