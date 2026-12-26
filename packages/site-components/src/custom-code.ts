import sanitizeHtml from "sanitize-html";

/**
 * The tags Custom Code keeps where it is shown in the editor (the canvas, Storybook, the class
 * collection): structure, text, lists, tables, figures, images, links and inline SVG's shapes. No
 * scripts, styles, frames, embedded objects or forms: nothing that runs, loads or posts.
 *
 * Each is written as the parser hands it over, or it never matches: inside an `<svg>` that's with
 * SVG's own capitals (`linearGradient`), and everywhere else in lower case (#2833).
 */
export const CUSTOM_CODE_TAGS: readonly string[] = [
  // Structure and text.
  ...["div", "span", "p", "br", "hr", "section", "article", "header", "footer", "nav", "aside"],
  ...["main", "h1", "h2", "h3", "h4", "h5", "h6", "strong", "b", "em", "i", "u", "s", "small"],
  ...["mark", "sub", "sup", "blockquote", "q", "cite", "code", "pre", "kbd", "abbr", "time"],
  ...["address", "details", "summary", "a"],
  // Lists, tables, figures and images.
  ...["ul", "ol", "li", "dl", "dt", "dd", "table", "thead", "tbody", "tfoot", "tr", "th", "td"],
  ...["caption", "colgroup", "col", "figure", "figcaption", "img"],
  // Inline SVG's shapes: not its links (`a`, `use`), animations (`animate`, `set`), images or
  // foreign objects, any of which can carry a script or a request.
  ...["svg", "g", "path", "circle", "ellipse", "line", "polyline", "polygon", "rect", "text"],
  ...["tspan", "defs", "title", "desc", "linearGradient", "radialGradient", "stop", "clipPath"],
];

/** The SVG attributes a shape is drawn with, in lower case, as the parser hands over every one. */
const SVG_ATTRIBUTES = [
  ...["viewbox", "xmlns", "fill", "fill-rule", "fill-opacity", "stroke", "stroke-width"],
  ...["stroke-linecap", "stroke-linejoin", "stroke-opacity", "opacity", "transform", "d", "cx"],
  ...["cy", "r", "rx", "ry", "x", "y", "x1", "y1", "x2", "y2", "points", "width", "height"],
  ...["offset", "stop-color", "stop-opacity", "gradientunits", "gradienttransform", "clip-path"],
  ...["spreadmethod", "fx", "fy", "fr", "clippathunits", "clip-rule"],
  ...["stroke-dasharray", "stroke-dashoffset", "stroke-miterlimit", "preserveaspectratio"],
  ...["text-anchor", "dominant-baseline", "dx", "dy", "font-family", "font-size", "font-style"],
  ...["font-weight", "letter-spacing"],
];

/**
 * A style that could load or run something: a URL (an image from the web), as `url()` or its newer
 * spelling `src()`, or a CSS escape.
 */
const RISKY_STYLE =
  /url\s*\(|src\s*\(|image-set|expression\s*\(|@import|\\|javascript:|behaviou?r/i;

/**
 * An id's characters, for the patterns below. Any character past ASCII counts, as drawing programs
 * name a gradient in their own language ("Dégradé_sans_nom_2"), and none of them means anything
 * else in CSS or an address.
 */
const ID = String.raw`[\w.:\u0080-\uffff-]+`;

/**
 * CSS's white space. Not `\s`, which also has a few of the characters an id may: a long run of
 * those could be split between the two in so many ways that trying them all would take minutes.
 */
const SPACE = String.raw`[ \t\n\r\f]*`;

/** A reference to something in the same code, such as a gradient: `url(#grad)`. */
const SAME_DOCUMENT_URL = new RegExp(String.raw`url\(${SPACE}(["']?)#${ID}\1${SPACE}\)`, "gi");

/**
 * Whether an SVG attribute's value could load something (S22): `fill`, `stroke` and `clip-path`
 * take `url()` as a style does, so each is checked as one, but a same-document `url(#id)` stays.
 */
const riskyAttribute = (value: string): boolean =>
  RISKY_STYLE.test(value.replace(SAME_DOCUMENT_URL, ""));

/**
 * A declaration that paints or clips with something in the same code: `fill: url(#grad)`. Only
 * these three properties: in others, such as `background-image`, the browser asks for the page's
 * own address (#2892).
 */
const SAME_DOCUMENT_PAINT = new RegExp(
  String.raw`^(\s*(?:fill|stroke|clip-path)\s*:\s*)url\(${SPACE}(["']?)#${ID}\2${SPACE}\)`,
  "i",
);

/**
 * Whether `part`, from between two of a style's `;`, is a whole declaration: no comment or block
 * in it, and its quotes and brackets closed. If not, that `;` was inside one of them, and a
 * browser reads the style some other way. Exported for its tests: the parser of styles drops most of
 * these too, so a missing check here wouldn't show in what comes out.
 */
export const isWhole = (part: string): boolean => {
  // CSS ends a quoted text at a new line, so one that goes on past it isn't closed.
  const unquoted = part.replace(/"[^"\n\r\f]*"|'[^'\n\r\f]*'/g, "");
  if (/\/\*|["'[\]{}]/.test(unquoted)) return false;
  let open = 0;
  for (const [bracket] of unquoted.matchAll(/[()]/g)) {
    open += bracket === "(" ? 1 : -1;
    if (open < 0) return false;
  }
  return open === 0;
};

/**
 * Whether a style could load or run something. One with a `url()` is kept only if every part is a
 * whole declaration, and none is risky but for a same-document `url(#id)` it paints with.
 */
const riskyStyle = (style: string): boolean =>
  RISKY_STYLE.test(style) &&
  !style
    .split(";")
    .every((part) => isWhole(part) && !RISKY_STYLE.test(part.replace(SAME_DOCUMENT_PAINT, "$1")));

/** The attributes a gradient takes its colours from another by. */
const GRADIENT_LINKS = ["href", "xlink:href"];

/** Something in the same code, and nothing else: `#grad`. */
const SAME_DOCUMENT_ID = new RegExp(`^#${ID}$`);

/**
 * A gradient, linked to another in the same code or to nothing (#2892). This is the only check of
 * `xlink:href`: `allowedSchemesAppliedToAttributes` doesn't cover it.
 */
const gradient: sanitizeHtml.Transformer = (tagName, attribs) => ({
  tagName,
  attribs: Object.fromEntries(
    Object.entries(attribs).filter(
      ([name, value]) => !GRADIENT_LINKS.includes(name) || SAME_DOCUMENT_ID.test(value),
    ),
  ),
});

/** Each attribute a shape is drawn with, as its value is checked. */
const SVG_ATTRIBUTE_NAMES: ReadonlySet<string> = new Set(SVG_ATTRIBUTES);

/** The attributes each tag keeps, and those every tag does (`*`). */
export const CUSTOM_CODE_ATTRIBUTES: Readonly<Record<string, string[]>> = {
  "*": ["class", "id", "title", "lang", "dir", "role", "aria-*", "style", ...SVG_ATTRIBUTES],
  a: ["href", "target", "rel"],
  img: ["src", "alt", "width", "height"],
  ol: ["start", "reversed"],
  td: ["colspan", "rowspan"],
  th: ["colspan", "rowspan", "scope"],
  time: ["datetime"],
  linearGradient: GRADIENT_LINKS,
  radialGradient: GRADIENT_LINKS,
};

const TRANSFORM_TAGS: Readonly<Record<string, sanitizeHtml.Transformer>> = {
  linearGradient: gradient,
  radialGradient: gradient,
  // A link to a new tab can't reach back into the page that opened it.
  a: (tagName, attribs) => {
    const { target, rel: _rel, ...rest } = attribs;
    return {
      tagName,
      attribs: target === "_blank" ? { ...rest, target, rel: "noopener noreferrer" } : rest,
    };
  },
};

/** A style without its `clip-path`, or nothing when that was all of it. */
const unclippedStyle = (style: string): string | undefined =>
  style
    .split(";")
    .filter((part) => !/^\s*clip-path\s*:/i.test(part))
    .join(";")
    .trim() || undefined;

/** Every tag's attributes, checked. `inClip` is whether it's a `<clipPath>` or in one. */
const checked =
  (inClip: () => boolean): sanitizeHtml.Transformer =>
  (tagName, attribs) => {
    const { style, ...rest } = attribs;
    const kept = Object.fromEntries(
      Object.entries(rest).filter(
        ([name, value]) =>
          !SVG_ATTRIBUTE_NAMES.has(name) ||
          !(riskyAttribute(value) || (name === "clip-path" && inClip())),
      ),
    );
    if (style === undefined || riskyStyle(style)) return { tagName, attribs: kept };
    const safe = inClip() ? unclippedStyle(style) : style;
    return { tagName, attribs: safe === undefined ? kept : { ...kept, style: safe } };
  };

/**
 * What a drawing's clips need of the code round them, for one piece of code:
 * - A clip isn't clipped by another. Each level multiplies the work, so a few thousand characters
 *   could keep the browser drawing without end, and the editor with it.
 * - A clip that had a `<use>`, as Adobe Illustrator writes every one, goes whole. Without what the
 *   `<use>` brought it would hide all it clips; without the clip, that shows uncut.
 */
const clipOptions = (): sanitizeHtml.IOptions => {
  /** Whether each `<clipPath>` that's open has had a `<use>`, the innermost last. */
  const open: boolean[] = [];
  let lostUse = false;
  return {
    onOpenTag: (name) => {
      if (name === "clipPath") open.push(false);
      else if (name === "use" && open.length > 0) open[open.length - 1] = true;
    },
    onCloseTag: (name) => {
      if (name === "clipPath") lostUse = open.pop() ?? false;
    },
    // Asked as each tag closes, straight after `onCloseTag`.
    exclusiveFilter: ({ tag }) => tag === "clipPath" && lostUse,
    transformTags: { ...TRANSFORM_TAGS, "*": checked(() => open.length > 0) },
  };
};

const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [...CUSTOM_CODE_TAGS],
  allowedAttributes: CUSTOM_CODE_ATTRIBUTES,
  // Nothing from the web on the canvas: no http(s) links or images, only a page's own and mail or
  // phone links, and images written into the code (`data:` on an image only).
  allowedSchemes: ["mailto", "tel"],
  allowedSchemesByTag: { img: ["data"] },
  allowedSchemesAppliedToAttributes: ["href", "src", "cite"],
  allowProtocolRelative: false,
  disallowedTagsMode: "discard",
  // What a dropped tag held is dropped with it, not shown as text.
  nonTextTags: [
    ...["script", "style", "textarea", "option", "noscript", "template", "iframe", "object"],
    ...["xmp", "noembed", "noframes", "plaintext", "math"],
  ],
  parser: { lowerCaseAttributeNames: true },
};

/**
 * Custom Code (F-ED-15) made safe to show in the editor: its markup without anything that runs,
 * loads or posts (scripts, styles, frames, forms, event handlers, `javascript:` and web
 * addresses, risky styles). The export writes the code as it is (`RenderContext.rawCustomCode`).
 */
export function sanitizeCustomCode(code: string): string {
  return sanitizeHtml(code, { ...OPTIONS, ...clipOptions() });
}
