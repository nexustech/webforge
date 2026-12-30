// What a component's drawing loses, or could be better for, on its way to the website, for its check
// (C8, #2166). The rules are the cleaning's, asked and never written again here, so one it gains
// is told of by itself.
import {
  COLOR_ROLES,
  type ComponentProblem,
  type ComponentProblemCode,
  componentProblem,
  escapeRegExp,
  isExternalUrl,
  type OwnDrawingProblem,
  PROBLEM_NAME_MAX,
  plainText,
  unescapeHtml,
} from "@webforge/model";
import { keptOf, replaceDeadButtons } from "./own-cleaned.js";
import {
  ANY_TAG,
  attributeOf,
  attributesIn,
  BEHAVIOUR_ATTRIBUTE,
  classNamesIn,
  cleanOwnHtml,
  HOLE_ATTRIBUTE,
  OPENING_TAG,
  ownClassFault,
  partsOfClass,
} from "./own-html.js";
import { withPartsReady } from "./own-parts.js";

/** A thing found, by its code, with what it's called in the drawing. */
type Found = Omit<ComponentProblem, "line" | "when">;

/** A tag as React or the component's own HTML has it: its name and its attributes' text. */
const RAW_TAG = /<(\/?)([a-z][\w:.-]*)((?:[\s/][^"<>]*(?:"[^"]*"[^"<>]*)*)?)>/gi;
/** An attribute there: its name, and its value still escaped, however it's quoted. */
const RAW_ATTRIBUTE =
  /(?<![^\s"'/])([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+)))?/g;

/** A tag's attributes' `text` as lower-case names and the values they stand for: the first of each, as a browser has it. */
function writtenIn(text: string): ReadonlyMap<string, string> {
  const written = new Map<string, string>();
  for (const [, name = "", double, single, bare] of text.matchAll(RAW_ATTRIBUTE)) {
    const lower = name.toLowerCase();
    if (!written.has(lower)) written.set(lower, unescapeHtml(double ?? single ?? bare ?? ""));
  }
  return written;
}

/**
 * Each opening tag in `html`, a drawing as the component's code wrote it: its lower-case name and
 * what its attributes stand for. Its time grows with the length alone, whatever the code wrote.
 */
export function* openedIn(
  html: string,
): Generator<{ readonly name: string; readonly attributes: ReadonlyMap<string, string> }> {
  for (const [, closing, name = "", text = ""] of html.matchAll(RAW_TAG)) {
    if (closing === "") yield { name: name.toLowerCase(), attributes: writtenIn(text) };
  }
}

/** The tags of a form, which none of a component's can have. */
const FORM_TAGS: ReadonlySet<string> = new Set([
  "form",
  "input",
  "select",
  "option",
  "optgroup",
  "textarea",
  "label",
  "fieldset",
  "legend",
  "datalist",
  "output",
]);

const CLASS_PROBLEMS = {
  written: "class-written",
  loads: "class-loads",
  page: "class-page",
} as const satisfies Record<NonNullable<ReturnType<typeof ownClassFault>>, ComponentProblemCode>;

/** What the cleaning takes off the attribute `name` of a tag, which had `value` and keeps `kept`. */
function lostOf(name: string, value: string, kept: string | undefined): readonly Found[] {
  if (name === "class") {
    const left = new Set(classNamesIn(kept));
    return classNamesIn(value).flatMap((each) => {
      if (left.has(each)) return [];
      const fault = ownClassFault(each);
      return [{ code: fault === undefined ? "taken-out" : CLASS_PROBLEMS[fault], name: each }];
    });
  }
  if (kept !== undefined) return [];
  // An empty one, such as a text field's with nothing in it, has no address to name.
  if ((name === "href" || name === "src") && value.trim() !== "") {
    if (isExternalUrl(value)) return [{ code: "address", name: value.trim() }];
    // One of the site's own pages or files, which only a field can name.
    if (!/^\s*[a-z][a-z0-9+.-]*:/i.test(value)) return [{ code: "address-in-text", name: value }];
  }
  return [{ code: "taken-out", name }];
}

/** What the cleaning takes off the opening tag `tag`, inside an `<svg>` or not. */
function lostOfTag(tag: string, name: string, text: string, inSvg: boolean): readonly Found[] {
  const cleaned = cleanOwnHtml(inSvg ? `<svg>${tag}` : tag).slice(inSvg ? "<svg>".length : 0);
  const [, keptName = "", keptText = ""] = cleaned.match(new RegExp(OPENING_TAG.source, "i")) ?? [];
  const lower = name.toLowerCase();
  if (keptName.toLowerCase() !== lower) {
    if (lower === "script") return [{ code: "script" }];
    return [FORM_TAGS.has(lower) ? { code: "form" } : { code: "taken-out", name: `<${name}>` }];
  }
  const kept = new Map(attributesIn(keptText));
  return [...writtenIn(text)].flatMap(([attribute, value]) => {
    // As it's kept, whether or not it had a value.
    const left = kept.has(attribute) ? unescapeHtml(kept.get(attribute) ?? "") : undefined;
    return lostOf(attribute, value, left);
  });
}

/**
 * What the cleaning ({@link cleanOwnHtml}) takes out of `html`, a drawing as the component's code
 * wrote it: each different tag is cleaned by itself, and what comes back compared. `known` has what
 * each tag lost, for the next drawing of the same component, which has most of them again.
 */
export function takenOutOf(
  html: string,
  known: Map<string, readonly Found[]> = new Map(),
): readonly Found[] {
  const found = new Map<string, Found>();
  const seen = new Set<string>();
  let svgs = 0;
  for (const [tag, closing, name = "", text = ""] of html.matchAll(RAW_TAG)) {
    const isSvg = name.toLowerCase() === "svg";
    if (closing !== "") {
      if (isSvg) svgs = Math.max(0, svgs - 1);
      continue;
    }
    const inSvg = svgs > 0;
    if (isSvg && !tag.endsWith("/>")) svgs += 1;
    // React's own, for a picture with an address: the component's author never wrote it.
    if (/^link$/i.test(name) && /\srel="preload"/.test(text)) continue;
    const key = `${inSvg} ${tag}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const lost = known.get(key) ?? lostOfTag(tag, name, text, inSvg);
    known.set(key, lost);
    for (const each of lost) {
      found.set(`${each.code} ${each.name}`, each);
    }
  }
  return [...found.values()];
}

/** What stops a drawing from showing, as its author is told it: undefined for what no check meets. */
const STOPPED: Readonly<
  Record<Exclude<OwnDrawingProblem, "values">, ComponentProblemCode | undefined>
> = {
  // The site's say, and its age: a check draws neither a site's element nor one kept for later.
  untrusted: undefined,
  newer: undefined,
  code: "moves",
  "loose-list-item": "loose-list-item",
  "loose-table-part": "loose-table-part",
  "loose-in-table": "loose-in-table",
  "too-many-classes": "too-many-classes",
  "unknown-behaviour": "unknown-behaviour",
  "misplaced-part": "misplaced-part",
};

/** Why `html`, as the component's code wrote it, isn't shown, for the `problem` it was given. */
export function stoppedBy(problem: OwnDrawingProblem, html: string): Found | undefined {
  if (problem !== "values") {
    const code = STOPPED[problem];
    return code === undefined ? undefined : { code };
  }
  return { code: keptOf(html) === undefined ? "drawing-too-long" : "too-many-slides" };
}

/** A class that colours what's behind a text, whole: a tint or a colour on hover isn't one. */
const GROUND = new RegExp(
  `^bg-(?:${COLOR_ROLES.join("|")}|white|black|[a-z]+-\\d{2,3}|\\[#\\w+\\])$`,
);

/** `text-…` that says how large a text is or where it goes, and not its colour. */
const NO_COLOUR =
  /^text-(?:xs|sm|base|lg|\d?xl|left|center|right|justify|start|end|wrap|nowrap|balance|pretty|ellipsis|clip|\[(?:length:|[\d.]|calc|clamp|min|max)[^\]]*\])$/;

/** daisyUI's that give what has them a text colour of its own. */
const COLOURED = /^(?:btn|badge|alert|link)(?:-|$)/;

const setsColour = (name: string): boolean => {
  const utility = partsOfClass(name)?.utility.replace(/\/[\d.]+$/, "") ?? "";
  return (utility.startsWith("text-") && !NO_COLOUR.test(utility)) || COLOURED.test(utility);
};

/**
 * The classes in `html`, cleaned, that colour what's behind a text with nothing saying what colour
 * the text is, on it or round it: it takes the section's, which may not read there (#2965).
 */
function groundsOf(html: string): readonly string[] {
  const found = new Set<string>();
  type Round = { readonly ground: string | undefined; readonly coloured: boolean };
  const open: Round[] = [];
  let after = 0;
  const text = (round: Round | undefined) => {
    if (round?.ground !== undefined && !round.coloured) found.add(round.ground);
  };
  for (const { 0: tag, 1: closing, index } of html.matchAll(ANY_TAG)) {
    const round = open.at(-1);
    if (plainText(html.slice(after, index)) !== "") text(round);
    after = index + tag.length;
    if (closing !== "") {
      open.pop();
      continue;
    }
    const attributes = attributesIn(tag);
    const names = classNamesIn(unescapeHtml(attributeOf(attributes, "class") ?? ""));
    const own: Round = {
      ground: names.find((name) => GROUND.test(name)) ?? round?.ground,
      coloured:
        round?.coloured === true ||
        names.some(setsColour) ||
        /(?:^|;)\s*color:/i.test(attributeOf(attributes, "style") ?? ""),
    };
    // A place for rich text is text.
    if (tag.startsWith("<div") && attributeOf(attributes, HOLE_ATTRIBUTE) !== undefined) text(own);
    if (!tag.endsWith("/>")) open.push(own);
  }
  return [...found];
}

/**
 * What's worth saying of a drawing that shows: `html`, as the component's code wrote it, and `shown`,
 * that cleaned. It has a class that would style what Webforge draws in a carousel or tabs, a button
 * with nothing to do, or a colour behind text that has none of its own.
 */
export function worthSayingOf(html: string, shown: string): readonly Found[] {
  const round = new Set<string>();
  // With none, nothing is taken off.
  if (shown.includes(BEHAVIOUR_ATTRIBUTE)) {
    withPartsReady(cleanOwnHtml(html), (name) => round.add(name));
  }
  let dead = false;
  replaceDeadButtons(shown, (button, isField) => {
    dead ||= !isField;
    return button;
  });
  return [
    ...[...round].map((name) => ({ code: "class-round-parts" as const, name })),
    ...(dead ? [{ code: "dead-button" as const }] : []),
    ...groundsOf(shown).map((name) => ({ code: "background" as const, name })),
  ];
}

/** A form's first tag. */
const FORM_TAG = new RegExp(`<(?:${[...FORM_TAGS].join("|")})\\b`);

/** Where `found` is likely to be written in a source: its name as code has it. */
function patternOf({ code, name = "", field }: Found): RegExp | undefined {
  if (name === "") return code === "form" ? FORM_TAG : undefined;
  // Cut as it's told, so it isn't in the source as it is, and a long one takes too long to find.
  if (name.length > PROBLEM_NAME_MAX) return undefined;
  // What isn't there has no line: its helper's first is near it.
  if (code === "option-needed") return new RegExp(`<${escapeRegExp(field ?? "")}\\b`);
  if (code === "no-such-option") {
    return new RegExp(`<${escapeRegExp(field ?? "")}\\b[^<>]*?\\b${escapeRegExp(name)}(?![\\w-])`);
  }
  // A tag as it opens, and an attribute as React spells it: `tabIndex`, `strokeWidth`.
  if (name.startsWith("<")) return new RegExp(`${escapeRegExp(name.slice(0, -1))}(?![\\w-])`, "i");
  if (code === "taken-out") {
    return new RegExp(`(?<![\\w-])${name.split("-").map(escapeRegExp).join("-?")}(?![\\w-])`, "i");
  }
  return new RegExp(`(?<![\\w-])${escapeRegExp(name)}(?![\\w-])`);
}

/**
 * Makes each thing found in a drawing of `source` a problem, with the first line of `source` that has
 * it, if any does: it may be another use of the same thing, so its words name the thing too. `when`,
 * the draw that showed it. Each is looked for once, however many draws have it.
 */
export function problemsFoundIn(
  source: string,
): (found: Found, when?: ComponentProblem["when"]) => ComponentProblem {
  const ends = [...source.matchAll(/\n/g)].map(({ index }) => index);
  const lines = new Map<string, number | undefined>();
  const lineOf = (found: Found): number | undefined => {
    const match = patternOf(found)?.exec(source);
    if (match == null) return undefined;
    const end = match.index + match[0].length;
    const after = ends.findIndex((each) => each >= end);
    return (after === -1 ? ends.length : after) + 1;
  };
  return (found, when) => {
    const { code, ...about } = found;
    const key = JSON.stringify([code, about.field, about.name]);
    if (!lines.has(key)) lines.set(key, lineOf(found));
    return componentProblem(code, { ...about, line: lines.get(key), when });
  };
}
