import { sanitizeRichText } from "./rich-text-html.js";

/**
 * Rich text in an exported page: sanitised HTML in a `display: contents` wrapper, so the
 * paragraphs lay out as if they were direct children of the component. A site's own components show
 * theirs with a `RichText` of their own (packages/component), whose wrapper
 * also has the classes of running text.
 */
export function RichText({ html }: { readonly html: string }) {
  return (
    // biome-ignore lint/security/noDangerouslySetInnerHtml: sanitised by sanitizeRichText, as the export writes it.
    <div className="contents" dangerouslySetInnerHTML={{ __html: sanitizeRichText(html) }} />
  );
}
