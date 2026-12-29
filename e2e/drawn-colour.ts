import type { Frame, JSHandle, Page } from "@playwright/test";

// The colour a browser draws for a CSS one (#3088): browsers write the same colour in different
// spaces (oklab, oklch, srgb), so what a computed style says is compared as one pixel of it.

/** A colour as it's drawn: red, green, blue and alpha, 0 to 255 each. */
export type DrawnColour = readonly [red: number, green: number, blue: number, alpha: number];

/** Reads a colour as the page draws it. Throws on what isn't one, naming it. */
export type ColourReader = (colour: string) => DrawnColour;

/**
 * A {@link ColourReader} in `page`, to pass into its `evaluate` calls, which get it as a function:
 *
 * ```ts
 * const read = await colourReader(page);
 * await page.evaluate((read) => read(getComputedStyle(document.body).color), read);
 * ```
 *
 * It belongs to the document it was made in: Playwright throws if it's passed to another frame, or
 * to the page once it has gone elsewhere. It keeps what it has read, so one does for a whole page.
 */
export const colourReader = (page: Page | Frame): Promise<JSHandle<ColourReader>> =>
  page.evaluateHandle(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (context === null) throw new Error("No canvas to read colours with");
    const kept = new Map<string, DrawnColour>();
    /** What the canvas would fill with, given `colour` after `before`: `before` if it can't read it. */
    const filledWith = (colour: string, before: string) => {
      context.fillStyle = before;
      context.fillStyle = colour;
      return context.fillStyle;
    };
    return (colour: string): DrawnColour => {
      const found = kept.get(colour);
      if (found !== undefined) return found;
      // A canvas passes over a colour it can't read, and takes `currentcolor`, with no element to
      // have one, as black.
      const isRead = filledWith(colour, "#000") === filledWith(colour, "#fff");
      if (!isRead || colour.trim().toLowerCase() === "currentcolor") {
        throw new Error(`Not a colour: "${colour}"`);
      }
      context.clearRect(0, 0, 1, 1);
      context.fillRect(0, 0, 1, 1);
      const [red = 0, green = 0, blue = 0, alpha = 0] = context.getImageData(0, 0, 1, 1).data;
      const drawn = [red, green, blue, alpha] as const;
      kept.set(colour, drawn);
      return drawn;
    };
  });
