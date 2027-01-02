import { type Breakpoint, isFaint, parseColorRef, type TextOn } from "@webforge/model";
import { createContext, createElement, type ReactNode, use } from "react";
import { byDevices } from "./appearance.js";
import {
  isSurface,
  PAGE_TEXT,
  type TextAround,
  type TextsAround,
  textInside,
} from "./text-around.js";

// The colour of the text around something (#2965, #2974), for what can't just inherit it. A box (a
// card, a question, a form's field, a recommended plan) is filled with one of the page's surfaces
// and sets no text colour, so its text would take the colour of the text around it: over a picture
// with a Neutral overlay, or on a Background in the main colour, that can't be read on the page's
// surface. What draws in the page's text colour by itself (a tab's label, a tick) has the opposite
// fault.

/**
 * `around` as a string, as {@link TextAroundIs} takes it: a section drawn again with the same value
 * draws nothing in it again.
 */
export const textAroundKey = (around: TextsAround): string => JSON.stringify(around);

/** What {@link textAroundKey} says, which alone writes these words. */
export const textsOf = (words: string): TextsAround => JSON.parse(words) as TextsAround;

/** The page's own text, as `JoinedHeader.around` and {@link TextAroundIs} take it. */
export const PAGE_TEXT_KEY = textAroundKey(PAGE_TEXT);

const TextAroundContext = createContext(PAGE_TEXT_KEY);

/** The colour of the text around what's being drawn. With `use`, so it may be read only if needed. */
export const textAround = (): TextsAround => textsOf(use(TextAroundContext));

/**
 * {@link textAround} as one string, for the canvas: it keeps what an element's `render` drew, and
 * has to draw it again when this changes. `render` reads it, for the element's own Background.
 */
export const useTextAroundKey = (): string => use(TextAroundContext);

/** Draws `children` with `around`, what {@link useTextAroundKey} gave elsewhere, as the text around. */
export function TextAroundIs({
  around,
  children,
}: {
  readonly around: string;
  readonly children: ReactNode;
}) {
  return createElement(TextAroundContext, { value: around }, children);
}

/**
 * Round what a section draws: `texts` is the text straight in it (`textInSection`). Always drawn,
 * with the value alone changing: one that came and went would mount the canvas's texts again, and
 * lose the caret.
 */
export function SectionBoxText({
  texts,
  children,
}: {
  readonly texts: TextsAround;
  readonly children: ReactNode;
}) {
  return createElement(TextAroundContext, { value: textAroundKey(texts) }, children);
}

/**
 * Inside an element's root: the text around it, with the element's own Background and Text colour
 * taken in. Always drawn.
 */
export function ElementBoxText({
  values,
  children,
}: {
  readonly values: Readonly<Record<string, unknown>>;
  readonly children?: ReactNode;
}) {
  return createElement(
    TextAroundContext,
    { value: textAroundKey(textInside(values, textAround())) },
    children,
  );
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
 * Not where someone chose that other colour: it's for the text in the boxes too. Not for a box with
 * only a border, which shows what's behind it, nor for one that sets its own text colour.
 */
export function useBox(): (classes: string) => string {
  const added = useByText(({ colour, chosen }) =>
    colour === "page" || chosen ? "" : "text-base-content",
  );
  return (classes) => (added === "" ? classes : `${classes} ${added}`);
}

/**
 * For a lesser line of text in a section's items, such as a price's period: gives the function its
 * classes go through, which fades it, but not on a Background it follows. A theme promises its text
 * there at full strength only (#2974). `opacity` is how faded it is.
 *
 * ```tsx
 * const faded = useFaded();
 * return <span className={faded("text-sm")}>…</span>;
 * ```
 */
export function useFaded(opacity = "opacity-80"): (classes?: string) => string {
  const fade = useByText(({ colour, rest }) =>
    colour !== "background" || isTint(rest) ? opacity : "",
  );
  return (classes = "") => [classes, fade].filter((each) => each !== "").join(" ");
}

/**
 * Whether a text is on a faint colour over the page's own, where it's the page's colour unless that
 * can't be read (#3017): a lesser line there is as faded as on the page.
 */
const isTint = ({ on, from, behind }: TextOn): boolean => {
  const colour = parseColorRef(on);
  return (
    from === "base-content" &&
    colour !== undefined &&
    isFaint(colour) &&
    typeof behind === "object" &&
    isSurface(behind)
  );
};

/**
 * The classes `classesFor` gives on each device by the text around it, for what doesn't take that
 * text's colour by itself: it's drawn in a colour that reads on the page's surfaces alone, such as a
 * tick box's tick.
 */
export function useByText(classesFor: (around: TextAround, device: Breakpoint) => string): string {
  const around = textAround();
  return byDevices((device) => classesFor(around[device], device));
}
