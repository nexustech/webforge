import type { RichTextValue } from "./contract.js";

/** Each rich text value's HTML: kept here, so a component can only show it. */
const htmlOf = new WeakMap<object, string>();

/** `html` as a component gets it: an object React refuses to print, so tags never show as text. */
export function richTextOf(html: string): RichTextValue {
  const value = Object.freeze({});
  htmlOf.set(value, html);
  // Empty, as its one key is only in the types.
  return value as RichTextValue;
}

/**
 * The contract's `RichText`. It writes the HTML in the same `display: contents` wrapper as
 * site-components' `RichText` (rich-text.tsx), and doesn't clean it as that one does, since this
 * package loads nothing but React: the values are cleaned before a draw, and what's drawn after it
 * (ADR 0028 point 7).
 */
export function ShownRichText({ value }: { readonly value: RichTextValue }) {
  const html = htmlOf.get(value);
  if (html === undefined) throw new TypeError("RichText shows the value of a richtext field only");
  return (
    // biome-ignore lint/security/noDangerouslySetInnerHtml: cleaned before the draw and after it, as above.
    <div className="contents" dangerouslySetInnerHTML={{ __html: html }} />
  );
}
