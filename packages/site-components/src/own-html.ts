import sanitizeHtml from "sanitize-html";
import {
  CUSTOM_CODE_ATTRIBUTES,
  CUSTOM_CODE_OPTIONS,
  CUSTOM_CODE_TRANSFORMS,
} from "./custom-code.js";

/**
 * The attribute by which a component's HTML says a field's picture, link or rich text goes there
 * (ADR 0028 point 7): `@webforge/component`'s `Picture`, `Link` and `RichText` write it, and
 * `fillHoles` puts them in. Named in both, as that package loads nothing but React; a test there
 * holds the two equal.
 */
export const HOLE_ATTRIBUTE = "data-wf-field";

/** The tag each kind of field's place is: the attribute is kept on no other. */
export const HOLE_TAGS = { img: "media", a: "link", div: "richtext" } as const;

/** An attribute's name as one is written: `aria-*` lets others through. */
const PLAIN_NAME = /^[a-z][a-z0-9:-]*$/;

/**
 * What a class can load something by, as its CSS would: a function that takes an address, an
 * address on its own, or an escape that could hide either.
 */
const RISKY_CLASS = /(?:url|src|image)\(|image-set|expression\(|@import|\/\/|\\/i;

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
 * The parts of a class between its colons, but those inside brackets or quotes, as Tailwind reads
 * it: `md:[&_a]:p-4`'s three. Undefined when its brackets or quotes don't pair, which Tailwind may
 * read some other way.
 */
function partsOf(name: string): string[] | undefined {
  const parts = [""];
  const open: string[] = [];
  let quote: string | undefined;
  for (const character of name) {
    if (character === ":" && open.length === 0 && quote === undefined) {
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

/**
 * Whether a component may have the class `name`: one that loads nothing and styles only what has it
 * and what's in it. A variant in brackets is a selector, so it has to start with the element, `&`,
 * or be an at-rule: `[body:has(&)]:hidden` would hide the page.
 */
export function isOwnClass(name: string): boolean {
  const parts = RISKY_CLASS.test(name) ? undefined : partsOf(name);
  if (parts === undefined) return false;
  const utility = parts.at(-1)?.replace(/^!|!$/g, "") ?? "";
  return (
    !PAGE_CLASSES.has(utility) &&
    parts.slice(0, -1).every((part) => !part.startsWith("[") || /^\[[&@]/.test(part))
  );
}

/** Where a component's own link may go: anywhere else is a link field's, which Site Check reads. */
const OWN_LINK = /^(?:mailto:|tel:|#)/i;

/** A picture written into the code. */
const OWN_PICTURE = /^data:image\//i;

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

const OPTIONS: sanitizeHtml.IOptions = {
  ...CUSTOM_CODE_OPTIONS,
  allowedAttributes: {
    ...CUSTOM_CODE_ATTRIBUTES,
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
 *   pictures are only those written into the code: others are fields, for the person to change.
 *
 * It keeps one attribute more, {@link HOLE_ATTRIBUTE}, on the tags `fillHoles` reads it from.
 */
export const cleanOwnHtml = (html: string): string => sanitizeHtml(html, OPTIONS);
