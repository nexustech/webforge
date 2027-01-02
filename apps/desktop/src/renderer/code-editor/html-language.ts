import type { CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import type { SyntaxNode, Tree } from "@lezer/common";
import { t } from "@webforge/i18n";
import type { CodeMark } from "./marks.js";
import type { SiteNames } from "./site-names.js";
import { suggestNames } from "./suggest.js";

/** The nearest node named one of `names` that holds `pos`, or ends there. */
function around(tree: Tree, pos: number, names: readonly string[]): SyntaxNode | null {
  let node: SyntaxNode | null = tree.resolveInner(pos, -1);
  while (node !== null && !names.includes(node.name)) node = node.parent;
  return node;
}

/**
 * Completion for HTML: the site's classes in a `class="…"`, and its anchors after the `#` of an
 * `href="#…"`. Tags and attributes come from the language, beside these.
 */
export function htmlSiteCompletion(
  names: () => SiteNames,
  tree: (context: CompletionContext) => Tree,
): (context: CompletionContext) => CompletionResult | null {
  return (context) => {
    const attribute = around(tree(context), context.pos, ["Attribute"]);
    const label = attribute?.getChild("AttributeName");
    const is = attribute?.getChild("Is");
    if (label == null || is == null || context.pos < is.to) return null;
    switch (context.state.sliceDoc(label.from, label.to).toLowerCase()) {
      case "class": {
        const word = context.matchBefore(/[\w-]*$/);
        const empty = word === null || word.from === word.to;
        if (empty && !context.explicit) return null;
        return suggestNames(names(), "class", word?.from ?? context.pos);
      }
      case "href": {
        // A link to this page's own section: `#` is the address's first letter.
        const anchor = context.matchBefore(/(?:^|["'=\s])#[\w-]*$/);
        if (anchor === null) return null;
        return suggestNames(names(), "anchor", anchor.from + anchor.text.indexOf("#") + 1);
      }
      default:
        return null;
    }
  };
}

/** Completion for a script: in quotes, the site's classes after `.` and its anchors after `#`. */
export function scriptSiteCompletion(
  names: () => SiteNames,
  tree: (context: CompletionContext) => Tree,
): (context: CompletionContext) => CompletionResult | null {
  return (context) => {
    // With a letter typed: a full stop ends many a sentence in quotes too.
    const name = context.matchBefore(/[.#][\w-]+$/);
    if (name === null) return null;
    if (around(tree(context), context.pos, ["String", "TemplateString"]) === null) return null;
    return suggestNames(names(), name.text.startsWith(".") ? "class" : "anchor", name.from + 1);
  };
}

/**
 * The tags HTML lets a page leave open (the standard's optional end tags): each ends where the next
 * starts, or where what holds it does.
 */
const MAY_STAY_OPEN: ReadonlySet<string> = new Set([
  "html",
  "head",
  "body",
  "p",
  "li",
  "dt",
  "dd",
  "rt",
  "rp",
  "optgroup",
  "option",
  "colgroup",
  "caption",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "td",
  "th",
]);

/** The most unclosed tags marked: past these, more marks would only slow the editor. */
const UNCLOSED_MARKED = 100;

/**
 * The tags opened in `html` and not closed in it. A warning: one may be closed in another piece of
 * code, such as the end of the page.
 */
export function unclosedTags(html: string, tree: Tree): CodeMark[] {
  const found: CodeMark[] = [];
  tree.iterate({
    enter: ({ name, node }) => {
      if (name !== "Element" || node.lastChild?.name === "CloseTag") return;
      if (found.length >= UNCLOSED_MARKED) return;
      const open = node.firstChild;
      const label = open?.getChild("TagName");
      // Not one still being typed (`<div cla`), nor one that closes itself (`<path/>`, `<img>`).
      if (open?.name !== "OpenTag" || open.lastChild?.name !== "EndTag" || label == null) return;
      const tag = html.slice(label.from, label.to);
      if (MAY_STAY_OPEN.has(tag.toLowerCase())) return;
      found.push({
        from: open.from,
        to: open.to,
        severity: "warning",
        message: t("codeEditor.lint.unclosed", { tag: `<${tag}>` }),
      });
    },
  });
  return found;
}
