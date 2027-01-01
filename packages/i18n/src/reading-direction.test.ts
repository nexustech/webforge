import { expect, it } from "vitest";
import { readsFromRight } from "./reading-direction.js";

it("knows a language read from right to left by its code, or by its script (#2093)", () => {
  for (const language of ["ar", "he-IL", "fa", "ur-PK", "AR-eg", "pa-Arab"]) {
    expect(readsFromRight(language), language).toBe(true);
  }
  // "arn" only starts as Arabic does, and Kashmiri is written in Devanagari too.
  for (const language of ["", "en-GB", "pa", "arn", "ks-Deva", "ckb-Latn"]) {
    expect(readsFromRight(language), language).toBe(false);
  }
});
