import { createContext, createElement, type ReactNode, use } from "react";
import { byDevices } from "./appearance.js";
import { DEVICES } from "./responsive-classes.js";
import {
  onEveryDevice,
  PAGE_TEXT,
  type TextAround,
  type TextColour,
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
 * {@link TextsAround} as a string, a word a device ("page set background+chosen"), so a section
 * drawn again with the same value draws nothing in it again.
 */
type Told = string;

const CHOSEN = "+chosen";

const told = (around: TextsAround): Told =>
  DEVICES.map((device) => {
    const { colour, chosen } = around[device];
    return chosen ? `${colour}${CHOSEN}` : colour;
  }).join(" ");

function heard(words: Told): TextsAround {
  const [mobile = "page", tablet = "page", desktop = "page"] = words.split(" ");
  const text = (word: string): TextAround => ({
    // Only `told` writes these words.
    colour: word.replace(CHOSEN, "") as TextColour,
    chosen: word.endsWith(CHOSEN),
  });
  return { mobile: text(mobile), tablet: text(tablet), desktop: text(desktop) };
}

const TextAroundContext = createContext<Told>(told(PAGE_TEXT));

/** The colour of the text around what's being drawn. With `use`, so it may be read only if needed. */
export const textAround = (): TextsAround => heard(use(TextAroundContext));

/** The Appearance fields a picture behind the text covers. */
const NO_BACKGROUND = {
  lookBackground: undefined,
  lookGradientDirection: undefined,
  lookHoverColor: undefined,
} as const;

/**
 * The text around what a section draws: `text` is the colour its frame or its picture gives its
 * text, as a colour ref (`neutral-content`), `undefined` for the page's. A `picture` behind its
 * text covers its Background, so only a Text colour counts there.
 */
function sectionTexts(
  text: string | undefined,
  picture: boolean,
  values: Readonly<Record<string, unknown>>,
): TextsAround {
  const own = onEveryDevice({
    colour: text === undefined || text === "base-content" ? "page" : "set",
    chosen: false,
  });
  return textInside(picture ? { ...values, ...NO_BACKGROUND } : values, own);
}

/**
 * Round what a section draws ({@link sectionTexts}). Always drawn, with the value alone changing:
 * one that came and went would mount the canvas's texts again, and lose the caret.
 */
export function SectionBoxText({
  text,
  picture,
  values,
  children,
}: {
  readonly text: string | undefined;
  readonly picture: boolean;
  readonly values: Readonly<Record<string, unknown>>;
  readonly children: ReactNode;
}) {
  return createElement(
    TextAroundContext,
    { value: told(sectionTexts(text, picture, values)) },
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
    { value: told(textInside(values, textAround())) },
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
