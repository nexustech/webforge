import type { Breakpoint } from "@webforge/model";
import { createContext, createElement, type ReactNode, useContext } from "react";
import { textColourDevices } from "./appearance.js";
import { DEVICES, rangeClasses } from "./responsive-classes.js";

// The colour of the text in a box (#2965): a card, a question, a form's field, a recommended plan.
// A box is filled with one of the page's surfaces and sets no text colour, so its text takes the
// colour of the text around it. Over a picture with a Neutral overlay that is Neutral's text
// colour, made for the overlay, which can't be read on the page's surface.

/**
 * The devices on which the text around isn't the page's colour, though nobody chose its colour, as
 * their names in order ("mobile tablet"), "" for none. Which devices, never why, so another reason
 * is added where it's worked out ({@link boxTextOn}) and no box changes. A string, so a section
 * drawn again with the same value draws none of its boxes again.
 */
type TextNotPages = string;

/** {@link TextNotPages} where the section's own drawing sets the colour: every device. */
const EVERY_DEVICE: TextNotPages = DEVICES.join(" ");

const TextNotPagesContext = createContext<TextNotPages>("");

/**
 * What an item passes on to the boxes in it: what's `around` it, less the devices on which its own
 * Text colour is set. A colour the person chose is for the text in the boxes too.
 */
export function boxTextOn(
  around: TextNotPages,
  values: Readonly<Record<string, unknown>>,
): TextNotPages {
  const chosen = textColourDevices(values);
  return around
    .split(" ")
    .filter((device) => device !== "" && !chosen.includes(device as Breakpoint))
    .join(" ");
}

/**
 * Round what a section draws: `text` is the colour its frame or its picture gives its text, as a
 * colour ref (`neutral-content`), `undefined` for the page's. Always drawn, with the value alone
 * changing: one that came and went would mount the canvas's texts again, and lose the caret.
 */
export function SectionBoxText({
  text,
  values,
  children,
}: {
  readonly text: string | undefined;
  readonly values: Readonly<Record<string, unknown>>;
  readonly children: ReactNode;
}) {
  const around = text === undefined || text === "base-content" ? "" : EVERY_DEVICE;
  return createElement(TextNotPagesContext, { value: boxTextOn(around, values) }, children);
}

/** Inside an element's root: the section's value, less the element's own Text colour. Always drawn. */
export function ElementBoxText({
  values,
  children,
}: {
  readonly values: Readonly<Record<string, unknown>>;
  readonly children?: ReactNode;
}) {
  const around = useContext(TextNotPagesContext);
  return createElement(TextNotPagesContext, { value: boxTextOn(around, values) }, children);
}

/**
 * For a component that draws a box: something filled with a surface of the page (`bg-base-200`, or a
 * daisyUI class that fills it, such as `input`) with text in it. Gives the function its classes go
 * through, which adds the page's text colour on the devices where the text around has another:
 *
 * ```tsx
 * const box = useBox();
 * return <div className={box("rounded-box bg-base-200 p-6")}>…</div>;
 * ```
 *
 * Not for a box with only a border, which shows what's behind it, nor for one that sets its own
 * text colour.
 */
export function useBox(): (classes: string) => string {
  const devices = useContext(TextNotPagesContext).split(" ");
  const added = rangeClasses(
    DEVICES.map((device) => {
      const same = devices.includes(device) ? "text-base-content" : "";
      return { device, classes: same === "" ? [] : [same], same };
    }),
  );
  return (classes) => [classes, ...added].join(" ");
}
