import { describe, expect, it, vi } from "vitest";
import type { RewriteRequest } from "../canvas-engine.js";
import type { PuckApi } from "./engine-support.js";
import type { Rewrite } from "./text-rewrite.js";

/** The toolbar's rewriter, as `createRichTextTools` gives it. */
let rewriter: () => Rewrite | null = () => null;
vi.mock("./rich-text.js", () => ({
  createFormatToolbar: (_links: unknown, rewrite: () => Rewrite | null) => {
    rewriter = rewrite;
    return () => null;
  },
}));
const { createRichTextTools } = await import("./rich-text-tools.js");

describe("a rewrite from the format toolbar (#3122)", () => {
  const request: Omit<RewriteRequest, "at"> = {
    how: "shorter",
    text: "Open",
    losesFormatting: () => false,
  };
  const puck = () =>
    ({
      selectedItem: { props: { id: "a" } },
      appState: { ui: { field: { focus: "text::inline" } } },
    }) as unknown as PuckApi;

  it("is told of as it goes in, after the app has sent on what was typed before it", async () => {
    const told: string[] = [];
    const used = vi.fn(() => void told.push("used"));
    const tools = createRichTextTools(puck, vi.fn(), vi.fn(), vi.fn(), { used });
    expect(rewriter()).toBeNull();
    const applying = () => void told.push("applying");
    tools.setTextRewriter(async () => ({ text: "Shut", applying }));

    const answer = await rewriter()?.(request);
    expect(answer?.text).toBe("Shut");
    // Not yet: the text may have gone or changed, and then it isn't used.
    expect(used).not.toHaveBeenCalled();
    answer?.applying?.();
    expect(told).toEqual(["applying", "used"]);
    expect(used).toHaveBeenCalledExactlyOnceWith({ nodeId: "a", field: "text" });
  });

  it("is nothing when the person turns it down", async () => {
    const used = vi.fn();
    createRichTextTools(puck, vi.fn(), vi.fn(), vi.fn(), { used }).setTextRewriter(
      async () => undefined,
    );
    expect(await rewriter()?.(request)).toBeUndefined();
    expect(used).not.toHaveBeenCalled();
  });
});
