import { describe, expect, it } from "vitest";
import { usedRewrites } from "./used-rewrites.js";

describe("a rewrite the person used (#3122)", () => {
  const at = { nodeId: "a", field: "text" };
  const edit = { kind: "text", ...at } as const;

  it("is its edit's alone, asked once", () => {
    const rewrites = usedRewrites();
    expect(rewrites.take(edit)).toBe(false);
    rewrites.used(at);
    expect(rewrites.take({ ...edit, nodeId: "b" })).toBe(false);
    expect(rewrites.take({ ...edit, field: "title" })).toBe(false);
    expect(rewrites.take({ ...edit, kind: "props" })).toBe(false);
    expect([rewrites.take(edit), rewrites.take(edit)]).toEqual([true, false]);
  });

  it("is the person's own once they type in it before it's sent", () => {
    const rewrites = usedRewrites();
    rewrites.typed();
    rewrites.used(at);
    expect(rewrites.take(edit)).toBe(true);
    rewrites.used(at);
    rewrites.typed();
    expect(rewrites.take(edit)).toBe(false);
  });
});
