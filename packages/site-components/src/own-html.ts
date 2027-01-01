import { unescapeHtml } from "@webforge/model";
import sanitizeHtml from "sanitize-html";
import {
  CUSTOM_CODE_ATTRIBUTES,
  CUSTOM_CODE_OPTIONS,
  CUSTOM_CODE_TAGS,
  CUSTOM_CODE_TRANSFORMS,
  SVG_TAGS,
} from "./custom-code.js";

/**
 * The attribute by which a component's HTML says a field's picture, link or rich text goes there
 * (ADR 0028 point 7): `@webforge/component`'s `Picture`, `Link` and `RichText` write it, and
 * `fillHoles` puts them in. Named in both, as that package loads nothing but React; a test there
 * holds the two equal.
 */
export const HOLE_ATTRIBUTE = "data-wf-field";

/**
 * The field a picture or a link with nothing chosen names, which none can be called:
 * `@webforge/component`'s `NO_FIELD`, and the same test holds the two equal.
 */
export const NO_FIELD = "-";

/** The tag each kind of field's place is: the attribute is kept on no other. */
export const HOLE_TAGS = { img: "media", a: "link", div: "richtext" } as const;

/**
 * The attribute by which a component's HTML asks for one of Webforge's own scripts (#2164):
 * `@webforge/component`'s helpers write it, and `fillHoles` writes the markup the script reads in
 * its place. Named in both, as {@link HOLE_ATTRIBUTE} is.
 */
export const BEHAVIOUR_ATTRIBUTE = "data-wf-behaviour";

/** An attribute's name as one is written: `aria-*` lets others through. */
const PLAIN_NAME = /^[a-z][a-z0-9:-]*$/;

/**
 * What a class may be written with: letters and digits of any language, and the signs Tailwind's own
 * use. A `/` is only ever between two values (`w-1/2`, `bg-primary/50`, `[grid-row:1/-1]`), so never
 * part of a comment or an address. Tailwind writes a class into the site's stylesheet as it is, so
 * one with a comment, a `{`, a `}` or a `;` would switch off the rules after it, and a `\` could
 * write any of them.
 */
const CLASS_TEXT = /^(?:[\w\u0080-\uffff\-:.%!@#&*+~>=<,()[\]'"$^|?]|(?<!\*)\/(?=[\w.([-]))+$/;

/** What a class that is written so can still load something by: a function that takes an address. */
const LOADING_CLASS = /(?:url|src|image)\(|image-set|expression\(/i;

/**
 * Tailwind's functions that put a value together as it compiles, so what a class comes to isn't
 * what it says: a slash and a star that `theme` gives open a comment. (Not written out here, as the
 * Storybook compiles every class this folder spells out.)
 */
const MADE_UP = /(?:theme|--alpha)\(/i;

/** What could end a rule, or a comment, in the stylesheet: the signs {@link CLASS_TEXT} has none of. */
const ENDS_A_RULE = /[{};\\]|\/\*|\*\//;

/** A `/` that a quote follows, which {@link CLASS_TEXT} takes for part of an address. */
const SLASH_THEN_QUOTE = /\/["']/;

/** A `data-[…]` or `aria-[…]` in a variant, whose value Tailwind may put in quotes of its own. */
const ATTRIBUTE_VARIANT = /(?:^|-)(?:data|aria)-\[(.*)\](?:\/[\w-]+)?$/;

/** What's in one with a quote in it: a name, and the whole value in the quotes. */
const QUOTED_VALUE = /^[\w-]+[~|^$*]?=(["'])[^"']*\1$/;

/** The at-rules a class's variant in brackets may be: conditions, which style nothing themselves. */
const CONDITION = /^\[@(?:media|supports|container|starting-style)(?![a-z-])/;

/**
 * daisyUI's classes whose CSS styles the page itself, `:root`, and so what's round the component: a
 * test compiles every class there is and fails when the list is out of date.
 */
export const PAGE_CLASSES: ReadonlySet<string> = new Set([
  "drawer-open",
  "drawer-toggle",
  "modal",
  "modal-open",
  "modal-toggle",
]);

/**
 * The parts of a class between its colons, or of a selector between its commas or its steps
 * (`separator`, for one character), but those inside brackets or quotes, as Tailwind and CSS read
 * them: `md:[&_a]:p-4`'s three. Undefined when its brackets or quotes don't pair, which either may
 * read some other way.
 */
function partsOf(name: string, separator: RegExp): string[] | undefined {
  const parts = [""];
  const open: string[] = [];
  let quote: string | undefined;
  for (const character of name) {
    if (open.length === 0 && quote === undefined && separator.test(character)) {
      parts.push("");
      continue;
    }
    parts[parts.length - 1] += character;
    if (quote !== undefined) {
      if (character === quote) quote = undefined;
    } else if (character === '"' || character === "'") quote = character;
    else if (character === "[") open.push("]");
    else if (character === "(") open.push(")");
    else if ((character === "]" || character === ")") && open.pop() !== character) return undefined;
  }
  return open.length === 0 && quote === undefined ? parts : undefined;
}

/** The class `name` as its variants and what it does with each, without its `!`: `md:p-4!`'s `p-4`. */
export function partsOfClass(
  name: string,
): { readonly variants: readonly string[]; readonly utility: string } | undefined {
  const parts = partsOf(name, /:/);
  const utility = parts?.pop()?.replace(/^!|!$/g, "");
  return parts === undefined || utility === undefined ? undefined : { variants: parts, utility };
}

/**
 * Whether a class's variant `part` picks only the element or what's in it. One in brackets is a list
 * of selectors, each of which has to start with the element, `&`, or it's a condition, such as `@media`:
 * `[body:has(&)]:hidden` would hide the page, and so would `[&,body:has(&)]:hidden`.
 */
function isOwnVariant(part: string): boolean {
  const attribute = ATTRIBUTE_VARIANT.exec(part)?.[1] ?? "";
  if (/["']/.test(attribute) && !QUOTED_VALUE.test(attribute)) return false;
  if (!part.startsWith("[")) return true;
  if (part.startsWith("[@")) return CONDITION.test(part);
  const selectors = part.endsWith("]") ? partsOf(part.slice(1, -1), /,/) : undefined;
  // Tailwind writes a `_` as a space.
  return selectors?.every((selector) => /^_*&/.test(selector)) ?? false;
}

/** Why a component may not have a class. */
export type OwnClassFault =
  /** It loads something. */
  | "loads"
  /** How it's written could change the rest of the stylesheet, by one of these signs or functions. */
  | "sign"
  | "slash"
  | "function"
  /** Or in a way that has no name. */
  | "written"
  /** It styles more of the page than what has it and what's in it, by a rule of its own or not. */
  | "at-rule"
  | "page";

/**
 * Why a component may not have the class `name`, or undefined if it may. It's the first of two
 * checks, on how it's written: the stylesheet's own (`createOwnClassGate` in the pipeline) is on what
 * it compiles to.
 */
export function ownClassFault(name: string): OwnClassFault | undefined {
  if (LOADING_CLASS.test(name)) return "loads";
  if (!CLASS_TEXT.test(name)) {
    if (ENDS_A_RULE.test(name)) return "sign";
    return SLASH_THEN_QUOTE.test(name) ? "slash" : "written";
  }
  if (MADE_UP.test(name)) return "function";
  const parts = partsOfClass(name);
  if (parts === undefined) return "written";
  const refused = parts.variants.find((part) => !isOwnVariant(part));
  if (refused?.startsWith("[@")) return "at-rule";
  return PAGE_CLASSES.has(parts.utility) || refused !== undefined ? "page" : undefined;
}

/** Each class name in `names`, a `class` as it stands for, or none. */
export const classNamesIn = (names = ""): string[] =>
  names.split(/\s+/).filter((name) => name !== "");

/** Whether a component may have the class `name`; see {@link ownClassFault}. */
export const isOwnClass = (name: string): boolean => ownClassFault(name) === undefined;

/**
 * Whether a variant of a class, `part`, has a selector of its own that goes on from the element to
 * another tag, by a step that `takes`: a space in `[&_button]`, `~` in `[&~*]`. One whose brackets
 * don't pair may.
 */
function goesOn(part: string, takes: RegExp): boolean {
  if (!part.startsWith("[&") && !part.startsWith("[_")) return false;
  const selectors = partsOf(part.slice(1, -1), /,/);
  if (selectors === undefined) return true;
  return selectors.some((selector) => {
    const all = selector.replaceAll("_", " ").trim();
    const [element, ...others] = partsOf(all, STEP) ?? [];
    if (element === undefined) return true;
    if (others.length === 0) return false;
    return takes.test(/^[\s>+~|]+/.exec(all.slice(element.length))?.[0] ?? "");
  });
}

/** What goes between two tags of a selector. */
const STEP = /[\s>+~|]/;

/**
 * daisyUI's classes that style any tag in what has them, or after it, such as a carousel's buttons:
 * a test compiles every class there is and fails when the list is out of date.
 */
export const REACHING_CLASSES: ReadonlySet<string> = new Set([
  "aura",
  "avatar",
  "avatar-placeholder",
  "breadcrumbs",
  "card-side",
  "countdown",
  "diff-item-1",
  "diff-item-2",
  "dock",
  "drawer-end",
  "drawer-side",
  "dropdown",
  "dropdown-open",
  "fab",
  "fab-close",
  "fab-flower",
  "fab-main-action",
  "filter",
  "floating-label",
  "footer",
  "footer-center",
  "hover-3d",
  "hover-gallery",
  "join",
  "menu",
  "menu-paged",
  "modal-backdrop",
  "otp",
  "otp-joined",
  "rating",
  "rating-half",
  "react-day-picker",
  "stack",
  "swap",
  "tab-content",
  "tabs-border",
  "tabs-bottom",
  "tabs-box",
  "tabs-lg",
  "tabs-lift",
  "tabs-md",
  "tabs-sm",
  "tabs-top",
  "tabs-xl",
  "tabs-xs",
  "text-rotate",
  "toast",
  "toggle",
  "vc",
  "wf-moving-strip",
  "wf-picture-strip",
  "wf-wall",
]);

/** Tailwind's that do: they set what's between the tags in what has them. */
const BETWEEN = /^-?(?:space|divide)-/;

/**
 * Whether the class `name`, one a component may have ({@link isOwnClass}), styles other tags than
 * the one that has it: those in it, or after it.
 */
export function reachesOut(name: string): boolean {
  const { variants = [], utility = "" } = partsOfClass(name) ?? {};
  return (
    REACHING_CLASSES.has(utility) ||
    BETWEEN.test(utility) ||
    variants.some((part) => part === "*" || part === "**" || goesOn(part, STEP))
  );
}

/**
 * Whether the class `name`, one a component may have, styles tags after the one that has it, or in
 * those: `[&~*]:hidden`. None of {@link REACHING_CLASSES} does, by the same test.
 */
export const reachesPast = (name: string): boolean =>
  partsOfClass(name)?.variants.some((part) => goesOn(part, /[~+|]/)) ?? false;

/** Tailwind's classes that show what has them, each in its own way. */
const SHOWN =
  /^(?:block|inline|inline-block|flex|inline-flex|grid|inline-grid|contents|flow-root|list-item|(?:inline-)?table(?:-[a-z-]+)?|\[display:.+\])$/;
const HIDDEN = /^(?:hidden|\[display:_*none_*\])$/;
/** And those that say whether it's seen, where it is. */
const SEEN = /^(?:visible|invisible|collapse|\[visibility:.+\])$/;

/** A variant that's as true of what's round a tag as of the tag: the window's, or of what's round both. */
const OF_THE_PAGE =
  /^(?:not-)?(?:sm|md|lg|xl|2xl|(?:min|max)-.+|@.+|\[@.+|dark|print|portrait|landscape|rtl|ltr|noscript|forced-colors|(?:(?:any-)?pointer|motion|contrast|supports|group)-.+)$/;

/**
 * The classes that hide what's round a tag wherever `names`, the tag's own, hide it, so the keyboard
 * finds nothing there (#2164). Where it shows, it's `inline`, whatever the tag is: a box of its own
 * would change the size of one as tall as what it's in (`h-full`).
 *
 * None if one hides it by something that's true of the tag alone (`first:hidden`), as what's round it
 * can't tell when it shows; nor if two contradict each other (`hidden inline-block`), as which one wins
 * is the stylesheet's to say. The keyboard then stops there, but nothing that shows is hidden.
 */
export function hiddenAsIn(names: readonly string[]): string[] {
  const all = names.flatMap((name) => {
    const { variants = [], utility = "" } = partsOfClass(name) ?? {};
    const does = HIDDEN.test(utility)
      ? "hidden"
      : SHOWN.test(utility)
        ? "inline"
        : SEEN.test(utility)
          ? utility
          : undefined;
    if (does === undefined) return [];
    const when = variants.join(":");
    return [
      {
        variants,
        when,
        does,
        made: name.slice(when === "" ? 0 : when.length + 1).replace(utility, does),
      },
    ];
  });
  const hides = new Set(all.flatMap(({ does, when }) => (does === "hidden" ? [when] : [])));
  if (all.some(({ does, when }) => does === "inline" && hides.has(when))) return [];
  if (!all.every(({ variants }) => variants.every((each) => OF_THE_PAGE.test(each)))) return [];
  return all.flatMap(({ variants, does, made }) =>
    does === "inline" && hides.size === 0 ? [] : [[...variants, made].join(":")],
  );
}

/** A class that makes what has it larger or smaller, and by how much of a hundred. */
const SCALE = /^-?(?:scale|zoom)-(?:[xyz]-)?(.+)$/;

/** Those that could hide what has them, or all but a part of it, or make it smaller. */
const COVERS =
  /^(?:sr-only|mask(?:-.+)?|(?:transform|filter|clip-path)-[[(].+|\[(?:all|opacity|scale|zoom|transform|clip|clip-path|mask|filter)\b.+)$/;

/** Whether the class `name` is `!important`, before what it does or after it. */
export const isImportant = (name: string): boolean => name.endsWith("!") || /(?:^|:)!/.test(name);

/**
 * Whether the class `name`, on a button or on what's round it, could leave it too small to press or
 * unseen while the keyboard is on it (WCAG 2.4.7, 2.5.8), whatever Webforge gives it: one that
 * scales it down, clips it, or sees through it by force. A plain `opacity-0` isn't one, as Webforge's
 * own class wins over it.
 */
export function shrinksOrHides(name: string): boolean {
  const utility = partsOfClass(name)?.utility ?? "";
  const scale = SCALE.exec(utility)?.[1];
  if (scale !== undefined && scale !== "none" && scale !== "3d") return !(Number(scale) >= 100);
  return COVERS.test(utility) || (isImportant(name) && utility.startsWith("opacity-"));
}

/** A style that hides what has it. */
const HIDING_STYLE = /(?:^|;)\s*(?:display:\s*none|visibility:\s*(?:hidden|collapse))/i;

/** Whether the opening tag `tag`, cleaned, could keep what's in it from a screen reader. */
function isUnheard(tag: string): boolean {
  const attributes = attributesIn(tag);
  const names = unescapeHtml(attributeOf(attributes, "class") ?? "").split(" ");
  return (
    attributeOf(attributes, "aria-hidden") === "true" ||
    attributes.some(([name]) => name === "hidden") ||
    HIDING_STYLE.test(attributeOf(attributes, "style") ?? "") ||
    names.some((name) => /^(?:hidden|invisible|collapse)$/.test(partsOfClass(name)?.utility ?? ""))
  );
}

/** `html`, cleaned, without what a screen reader may not hear: what's hidden from it, on any device. */
export function heardIn(html: string): string {
  let heard = "";
  let from = 0;
  /** How many tags what's being read is in, from the one that hides it. */
  let hidden = 0;
  for (const { 0: tag, 1: closing, index } of html.matchAll(ANY_TAG)) {
    const end = index + tag.length;
    if (hidden > 0) {
      if (closing !== "") hidden -= 1;
      else if (!tag.endsWith("/>")) hidden += 1;
      if (hidden === 0) from = end;
    } else if (closing === "" && isUnheard(tag)) {
      heard += html.slice(from, index);
      if (tag.endsWith("/>")) from = end;
      else hidden = 1;
    }
  }
  return hidden > 0 ? heard : heard + html.slice(from);
}

/** Where a component's own link may go: anywhere else is a link field's, which Site Check reads. */
const OWN_LINK = /^(?:mailto:|tel:|#)/i;

/**
 * A picture written into the code, of a kind that's only pixels. Never an SVG: nothing in one is
 * cleaned, and a few clips in it that clip each other keep the browser drawing without end, the
 * editor's and a visitor's (see `CUSTOM_CODE_TAGS`).
 */
const OWN_PICTURE = /^data:image\/(?:png|jpe?g|gif|webp|avif)[;,]/i;

/** A `sizes` attribute's characters: lengths and media conditions, and nothing that loads. */
const SIZES = /^[\w\s().,:%<>=+*/-]{1,500}$/;

/** `attribs` without `name`, unless `keep` takes its value. */
const only = (
  attribs: sanitizeHtml.Attributes,
  name: string,
  keep: (value: string) => boolean,
): sanitizeHtml.Attributes => {
  const { [name]: value, ...rest } = attribs;
  return value !== undefined && keep(value) ? attribs : rest;
};

const IN_SVG: ReadonlySet<string> = new Set(SVG_TAGS);

/** A tag in cleaned HTML, opening or closing, where a `<` starts a tag and a value is in quotes. */
export const ANY_TAG = /<(\/?)([a-z][a-z0-9]*)(?:\s[^"<>]*(?:"[^"]*"[^"<>]*)*)?>/gi;

/**
 * `html`, cleaned, with only SVG's own tags left in each `<svg>`, and the text of the others. It's
 * done after the cleaning, which leaves every tag closed: the two of a pair go together.
 */
function withPlainSvgs(html: string): string {
  /** How many `<svg>`s what's being read is in. */
  let svgs = 0;
  return html.replace(ANY_TAG, (tag, closing: string, name: string) => {
    if (name === "svg") svgs += closing === "" ? 1 : -1;
    return svgs > 0 && !IN_SVG.has(name) ? "" : tag;
  });
}

/** An attribute as cleaned HTML has it: its name, and its value still escaped. */
export type Attribute = readonly [name: string, value: string | undefined];

/**
 * An opening tag in cleaned HTML, where a `<` starts a tag and a value is always in quotes: its name,
 * its attributes and how it ends.
 */
export const OPENING_TAG = /<([a-z][a-z0-9]*)((?: [a-z][a-z0-9:-]*(?:="[^"]*")?)*)( \/)?>/gi;
const ATTRIBUTE = / ([a-z][a-z0-9:-]*)(?:="([^"]*)")?/gi;

/**
 * The attributes in `text`, what {@link OPENING_TAG} found of a tag's: read one after another, so what
 * a person typed into one's value is never taken for another.
 */
export const attributesIn = (text: string): Attribute[] =>
  [...text.matchAll(ATTRIBUTE)].map(([, name = "", value]) => [name, value]);

/** The value of the attribute `wanted`, if it has one. */
export const attributeOf = (attributes: readonly Attribute[], wanted: string): string | undefined =>
  attributes.find(([name]) => name === wanted)?.[1];

/** `html`, cleaned, or one tag of it, with what `write` gives for the value of each attribute `wanted`. */
export const withAttribute = (
  html: string,
  wanted: string,
  write: (value: string) => string | undefined,
): string =>
  html.replace(ANY_TAG, (tag) =>
    tag.replace(ATTRIBUTE, (whole, name: string, value = "") => {
      if (name !== wanted) return whole;
      const written = write(value);
      return written === undefined ? "" : ` ${name}="${written}"`;
    }),
  );

const OPTIONS: sanitizeHtml.IOptions = {
  ...CUSTOM_CODE_OPTIONS,
  allowedTags: [...CUSTOM_CODE_TAGS, "button"],
  allowedAttributes: {
    ...CUSTOM_CODE_ATTRIBUTES,
    "*": [...(CUSTOM_CODE_ATTRIBUTES["*"] ?? []), BEHAVIOUR_ATTRIBUTE],
    button: ["type"],
    a: [...(CUSTOM_CODE_ATTRIBUTES.a ?? []), HOLE_ATTRIBUTE],
    img: [...(CUSTOM_CODE_ATTRIBUTES.img ?? []), "sizes", HOLE_ATTRIBUTE],
    div: [HOLE_ATTRIBUTE],
  },
  // A tag's own is applied first, then every tag's.
  transformTags: {
    ...CUSTOM_CODE_TRANSFORMS,
    "*": (tagName, attribs) => {
      const safe = CUSTOM_CODE_TRANSFORMS["*"](tagName, attribs).attribs;
      const kept = Object.fromEntries(
        Object.entries(safe).filter(([name]) => PLAIN_NAME.test(name)),
      );
      if (kept.class === undefined) return { tagName, attribs: kept };
      const classes = kept.class.split(/\s+/).filter((name) => name !== "" && isOwnClass(name));
      const { class: _all, ...rest } = kept;
      return {
        tagName,
        attribs: classes.length === 0 ? rest : { ...rest, class: classes.join(" ") },
      };
    },
    // Only ever pressed: it sends no form, whatever the component wrote.
    button: (tagName, attribs) => ({ tagName, attribs: { ...attribs, type: "button" } }),
    a: (tagName, attribs) =>
      CUSTOM_CODE_TRANSFORMS.a(
        tagName,
        only(attribs, "href", (href) => OWN_LINK.test(href)),
      ),
    img: (tagName, attribs) => ({
      tagName,
      attribs: only(
        only(attribs, "src", (src) => OWN_PICTURE.test(src)),
        "sizes",
        (sizes) => SIZES.test(sizes),
      ),
    }),
  },
};

/**
 * What a site's own component drew, cleaned for the canvas and the website alike (ADR 0028 point 7).
 * It starts from Custom Code's rules for the canvas (`sanitizeCustomCode`), and is stricter, as
 * someone else's code wrote it and nothing cleans it again on its way to a visitor:
 *
 * - no address in a class, and no class that styles more than the component;
 * - its own links go only to an email address, a phone number or a place on the page, and its own
 *   pictures are only those written into the code, but no SVG: others are fields, for the person to
 *   change;
 * - only SVG's own tags in an `<svg>`: a page's parser ends the drawing at any other, and a closing
 *   tag after it would then close the element the component is in.
 *
 * It keeps one tag more, `<button>`, which can only be pressed: none of what would send a form, open
 * something or take the focus by itself. And two attributes: {@link HOLE_ATTRIBUTE}, on the tags
 * `fillHoles` reads it from, and {@link BEHAVIOUR_ATTRIBUTE}, on any and whatever it asks for, so
 * `withPartsReady` (own-parts.ts) can say so. Neither reaches a page.
 */
export const cleanOwnHtml = (html: string): string => withPlainSvgs(sanitizeHtml(html, OPTIONS));

/** What a picture that opens larger has, as the cleaning leaves it. */
const ENLARGED = ` ${BEHAVIOUR_ATTRIBUTE}="lightbox"`;

/**
 * `html`, cleaned, in which a link or a button is pressed as one, whatever is in it: a click goes
 * where it does.
 *
 * - No picture in one opens larger, as one link can't be in another.
 * - A `<button>` in a link is a `<span>`, with all it had: no page may have one there, and it does
 *   what the link's own words do, whether or not the link goes anywhere.
 *
 * Told here, once, so the canvas, a page and the list of its scripts all go by the same.
 */
export function pressedAsOne(html: string): string {
  if (!html.includes(ENLARGED) && !html.includes("<button")) return html;
  /** How many links, and links and buttons, what's being read is in. */
  let links = 0;
  let holders = 0;
  return html.replace(ANY_TAG, (tag, closing: string, name: string) => {
    if (name === "a") links += closing === "" ? 1 : -1;
    if (name === "a" || name === "button") holders += closing === "" ? 1 : -1;
    if (name === "button" && links > 0) {
      return tag.replace(name, "span").replace(' type="button"', "");
    }
    return holders > 0 && name === "img" ? tag.replace(ENLARGED, "") : tag;
  });
}

/** The different classes in `html`, cleaned already. */
export const classesIn = (html: string): ReadonlySet<string> =>
  new Set(
    [...html.matchAll(ANY_TAG)].flatMap(([tag]) =>
      (attributeOf(attributesIn(tag), "class") ?? "").split(" ").filter((name) => name !== ""),
    ),
  );

/** `html`, cleaned already, or one tag of it, without the classes that are `refused`. */
export const withoutClasses = (html: string, refused: (name: string) => boolean): string =>
  withAttribute(html, "class", (names) => {
    const kept = names.split(" ").filter((name) => !refused(unescapeHtml(name)));
    return kept.length === 0 ? undefined : kept.join(" ");
  });

/** A table's parts, which end the cell they're read in when they're in no table of their own. */
const TABLE_PARTS = new Set([
  "caption",
  "col",
  "colgroup",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "tr",
]);

/** What a list's item is read through as a browser looks for the item it ends. */
const NOT_A_PLACE: ReadonlySet<string> = new Set([
  ..."a abbr address b bdi bdo cite code del dfn div em font i ins kbd label mark p q s samp".split(
    " ",
  ),
  ..."small span strong sub sup time u var".split(" "),
  // Out of an `<svg>`, its tags are only names a browser doesn't know.
  ...SVG_TAGS,
]);

/**
 * What `html`, cleaned, has in no place for it, if anything: a list's item in no list, or a table's
 * row or cell in no table. In a list or a table of the page, a browser would end the page's own item
 * or cell at it, and the component with it. It's refused wherever the component is, as an element
 * can be moved. A build reads the HTML as a browser does too, for all this can't tell.
 */
export function looseTagIn(html: string): "loose-list-item" | "loose-table-part" | undefined {
  let tables = 0;
  /** How many open tags a list's item could be in. The cleaning leaves every tag closed. */
  let places = 0;
  for (const [tag, closing = "", written = ""] of html.matchAll(ANY_TAG)) {
    const name = written.toLowerCase();
    if (closing !== "") {
      if (name === "table") tables -= 1;
      if (!NOT_A_PLACE.has(name)) places -= 1;
      continue;
    }
    if (tables === 0 && TABLE_PARTS.has(name)) return "loose-table-part";
    if (places === 0 && name === "li") return "loose-list-item";
    if (tag.endsWith("/>")) continue;
    if (name === "table") tables += 1;
    if (!NOT_A_PLACE.has(name)) places += 1;
  }
  return undefined;
}
