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
 * What gives back the link styles, paragraph gaps and list markers that Tailwind's base styles take
 * away: site-components' `BODY_TEXT_CLASSES` (typography.tsx), but for its text size, which would
 * win over the component's own. Written out, as this package loads nothing but React; a test holds
 * the two equal.
 */
const TEXT_CLASSES =
  "[&_a:not(.btn)]:[text-decoration-line:var(--wf-link-decoration,underline)] [&_a:not(.btn):hover]:[text-decoration-line:var(--wf-link-hover-decoration,underline)] [&_a:not(.btn):focus-visible]:[text-decoration-line:var(--wf-link-hover-decoration,underline)] [&_a:not(.btn)]:[color:var(--wf-link-color,currentColor)] [&_p+p]:mt-4 [&_ol]:my-3 [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:my-3 [&_ul]:list-disc [&_ul]:pl-6";

/**
 * The contract's `RichText`. It writes the HTML in a `display: contents` wrapper, as
 * site-components' `RichText` (rich-text.tsx) does, with {@link TEXT_CLASSES}, and doesn't clean it as that one does, since this
 * package loads nothing but React: the values are cleaned before a draw, and what's drawn after it
 * (ADR 0028 point 7).
 */
export function ShownRichText({ value }: { readonly value: RichTextValue }) {
  const html = htmlOf.get(value);
  if (html === undefined) throw new TypeError("RichText shows the value of a richtext field only");
  return (
    // biome-ignore lint/security/noDangerouslySetInnerHtml: cleaned before the draw and after it, as above.
    <div className={`contents ${TEXT_CLASSES}`} dangerouslySetInnerHTML={{ __html: html }} />
  );
}
