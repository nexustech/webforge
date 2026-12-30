import {
  escapeHtml,
  itemFieldsOfKind,
  PICTURES,
  RICH_TEXT,
  RING_INSIDE_CLASS,
  rewriteRichTextLinks,
  TEXT_MARK_CLASSES,
  unescapeHtml,
} from "@webforge/model";
import { renderToStaticMarkup } from "react-dom/server";
import { linkAttributes } from "./bindings.js";
import type { ComponentDef } from "./component-def.js";
import { type DrawnFields, drawnFieldValues, valueByPlace } from "./drawn-values.js";
import { EnlargeLink } from "./lightbox.js";
import { isButton, OWN_FILLED_MAX, replaceDeadButtons } from "./own-cleaned.js";
import { framesIn } from "./own-frame.js";
import {
  type Attribute,
  attributeOf,
  attributesIn,
  BEHAVIOUR_ATTRIBUTE,
  HOLE_ATTRIBUTE,
  HOLE_TAGS,
  hiddenAsIn,
  OPENING_TAG,
} from "./own-html.js";
import { EMPTY_PICTURE_CLASSES, Picture, pictureToDraw, placedImage } from "./picture.js";
import { rememberedByText, sanitizeRichText } from "./rich-text-html.js";
import type { RenderContext } from "./schema.js";

/** An element of one of the site's own components, as it's drawn on a page. */
export type PlacedElement = {
  readonly id: string;
  /** Its fields' values, as the site stores them. */
  readonly values: Readonly<Record<string, unknown>>;
  readonly context: RenderContext;
};

const written = (attributes: readonly Attribute[]): string =>
  attributes
    .map(([name, value]) => (value === undefined ? ` ${name}` : ` ${name}="${value}"`))
    .join("");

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
 * Rich text as a page has it, its links written for the page: cleaned once, by its text. Room for
 * the longest element drawn, before and after.
 */
const textOnPage = rememberedByText(sanitizeRichText, 2 * OWN_FILLED_MAX);

/**
 * The classes {@link fillHoles} may put in an element of `def` with `values`, which no drawing has:
 * the canvas's styles are compiled for them with the page's own.
 */
export function fillClasses(
  def: Pick<ComponentDef, "fields" | "defaults">,
  values: PlacedElement["values"],
): string[] {
  const hasPicture = Object.values(def.fields).some(
    (field) => field.kind === "media" || itemFieldsOfKind(field, PICTURES).length > 0,
  );
  const texts = [...drawnFieldValues(def, values, RICH_TEXT)].flatMap(({ name, value }) => {
    const html = value ?? def.defaults[name];
    return typeof html === "string" ? [html] : [];
  });
  return [
    ...(hasPicture
      ? `${EMPTY_PICTURE_CLASSES} ${EMPTY_PICTURE_OWN} ${RING_INSIDE_CLASS} size-6 sr-only`.split(
          " ",
        )
      : []),
    ...TEXT_MARK_CLASSES.filter((mark) => texts.some((html) => html.includes(mark))),
    DISABLED_BUTTON,
    FADED_BUTTON,
    ...BUTTON_HINT.split(" "),
  ];
}

/** What the canvas gives a button without its link, and the hint after it (#1256). */
const DISABLED_BUTTON = "btn-disabled";
/** What it gives a `<button>` without daisyUI's look, which that does nothing for. */
const FADED_BUTTON = "opacity-50";
const BUTTON_HINT = "mt-2 block text-sm";

/** A class that leaves a picture the width of its file or of its `sizes`, on any device. */
const OWN_WIDTH = /^(?:.+:)?!?(?:(?:w|size)-(?:auto|fit|min|max)|\[width:.+\])!?$/;

/** The classes that make a link look like one, or answer the pointer: `link`, `hover:underline`. */
const LINK_LOOK = /^(?:link(?:-.*)?|underline|cursor-pointer|(?:.*:)?(?:group-)?hover:.*)$/;

/** A tag in cleaned HTML, opening, as {@link OPENING_TAG} has it, or closing. */
const TAG = new RegExp(`${OPENING_TAG.source}|</[a-z][a-z0-9]*>`, "gi");

/** `attributes` greyed by the class `look`, which only the canvas shows. */
function greyed(attributes: readonly Attribute[], look: string): Attribute[] {
  const classes = attributeOf(attributes, "class");
  const others = attributes.filter(([each]) => each !== "class" && each !== "aria-disabled");
  return [
    ["class", classes === undefined ? look : `${classes} ${look}`],
    ...others,
    ["aria-disabled", "true"],
  ];
}

/**
 * The attributes of an `<a>` that goes nowhere: without the look of a link, so what's in it reads
 * as text, or greyed as a button, which only the canvas shows.
 */
function deadLink(attributes: readonly Attribute[]): Attribute[] {
  const classes = attributeOf(attributes, "class") ?? "";
  if (isButton(classes)) return greyed(attributes, DISABLED_BUTTON);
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

const classesOf = (names = ""): string[] => names.split(/\s+/).filter((name) => name !== "");

/**
 * The classes {@link fillHoles} gives the link round each picture in `html`, cleaned, that opens
 * larger, by the picture's own: the canvas's styles are compiled for them with the drawing's.
 */
export const enlargeClasses = (html: string): string[] =>
  [...html.matchAll(OPENING_TAG)].flatMap(([, , text = ""]) => {
    if (!text.includes(BEHAVIOUR_ATTRIBUTE)) return [];
    const attributes = attributesIn(text);
    if (attributeOf(attributes, BEHAVIOUR_ATTRIBUTE) !== "lightbox") return [];
    return hiddenAsIn(classesOf(unescapeHtml(attributeOf(attributes, "class") ?? "")));
  });

/** The attributes of a `<button>` that does nothing (#2164), greyed: only the canvas shows one. */
const deadButton = (attributes: readonly Attribute[]): Attribute[] =>
  greyed(
    attributes,
    isButton(attributeOf(attributes, "class") ?? "") ? DISABLED_BUTTON : FADED_BUTTON,
  );

/** `button`, one that goes nowhere, greyed if it's a link round one, not the link itself. */
const greyedInside = (button: string): string =>
  button.replace(
    /^(<a(?:\s[^"<>]*(?:"[^"]*"[^"<>]*)*)?>\s*<span)((?: [a-z][a-z0-9:-]*(?:="[^"]*")?)*)>/i,
    (whole, before: string, text: string) => {
      const attributes = attributesIn(text);
      return isButton(attributeOf(attributes, "class") ?? "")
        ? `${before}${written(greyed(attributes, DISABLED_BUTTON))}>`
        : whole;
    },
  );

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
    [...html.matchAll(OPENING_TAG)].flatMap(
      ([, , text = ""]) => attributeOf(attributesIn(text), "id") ?? [],
    ),
  );
  const ownIds = withOwnIds(ids, elementId);
  // The page's first picture loads first (SEO-4), as its first section's own does.
  let first = def.place === "section" && context.firstSection === elementId;

  // A site's own component's field is its descriptor's: the two types differ by `undefined` alone.
  const valueIn = valueByPlace(def as unknown as DrawnFields, values);
  /** Each text as it's put in, by its place: written once, however many times it's put in. */
  const texts = new Map<string, string>();
  const textOf = (hole: string): string => {
    const known = texts.get(hole);
    if (known !== undefined) return known;
    const value = valueIn(hole, "richtext");
    const shown =
      typeof value === "string"
        ? (textOnPage(rewriteRichTextLinks(value, context.href)) ?? "")
        : "";
    texts.set(hole, shown);
    return shown;
  };

  const fill = (name: string, text: string, end: string): string => {
    const all = attributesIn(text).map(ownIds);
    const hole = attributeOf(all, HOLE_ATTRIBUTE);
    const attributes = all.filter(
      ([each]) => each !== HOLE_ATTRIBUTE && each !== BEHAVIOUR_ATTRIBUTE,
    );
    const tag = (own: readonly Attribute[]) => `<${name}${written(own)}${end}>`;
    if (name === "button") return tag(deadButton(attributes));
    if (hole === undefined && name === "a" && attributeOf(attributes, "href") === undefined) {
      return tag(deadLink(attributes));
    }
    if (hole === undefined || !Object.hasOwn(HOLE_TAGS, name)) return tag(attributes);

    const kind = HOLE_TAGS[name as keyof typeof HOLE_TAGS];
    if (kind === "richtext") return `${tag(attributes)}${textOf(hole)}`;
    const value = valueIn(hole, kind);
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
    const drawn = (
      <Picture
        {...picture}
        sizes={read("sizes") ?? "100vw"}
        eager={eager}
        {...(className === undefined ? {} : { className })}
        {...(id === undefined ? {} : { id })}
      />
    );
    if (attributeOf(all, BEHAVIOUR_ATTRIBUTE) !== "lightbox") return renderToStaticMarkup(drawn);
    // As an Image that opens larger: the page gets one lightbox for them all. The link takes the
    // `<picture>`'s place in what's round it, whose classes may style what's straight in it. Its ring
    // is inside the picture's edge: a component can place the picture apart from its link
    // (`absolute`), or in a box that cuts off what's outside.
    // But outside one as wide as its file, which a line inside would make wider.
    const names = classesOf(className);
    const inside = !names.some((each) => OWN_WIDTH.test(each));
    const linkNames = [...(inside ? [RING_INSIDE_CLASS] : []), ...hiddenAsIn(names)].join(" ");
    return renderToStaticMarkup(
      <EnlargeLink
        href={picture.image.src}
        name={picture.alt.trim()}
        siteText={context.siteText}
        {...(linkNames === "" ? {} : { className: linkNames })}
        {...(inside ? { ratio: picture.image } : {})}
        alone
      >
        {drawn}
      </EnlargeLink>,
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
    const shown = greyedInside(button);
    return isField ? `${shown}${hinted}` : shown;
  });
  const { siteText } = context;
  const frames = framesIn(shown, { id: elementId, siteText, stacked: hinted !== undefined });
  return shown.replace(
    TAG,
    (whole, name: string | undefined, text: string, end: string | undefined, at: number) =>
      frames.get(at) ?? (name === undefined ? whole : fill(name, text, end ?? "")),
  );
}
