import {
  type Breakpoint,
  formatColorRef,
  type Ground,
  groundPairedWith,
  isFaint,
  labelledText,
  labelOnName,
  ON_GROUND_CLASS,
  parseColorRef,
  parseTextOn,
  ROUND_HOVERED_VARIANT,
  type TextOn,
  textOnVariable,
} from "@webforge/model";
import { createElement, type ReactNode } from "react";
import { byDevices } from "./appearance.js";
import { hoverColourOn } from "./background-values.js";
import {
  PAGE_TEXT_KEY,
  TextAroundIs,
  textAround,
  textAroundKey,
  textsOf,
  useTextAroundKey,
} from "./box-text.js";
import type { JoinedHeader } from "./schema.js";
import {
  drawnOn,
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
 * - `overlay`: over a Hero's Neutral overlay, whose colours the component gives it itself, unless
 *   the theme works out the text there (#3017).
 */
export type ButtonPlace = "around" | "band" | "header" | "box" | "overlay";

/** What a button itself has on a device, as {@link useOnGround} takes it. */
type OwnLook = (device: Breakpoint) => "colours" | "hoverFill" | undefined;

/** Whether a button in `place` takes the text's colour on `on`. */
const follows = (on: TextOn, place: Exclude<ButtonPlace, "box">): boolean =>
  place === "band"
    ? on.by === "background"
    : place === "overlay"
      ? isWorkedOut(on.text)
      : !isSurface(on);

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
 * colour; a filled one keeps its look, and its focus ring is in that colour.
 *
 * ```tsx
 * const button = useOnGround();
 * return <a className={button(BUTTON_CLASSES.outline)}>…</a>;
 * ```
 *
 * Read where it's called: an element whose own Background is round its button calls it in a component
 * of its own inside, as the element's `render` is still outside that Background.
 *
 * `own` says what the button itself has on a device: `colours` of its own, which stay, so it's only
 * the focus ring that changes; or a `hoverFill`, in place of the text's colour, so its label stays in
 * that colour when hovered.
 */
export function useOnGround(
  place: ButtonPlace = "around",
  own: OwnLook = () => undefined,
): (classes: string) => string {
  const added = onGroundClasses(textAround(), place, own);
  return (classes) => (added === "" ? classes : `${classes} ${added}`);
}

/** What {@link useOnGround} adds for a button in `place`, with `around` it; "" for nothing. */
function onGroundClasses(around: TextsAround, place: ButtonPlace, own: OwnLook): string {
  if (place === "box") return "";
  return byDevices((device) => {
    const { rest, hovered } = around[device];
    if (!follows(rest, place) && !follows(hovered, place)) return "";
    const ownLook = own(device);
    if (ownLook === "colours") return `[outline-color:${colourValue(rest.text, "text")}]!`;
    const atRest = coloursOn(rest);
    // With the pointer on the button it's on what's around it too, which may have another colour.
    const [ink = "", paper = ""] = coloursOn(hovered);
    const whenHovered = [
      ink,
      ownLook === "hoverFill" ? "[--wf-paper:var(--wf-ink)]" : paper,
    ].filter((name) => !atRest.includes(name));
    const classes = [ON_GROUND_CLASS, ...atRest, ...whenHovered.map((name) => `hover:${name}`)];
    // The Header's come off once it's scrolled, when it's on the page's own colour.
    return classes
      .map((name) => (place === "header" ? `not-in-data-scrolled:${name}` : name))
      .join(" ");
  });
}

/**
 * The classes the buttons of a Header joined to a section have, for that section (HH-1): the canvas
 * compiles them with the section, as the Header alone doesn't say which it's joined to.
 */
export const joinedButtonClasses = ({ around }: Pick<JoinedHeader, "around">): string =>
  onGroundClasses(textsOf(around), "header", () => undefined);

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
  own?: Values,
): (main: string, text?: string) => string {
  const around = inBox ? PAGE_TEXT : textAround();
  return (main, text = "") => {
    const classes = byDevices((device) => {
      const { rest, hovered } = around[device];
      const itself = own === undefined ? undefined : markOn(own, around[device], device, main);
      if (itself !== undefined) return itself;
      return isSurface(rest) && isSurface(hovered) ? main : text;
    });
    return classes === main ? main : `${classes} print:${main}`.trim();
  };
}

/**
 * A mark's classes on `device` where `values` give it a Background or a colour when hovered, with
 * `around` it: `main` on one of the page's surfaces, else the text's colour; `undefined` where they
 * don't. What's round it may be hovered where the mark isn't, which can show another colour through
 * its Background: `main` has to do for both. The pointer on the mark is on what's round it too.
 */
function markOn(
  values: Values,
  around: TextAround,
  device: Breakpoint,
  main: string,
): string | undefined {
  const { rest, hovered } = drawnOn(values, around, device).inside;
  if (rest === around.rest && hovered === around.hovered) return undefined;
  const { hovered: beside } = drawnOn(
    { ...values, lookHoverColor: undefined },
    around,
    device,
  ).inside;
  const isMain = isSurface(rest) && isSurface(beside);
  const inText = (on: TextOn, round: TextOn) =>
    on.text === round.text ? "text-inherit" : textClass(on.text);
  const atRest = isMain ? main : inText(rest, around.rest);
  const whenBeside = isMain ? main : inText(beside, around.hovered);
  const pointedAt =
    hoverColourOn(values, device) === undefined
      ? whenBeside
      : isSurface(hovered)
        ? main
        : inText(hovered, around.hovered);
  return [
    ...(atRest === "text-inherit" ? [] : [atRest]),
    ...(whenBeside === atRest ? [] : [`${ROUND_HOVERED_VARIANT}:${whenBeside}`]),
    ...(pointedAt === whenBeside ? [] : [`hover:${pointedAt}`]),
  ].join(" ");
}

/** The text on a card in its turn's colour (`cardTurnRules` in `themes`), which its row gives it. */
const TURNED_TEXT: TextOn = { text: "--wf-turn-text", on: "--wf-turn", by: "background" };

const OWN_GROUNDS = {
  page: PAGE_TEXT_KEY,
  turned: textAroundKey(
    onEveryDevice({
      colour: "background",
      chosen: false,
      under: { rest: "base-content", hovered: "base-content" },
      rest: TURNED_TEXT,
      hovered: TURNED_TEXT,
    }),
  ),
} as const;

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
    around: ground === undefined ? around : OWN_GROUNDS[ground],
    children,
  });
}
