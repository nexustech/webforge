import { describe, expect, it } from "vitest";
import type { AppFeature, CallsFeature } from "./app-feature.js";

// What `CallsFeature` refuses is checked by tsc (`pnpm typecheck`), through the
// `@ts-expect-error` below: were a part with a hook let through, that line would fail to compile
// as an unused expectation (#2003).

describe("CallsFeature (#2003)", () => {
  it("takes a part with calls only, and refuses one typed as a feature with a hook", () => {
    const callsOnly = (): CallsFeature => ({ register: () => undefined });
    // Its calls are there, as a part's must be: only its `closing` makes it more than calls.
    const withClosing = (): AppFeature & Required<Pick<AppFeature, "register">> => ({
      register: () => undefined,
      closing: async () => undefined,
    });

    const parts: readonly CallsFeature[] = [
      callsOnly(),
      // @ts-expect-error A feature with a `closing` isn't calls only: a group would drop it.
      withClosing(),
    ];

    expect(parts).toHaveLength(2);
  });
});
