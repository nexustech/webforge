// Whether what one of the site's own components drew stays in its place once a browser reads it
// (#2163, ADR 0028 point 7).
import type { DefaultTreeAdapterTypes } from "parse5";

type Parse = typeof import("parse5")["parse"];
type TreeNode = DefaultTreeAdapterTypes.Node;

/** Marks the element a drawing is in, and what ends it: the cleaning keeps no such attribute. */
const MARK = "data-wf-check";

/**
 * Where a drawing is tried: the places whose own tags one of its could end, a table's cell and a
 * list's item. What follows the wrapper would be put in any formatting left open.
 */
const around = (drawing: string): string =>
  "<!doctype html><html><head></head><body><main><section><table><tbody><tr><td><ol><li>" +
  `<div ${MARK}="own">${drawing}<i ${MARK}="end"></i></div><i></i>` +
  "</li></ol></td></tr></tbody></table></section></main></body></html>";

/** Every tag a rich text can have, in place of the text an element will hold. */
const ANY_RICH_TEXT =
  '<h2><a href="#">x</a></h2><p><strong><em><u><s><mark><code>x</code></mark></s></u></em></strong><br></p>' +
  "<ul><li><p>x</p></li></ul><ol><li><p>x</p></li></ol><blockquote><p>x</p></blockquote><hr>";

const marked = (node: TreeNode, value: string): boolean =>
  "attrs" in node && node.attrs.some((each) => each.name === MARK && each.value === value);

/** The page's elements and text in order, but for what's in the wrapper; and the wrapper itself. */
function outline(page: TreeNode) {
  const lines: string[] = [];
  let own: TreeNode | undefined;
  const left: { readonly node: TreeNode; readonly depth: number }[] = [{ node: page, depth: 0 }];
  // Not by calling itself: a drawing can be thousands of tags deep.
  for (let next = left.pop(); next !== undefined; next = left.pop()) {
    const { node, depth } = next;
    lines.push(`${depth} ${node.nodeName} ${"value" in node ? node.value : ""}`);
    if (marked(node, "own")) own ??= node;
    else if ("childNodes" in node) {
      for (const child of node.childNodes.toReversed())
        left.push({ node: child, depth: depth + 1 });
    }
  }
  return { outside: lines.join("\n"), own };
}

let empty: string | undefined;

/**
 * Whether `html`, a cleaned drawing, stays in the element Webforge puts it in, all of it, when a
 * browser reads the page: some markup is moved or ended early as it's read, such as what's straight
 * in a `<table>` and in no cell, and the tag that should have ended it then ends the element round
 * it. The pictures and rich text it has places for are tried with every tag they could have.
 */
export function staysInPlace(html: string, parse: Parse): boolean {
  const filled = html.replace(/(<div [^<>]*\bdata-wf-field="[^"]*"[^<>]*>)/g, `$1${ANY_RICH_TEXT}`);
  empty ??= outline(parse(around(""))).outside;
  const { outside, own } = outline(parse(around(filled)));
  const last = own !== undefined && "childNodes" in own ? own.childNodes.at(-1) : undefined;
  return outside === empty && last !== undefined && marked(last, "end");
}
