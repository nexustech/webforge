import { describe, expect, it } from "vitest";
import { longTestLine, readLongTest } from "./long-test.js";

describe("the line for a test that took much of its limit (#3084)", () => {
  it("names one from half of its own limit, and reads back as it was", () => {
    const line = longTestLine("app/add.spec.ts › adds a Heading: “Hello”\n  twice", 45_230, 60_000);
    expect(line).toBe(
      "Long test: 45.2 s of its 60 s limit: app/add.spec.ts › adds a Heading: “Hello” twice",
    );
    expect(readLongTest(line ?? "")).toEqual({
      title: "app/add.spec.ts › adds a Heading: “Hello” twice",
      seconds: 45.2,
      limit: 60,
    });
    expect(longTestLine("a", 30_000, 60_000)).toBeDefined();
  });

  it("says nothing of a shorter one, or of one with no limit", () => {
    expect(longTestLine("a", 29_999, 60_000)).toBeUndefined();
    expect(longTestLine("a", 900_000, 0)).toBeUndefined();
    expect(readLongTest("  ✓ 1 [app] › a long test: 45 s (45.0s)")).toBeUndefined();
  });
});
