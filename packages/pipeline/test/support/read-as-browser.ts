import { type DefaultTreeAdapterTypes, parse } from "parse5";

type Node = DefaultTreeAdapterTypes.Node;

/** Elements whose text a browser takes as written. */
const AS_WRITTEN = /^(?:pre|textarea|script|style|listing|xmp|plaintext|iframe|noembed|noframes)$/;

/**
 * What a browser makes of `html`, as lines to compare: its elements with their attributes, and its
 * text with each run of whitespace as one space, but where that is kept. Comments are left out, so
 * two pages that differ by them and by whitespace alone read the same.
 */
export function readAsBrowser(html: string): string {
  const lines: string[] = [];
  // Text a comment is in the middle of is one text.
  let text = "";
  const endText = () => {
    if (text !== "") lines.push(JSON.stringify(text));
    text = "";
  };
  const read = (node: Node, kept: boolean) => {
    if (node.nodeName === "#text" && "value" in node) {
      text += node.value;
      if (!kept) text = text.replace(/[ \t\n\f\r]+/g, " ");
      return;
    }
    if (node.nodeName === "#comment") return;
    endText();
    const attributes = "attrs" in node ? node.attrs : [];
    lines.push(`<${node.nodeName} ${JSON.stringify(attributes)}>`);
    const keeps =
      kept ||
      AS_WRITTEN.test(node.nodeName) ||
      attributes.some((each) => each.prefix === "xml" && each.value === "preserve");
    const children = "content" in node ? node.content : node;
    if ("childNodes" in children) for (const child of children.childNodes) read(child, keeps);
    endText();
    lines.push(`</${node.nodeName}>`);
  };
  read(parse(html), false);
  return lines.join("\n");
}
