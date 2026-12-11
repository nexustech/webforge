import { describe, expectTypeOf, it } from "vitest";
import { z } from "zod";
import type { UpdatesApi, updatesChannels } from "./ipc/updates.js";
import type { ApiOf, DomainApi, IpcChannels } from "./ipc-api.js";

/** A domain of the tests' own: one call, which takes a list. */
const testChannels = {
  count: { channel: "test:count", request: z.tuple([z.array(z.string())]), response: z.number() },
} as const satisfies IpcChannels;

describe("a domain's API (#1987)", () => {
  it("takes an array argument as readonly, as the renderer holds it", () => {
    expectTypeOf<ApiOf<typeof testChannels>["count"]>().parameters.toEqualTypeOf<
      [readonly string[]]
    >();
  });

  it("adds hand-written methods that can't share a name with a generated one", () => {
    type Extras = { readonly onCount: (listener: () => void) => () => void };
    expectTypeOf<keyof DomainApi<typeof testChannels, Extras>>().toEqualTypeOf<
      "count" | "onCount"
    >();
    // @ts-expect-error: `count` is a generated method, so a hand-written one can't replace it.
    expectTypeOf<DomainApi<typeof testChannels, { readonly count: () => Promise<number> }>>();
    expectTypeOf<keyof UpdatesApi>().toEqualTypeOf<keyof typeof updatesChannels | "onStatus">();
  });
});
