import { describe, expect, it } from "vitest";
import { createRecentlyUsed } from "./recently-used.js";

// Its order and its bound are tested through the pipeline's `createMemoryImageCache` too, which is
// made of it.
describe("createRecentlyUsed", () => {
  it("keeps at most its size, dropping what was used longest ago", () => {
    const kept = createRecentlyUsed<string>(6, (text) => text.length);
    kept.set("a", "aa");
    kept.set("b", "bb");
    kept.set("c", "cc");
    kept.get("a");

    kept.set("d", "ddd");

    expect(["a", "b", "c", "d"].filter((key) => kept.get(key) !== undefined)).toEqual(["a", "d"]);
    expect(kept.size).toBe(5);
  });
});
