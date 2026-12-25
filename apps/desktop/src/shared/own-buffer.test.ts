import { describe, expect, it } from "vitest";
import { ownBuffer } from "./own-buffer.js";

describe("ownBuffer", () => {
  it("gives the buffer of bytes that have one to themselves, and of no others", () => {
    const own = new Uint8Array([1, 2, 3]);
    expect(ownBuffer(own)).toEqual([own.buffer]);
    expect(ownBuffer(own.subarray(1))).toEqual([]);
    expect(ownBuffer(own.subarray(0, 2))).toEqual([]);
    expect(ownBuffer(new Uint8Array(new SharedArrayBuffer(3)))).toEqual([]);
  });
});
