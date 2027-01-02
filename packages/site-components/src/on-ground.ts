import {
  type Breakpoint,
  type ButtonFill,
  EDGE_CLASS,
  edgeName,
  formatColorRef,
  type Ground,
  groundPairedWith,
  isFaint,
  labelledText,
  labelOnName,
  MAIN_FILL,
  ON_GROUND_CLASS,
  PARTLY_HOVERED_VARIANTS,
  parseColorRef,
  parseTextOn,
  ROUND_HOVERED_VARIANT,
  type TextOn,
  textOnVariable,
} from "@webforge/model";
import { createElement, type ReactNode } from "react";
import { byDevices, hasBorderOn, hasColourOn } from "./appearance.js";
import { backgroundColourOn, gradientEndsOn, hoverColourOn } from "./background-values.js";
import { TextAroundIs, textAround, textAroundKey, textsOf, useTextAroundKey } from "./box-text.js";
import type { JoinedHeader } from "./schema.js";
import {
  covering,
  drawnOn,
  eachDevice,
  forOwnText,
  groundOf,
  isMainMark,
  isSurface,
  onEveryDevice,
  PAGE_TEXT,
  type TextAround,
  type TextsAround,
  textClass,
  type Values,
} from "./text-around.js";

// Buttons and small marks on a Background someone chose (#2979): the theme draws an outlined button
// and a mark (a List's icon, a plan's ticks) in its main colour, which reads on the page's surfaces
// alone. Anywhere else they take the colour of the text around them, which is chosen for what it's
// on. This is the one place that says where; `wf-on-ground` in the theme's stylesheet says how a
// button is drawn there, as only the theme knows whether its main buttons are outlined.

/**
 * Where a button is, as its component knows it:
 * - `around`: straight on what's around it;
 * - `band`: on a layout's own dark band, where the theme's stylesheet gives it the band's colours
 *   already (`.bg-neutral .btn-primary`), until a Background covers the band;
 * - `header`: in the Header joined to a section, until the page scrolls and it has its own band;
 * - `box`: in a box its component fills with a surface of the page;
 * - `overlay`: over a Hero's overlay, whose text colour it keeps where someone chose another for the
 *   Hero's text (#3076).
 */
export type ButtonPlace = "around" | "band" | "header" | "box" | "overlay";

/** Whether a button in `place` takes the text's colour on `on`. */
const follows = (on: TextOn, place: Exclude<ButtonPlace, "box">): boolean =>
  place === "band" ? on.by === "background" : !isSurface(on);

/**
 * Whether `text` names a colour the site's stylesheet works out for a Background the theme pairs
 * with none, such as a shade (`textOnName`, #2974).
 */
export const isWorkedOut = (text: string) => parseTextOn(text) !== undefined;

/**
 * A colour ref as a CSS value; the name of a variable (`--wf-turn`) as that variable, or a plain
 * card's colour where its row gave it none (`cardColours`).
 */
function colourValue(ref: string, use: "text" | "ground"): string {
  if (ref.startsWith("--")) {
    return `var(${ref},var(--color-${use === "text" ? "base-content" : "base-200"}))`;
  }
  if (isWorkedOut(labelledText(ref) ?? ref)) return `var(${textOnVariable(ref)})`;
  const colour = parseColorRef(ref);
  if (colour === undefined) return "currentColor";
  const { base, shade } = colour;
  if ("hex" in base) return base.hex;
  const name = formatColorRef({ base, ...(shade === undefined ? {} : { shade }) });
  if (shade !== undefined) return `var(--wf-color-${name})`;
  if ("role" in base) return `var(--color-${name})`;
  return use === "ground" ? `var(--wf-ground-${name})` : `var(--wf-color-${name})`;
}

/**
 * What reads on a fill in the text's colour: the colour the theme pairs with that text, else what
 * the text is on. Where that is too see-through to say, it's what shows through it, or the page's
 * surface where that isn't a colour known here. Over a picture, it's the overlay's colour.
 */
function labelOn({ text, on, behind }: Ground & Pick<TextOn, "text">): string {
  // See-through, only the theme knows the colour that's seen (#3017).
  if (parseTextOn(text)?.behind !== undefined) return labelOnName(text);
  const paired = isWorkedOut(text) ? undefined : groundPairedWith(text);
  if (paired !== undefined) return paired;
  if (behind === "picture") return on.split("/")[0] ?? on;
  const colour = parseColorRef(on);
  if (colour === undefined || !isFaint(colour)) return on;
  return typeof behind === "object" ? labelOn({ ...behind, text }) : "base-100";
}

const coloursOn = (on: TextOn) => [
  `[--wf-ink:${colourValue(on.text, "text")}]`,
  `[--wf-paper:${colourValue(labelOn(on), "ground")}]`,
];

/**
 * For a component that draws a button: gives the function its classes go through, which adds what
 * makes it readable on what's around it, on the devices where that isn't one of the page's surfaces.
 * There an outlined button is in the colour of the text around it and, hovered, filled with that
 * colour; a filled one keeps its look, with an edge where that can't be told from what it's on
 * (#3015).
 *
 * ```tsx
 * const button = useOnGround();
 * return <a className={button(BUTTON_CLASSES.outline)}>…</a>;
 * ```
 *
 * Read where it's called: an element whose own Background is round its button calls it in a component
 * of its own inside, as the element's `render` is still outside that Background.
 *
 * `own` is for an element that is a button itself: its values. Colours of its own stay, so only its
 * edge changes; and with a colour of its own for when it's hovered, in place
 * of the text's, its label stays in that colour then. A border of its own is never an edge.
 */
export function useOnGround(
  place: ButtonPlace = "around",
  own: Values = {},
): (classes: string) => string {
  const around = textAround();
  return (classes) => {
    const added = onGroundClasses(around, place, own, fillOf(classes));
    return added === "" ? classes : `${classes} ${added}`;
  };
}

/** What a button with `classes` is filled with at rest; `undefined` for one drawn without a fill. */
function fillOf(classes: string): ButtonFill | undefined {
  const names = classes.split(" ");
  if (names.some((name) => /^btn-(?:outline|ghost|link)$/.test(name))) return undefined;
  if (names.includes("btn-primary"))
    return names.includes("wf-filled") ? { on: "primary" } : MAIN_FILL;
  return names.includes("btn-secondary") ? { on: "secondary" } : undefined;
}

/** What {@link useOnGround} adds for a button in `place`, with `around` it; "" for nothing. */
function onGroundClasses(
  around: TextsAround,
  place: ButtonPlace,
  own: Values,
  fill: ButtonFill | undefined,
): string {
  if (place === "box") return "";
  const texts = place === "overlay" ? forOwnText(around) : around;
  return byDevices((device) => {
    const { rest, hovered, partly } = texts[device];
    const grounds = [rest, hovered, ...(partly ?? []).map(({ on }) => on)];
    if (!grounds.some((on) => follows(on, place))) return "";
    const edge = hasBorderOn(own, device)
      ? []
      : edgeClasses(own, texts[device], device, fill, place);
    if (hasColourOn(own, device)) return edge.join(" ");
    const atRest = coloursOn(rest);
    // With the pointer on the button it's on what's around it too, which may have another colour.
    const [ink = "", paper = ""] = coloursOn(hovered);
    const whenHovered = [
      ink,
      hoverColourOn(own, device) === undefined ? paper : "[--wf-paper:var(--wf-ink)]",
    ].filter((name) => !atRest.includes(name));
    // The text round it is in the colour someone chose, so it can't take its own from that.
    const kept =
      place === "overlay" && around[device].chosen
        ? inEachState("", [
            "[--wf-rest:var(--wf-ink)]",
            // The section hovered, and not the button.
            rest.text === hovered.text
              ? "[--wf-rest:var(--wf-ink)]"
              : `[--wf-rest:${colourValue(hovered.text, "text")}]`,
          ])
        : [];
    const classes = [
      ON_GROUND_CLASS,
      ...atRest,
      ...whenHovered.map((name) => `hover:${name}`),
      ...kept,
      ...edge,
    ];
    // The Header's come off once it's scrolled, when it's on the page's own colour.
    return classes
      .map((name) => (place === "header" ? `not-in-data-scrolled:${name}` : name))
      .join(" ");
  });
}

/**
 * The classes of a button or a mark in each of its states, given one for each: at rest, with what's
 * round it hovered, and with the pointer on it; and `partly`, with only some of what's round it
 * hovered. Each only where it isn't the one it has there without it, which at rest is `unset`.
 */
const inEachState = (
  unset: string,
  [rest, beside, pointedAt = beside]: readonly [rest: string, beside: string, pointedAt?: string],
  partly: readonly string[] = [],
): string[] => {
  const where = (variant: string, name: string, without: string) =>
    name === without ? [] : [`${variant}${name}`];
  return [
    ...where("", rest, unset),
    ...partly.flatMap((name, at) =>
      where(`${PARTLY_HOVERED_VARIANTS[at]}:`, name, partly[at - 1] ?? rest),
    ),
    // All of it hovered isn't some of it, so this takes the place of the one at rest.
    ...where(`${ROUND_HOVERED_VARIANT}:`, beside, rest),
    ...where("hover:", pointedAt, beside),
  ];
};

const NO_EDGE = "[--wf-edge:initial]";

/**
 * A filled button's edge on `device` (#3015): the names of its fill, its own Background or the one
 * its style gives it, and of what it's on, in each of its states. None on the page's surfaces, where a
 * theme's buttons can be told from them, or where what's seen there can't be known.
 */
function edgeClasses(
  own: Values,
  around: TextAround,
  device: Breakpoint,
  fill: ButtonFill | undefined,
  place: ButtonPlace,
): string[] {
  const ends = gradientEndsOn(own, device);
  const hasBackground = backgroundColourOn(own, device) !== undefined;
  // A gradient alone lies over the fill its style gives it, not over what's round the button.
  const styled = !hasBackground && fill !== undefined ? gradientOn(fill, ends) : fill;
  const isFilled = hasBackground || (ends !== undefined && fill === undefined);
  const { inside, beside, partly } = drawnOn(own, around, device);
  // Its hovered colour takes the place of its Background, or of its style's.
  const pointedAt = isFilled || hoverColourOn(own, device) !== undefined ? inside.hovered : styled;
  const edgeOn = (on: TextOn, filled: ButtonFill | undefined) => {
    if (filled === undefined || isSurface(on)) return NO_EDGE;
    // Over a picture, it's told from the overlay's colour.
    const [overlay = on.on] = on.on.split("/");
    const name = edgeName(
      filled,
      on.behind === "picture" && on.by === "picture" ? { on: overlay } : on,
    );
    return name === undefined ? NO_EDGE : `[--wf-edge:var(${textOnVariable(name)})]`;
  };
  const classes = inEachState(
    NO_EDGE,
    [
      edgeOn(around.rest, isFilled ? inside.rest : styled),
      edgeOn(around.hovered, isFilled ? beside : styled),
      edgeOn(around.hovered, pointedAt),
    ],
    (around.partly ?? []).map(({ on }, at) => edgeOn(on, isFilled ? partly[at]?.on : styled)),
  );
  if (classes.length > 0) return [EDGE_CLASS, ...classes];
  // On what covers a band, it says so, as the theme's rule for the band goes by the band alone.
  return place === "band" && fill !== undefined ? [EDGE_CLASS] : [];
}

/** `fill` with a gradient of `ends` over it. A main button's own is Brand, where its theme fills it. */
function gradientOn(fill: ButtonFill, ends: readonly string[] | undefined): ButtonFill {
  const [from, to] = ends ?? [];
  if (from === undefined) return fill;
  return groundOf([from, to], fill === MAIN_FILL ? { on: "primary" } : fill);
}

/**
 * The classes the buttons of a Header joined to a section have, for that section (HH-1): the canvas
 * compiles them with the section, as the Header alone doesn't say which it's joined to.
 */
export const joinedButtonClasses = ({ around }: Pick<JoinedHeader, "around">): string =>
  onGroundClasses(textsOf(around), "header", {}, MAIN_FILL);

/**
 * For a component that draws small marks in the main colour: gives the function that has their
 * classes. They're `main` on the devices where a mark is on one of the page's surfaces, at rest and
 * hovered. Elsewhere they're `text`, which draws it in the text's colour: nothing, for what takes that
 * by itself. Except on paper: printed without backgrounds, a light colour doesn't show there, so it's
 * `main` again. `inBox` is for marks in a box its component fills with a surface of the page.
 *
 * `own` is for an element that is a mark itself (an Icon): its values, whose Background it's on too.
 */
export function useMarkColour(
  inBox = false,
  own: Values = {},
): (main: string, text?: string) => string {
  const around = inBox ? PAGE_TEXT : textAround();
  return (main, text = "") => {
    const classes = byDevices((device) => {
      const { rest } = isMainMark(own, around[device], device);
      return markOn(own, around[device], device, main) ?? (rest ? main : text);
    });
    return classes === main ? main : `${classes} print:${main}`.trim();
  };
}

/**
 * A mark's classes on `device` where `values` give it a Background or a colour when hovered, with
 * `around` it: `main` on one of the page's surfaces, else the text's colour; `undefined` where they
 * don't. The pointer on the mark is on what's round it too.
 */
function markOn(
  values: Values,
  around: TextAround,
  device: Breakpoint,
  main: string,
): string | undefined {
  const { inside, beside, partly } = drawnOn(values, around, device);
  const { rest, hovered } = inside;
  if (rest === around.rest && hovered === around.hovered) return undefined;
  const isMain = isMainMark(values, around, device);
  const inText = (on: TextOn, round: TextOn) =>
    on.text === round.text ? "text-inherit" : textClass(on.text);
  const atRest = isMain.rest ? main : inText(rest, around.rest);
  const whenBeside = isMain.rest ? main : inText(beside, around.hovered);
  const pointedAt =
    hoverColourOn(values, device) === undefined
      ? whenBeside
      : isMain.hovered
        ? main
        : inText(hovered, around.hovered);
  const whenPartly = (around.partly ?? []).map(({ on }, at) =>
    isMain.rest ? main : inText(partly[at]?.on ?? on, on),
  );
  return inEachState("text-inherit", [atRest, whenBeside, pointedAt], whenPartly).join(" ");
}

/** The text on a card in its turn's colour (`cardTurnRules` in `themes`), which its row gives it. */
const TURNED_TEXT: TextOn = { text: "--wf-turn-text", on: "--wf-turn", by: "background" };

const OWN_GROUNDS = {
  page: PAGE_TEXT,
  turned: onEveryDevice({
    colour: "background",
    chosen: false,
    under: { rest: "base-content", hovered: "base-content" },
    rest: TURNED_TEXT,
    hovered: TURNED_TEXT,
  }),
} as const;

/** The text on `ground`, as the context keeps it, with what's `around` it hovered or not. */
const ownGround = (ground: keyof typeof OWN_GROUNDS, around: TextsAround): string =>
  textAroundKey(eachDevice((device) => covering(OWN_GROUNDS[ground][device], around[device])));

/**
 * Round what a card holds that is a ground of its own, with a text colour of its own, whatever its
 * section has behind it: `page` for one in the other palette (`flippedCard`), `turned` for one in
 * its turn's colour (`cardColours`). `undefined` for any other. Always drawn, with the value alone
 * changing, so the canvas's texts aren't mounted again.
 */
export function OwnGround({
  ground,
  children,
}: {
  readonly ground: keyof typeof OWN_GROUNDS | undefined;
  readonly children: ReactNode;
}) {
  const around = useTextAroundKey();
  return createElement(TextAroundIs, {
    around: ground === undefined ? around : ownGround(ground, textsOf(around)),
    children,
  });
}
