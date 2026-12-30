// Draws a placeholder photo for a template (2.15, Q6 refined 26 Oct 2026): flat shapes in a few
// colours, made here, never downloaded, so every template can ship before its real CC0 photos are
// chosen. The picture says what kind of photo goes there (a portrait, a landscape, a desk, work, a device, a
// table, a dish, an app's screen), and is the same every time for the same arguments.
//
// Usage: node tools/src/template-placeholder.ts <out.png> <width>x<height> <motif> <seed> <colours…>
//   motif: portrait | landscape | desk | shapes | product | device | table |
//   plate | screen; colours: hex, background first (#e8eef2 …)
//
// Its images.json entry: source "Generated for Webforge by tools/src/template-placeholder.ts
// (<motif>, seed <seed>)", author "Webforge", licence "CC0-1.0".

import { writeFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";

/** What a placeholder shows. */
export const MOTIFS = [
  "portrait",
  "landscape",
  "desk",
  "shapes",
  "product",
  "device",
  "table",
  "plate",
  "screen",
] as const;
type Motif = (typeof MOTIFS)[number];

type Rgb = readonly [number, number, number];

/** A placeholder's size, motif, seed and colours (the background first). */
export type PlaceholderSpec = {
  readonly width: number;
  readonly height: number;
  readonly motif: Motif;
  readonly seed: number;
  readonly colours: readonly Rgb[];
};

/** A shape, in units of the picture's height (so it keeps its look at any width), and its colour. */
type Shape =
  | {
      readonly kind: "circle";
      readonly x: number;
      readonly y: number;
      readonly r: number;
      readonly colour: Rgb;
    }
  | {
      readonly kind: "rect";
      readonly x: number;
      readonly y: number;
      readonly w: number;
      readonly h: number;
      readonly colour: Rgb;
    }
  | {
      readonly kind: "ellipse";
      readonly x: number;
      readonly y: number;
      readonly rx: number;
      readonly ry: number;
      readonly colour: Rgb;
    };

/** `#rrggbb` as RGB. */
export function hex(value: string): Rgb {
  const match = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(value);
  if (match === null) throw new Error(`Not a colour: ${value}`);
  return [
    Number.parseInt(match[1] ?? "0", 16),
    Number.parseInt(match[2] ?? "0", 16),
    Number.parseInt(match[3] ?? "0", 16),
  ];
}

/** A small seeded random number generator (mulberry32), so a seed always draws the same picture. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The colour at `index`, wrapping round, for motifs that use more colours than were given. */
const colourAt = (colours: readonly Rgb[], index: number): Rgb =>
  colours[index % colours.length] ?? [128, 128, 128];

/** The shapes of `spec`'s motif, back to front; `aspect` is width over height. */
function shapes(spec: PlaceholderSpec, aspect: number): Shape[] {
  const [, a = colourAt(spec.colours, 0), b = a, c = b, d = c] = spec.colours;
  const middle = aspect / 2;
  switch (spec.motif) {
    case "portrait":
      // Head and shoulders, centred: a person's photo goes here.
      return [
        { kind: "rect", x: middle - 0.06, y: 0.5, w: 0.12, h: 0.16, colour: b },
        { kind: "ellipse", x: middle, y: 0.98, rx: 0.4, ry: 0.33, colour: a },
        { kind: "circle", x: middle, y: 0.45, r: 0.15, colour: b },
      ];
    case "landscape": {
      // A sun over two hills, placed by the seed: a gallery of them isn't one picture repeated.
      const next = random(spec.seed);
      return [
        {
          kind: "circle",
          x: aspect * (0.2 + next() * 0.6),
          y: 0.2 + next() * 0.2,
          r: 0.1,
          colour: c,
        },
        {
          kind: "ellipse",
          x: aspect * (0.1 + next() * 0.3),
          y: 0.95 + next() * 0.15,
          rx: aspect * (0.45 + next() * 0.2),
          ry: 0.35 + next() * 0.15,
          colour: a,
        },
        {
          kind: "ellipse",
          x: aspect * (0.7 + next() * 0.3),
          y: 1 + next() * 0.15,
          rx: aspect * (0.4 + next() * 0.2),
          ry: 0.3 + next() * 0.15,
          colour: b,
        },
      ];
    }
    case "product": {
      // One thing for sale on a plain ground, by the seed: a jar, a mug or a box.
      const kind = spec.seed % 3;
      const shadow: Shape = { kind: "ellipse", x: middle, y: 0.84, rx: 0.26, ry: 0.04, colour: c };
      if (kind === 0) {
        return [
          shadow,
          { kind: "rect", x: middle - 0.18, y: 0.34, w: 0.36, h: 0.5, colour: a },
          { kind: "rect", x: middle - 0.2, y: 0.26, w: 0.4, h: 0.1, colour: b },
          { kind: "rect", x: middle - 0.12, y: 0.48, w: 0.24, h: 0.16, colour: d },
        ];
      }
      if (kind === 1) {
        return [
          shadow,
          { kind: "circle", x: middle + 0.2, y: 0.56, r: 0.1, colour: a },
          { kind: "circle", x: middle + 0.2, y: 0.56, r: 0.055, colour: spec.colours[0] ?? a },
          { kind: "rect", x: middle - 0.2, y: 0.38, w: 0.36, h: 0.46, colour: a },
          { kind: "rect", x: middle - 0.2, y: 0.38, w: 0.36, h: 0.06, colour: b },
        ];
      }
      return [
        shadow,
        { kind: "rect", x: middle - 0.26, y: 0.42, w: 0.52, h: 0.42, colour: a },
        { kind: "rect", x: middle - 0.03, y: 0.42, w: 0.06, h: 0.42, colour: b },
        { kind: "rect", x: middle - 0.26, y: 0.6, w: 0.52, h: 0.06, colour: b },
      ];
    }
    case "device": {
      // One device lying on a plain ground, by the seed: a phone, a laptop, a games controller, a
      // tablet, a computer or a circuit board.
      const rect = (x: number, y: number, w: number, h: number, colour: Rgb): Shape => ({
        kind: "rect",
        x: middle + x,
        y,
        w,
        h,
        colour,
      });
      const dot = (x: number, y: number, r: number, colour: Rgb): Shape => ({
        kind: "circle",
        x: middle + x,
        y,
        r,
        colour,
      });
      const kinds: readonly Shape[][] = [
        [
          rect(-0.18, 0.14, 0.36, 0.72, a),
          rect(-0.155, 0.19, 0.31, 0.6, b),
          rect(-0.155, 0.6, 0.31, 0.19, c),
          rect(-0.05, 0.815, 0.1, 0.015, d),
        ],
        [
          rect(-0.36, 0.2, 0.72, 0.48, a),
          rect(-0.33, 0.23, 0.66, 0.42, b),
          rect(-0.33, 0.48, 0.66, 0.17, c),
          rect(-0.46, 0.7, 0.92, 0.07, a),
          rect(-0.09, 0.7, 0.18, 0.02, d),
        ],
        [
          dot(-0.28, 0.55, 0.19, a),
          dot(0.28, 0.55, 0.19, a),
          rect(-0.3, 0.36, 0.6, 0.27, a),
          rect(-0.34, 0.47, 0.16, 0.05, b),
          rect(-0.285, 0.415, 0.05, 0.16, b),
          dot(0.2, 0.495, 0.032, c),
          dot(0.32, 0.495, 0.032, c),
          dot(0.26, 0.435, 0.032, b),
          dot(0.26, 0.555, 0.032, b),
          rect(-0.06, 0.45, 0.12, 0.02, d),
        ],
        [
          rect(-0.42, 0.2, 0.84, 0.6, a),
          rect(-0.38, 0.24, 0.76, 0.52, b),
          rect(-0.38, 0.24, 0.24, 0.52, c),
          dot(0.4, 0.5, 0.012, d),
        ],
        [
          rect(-0.4, 0.16, 0.8, 0.5, a),
          rect(-0.37, 0.19, 0.74, 0.44, b),
          rect(-0.37, 0.19, 0.74, 0.12, c),
          rect(-0.05, 0.66, 0.1, 0.12, a),
          rect(-0.2, 0.78, 0.4, 0.04, a),
          dot(0, 0.647, 0.008, d),
        ],
        [
          rect(-0.42, 0.16, 0.84, 0.68, a),
          ...[-0.3, -0.2, 0.18, 0.28].map((x) => rect(x, 0.16, 0.015, 0.68, c)),
          ...[0.28, 0.4, 0.6, 0.72].map((y) => rect(-0.42, y, 0.84, 0.015, c)),
          rect(-0.15, 0.35, 0.3, 0.3, b),
          rect(-0.09, 0.41, 0.18, 0.18, d),
        ],
      ];
      return kinds[spec.seed % kinds.length] ?? [];
    }
    case "table": {
      // Tables laid for dinner, a dining room in the evening: by the seed, three with a lamp over
      // each, or two with one lamp hanging between them, in the middle, so its cord passes behind
      // neither the name nor the menu of a Header over the picture.
      const tables = 2 + (spec.seed % 2);
      const lamp = (x: number, drop: number, size: number): Shape[] => [
        { kind: "circle", x, y: drop + 0.1 * size, r: 0.2 * size, colour: d },
        { kind: "rect", x: x - 0.004, y: 0, w: 0.008, h: drop, colour: b },
        { kind: "ellipse", x, y: drop + 0.05 * size, rx: 0.1 * size, ry: 0.05 * size, colour: b },
      ];
      const laid = Array.from({ length: tables }, (_, at): Shape[] => {
        const x = (aspect * (at + 0.5)) / tables;
        const half = Math.min(0.34, (aspect / tables) * 0.42);
        return [
          ...(tables === 2 ? [] : lamp(x, 0.2 + ((at + spec.seed) % 2) * 0.08, 1)),
          { kind: "rect", x: x - 0.02, y: 0.78, w: 0.04, h: 0.22, colour: a },
          { kind: "ellipse", x, y: 0.78, rx: half, ry: 0.07, colour: a },
          { kind: "ellipse", x: x - half * 0.55, y: 0.77, rx: half * 0.3, ry: 0.018, colour: c },
          { kind: "ellipse", x: x + half * 0.55, y: 0.77, rx: half * 0.3, ry: 0.018, colour: c },
          { kind: "rect", x: x - 0.012, y: 0.66, w: 0.024, h: 0.1, colour: c },
          { kind: "ellipse", x, y: 0.645, rx: 0.009, ry: 0.018, colour: b },
        ];
      }).flat();
      return tables === 2 ? [...lamp(middle, 0.19, 1.2), ...laid] : laid;
    }
    case "plate": {
      // A plate from above with a knife and fork, and by the seed a soup, a main or a slice of tart.
      const at = (x: number, y: number, r: number, colour: Rgb): Shape => ({
        kind: "circle",
        x: middle + x,
        y: 0.5 + y,
        r,
        colour,
      });
      const bar = (x: number, y: number, w: number, h: number, colour: Rgb): Shape => ({
        kind: "rect",
        x: middle + x,
        y: 0.5 + y,
        w,
        h,
        colour,
      });
      const dishes: readonly Shape[][] = [
        [
          at(0, 0, 0.21, a),
          at(-0.05, -0.04, 0.02, d),
          at(0.06, 0.03, 0.02, d),
          at(0, 0.08, 0.02, d),
        ],
        [
          { kind: "ellipse", x: middle - 0.04, y: 0.47, rx: 0.13, ry: 0.08, colour: a },
          at(0.1, 0.05, 0.04, d),
          at(0.04, 0.11, 0.04, d),
          at(0.13, -0.04, 0.03, b),
        ],
        [bar(-0.14, -0.04, 0.24, 0.1, a), bar(-0.14, 0.06, 0.24, 0.03, b), at(0.14, 0.04, 0.04, d)],
      ];
      return [
        at(0, 0, 0.36, b),
        at(0, 0, 0.35, c),
        at(0, 0, 0.26, spec.colours[0] ?? c),
        at(0, 0, 0.25, c),
        bar(-0.5, -0.3, 0.03, 0.6, b),
        bar(0.47, -0.3, 0.03, 0.6, b),
        ...(dishes[spec.seed % dishes.length] ?? []),
      ];
    }
    case "screen": {
      // A made-up app's screen, edge to edge, for a frame to go round: by the seed, a shared list,
      // a column of jobs for each person, a job that comes back every week, or a week of days.
      const rect = (x: number, y: number, w: number, h: number, colour: Rgb): Shape => ({
        kind: "rect",
        x,
        y,
        w,
        h,
        colour,
      });
      const dot = (x: number, y: number, r: number, colour: Rgb): Shape => ({
        kind: "circle",
        x,
        y,
        r,
        colour,
      });
      const ground = spec.colours[0] ?? a;
      const edge = 0.08;
      const wide = aspect - 2 * edge;
      /** The screen's title, and the people who share it. */
      const top = [
        rect(edge, 0.08, 0.42, 0.05, b),
        ...[0, 1, 2].map((at) =>
          dot(aspect - edge - 0.04 - at * 0.1, 0.105, 0.036, at < 1 ? c : a),
        ),
      ];
      /** A box to tick, done or not. */
      const tick = (x: number, y: number, done: boolean) =>
        done ? [dot(x, y, 0.026, c)] : [dot(x, y, 0.026, b), dot(x, y, 0.019, ground)];
      const grid = (columns: number, rows: number, gap: number) => {
        const w = (wide - gap * (columns - 1)) / columns;
        const h = (0.72 - gap * (rows - 1)) / rows;
        return Array.from({ length: columns * rows }, (_, at) => ({
          column: at % columns,
          row: Math.floor(at / columns),
          x: edge + (at % columns) * (w + gap),
          y: 0.2 + Math.floor(at / columns) * (h + gap),
          w,
          h,
        }));
      };
      const screens: readonly (() => Shape[])[] = [
        () =>
          grid(1, 5, 0.03).flatMap(({ row, x, y, w, h }) => [
            rect(x, y, w, h, row === 1 ? d : a),
            ...tick(x + 0.07, y + h / 2, row > 2),
            rect(x + 0.14, y + h / 2 - 0.016, [0.52, 0.68, 0.4, 0.6, 0.34][row] ?? 0.5, 0.032, b),
            dot(x + w - 0.07, y + h / 2, 0.032, row % 2 === 0 ? b : c),
          ]),
        () =>
          grid(3, 1, 0.05).flatMap(({ column, x, y, w, h }) => [
            rect(x, y, w, h, a),
            dot(x + 0.06, y + 0.07, 0.034, column === 1 ? c : b),
            rect(x + 0.12, y + 0.055, w * 0.4, 0.03, b),
            ...Array.from({ length: 4 - column }, (_, at) => at).flatMap((at) => [
              rect(x + 0.03, y + 0.14 + at * 0.14, w - 0.06, 0.11, ground),
              ...tick(x + 0.075, y + 0.195 + at * 0.14, at === 0),
              rect(
                x + 0.12,
                y + 0.182 + at * 0.14,
                w * (0.36 + ((at + column) % 3) * 0.08),
                0.026,
                b,
              ),
            ]),
          ]),
        () =>
          grid(7, 5, 0.02).flatMap(({ column, x, y, w, h }) => [
            rect(x, y, w, h, column === 2 ? d : a),
            rect(x + 0.02, y + 0.022, 0.03, 0.016, b),
            ...(column === 2 ? [rect(x + 0.02, y + h - 0.055, w - 0.04, 0.032, c)] : []),
          ]),
        () =>
          grid(7, 1, 0.025).flatMap(({ column, x, y, w, h }) => [
            rect(x, y, w, h, column === 3 ? d : a),
            rect(x + 0.02, y + 0.03, w * 0.45, 0.024, b),
            ...Array.from({ length: [3, 1, 2, 4, 1, 3, 2][column] ?? 2 }, (_, at) => at).map((at) =>
              rect(x + 0.02, y + 0.1 + at * 0.13, w - 0.04, 0.1, at === column % 3 ? c : ground),
            ),
          ]),
      ];
      return [...top, ...(screens[spec.seed % screens.length]?.() ?? [])];
    }
    case "desk":
      // A table, a laptop, a cup and a plant: a workplace.
      return [
        { kind: "rect", x: 0, y: 0.72, w: aspect, h: 0.28, colour: a },
        { kind: "rect", x: middle - 0.3, y: 0.38, w: 0.6, h: 0.32, colour: b },
        { kind: "rect", x: middle - 0.36, y: 0.69, w: 0.72, h: 0.04, colour: b },
        { kind: "rect", x: middle - 0.26, y: 0.42, w: 0.52, h: 0.24, colour: c },
        { kind: "rect", x: aspect * 0.8, y: 0.58, w: 0.08, h: 0.12, colour: d },
        { kind: "rect", x: aspect * 0.12, y: 0.56, w: 0.07, h: 0.14, colour: b },
        { kind: "circle", x: aspect * 0.12 + 0.035, y: 0.5, r: 0.07, colour: d },
      ];
    case "shapes": {
      // Overlapping shapes from the seed: a piece of work, different for every seed.
      const next = random(spec.seed);
      const count = 4 + Math.floor(next() * 3);
      return Array.from({ length: count }, (_, at): Shape => {
        const colour = colourAt(spec.colours, 1 + (at % Math.max(1, spec.colours.length - 1)));
        // Kept to the middle, so the picture is about its shapes, not its background.
        const x = aspect * (0.2 + next() * 0.6);
        const y = 0.2 + next() * 0.6;
        return next() < 0.5
          ? { kind: "circle", x, y, r: 0.15 + next() * 0.2, colour }
          : {
              kind: "rect",
              x: x - 0.25,
              y: y - 0.2,
              w: 0.3 + next() * 0.4,
              h: 0.25 + next() * 0.3,
              colour,
            };
      });
    }
  }
}

/** Whether point (x, y), in height units, is inside `shape`. */
function inside(shape: Shape, x: number, y: number): boolean {
  switch (shape.kind) {
    case "circle":
      return (x - shape.x) ** 2 + (y - shape.y) ** 2 <= shape.r ** 2;
    case "ellipse":
      return ((x - shape.x) / shape.rx) ** 2 + ((y - shape.y) / shape.ry) ** 2 <= 1;
    case "rect":
      return x >= shape.x && x <= shape.x + shape.w && y >= shape.y && y <= shape.y + shape.h;
  }
}

/** Samples per pixel along each axis: edges come out smooth, not stepped. */
const SAMPLES = 3;

/** `spec` drawn as RGB pixels, row by row. */
export function drawPlaceholder(spec: PlaceholderSpec): Uint8Array {
  const { width, height } = spec;
  const background = colourAt(spec.colours, 0);
  const drawn = shapes(spec, width / height);
  const pixels = new Uint8Array(width * height * 3);
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      let red = 0;
      let green = 0;
      let blue = 0;
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const x = (column + (sx + 0.5) / SAMPLES) / height;
          const y = (row + (sy + 0.5) / SAMPLES) / height;
          let colour = background;
          for (const shape of drawn) if (inside(shape, x, y)) colour = shape.colour;
          red += colour[0];
          green += colour[1];
          blue += colour[2];
        }
      }
      const at = (row * width + column) * 3;
      const samples = SAMPLES * SAMPLES;
      pixels[at] = Math.round(red / samples);
      pixels[at + 1] = Math.round(green / samples);
      pixels[at + 2] = Math.round(blue / samples);
    }
  }
  return pixels;
}

/** A PNG chunk: its length, type, data and CRC. */
function chunk(type: string, data: Uint8Array): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const typed = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typed));
  return Buffer.concat([length, typed, crc]);
}

/** RGB `pixels` of `width` × `height` as a PNG file. */
function encodePng(pixels: Uint8Array, width: number, height: number): Uint8Array {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8-bit RGB, no interlace
  // Each row starts with its filter: "Up" (2), which flat shapes compress best with.
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let row = 0; row < height; row++) {
    raw[row * (stride + 1)] = 2;
    for (let at = 0; at < stride; at++) {
      const value = pixels[row * stride + at] ?? 0;
      const above = row === 0 ? 0 : (pixels[(row - 1) * stride + at] ?? 0);
      raw[row * (stride + 1) + 1 + at] = (value - above) & 0xff;
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", new Uint8Array()),
  ]);
}

/** `spec` drawn and encoded as a PNG. */
export function placeholderPng(spec: PlaceholderSpec): Uint8Array {
  return encodePng(drawPlaceholder(spec), spec.width, spec.height);
}

if (import.meta.main) {
  const [out, size, motif, seed, ...colours] = process.argv.slice(2);
  const [width, height] = (size ?? "").split("x").map(Number);
  if (
    out === undefined ||
    width === undefined ||
    height === undefined ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    !MOTIFS.includes(motif as Motif) ||
    colours.length === 0
  ) {
    console.error(
      "Usage: node tools/src/template-placeholder.ts <out.png> <w>x<h> <motif> <seed> <colours…>",
    );
    process.exit(1);
  }
  writeFileSync(
    out,
    placeholderPng({
      width,
      height,
      motif: motif as Motif,
      seed: Number(seed),
      colours: colours.map(hex),
    }),
  );
}
