import {
  createRecentlyUsed,
  type ItemFieldsShape,
  isResponsiveValue,
  itemFieldsOfKind,
  mapListItemValues,
  RICH_TEXT,
  TEXT_MARK_CLASSES,
} from "@webforge/model";
import sanitizeHtml from "sanitize-html";
import { isDocumentPath } from "./document-path.js";

/** The addresses a link in an exported page may have. */
const SCHEMES = ["http", "https", "mailto", "tel"];

// Rich text is HTML from the editor (Tiptap). Anything outside this list is dropped before it
// reaches an exported page, so a crafted .wforge file cannot inject scripts or styles.
const SANITIZE_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    "p",
    "br",
    "strong",
    "b",
    "em",
    "i",
    "u",
    "s",
    "a",
    "ul",
    "ol",
    "li",
    "blockquote",
    "code",
    // A highlight or text colour from the theme (2.25, ST-3), by its class only.
    "span",
  ],
  allowedAttributes: { a: ["href", "target", "rel", "download"], p: ["style"] },
  // The text marks' classes, and no others: a span pasted with classes of its own keeps its text.
  allowedClasses: { span: [...TEXT_MARK_CLASSES] },
  // `download` has no value: kept as a boolean attribute, not dropped as an empty one.
  nonBooleanAttributes: sanitizeHtml.defaults.nonBooleanAttributes.filter(
    (name) => name !== "download",
  ),
  // A paragraph's alignment (F-ED-3), which the editor writes as a style; no other styles.
  allowedStyles: { p: { "text-align": [/^(left|center|right|justify)$/] } },
  allowedSchemes: SCHEMES,
  allowProtocolRelative: false,
  disallowedTagsMode: "discard",
  // A link opens a new tab only as the link dialog makes it (F-ED-18): `target="_blank"` with
  // `rel="noopener"`; any other target or rel is dropped. Only a link to an exported document
  // (`files/…`) may say `download`; on any other, it would save the page itself.
  transformTags: {
    a: (tagName, attribs) => {
      const { target: _target, rel: _rel, download: _download, ...rest } = attribs;
      return {
        tagName,
        attribs: {
          ...rest,
          ...(attribs.target === "_blank" ? { target: "_blank", rel: "noopener" } : {}),
          // A document saved rather than opened (1.28); never a file name of the page's choosing.
          ...(attribs.download !== undefined && isDocumentPath(attribs.href ?? "")
            ? { download: "" }
            : {}),
        },
      };
    },
  },
};

/** Removes everything from rich-text HTML except basic formatting, alignment and safe links. */
export function sanitizeRichText(html: string): string {
  return sanitizeHtml(html, SANITIZE_OPTIONS);
}

/**
 * Rich text as the site file holds it, from outside the editor (an AI app's, 4.8): the same, but
 * its links to the site's pages and documents stay as the editor stores them (`webforge:page/…`,
 * `webforge:file/…`), which the export rewrites before it sanitises.
 */
const STORED_OPTIONS: sanitizeHtml.IOptions = {
  ...SANITIZE_OPTIONS,
  allowedSchemes: [...SCHEMES, "webforge"],
};

/** Rich-text HTML cleaned as {@link sanitizeRichText} does, keeping links to the site's pages and documents. */
export function sanitizeStoredRichText(html: string): string {
  return sanitizeHtml(html, STORED_OPTIONS);
}

/**
 * A rich text field's `value` cleaned: its markup, or each device's where a file sets it per device,
 * which no component's rich text is but a file can still say (C4); `value` itself when nothing
 * changed.
 */
function cleanRichText(value: unknown): unknown {
  if (typeof value === "string") return sanitizeStoredRichText(value);
  if (typeof value !== "object" || value === null || !isResponsiveValue(value)) return value;
  const devices: Record<string, unknown> = value.$responsive;
  const cleaned = Object.fromEntries(
    Object.entries(devices).map(([device, each]) => [
      device,
      typeof each === "string" ? sanitizeStoredRichText(each) : each,
    ]),
  );
  return Object.entries(cleaned).every(([device, each]) => each === devices[device])
    ? value
    : { $responsive: cleaned };
}

/**
 * `value`, what `field` holds, with its rich text cleaned as a page's is (S23), a list's items' too:
 * the one cleaning of what a site stores, from a file, the clipboard, a component's defaults or an AI
 * app. `value` itself when nothing changed.
 */
export const withCleanText = (field: ItemFieldsShape, value: unknown): unknown =>
  field.kind === "richtext"
    ? cleanRichText(value)
    : mapListItemValues(value, itemFieldsOfKind(field, RICH_TEXT), (each) =>
        cleanRichText(each.value),
      );

/**
 * The most characters {@link rememberedByText} keeps unless it's told, of texts and what was made of them: the
 * longest list there is, 100 items of 20,000 characters each, before and after.
 */
const REMEMBERED_MAX = 5_000_000;

/**
 * `make`, remembering what it made of each text (#2942): a list of a hundred texts is read whole,
 * more than once, at each letter typed in one of them, and cleaning is what takes the time.
 */
export function rememberedByText(
  make: (text: string) => string | undefined,
  max = REMEMBERED_MAX,
): (text: string) => string | undefined {
  const kept = createRecentlyUsed<{ readonly made: string | undefined; readonly size: number }>(
    max,
    ({ size }) => size,
  );
  return (text) => {
    const known = kept.get(text);
    if (known !== undefined) return known.made;
    const made = make(text);
    // One that's as it was, as most are, is kept once.
    kept.set(
      text,
      made === text
        ? { made: text, size: text.length }
        : { made, size: text.length + (made?.length ?? 0) },
    );
    return made;
  };
}
