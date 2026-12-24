/**
 * `image`, its pixels as stored, turned the way up EXIF's `orientation` (1 to 8) shows it: 2 to 4
 * mirror it or turn it upside down, and 5 to 8 also swap its width and height. The same image for
 * 1, or for a number that is no orientation.
 */
export function turnPixels(image: ImageData, orientation: number): ImageData {
  const { width, height, data } = image;
  const right = width - 1;
  const bottom = width * (height - 1);
  // The stored pixel that is shown at the top left, then the step from it to the one shown on its
  // right, and to the one shown below it.
  const steps: Readonly<Record<number, readonly [first: number, across: number, down: number]>> = {
    2: [right, -1, width],
    3: [bottom + right, -1, -width],
    4: [bottom, 1, -width],
    5: [0, width, 1],
    6: [bottom, -width, 1],
    7: [bottom + right, -width, -1],
    8: [right, width, -1],
  };
  const step = steps[orientation];
  if (step === undefined) return image;
  const [first, across, down] = step;
  const [shownWidth, shownHeight] = orientation >= 5 ? [height, width] : [width, height];
  const turned = new Uint8ClampedArray(data.length);
  let to = 0;
  for (let y = 0; y < shownHeight; y += 1) {
    let from = (first + y * down) * 4;
    for (let x = 0; x < shownWidth; x += 1) {
      turned[to] = data[from] ?? 0;
      turned[to + 1] = data[from + 1] ?? 0;
      turned[to + 2] = data[from + 2] ?? 0;
      turned[to + 3] = data[from + 3] ?? 0;
      to += 4;
      from += across * 4;
    }
  }
  return new ImageData(turned, shownWidth, shownHeight);
}
