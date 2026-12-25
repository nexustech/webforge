import { describe, expect, it, vi } from "vitest";
import { firstUse } from "./first-use.js";

describe("firstUse (#2884)", () => {
  it("loads nothing until it's asked for, then once for all who wait, in the order they asked", async () => {
    const part = {};
    const arriving = Promise.withResolvers<object>();
    const load = vi.fn(() => arriving.promise);
    const used = firstUse(load);
    expect(used.loaded()).toBeUndefined();
    expect(load).not.toHaveBeenCalled();

    const order: string[] = [];
    const both = ["first", "second"].map(async (name) => {
      const got = await used.get();
      order.push(name);
      return got;
    });
    expect(used.loaded()).toBeUndefined();
    arriving.resolve(part);

    expect(await Promise.all(both)).toEqual([part, part]);
    expect(order).toEqual(["first", "second"]);
    expect(used.loaded()).toBe(part);
    expect(await used.get()).toBe(part);
    expect(load).toHaveBeenCalledOnce();
  });

  it("fails for all who wait on a load that fails, and tries again for the next", async () => {
    const part = {};
    const load = vi
      .fn<() => Promise<object>>()
      .mockRejectedValueOnce(new Error("No file"))
      .mockResolvedValue(part);
    const used = firstUse(load);

    const both = await Promise.allSettled([used.get(), used.get()]);
    expect(both.map(({ status }) => status)).toEqual(["rejected", "rejected"]);
    expect(load).toHaveBeenCalledOnce();
    expect(used.loaded()).toBeUndefined();

    expect(await used.get()).toBe(part);
    expect(load).toHaveBeenCalledTimes(2);
  });
});
