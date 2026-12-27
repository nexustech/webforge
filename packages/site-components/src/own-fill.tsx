import {
  escapeHtml,
  type FieldData,
  rewriteRichTextLinks,
  TEXT_MARK_CLASSES,
  unescapeHtml,
} from "@webforge/model";
import { renderToStaticMarkup } from "react-dom/server";
import { linkAttributes } from "./bindings.js";
import type { ComponentDef } from "./component-def.js";
import { placedValue } from "./drawn-values.js";
import { isButton, replaceDeadButtons } from "./own-cleaned.js";
import { HOLE_ATTRIBUTE, HOLE_TAGS } from "./own-html.js";
import { EMPTY_PICTURE_CLASSES, Picture, pictureToDraw, placedImage } from "./picture.js";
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

/**
 * The classes {@link fillHoles} may put in an element of `def` with `values`, which no drawing has:
 * the canvas's styles are compiled for them with the page's own.
 */
export function fillClasses(
  def: Pick<ComponentDef, "fields" | "defaults">,
  values: PlacedElement["values"],
): string[] {
  const placed = Object.entries(def.fields).flatMap(([name, { kind }]) => {
    if (kind === "media")
      return `${EMPTY_PICTURE_CLASSES} ${EMPTY_PICTURE_OWN} size-6 sr-only`.split(" ");
    const html = kind === "richtext" ? (values[name] ?? def.defaults[name]) : undefined;
    return typeof html === "string" ? TEXT_MARK_CLASSES.filter((mark) => html.includes(mark)) : [];
  });
  return [...placed, DISABLED_BUTTON, ...BUTTON_HINT.split(" ")];
}

/** What the canvas gives a button without its link, and the hint after it (#1256). */
const DISABLED_BUTTON = "btn-disabled";
const BUTTON_HINT = "mt-2 block text-sm";

/** The classes that make a link look like one, or answer the pointer: `link`, `hover:underline`. */
const LINK_LOOK = /^(?:link(?:-.*)?|underline|cursor-pointer|(?:.*:)?(?:group-)?hover:.*)$/;

/**
 * The attributes of an `<a>` that goes nowhere: without the look of a link, so what's in it reads
 * as text, or greyed as a button, which only the canvas shows.
 */
function deadLink(attributes: readonly Attribute[]): Attribute[] {
  const classes = attributeOf(attributes, "class") ?? "";
  if (isButton(classes)) {
    const others = attributes.filter(([each]) => each !== "class" && each !== "aria-disabled");
    return [["class", `${classes} ${DISABLED_BUTTON}`], ...others, ["aria-disabled", "true"]];
  }
  return attributes.map(([name, value]) =>
    name === "class" && value !== undefined
      ? [
          name,
          value
            .split(/\s+/)
            .filter((each) => !LINK_LOOK.test(each))
            .join(" "),
        ]
      : [name, value],
  );
}

/** What a component's empty picture has besides: its hint may be more than the size it's given. */
const EMPTY_PICTURE_OWN = "overflow-hidden";

/** A class for a fixed height or width, in Tailwind's steps of 4 pixels, or in pixels or rem. */
const SIZES =
  /(?:^|\s)!?(?:max-)?(h|w|size)-(?:(\d+(?:\.\d+)?)|\[(\d+(?:\.\d+)?|\.\d+)(px|rem)\])!?(?=\s|$)/g;

/** Whether a picture with the classes `own` has no room for its hint's words, as an avatar hasn't. */
const isSmall = (own: string): boolean =>
  [...own.matchAll(SIZES)].some(([, side, steps, length, unit]) => {
    const size = steps ?? (unit === "rem" ? Number(length) * 4 : Number(length) / 4);
    return Number(size) < (side === "h" ? 16 : 24);
  });

/** A picture's outline, for a hint too small for words. */
const PICTURE_ICON = (
  <svg aria-hidden="true" className="size-6" viewBox="0 0 24 24" fill="none" stroke="currentColor">
    <path strokeWidth="2" d="M3 5h18v14H3zM3 16l5-5 5 5 3-3 5 5" />
  </svg>
);

/**
 * What the canvas shows for an empty picture, as an Image does, with the classes the component gave
 * the picture, `own`: at its size and shape, so nothing round it moves as one is chosen. A small one
 * has an icon in place of the words, which a screen reader still says.
 */
function emptyPicture({ emptyImage }: RenderContext, own = ""): string {
  const hint = emptyImage?.();
  if (hint === undefined || hint === null) return "";
  const small = isSmall(own);
  const hasShape = /(?:^|[\s:])aspect-/.test(own);
  const look = EMPTY_PICTURE_CLASSES.split(" ").filter(
    (name) => !(hasShape && name.startsWith("aspect-")) && !(small && name === "p-4"),
  );
  const className = [...look, EMPTY_PICTURE_OWN, own].filter((name) => name !== "").join(" ");
  return renderToStaticMarkup(
    <span className={className}>
      {small ? PICTURE_ICON : null}
      {small ? <span className="sr-only">{hint}</span> : hint}
    </span>,
  );
}

/**
 * `html`, what one of the site's own components drew, cleaned, with `element`'s pictures, links and
 * rich text in the places it has for them (ADR 0028 point 7), as Webforge's own components write
 * theirs: a picture with its WebP and its alt text, a link relative to the page. The rest of a
 * component's HTML is only what the cleaning kept, so none of this has to be allowed in it.
 *
 * It's read once, from start to end, so nothing put in is read for places in turn. How long it
 * gets is limited before this (`OWN_FILLED_MAX`).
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

  /** Each text as it's put in, by its field: cleaned once, however many places it has. */
  const texts = new Map<string, string>();
  const textOf = (field: string): string => {
    const known = texts.get(field);
    if (known !== undefined) return known;
    const value = valueIn(field, "richtext", def, values);
    const shown =
      typeof value === "string" ? sanitizeRichText(rewriteRichTextLinks(value, context.href)) : "";
    texts.set(field, shown);
    return shown;
  };

  const fill = (name: string, text: string, end: string): string => {
    const all = attributesIn(text).map(ownIds);
    const hole = attributeOf(all, HOLE_ATTRIBUTE);
    const attributes = all.filter(([each]) => each !== HOLE_ATTRIBUTE);
    const tag = (own: readonly Attribute[]) => `<${name}${written(own)}${end}>`;
    if (hole === undefined && name === "a" && attributeOf(attributes, "href") === undefined) {
      return tag(deadLink(attributes));
    }
    if (hole === undefined || !Object.hasOwn(HOLE_TAGS, name)) return tag(attributes);

    const kind = HOLE_TAGS[name as keyof typeof HOLE_TAGS];
    if (kind === "richtext") return `${tag(attributes)}${textOf(hole)}`;
    const value = valueIn(hole, kind, def, values);
    if (kind === "link") {
      if (value === undefined) return tag(deadLink(attributes));
      const link = Object.entries(linkAttributes(value, context)).map(
        ([each, text]): Attribute => [each, escapeHtml(text)],
      );
      const others = attributes.filter(([each]) => !["href", "target", "rel"].includes(each));
      return tag([...link, ...others]);
    }
    const read = (each: string) => {
      const found = attributeOf(attributes, each);
      return found === undefined ? undefined : unescapeHtml(found);
    };
    const className = read("class");
    const picture = pictureToDraw(placedImage(value), context);
    if (picture === null) return emptyPicture(context, className);
    const eager = first;
    first = false;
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
  };

  // As a Button without its link: not in a website, and on the canvas greyed, with a hint (#1256).
  const hint = context.elementHint?.("buttonLink");
  const hinted =
    hint === undefined || hint === null
      ? undefined
      : renderToStaticMarkup(<span className={BUTTON_HINT}>{hint}</span>);
  const shown = replaceDeadButtons(html, (button, isField) => {
    if (hinted === undefined) return "";
    // A link the component wrote itself has no field in the Edit panel to choose it in.
    return isField ? `${button}${hinted}` : button;
  });
  return shown.replace(TAG, (_, name: string, text: string, end = "") => fill(name, text, end));
}
