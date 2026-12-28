import { createContext, createElement, type ReactNode, use } from "react";
import { byDevices } from "./appearance.js";
import {
  behindSection,
  givenText,
  PAGE_TEXT,
  type TextAround,
  type TextOn,
  type TextsAround,
  textInside,
} from "./text-on-background.js";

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

/** The Appearance fields a picture behind the text covers. */
const NO_BACKGROUND = {
  lookBackground: undefined,
  lookGradientDirection: undefined,
  lookHoverColor: undefined,
} as const;

/**
 * The text around what a section draws: `given` is what its frame or its picture gives it. A
 * picture behind its text covers its Background, so only a Text colour counts there.
 */
const sectionTexts = (given: TextOn, values: Readonly<Record<string, unknown>>): TextsAround =>
  textInside(
    given.by === "picture" ? { ...values, ...NO_BACKGROUND } : values,
    givenText(given),
    behindSection(values),
  );

/**
 * {@link sectionTexts} at rest, as {@link TextAroundIs} takes it: what the text of a Header joined
 * to the section is and is on (HH-1). It isn't hovered with the section.
 */
export const headerTextKey = (given: TextOn, values: Readonly<Record<string, unknown>>): string =>
  textAroundKey(sectionTexts(given, { ...values, lookHoverColor: undefined }));

/**
 * Round what a section draws ({@link sectionTexts}). Always drawn, with the value alone changing:
 * one that came and went would mount the canvas's texts again, and lose the caret.
 */
export function SectionBoxText({
  given,
  values,
  children,
}: {
  readonly given: TextOn;
  readonly values: Readonly<Record<string, unknown>>;
  readonly children: ReactNode;
}) {
  return createElement(
    TextAroundContext,
    { value: textAroundKey(sectionTexts(given, values)) },
    children,
  );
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
 * there at full strength only (#2974).
 *
 * ```tsx
 * const faded = useFaded();
 * return <span className={faded("text-sm")}>…</span>;
 * ```
 */
export function useFaded(): (classes?: string) => string {
  const fade = useByText(({ colour }) => (colour === "background" ? "" : "opacity-80"));
  return (classes = "") => [classes, fade].filter((each) => each !== "").join(" ");
}

/**
 * The classes `classesFor` gives on each device by the text around it, for what doesn't take that
 * text's colour by itself: it's drawn in a colour that reads on the page's surfaces alone, such as a
 * tick box's tick.
 */
export function useByText(classesFor: (around: TextAround) => string): string {
  const around = textAround();
  return byDevices((device) => classesFor(around[device]));
}
