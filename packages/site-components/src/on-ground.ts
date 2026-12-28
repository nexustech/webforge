import {
  type Breakpoint,
  ON_GROUND_CLASS,
  parseColorRef,
  parseTextOn,
  textOnVariable,
} from "@webforge/model";
import { createElement, type ReactNode } from "react";
import { byDevices } from "./appearance.js";
import { TextAroundIs, textAround, textAroundKey, textsOf, useTextAroundKey } from "./box-text.js";
import type { JoinedHeader } from "./schema.js";
import {
  FOLLOWED_FROM,
  type Ground,
  onEveryDevice,
  PAGE_TEXT,
  type TextOn,
  type TextsAround,
} from "./text-on-background.js";

// Buttons and small marks on a Background someone chose (#2979): the theme draws an outlined button
// and a mark (a List's icon, a plan's ticks) in its main colour, which reads on the page's surfaces
// alone. Anywhere else they take the colour of the text around them, which is chosen for what it's
// on. This is the one place that says where; `wf-on-ground` in the theme's stylesheet says how a
// button is drawn there, as only the theme knows whether its main buttons are outlined.

/**
 * Whether all that's seen of a ground is the page's own surfaces. A see-through one shows what's
 * behind it, so that has to be one too; behind a Reversed section's own, the page isn't.
 */
function isSurface({ on, to = on, behind }: Ground): boolean {
  const colours = [parseColorRef(on), parseColorRef(to)];
  const areSurfaces = colours.every(
    (colour) => colour !== undefined && "role" in colour.base && /^base-\d/.test(colour.base.role),
  );
  if (!areSurfaces) return false;
  if (colours.every((colour) => colour?.opacity === undefined)) return true;
  return typeof behind === "object" && isSurface(behind);
}

/**
 * Where a button is, as its component knows it:
 * - `around`: straight on what's around it;
 * - `band`: on a layout's own dark band, where the theme's stylesheet gives it the band's colours
 *   already (`.bg-neutral .btn-primary`), until a Background covers the band;
 * - `header`: in the Header joined to a section, until the page scrolls and it has its own band;
 * - `box`: in a box its component fills with a surface of the page, or over a picture whose
 *   colours the component gives it itself.
 */
export type ButtonPlace = "around" | "band" | "header" | "box";

/** Whether a button in `place` takes the text's colour on `on`. */
const follows = (text: TextOn, place: Exclude<ButtonPlace, "box">): boolean => {
  if (place === "band") return text.by === "background";
  return !isSurface(text) && (text.by !== "frame" || place === "header");
};

/**
 * Whether `text` names a colour the site's stylesheet works out for a Background the theme pairs
 * with none, such as a shade (`textOnName`, #2974).
 */
const isWorkedOut = (text: string) => parseTextOn(text) !== undefined;

/**
 * A colour ref as a CSS value; the name of a variable (`--wf-turn`) as that variable, or a plain
 * card's colour where its row gave it none (`cardColours`).
 */
function colourValue(ref: string, use: "text" | "ground"): string {
  if (ref.startsWith("--")) {
    return `var(${ref},var(--color-${use === "text" ? "base-content" : "base-200"}))`;
  }
  if (isWorkedOut(ref)) return `var(${textOnVariable(ref)})`;
  const colour = parseColorRef(ref);
  if (colour === undefined) return "currentColor";
  const { base, shade } = colour;
  if ("hex" in base) return base.hex;
  const name = "own" in base ? `own-${base.own}` : base.role;
  if (shade !== undefined) return `var(--wf-color-${name}-${shade})`;
  if ("role" in base) return `var(--color-${name})`;
  return use === "ground" ? `var(--wf-ground-${name})` : `var(--wf-color-${name})`;
}

/**
 * What reads on a fill in the text's colour: the colour the theme pairs with that text, else what
 * the text is on. Where that is too see-through to say, it's what shows through it, or the page's
 * surface where that isn't a colour known here.
 */
function labelOn({ text, on, behind }: Ground & Pick<TextOn, "text">): string {
  if (text === "base-content") return "base-100";
  const pair = isWorkedOut(text) ? text : text.replace(/-content$/, "");
  if (pair !== text) return pair;
  if ((parseColorRef(on)?.opacity ?? 100) >= FOLLOWED_FROM) return on;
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
 * `ownColours` says on which devices the button has colours of its own, which stay: there it's only
 * the focus ring that changes.
 */
export function useOnGround(
  place: ButtonPlace = "around",
  ownColours: (device: Breakpoint) => boolean = () => false,
): (classes: string) => string {
  const added = onGroundClasses(textAround(), place, ownColours);
  return (classes) => (added === "" ? classes : `${classes} ${added}`);
}

/** What {@link useOnGround} adds for a button in `place`, with `around` it; "" for nothing. */
function onGroundClasses(
  around: TextsAround,
  place: ButtonPlace,
  ownColours: (device: Breakpoint) => boolean,
): string {
  if (place === "box") return "";
  return byDevices((device) => {
    const { rest, hovered } = around[device];
    if (!follows(rest, place) && !follows(hovered, place)) return "";
    if (ownColours(device)) return `[outline-color:${colourValue(rest.text, "text")}]!`;
    const atRest = coloursOn(rest);
    // With the pointer on the button it's on what's around it too, which may have another colour.
    const whenHovered = coloursOn(hovered).filter((name) => !atRest.includes(name));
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
  onGroundClasses(textsOf(around), "header", () => false);

/**
 * The classes of a small mark in the main colour, `main`, on the devices where it's on one of the
 * page's surfaces, at rest and hovered. Elsewhere it has `text`, which draws it in the text's colour:
 * nothing, for what takes that by itself. Except on paper: printed without backgrounds, a light
 * colour doesn't show there, so it's `main` again. `inBox` is for one in a box its component fills
 * with a surface of the page.
 */
export function useMarkColour(
  main: string,
  { inBox = false, text = "" }: { readonly inBox?: boolean; readonly text?: string } = {},
): string {
  const around = textAround();
  if (inBox) return main;
  const isMain = (device: Breakpoint) =>
    isSurface(around[device].rest) && isSurface(around[device].hovered);
  const classes = byDevices((device) => (isMain(device) ? main : text));
  return classes === main ? main : `${classes} print:${main}`.trim();
}

/** The text on a card in its turn's colour (`cardTurnRules` in `themes`), which its row gives it. */
const TURNED_TEXT: TextOn = { text: "--wf-turn-text", on: "--wf-turn", by: "background" };

/** The page's own text, as `JoinedHeader.around` and `TextAroundIs` take it. */
export const PAGE_TEXT_KEY = textAroundKey(PAGE_TEXT);

const OWN_GROUNDS = {
  page: PAGE_TEXT_KEY,
  turned: textAroundKey(
    onEveryDevice({
      colour: "background",
      chosen: false,
      under: "base-content",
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
