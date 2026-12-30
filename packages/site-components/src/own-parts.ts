import { unescapeHtml } from "@webforge/model";
import {
  ANY_TAG,
  type Attribute,
  attributeOf,
  attributesIn,
  BEHAVIOUR_ATTRIBUTE,
  pressedAsOne,
  reachesOut,
  reachesPast,
  shrinksOrHides,
  withoutClasses,
} from "./own-html.js";

// What a component of the site's own asks of Webforge's scripts (#2164), read from its drawing once
// it's cleaned: which parts, where each one is, and whether it's in a place its script can work in.
// No React in it, as main asks it too.

/**
 * The scripts a component may ask for. Those that belong to the page, not to a part of it, aren't
 * here, nor is what loads another site.
 */
export type OwnBehaviour = "lightbox" | "carousel" | "tabs";

/** What's true of one kind of part. */
type PartRule = {
  /** The one tag that may be it. */
  readonly tag: string;
  /** The options that may follow its name, in this order. */
  readonly options?: RegExp;
  /** The part it goes straight in, and whether nothing comes before it there. */
  readonly in?: string;
  readonly first?: true;
  /** Webforge draws controls of its own in it, and only its own parts go straight in it. */
  readonly frame?: true;
};

/**
 * What a component may mark by {@link BEHAVIOUR_ATTRIBUTE}, as `@webforge/component`'s helpers do.
 * What else is asked of where one goes is in {@link fits}.
 */
const PARTS = {
  /** A picture that opens larger. */
  lightbox: { tag: "img" },
  carousel: {
    tag: "div",
    options: /^(?: dots-(?:above|under))?(?: fade)?(?: autoplay-(?:5|7|10))?$/,
    frame: true,
  },
  "carousel-controls": { tag: "div", in: "carousel", first: true },
  next: { tag: "button" },
  previous: { tag: "button" },
  slide: { tag: "div", in: "carousel" },
  tabs: { tag: "div", frame: true },
  tab: { tag: "div", in: "tabs" },
  "tab-label": { tag: "p", in: "tab", first: true },
} as const satisfies Readonly<Record<string, PartRule>>;

type PartName = keyof typeof PARTS;

const ruleOf = (name: PartName): PartRule => PARTS[name];

/** What the attribute's value `asked`, on `tag`, is a mark of, if it's one that's offered. */
function partNamed(asked: string, tag: string): PartName | undefined {
  const [name = ""] = asked.split(" ");
  if (!Object.hasOwn(PARTS, name)) return undefined;
  const part = ruleOf(name as PartName);
  const options = asked.slice(name.length);
  return part.tag === tag && (part.options?.test(options) ?? options === "")
    ? (name as PartName)
    : undefined;
}

/** A part a component marked. */
export type OwnPart = {
  readonly name: PartName;
  /** What follows its name: `fade`, `autoplay-7`. */
  readonly options: readonly string[];
  readonly attributes: readonly Attribute[];
  /** Where its opening tag starts in the HTML, where what's in it does, and its closing tag. */
  readonly start: number;
  readonly inside: number;
  readonly close: number;
  /** The parts whose nearest part it is, in order. */
  readonly parts: readonly OwnPart[];
};

/** A part whose end, and what's in it, are still being read. */
type OpenPart = OwnPart & { close: number; readonly parts: OwnPart[] };

/** An element of the HTML, as it's read. */
type Element = {
  readonly start: number;
  readonly inside: number;
  close: number;
  readonly round: Element | undefined;
  readonly part: OpenPart | undefined;
  /** Of it and all that's round it: the nearest part, and whether any is what each says. */
  readonly nearest: OpenPart | undefined;
  readonly inPressed: boolean;
  readonly inCarousel: boolean;
  readonly inControls: boolean;
};

/** What's wrong with the parts of a drawing, by the reason it's not shown. */
type PartFault = "unknown-behaviour" | "misplaced-part";

/** Whether the part `name`, whose tag starts at `start`, may be straight in `round`. */
function fits(name: PartName, start: number, round: Element | undefined): boolean {
  const { in: holder, first } = ruleOf(name);
  if (holder !== undefined) {
    return round?.part?.name === holder && (first !== true || round.inside === start);
  }
  switch (name) {
    case "carousel":
    case "tabs":
      // A strip in a strip can't be scrolled by a finger, and a click can't do two things.
      return round === undefined || !(round.inPressed || round.inCarousel);
    case "next":
    case "previous": {
      const controls = round?.nearest;
      return (
        controls?.name === "carousel-controls" &&
        round?.inPressed === false &&
        !controls.parts.some((each) => each.name === name)
      );
    }
    default:
      return true;
  }
}

/** `html`'s elements, in order, its parts among them, and the first thing wrong with those. */
type Reading = {
  readonly elements: readonly Element[];
  readonly parts: readonly OwnPart[];
  readonly fault: PartFault | undefined;
};

const NOTHING_READ: Reading = { elements: [], parts: [], fault: undefined };

function readingOf(html: string): Reading {
  if (!html.includes(BEHAVIOUR_ATTRIBUTE)) return NOTHING_READ;
  const elements: Element[] = [];
  const parts: OwnPart[] = [];
  let fault: PartFault | undefined;
  /** What's being read is in. */
  let round: Element | undefined;
  /** Where the last tag ended. */
  let after = 0;
  for (const { 0: whole, 1: closing, 2: written = "", index: start } of html.matchAll(ANY_TAG)) {
    const tag = written.toLowerCase();
    const frame = round?.part !== undefined && isFrame(round.part) ? round.part.name : undefined;
    if (frame !== undefined && html.slice(after, start).trim() !== "") fault ??= "misplaced-part";
    after = start + whole.length;
    if (closing !== "") {
      if (round === undefined) continue;
      round.close = start;
      if (round.part !== undefined) round.part.close = start;
      if (round.part?.name === "tab" && round.part.parts[0]?.name !== "tab-label") {
        fault ??= "misplaced-part";
      }
      round = round.round;
      continue;
    }
    const attributes = attributesIn(whole);
    const mark = attributes.find(([name]) => name === BEHAVIOUR_ATTRIBUTE);
    const asked = mark?.[1] ?? "";
    const name = partNamed(asked, tag);
    if (mark !== undefined && name === undefined) fault ??= "unknown-behaviour";
    if (frame !== undefined && (name === undefined || ruleOf(name).in !== frame)) {
      fault ??= "misplaced-part";
    }
    if (name !== undefined && !fits(name, start, round)) fault ??= "misplaced-part";
    const place = { start, inside: after, close: after };
    const part: OpenPart | undefined =
      name === undefined
        ? undefined
        : { ...place, name, options: asked.split(" ").slice(1), attributes, parts: [] };
    if (part !== undefined) {
      parts.push(part);
      round?.nearest?.parts.push(part);
    }
    const element: Element = {
      ...place,
      round,
      part,
      nearest: part ?? round?.nearest,
      inPressed: tag === "a" || tag === "button" || round?.inPressed === true,
      inCarousel: name === "carousel" || round?.inCarousel === true,
      inControls: name === "carousel-controls" || round?.inControls === true,
    };
    elements.push(element);
    if (!whole.endsWith("/>")) round = element;
  }
  return { elements, parts, fault };
}

/** The parts marked in `html`, cleaned, in order. */
export const ownPartsIn = (html: string): readonly OwnPart[] => readingOf(html).parts;

/** The parts Webforge draws controls of its own in: a carousel's pause button, the list of tabs. */
const isFrame = ({ name }: OwnPart): boolean => ruleOf(name).frame === true;

const isArrow = ({ name }: OwnPart): boolean => name === "next" || name === "previous";

/** The most slides one carousel has, or tabs: its script goes through them all at each move. */
export const OWN_SLIDES_MAX = 100;

/** The most carousels and tabs one element draws, in all: what's round each is drawn by itself. */
export const OWN_FRAMES_MAX = 100;

/**
 * Why a class is taken off: it `reaches` the controls Webforge draws, or it could make a carousel's
 * own arrow too small to press, or `hide` it.
 */
type TakenOff = "reaches" | "hides";

const reaches =
  (isOne: (name: string) => boolean) =>
  (name: string): TakenOff | undefined =>
    isOne(name) ? "reaches" : undefined;

/**
 * How a class on each of `elements` could reach the controls Webforge draws in a frame, if any could:
 * by styling what's in it, as it's the frame, or something round it, or among a component's own
 * arrows; or only by styling what's after it, as it's before the frame or before what's round that.
 * On one of those arrows, or round it, one that could keep it from the keyboard's user counts too.
 * In the elements' order.
 */
function waysToControls(
  { elements, parts }: Reading,
  end: number,
): readonly (((name: string) => TakenOff | undefined) | undefined)[] {
  const frames = parts.filter(isFrame).map(({ start }) => start);
  const arrows = parts.filter(isArrow).map(({ start }) => start);
  let next = 0;
  return elements.map(({ start, close, part, round, inControls }) => {
    while ((frames[next] ?? end) <= start) next += 1;
    const frame = frames[next] ?? end;
    if (inControls && arrows.some((arrow) => start <= arrow && arrow < close)) {
      return (name) => reaches(reachesOut)(name) ?? (shrinksOrHides(name) ? "hides" : undefined);
    }
    if (inControls || frame < close || (part !== undefined && isFrame(part))) {
      return reaches(reachesOut);
    }
    return frame < (round?.close ?? end) ? reaches(reachesPast) : undefined;
  });
}

/**
 * `html`, cleaned, as its parts ask for it to be, or why it can't be shown:
 *
 * - a name that isn't offered, or a part out of its place, as only code that doesn't use
 *   `@webforge/component`'s helpers as they say can have;
 * - a link or a button is pressed as one ({@link pressedAsOne}), once what's in it is checked: a
 *   carousel's arrow in a link is out of its place, not a word of the link's;
 * - a carousel with no slides, or tabs with none, is left out;
 * - no class styles the controls Webforge draws, such as the button that stops a carousel: one that
 *   styles other tags than its own is taken off whatever is round them, and one that styles what's
 *   after it off whatever is before them. In a slide, or a tab with neither in it, both stay.
 *
 * Told here, once, so the canvas, a page and the list of its scripts all go by the same. `takenOff`
 * hears of each class taken off, and why, for a component's check (#2166).
 */
export function withPartsReady(
  html: string,
  takenOff?: (name: string, why: TakenOff) => void,
): { readonly html: string } | { readonly problem: PartFault | "values" } {
  const reading = readingOf(html);
  const { elements, parts, fault } = reading;
  if (fault !== undefined) return { problem: fault };
  if (parts.length === 0) return { html: pressedAsOne(html) };
  const items = (part: OwnPart) =>
    part.parts.filter(({ name }) => name === "slide" || name === "tab").length;
  if (
    parts.filter(isFrame).length > OWN_FRAMES_MAX ||
    parts.some((part) => items(part) > OWN_SLIDES_MAX)
  ) {
    return { problem: "values" };
  }

  const ways = waysToControls(reading, html.length);
  let out = "";
  let from = 0;
  elements.forEach((element, index) => {
    const { start, inside, close, part } = element;
    // In a carousel that was left out.
    if (start < from) return;
    out += html.slice(from, start);
    from = inside;
    if (part !== undefined && isFrame(part) && items(part) === 0) {
      from = html.indexOf(">", close) + 1;
      return;
    }
    const tag = html.slice(start, inside);
    const reach = ways[index];
    out +=
      reach === undefined
        ? tag
        : withoutClasses(tag, (name) => {
            const why = reach(name);
            if (why !== undefined) takenOff?.(name, why);
            return why !== undefined;
          });
  });
  return { html: pressedAsOne(out + html.slice(from)) };
}

/**
 * `html`, cleaned, without the arrows its carousels have of their own, and what's with them: no more
 * to see than Webforge's are, when there's nothing in the slides.
 */
export function withoutControls(html: string): string {
  let out = "";
  let from = 0;
  for (const { name, start, close } of ownPartsIn(html)) {
    if (name !== "carousel-controls") continue;
    out += html.slice(from, start);
    from = html.indexOf(">", close) + 1;
  }
  return out + html.slice(from);
}

/** What a part says by the attribute `name`, as the component wrote it. */
export const said = ({ attributes }: OwnPart, name: string): string =>
  unescapeHtml(attributeOf(attributes, name) ?? "");
