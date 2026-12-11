import { describe, expectTypeOf, it } from "vitest";
import { z } from "zod";
import type { UpdatesApi, updatesChannels } from "./ipc/updates.js";
import type { ApiOf, DomainApi, IpcChannels } from "./ipc-api.js";

/** A domain of the tests' own: one call, which takes a list. */
const testChannels = {
  count: { channel: "test:count", request: z.tuple([z.array(z.string())]), response: z.number() },
  tag: {
    channel: "test:tag",
    request: z.tuple([z.array(z.string()).optional()]),
    response: z.null(),
  },
  move: {
    channel: "test:move",
    request: z.tuple([z.tuple([z.number(), z.string()])]),
    response: z.null(),
  },
} as const satisfies IpcChannels;

describe("a domain's API (#1987)", () => {
  it("takes an array argument as readonly, as the renderer holds it", () => {
    expectTypeOf<ApiOf<typeof testChannels>["count"]>().parameters.toEqualTypeOf<
      [readonly string[]]
    >();
    // An optional array is readonly too: the condition distributes over `string[] | undefined`.
    expectTypeOf<ApiOf<typeof testChannels>["tag"]>().parameters.toEqualTypeOf<
      [(readonly string[] | undefined)?]
    >();
    // A tuple stays a tuple: only readonly, never loosened to an array of its members.
    expectTypeOf<ApiOf<typeof testChannels>["move"]>().parameters.toEqualTypeOf<
      [readonly [number, string]]
    >();
  });

  it("adds hand-written methods that can't share a name with a generated one", () => {
    type Extras = { readonly onCount: (listener: () => void) => () => void };
    expectTypeOf<keyof DomainApi<typeof testChannels, Extras>>().toEqualTypeOf<
      "count" | "tag" | "move" | "onCount"
    >();
    // @ts-expect-error: `count` is a generated method, so a hand-written one can't replace it.
    expectTypeOf<DomainApi<typeof testChannels, { readonly count: () => Promise<number> }>>();
    expectTypeOf<keyof UpdatesApi>().toEqualTypeOf<keyof typeof updatesChannels | "onStatus">();
  });
});
