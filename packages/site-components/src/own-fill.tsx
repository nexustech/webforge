import {
  escapeHtml,
  type FieldData,
  imageValueSchema,
  rewriteRichTextLinks,
  TEXT_MARK_CLASSES,
} from "@webforge/model";
import { renderToStaticMarkup } from "react-dom/server";
import { linkAttributes } from "./bindings.js";
import type { ComponentDef } from "./component-def.js";
import { placedValue } from "./drawn-values.js";
import { HOLE_ATTRIBUTE, HOLE_TAGS } from "./own-html.js";
import { Picture, pictureToDraw } from "./picture.js";
import { sanitizeRichText } from "./rich-text-html.js";
import type { RenderContext } from "./schema.js";

/** An element of one of the site's own components, as it's drawn on a page. */
export type PlacedElement = {
  readonly id: string;
  /** Its fields' values, as the site stores them. */
  readonly values: Readonly<Record<string, unknown>>;
  readonly context: RenderContext;
};

/** An attribute as cleaned HTML has it: its name, and its value still escaped. */
type Attribute = readonly [name: string, value: string | undefined];

/** An opening tag in cleaned HTML, where a `<` starts a tag and a value is always in quotes. */
const TAG = /<([a-z][a-z0-9]*)((?: [a-z][a-z0-9:-]*(?:="[^"]*")?)*)( \/)?>/gi;
const ATTRIBUTE = / ([a-z][a-z0-9:-]*)(?:="([^"]*)")?/gi;

const attributesIn = (text: string): Attribute[] =>
  [...text.matchAll(ATTRIBUTE)].map(([, name = "", value]) => [name, value]);

const written = (attributes: readonly Attribute[]): string =>
  attributes
    .map(([name, value]) => (value === undefined ? ` ${name}` : ` ${name}="${value}"`))
    .join("");

const attributeOf = (attributes: readonly Attribute[], wanted: string): string | undefined =>
  attributes.find(([name]) => name === wanted)?.[1];

/** `value` of a cleaned attribute as it reads, for React, which escapes it again. */
const unescaped = (value: string): string =>
  value
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&amp;", "&");

/** The attributes that name one or more ids. */
const ID_LISTS: ReadonlySet<string> = new Set([
  "aria-activedescendant",
  "aria-controls",
  "aria-describedby",
  "aria-details",
  "aria-errormessage",
  "aria-flowto",
  "aria-labelledby",
  "aria-owns",
]);

/** A reference in a style or an SVG attribute, up to the id: `url(#`, its quote escaped or not. */
const URL_REFERENCE = /(url\(\s*(?:&quot;|')?#)([^)'&\s]+)/gi;

/**
 * Gives a drawing's ids, `own`, and what refers to them, the element's own id in front, as two
 * copies of a component have the same: a label would name the other's text, and a shape take the
 * other's gradient. A reference to an id elsewhere on the page stays as it is.
 *
 * A site's file can give an element any text as its id, and this is written into the page after the
 * cleaning, in a `url()` too: only letters, digits, `-` and `_` of it are.
 */
function withOwnIds(own: ReadonlySet<string>, elementId: string) {
  const prefix = elementId.replace(/[^\w-]/g, "_");
  const made = (id: string) => (own.has(id) ? `${prefix}-${id}` : id);
  return ([name, value]: Attribute): Attribute => {
    if (value === undefined) return [name, value];
    if (name === "id") return [name, made(value)];
    if (ID_LISTS.has(name)) return [name, value.split(/\s+/).map(made).join(" ")];
    if ((name === "href" || name === "xlink:href") && value.startsWith("#")) {
      return [name, `#${made(value.slice(1))}`];
    }
    return [name, value.replace(URL_REFERENCE, (_, before, id) => `${before}${made(id)}`)];
  };
}

/**
 * The value that goes in the place named `hole`, for a tag that holds a field of `kind`: undefined
 * for one that's empty, and for a name that isn't one of the component's fields of that kind, so a
 * component that writes a place by hand gets no more than its own values. A name with a `/` is
 * none yet: a field in a list's item will be `list/item/field` (#2942).
 */
function valueIn(
  hole: string,
  kind: FieldData["kind"],
  def: Pick<ComponentDef, "fields" | "defaults">,
  values: PlacedElement["values"],
): unknown {
  const field = Object.hasOwn(def.fields, hole) ? def.fields[hole] : undefined;
  if (field?.kind !== kind) return undefined;
  // A site's own component's field is its descriptor's: the two types differ by `undefined` alone.
  return placedValue(
    field as unknown as FieldData,
    Object.hasOwn(values, hole) ? values[hole] : undefined,
    def.defaults[hole],
  );
}

/** How an empty picture's hint looks, as an Image's does. */
const HINT_CLASSES =
  "flex aspect-video items-center justify-center rounded-box border-2 border-base-300 border-dashed p-4 text-center text-sm";

/**
 * The classes {@link fillHoles} may put in an element of `def` with `values`, which no drawing has:
 * the canvas's styles are compiled for them with the page's own.
 */
export function fillClasses(
  def: Pick<ComponentDef, "fields" | "defaults">,
  values: PlacedElement["values"],
): string[] {
  return Object.entries(def.fields).flatMap(([name, { kind }]) => {
    if (kind === "media") return HINT_CLASSES.split(" ");
    const html = kind === "richtext" ? (values[name] ?? def.defaults[name]) : undefined;
    return typeof html === "string" ? TEXT_MARK_CLASSES.filter((mark) => html.includes(mark)) : [];
  });
}

/** What the canvas shows for an empty picture, as an Image does. */
function emptyPicture({ emptyImage }: RenderContext): string {
  const hint = emptyImage?.();
  return hint === undefined || hint === null
    ? ""
    : renderToStaticMarkup(<span className={HINT_CLASSES}>{hint}</span>);
}

/**
 * `html`, what one of the site's own components drew, cleaned, with `element`'s pictures, links and
 * rich text in the places it has for them (ADR 0028 point 7), as Webforge's own components write
 * theirs: a picture with its WebP and its alt text, a link relative to the page. The rest of a
 * component's HTML is only what the cleaning kept, so none of this has to be allowed in it.
 *
 * It's read once, from start to end, so nothing put in is read for places in turn.
 */
export function fillHoles(
  html: string,
  def: Pick<ComponentDef, "fields" | "defaults" | "place">,
  { id: elementId, values, context }: PlacedElement,
): string {
  const ids = new Set(
    [...html.matchAll(TAG)].flatMap(
      ([, , text = ""]) => attributeOf(attributesIn(text), "id") ?? [],
    ),
  );
  const ownIds = withOwnIds(ids, elementId);
  // The page's first picture loads first (SEO-4), as its first section's own does.
  let first = def.place === "section" && context.firstSection === elementId;

  return html.replace(TAG, (_, name: string, text: string, end = "") => {
    const all = attributesIn(text).map(ownIds);
    const hole = attributeOf(all, HOLE_ATTRIBUTE);
    const attributes = all.filter(([each]) => each !== HOLE_ATTRIBUTE);
    const tag = (own: readonly Attribute[]) => `<${name}${written(own)}${end}>`;
    if (hole === undefined || !Object.hasOwn(HOLE_TAGS, name)) return tag(attributes);

    const kind = HOLE_TAGS[name as keyof typeof HOLE_TAGS];
    const value = valueIn(hole, kind, def, values);
    if (kind === "richtext") {
      const shown =
        typeof value === "string"
          ? sanitizeRichText(rewriteRichTextLinks(value, context.href))
          : "";
      return `${tag(attributes)}${shown}`;
    }
    if (kind === "link") {
      if (value === undefined) return tag(attributes);
      const link = Object.entries(linkAttributes(value, context)).map(
        ([each, text]): Attribute => [each, escapeHtml(text)],
      );
      const others = attributes.filter(([each]) => !["href", "target", "rel"].includes(each));
      return tag([...link, ...others]);
    }
    const picture = pictureToDraw(imageValueSchema.safeParse(value).data, context);
    if (picture === null) return emptyPicture(context);
    const eager = first;
    first = false;
    const read = (each: string) => {
      const found = attributeOf(attributes, each);
      return found === undefined ? undefined : unescaped(found);
    };
    const className = read("class");
    const id = read("id");
    // Its alt text is always the person's own, whatever the component wrote.
    return renderToStaticMarkup(
      <Picture
        {...picture}
        sizes={read("sizes") ?? "100vw"}
        eager={eager}
        {...(className === undefined ? {} : { className })}
        {...(id === undefined ? {} : { id })}
      />,
    );
  });
}
