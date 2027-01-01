import type { Page } from "@playwright/test";

// The colour of a point as it's drawn: of a picture the app made, or of the window itself. What a
// computed style says isn't always what shows: a transparent box shows whatever is behind it.

/** A point on an image, in its own pixels. */
export type Point = readonly [x: number, y: number];

/** A colour as red, green and blue, 0 to 255 each. */
export type Colour = readonly [red: number, green: number, blue: number];

/**
 * The colour of each of `points` on `image`, once it has decoded. Self-contained, so it runs in the
 * page: `picture.evaluate(coloursOf, points)`.
 */
export async function coloursOf(
  image: HTMLImageElement,
  points: readonly Point[],
): Promise<Colour[]> {
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("The picture can't be read");
  context.drawImage(image, 0, 0);
  return points.map(([x, y]) => {
    const [red = 0, green = 0, blue = 0] = context.getImageData(
      Math.round(x),
      Math.round(y),
      1,
      1,
    ).data;
    return [red, green, blue] as const;
  });
}

/** A PNG's width and height, from its header. */
export const pngSize = (data: Buffer) => ({
  width: data.readUInt32BE(16),
  height: data.readUInt32BE(20),
});

/** The colour of each of `points` on the window, in its CSS pixels, as it's drawn now. */
export async function screenColours(page: Page, points: readonly Point[]): Promise<Colour[]> {
  const shot = await page.screenshot({ scale: "css", animations: "disabled" });
  const image = await page.evaluateHandle(
    (source) => {
      const picture = new Image();
      picture.src = source;
      return picture;
    },
    `data:image/png;base64,${shot.toString("base64")}`,
  );
  try {
    return await image.evaluate(coloursOf, points);
  } finally {
    await image.dispose();
  }
}

/** How far apart two colours are: the largest difference of red, green or blue. */
export function colourDistance(a: Colour, b: Colour): number {
  return Math.max(...a.map((value, at) => Math.abs(value - (b[at] ?? 0))));
}
