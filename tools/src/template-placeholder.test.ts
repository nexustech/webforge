import { describe, expect, it } from "vitest";
import {
  drawPlaceholder,
  hex,
  MOTIFS,
  type PlaceholderSpec,
  placeholderPng,
} from "./template-placeholder.js";

const spec = {
  width: 64,
  height: 48,
  seed: 7,
  colours: [hex("#f1f1ef"), hex("#1f3a33"), hex("#3d7a66"), hex("#d8c9a8")],
} as const;

/** The width and height a PNG's header says it has. */
function size(png: Uint8Array) {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

describe("template placeholders (2.15, Q6 refined)", () => {
  it("draws each motif as a PNG of the size asked", () => {
    for (const motif of MOTIFS) {
      const png = placeholderPng({ ...spec, motif });
      expect([...png.subarray(0, 8)], motif).toEqual([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]);
      expect(size(png), motif).toEqual({ width: 64, height: 48 });
    }
  });

  it("draws the same picture for the same arguments, and another for another seed", () => {
    const shapes = { ...spec, motif: "shapes" } as const;
    expect(placeholderPng(shapes)).toEqual(placeholderPng(shapes));
    expect(placeholderPng({ ...shapes, seed: 8 })).not.toEqual(placeholderPng(shapes));
  });

  it("draws landscapes and products that differ by seed (2.15b)", () => {
    for (const motif of ["landscape", "product"] as const) {
      const at = (seed: number) => placeholderPng({ ...spec, motif, seed });
      expect(at(1), motif).not.toEqual(at(2));
    }
  });

  it("draws a different device for each of six seeds (#1556)", () => {
    const draw = (own: Partial<PlaceholderSpec>) =>
      Buffer.from(drawPlaceholder({ ...spec, motif: "device", ...own })).toString("base64");
    const drawn = [0, 1, 2, 3, 4, 5, 6].map((seed) => draw({ seed }));
    expect(new Set(drawn).size).toBe(6);
    // Something is on the ground in each, and the seventh is the first again.
    expect(drawn).not.toContain(draw({ colours: [spec.colours[0]] }));
    expect(drawn[6]).toBe(drawn[0]);
  });

  it("hangs one lamp in the middle of two tables, or one over each of three (#1557)", () => {
    // Along the top row, the cords are the only thing on the ground.
    const cords = (seed: number) => {
      const width = 160;
      const top = drawPlaceholder({ ...spec, width, height: 90, motif: "table", seed });
      const ground = [...top.subarray(0, 3)].join();
      const columns = Array.from({ length: width }, (_, x) => x).filter(
        (x) => [...top.subarray(x * 3, x * 3 + 3)].join() !== ground,
      );
      return columns.filter((x) => !columns.includes(x - 1)).map((x) => x / width);
    };
    const [middle, ...others] = cords(2);
    expect(middle).toBeCloseTo(0.5, 1);
    expect(others).toEqual([]);
    expect(cords(1)).toHaveLength(3);
  });

  it("draws a different dish on a plate for each of three seeds (#1557)", () => {
    const dish = (seed: number) =>
      Buffer.from(drawPlaceholder({ ...spec, motif: "plate", seed })).toString("base64");
    expect(new Set([0, 1, 2].map(dish)).size).toBe(3);
    expect(dish(3)).toBe(dish(0));
  });

  it("draws a different screen of an app for each of four seeds, with room at its edges (#1634)", () => {
    const wide = { ...spec, width: 96, height: 60, motif: "screen" } as const;
    const screens = [0, 1, 2, 3].map((seed) => drawPlaceholder({ ...wide, seed }));
    expect(new Set(screens.map((pixels) => Buffer.from(pixels).toString("base64"))).size).toBe(4);
    for (const pixels of screens) {
      const corner = pixels.subarray(0, 3).join();
      const rows = [0, wide.height - 1].map((row) => row * wide.width * 3);
      for (const start of rows) {
        for (let at = 0; at < wide.width; at++) {
          expect(pixels.subarray(start + at * 3, start + at * 3 + 3).join()).toBe(corner);
        }
      }
    }
  });

  it("uses only the colours given, blended at the shapes' edges", () => {
    const pixels = drawPlaceholder({ ...spec, motif: "portrait" });
    // The top-left corner is the background.
    expect([...pixels.subarray(0, 3)]).toEqual([0xf1, 0xf1, 0xef]);
    // The middle of the head is the second shape colour.
    const head = (Math.round(48 * 0.45) * 64 + 32) * 3;
    expect([...pixels.subarray(head, head + 3)]).toEqual([0x3d, 0x7a, 0x66]);
  });

  it("refuses a colour that isn't one", () => {
    expect(() => hex("green")).toThrow("Not a colour");
  });
});
