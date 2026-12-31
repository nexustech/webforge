import encodeJpeg from "@jsquash/jpeg/encode.js";
import encodePng from "@jsquash/png/encode.js";

// A photo made by the test whose way up can be read back from its pixels (#2597): each quarter is
// one colour. Not a real photo, so nobody's face or whereabouts are in the repository.

const COLOURS = {
  red: [220, 30, 30],
  green: [30, 180, 30],
  blue: [30, 30, 220],
  yellow: [230, 220, 30],
} as const;
type Colour = keyof typeof COLOURS;

/** A picture's quarters, read as a page is: top left, top right, bottom left, bottom right. */
export type Corners = readonly [Colour, Colour, Colour, Colour];

/** How {@link cornerPhoto} is stored, before any turning. */
const STORED: Corners = ["red", "green", "blue", "yellow"];

/** {@link STORED} as each EXIF orientation shows it, from the EXIF standard. */
export const SHOWN: Readonly<Record<number, Corners>> = {
  1: STORED,
  2: ["green", "red", "yellow", "blue"],
  3: ["yellow", "blue", "green", "red"],
  4: ["blue", "yellow", "red", "green"],
  5: ["red", "blue", "green", "yellow"],
  6: ["blue", "red", "yellow", "green"],
  7: ["yellow", "green", "blue", "red"],
  8: ["green", "yellow", "red", "blue"],
};

/** `width` × `height` pixels of {@link STORED}'s colours, `alpha` opaque (0 to 255). */
function cornerPixels(width: number, height: number, alpha: number): ImageData {
  // A row at a time: a pixel at a time took seconds on the tallest picture (#3084).
  const row = (left: Colour, right: Colour) => {
    const pixels = new Uint8ClampedArray(width * 4);
    for (let x = 0; x < width; x += 1) {
      pixels.set([...COLOURS[x < width / 2 ? left : right], alpha], x * 4);
    }
    return pixels;
  };
  const [topLeft, topRight, bottomLeft, bottomRight] = STORED;
  const top = row(topLeft, topRight);
  const bottom = row(bottomLeft, bottomRight);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) data.set(y < height / 2 ? top : bottom, y * width * 4);
  return new ImageData(data, width, height);
}

/** A JPEG `width` × `height` of {@link STORED}'s colours, with no EXIF. The codecs must be ready. */
export async function cornerPhoto(width: number, height: number): Promise<Uint8Array> {
  return new Uint8Array(await encodeJpeg(cornerPixels(width, height, 255)));
}

/** {@link cornerPhoto} as a PNG, see-through with an `alpha` under 255. */
export async function cornerPng(width: number, height: number, alpha = 255): Promise<Uint8Array> {
  return new Uint8Array(await encodePng(cornerPixels(width, height, alpha)));
}

/** The colour nearest the middle of each quarter of `image`. */
export function cornersOf(image: ImageData): Corners {
  const at = (across: number, down: number): Colour => {
    const x = Math.floor(image.width * across);
    const y = Math.floor(image.height * down);
    const pixel = image.data.subarray((y * image.width + x) * 4);
    const distance = (colour: Colour) =>
      COLOURS[colour].reduce((sum, value, index) => sum + Math.abs(value - (pixel[index] ?? 0)), 0);
    return STORED.reduce((best, name) => (distance(name) < distance(best) ? name : best));
  };
  return [at(0.25, 0.25), at(0.75, 0.25), at(0.25, 0.75), at(0.75, 0.75)];
}

/** The image in `file`, which the build wrote, by its codec's `decode`; fails if it wrote none. */
export function decoded(
  file: Uint8Array | undefined,
  decode: (data: ArrayBuffer) => Promise<ImageData>,
): Promise<ImageData> {
  if (file === undefined) throw new Error("No such file");
  return decode(file.slice().buffer);
}
