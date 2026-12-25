import decodeJpeg from "@jsquash/jpeg/decode.js";
import decodePng from "@jsquash/png/decode.js";
import { blackPng, heroPhoto } from "@webforge/test-utils";
import { expect, it, vi } from "vitest";
import { decodeOriginal } from "./images.js";

vi.mock("@jsquash/jpeg/decode.js", () => ({ default: vi.fn(), init: vi.fn() }));
vi.mock("@jsquash/png/decode.js", () => ({ default: vi.fn(), init: vi.fn() }));

/** WebAssembly's own error, which its types here leave out. */
const trap = (message: string) => Object.assign(new Error(message), { name: "RuntimeError" });

// Running out of memory says nothing about the image, so nobody is told to replace it (#2851). What
// each decoder threw when given far more pixels than it can hold, and what JavaScript throws.
it.each([
  ["a WebAssembly trap", trap("unreachable")],
  ["an aborted module", trap("Aborted(). Build with -sASSERTIONS")],
  ["an array too long", new RangeError("Array buffer allocation failed")],
])("lets a decoder's %s through, and never calls the image damaged", async (_name, error) => {
  vi.mocked(decodePng).mockRejectedValueOnce(error);
  await expect(decodeOriginal(blackPng(8, 8), "image/png")).rejects.toBe(error);

  vi.mocked(decodeJpeg).mockRejectedValueOnce(error);
  await expect(decodeOriginal(heroPhoto(), "image/jpeg")).rejects.toBe(error);
});
