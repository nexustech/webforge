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

/**
 * Stored rich text as a document of `schema`: every space someone typed kept, and the ones that
 * only lay the HTML out dropped, which would each be a blank paragraph or list item. Read here, not
 * by Tiptap: its `setContent` puts text without formatting in as it's written, `&amp;` and all.
 */
export function parseRichText(html: string, schema: Schema): Node {
  const { body } = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const texts = body.ownerDocument.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  const layout: ChildNode[] = [];
  while (texts.nextNode() !== null) {
    const text = texts.currentNode as Text;
    if (laysOut(text)) layout.push(text);
  }
  for (const text of layout) text.remove();
  return SchemaParser.fromSchema(schema).parse(body, { preserveWhitespace: "full" });
}
