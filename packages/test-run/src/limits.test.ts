import { describe, expect, it } from "vitest";
import { shortLimit } from "./limits.js";

describe("a limit shorter than the usual (ADR 0014, #3099)", () => {
  it("is what was asked for, given a reason", () => {
    expect(shortLimit(2_000, "a retry has to fit in the wait")).toBe(2_000);
  });

  it("is refused without a reason", () => {
    expect(() => shortLimit(2_000, " ")).toThrow("A limit of 2000 ms needs a reason");
  });
});
