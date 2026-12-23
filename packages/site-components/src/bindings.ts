import {
  bindingOf,
  hasLink,
  type ImageValue,
  type ItemValue,
  isChildList,
  itemBindingOf,
  type LinkValue,
  linkValueSchema,
  type NodeDoc,
} from "@webforge/model";
import { createElement, isValidElement, type ReactNode } from "react";
import type { ComponentLibrary } from "./component-def.js";
import { isDocumentPath } from "./document-path.js";
import type { RenderContext } from "./schema.js";

/**
 * A text field's content: the Site Settings value it is bound to (1.17), the field of the item
 * the page is (6.10a), else its own text. An empty binding shows the context's hint on the canvas
 * and nothing in the export. On a page that isn't an item, an item binding shows the own text.
 */
export function boundText<Values extends Readonly<Record<string, unknown>>>(
  values: Values,
  name: keyof Values & string,
  context: RenderContext,
): ReactNode {
  const field = itemBindingOf(values.bindings, name);
  if (field !== undefined && context.item !== undefined) {
    const value = context.item(field);
    const shown = value === undefined ? null : itemText(value, context.language);
    return shown ?? context.emptyItem?.(field) ?? null;
  }
  const key = bindingOf(values.bindings, name);
  if (key === undefined) {
    return textValue(values[name]);
  }
  return context.setting(key) ?? context.emptySetting?.(key) ?? null;
}

/**
 * {@link boundText} as plain text, for an attribute such as alt text: the item's field it is bound
 * to (a date as stored), the Site Settings value, else its own text; "" for none, an empty binding
 * included.
 */
export function boundString<Values extends Readonly<Record<string, unknown>>>(
  values: Values,
  name: keyof Values & string,
  context: RenderContext,
): string {
  const field = itemBindingOf(values.bindings, name);
  if (field !== undefined && context.item !== undefined) {
    const value = context.item(field);
    if (value?.kind === "text") return value.text;
    if (value?.kind === "date") return value.date;
    if (value?.kind === "tags") return value.tags.map((tag) => tag.name).join(", ");
    return "";
  }
  const key = bindingOf(values.bindings, name);
  return key === undefined ? stringValue(values[name]) : (context.setting(key) ?? "");
}

/**
 * An image field's picture: the item's it is bound to (6.10a), else its own. On a page that isn't
 * an item, the own one; on an item without that picture, none, so the context's empty image shows.
 */
export function boundImage<Values extends Readonly<Record<string, unknown>>>(
  values: Values,
  name: keyof Values & string,
  context: RenderContext,
): ImageValue | undefined {
  const field = itemBindingOf(values.bindings, name);
  const own = values[name] as ImageValue | undefined;
  if (field === undefined || context.item === undefined) return own;
  const value = context.item(field);
  return value?.kind === "image" ? { mediaId: value.mediaId } : undefined;
}

/**
 * `date`, `YYYY-MM-DD`, as `language` writes a day in full: "10 November 2026". As stored when
 * there is no language, or one the browser or Node doesn't know.
 */
export function dateText(date: string, language: string | undefined): string {
  if (language === undefined) return date;
  try {
    return new Intl.DateTimeFormat(language, { dateStyle: "long", timeZone: "UTC" }).format(
      new Date(`${date}T00:00:00Z`),
    );
  } catch {
    return date;
  }
}

/** What an item's field shows as text: a date in a `<time>`; nothing for a picture. */
function itemText(value: ItemValue, language: string | undefined): ReactNode {
  switch (value.kind) {
    case "text":
      return value.text;
    case "date":
      return createElement("time", { dateTime: value.date }, dateText(value.date, language));
    case "image":
      return null;
    case "tags":
      return value.tags.map((tag) => tag.name).join(", ");
  }
}

/** Narrows a text field value for rendering: strings, numbers and elements pass, others are empty. */
export function textValue(value: unknown): ReactNode {
  if (typeof value === "string" || typeof value === "number" || isValidElement(value)) {
    return value;
  }
  return null;
}

/** Narrows a plain-text value (e.g. a link target or alt text) to a string. */
export function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** The attributes of an `<a>` for a link field's value. */
export type LinkAttributes = {
  readonly href: string;
  readonly target?: "_blank";
  readonly rel?: "noopener";
  /** A document saved rather than opened (1.28). */
  readonly download?: "";
};

/**
 * The `href` (and `target`/`rel` for a new tab, `download` for a document to save) of a link
 * field's value: a `LinkValue`, or a page path or web address typed as text before link fields
 * (older sites). No value links to `#`.
 */
export function linkAttributes(value: unknown, context: RenderContext): LinkAttributes {
  const link = linkValueSchema.safeParse(value);
  if (link.success) {
    const href = context.href(link.data);
    return {
      href,
      ...(link.data.newTab === true ? { target: "_blank", rel: "noopener" } : {}),
      // Only on the document's own file: a deleted one links to `#`, which mustn't be saved.
      ...(link.data.kind === "file" && link.data.download === true && isDocumentPath(href)
        ? { download: "" }
        : {}),
    };
  }
  const text = stringValue(value);
  return { href: text === "" ? "#" : context.link(text) };
}

/** A link field's value, if it holds one. */
export function linkValue(value: unknown): LinkValue | undefined {
  const link = linkValueSchema.safeParse(value);
  return link.success ? link.data : undefined;
}

/** Where {@link withSampleLinks} sends a sample's buttons: nowhere a preview goes. */
const SAMPLE_LINK: LinkValue = { kind: "url", href: "https://example.com" };

/**
 * `doc` with a link on each button that has none, its slots' elements too: for a sample drawn from
 * a kind's defaults, which have no link, as Theme Studio's sample page and Storybook's. A button
 * without one is left out of the export (#1256) and drawn greyed on the canvas, and a sample shows
 * the theme's buttons as they look on a site.
 */
export function withSampleLinks(library: ComponentLibrary, doc: NodeDoc): NodeDoc {
  const fields = library.components[doc.type]?.fields ?? {};
  const props: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(doc.props)) {
    props[key] = isChildList(value) ? value.map((item) => withSampleLinks(library, item)) : value;
  }
  for (const [key, field] of Object.entries(fields)) {
    if (field.kind === "link" && field.button !== undefined && !hasLink(props[key])) {
      props[key] = SAMPLE_LINK;
    }
  }
  return { ...doc, props: { ...props, id: doc.props.id } };
}
