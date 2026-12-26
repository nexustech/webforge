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

  it("runs work in the order it was asked for, its load's own way of asking or not", async () => {
    const arriving = Promise.withResolvers<string>();
    const used = firstUse(() => arriving.promise);
    const order: string[] = [];
    const note = (name: string) => () => void order.push(name);
    used.runIfAsked(note("before anything was asked for"));
    const all = [
      used.run(note("a call")),
      used.runIfAsked(note("its end")),
      used.get().then(note("a wait")),
      used.run(note("the next call")),
    ];
    arriving.resolve("part");
    await Promise.all(all);
    expect(order).toEqual(["a call", "its end", "a wait", "the next call"]);

    // Loaded: each runs at once.
    expect(used.run((part) => part.length)).toBe(4);
    used.runIfAsked(note("at once"));
    expect(order.at(-1)).toBe("at once");
  });

  it("does nothing once a load fails for work that only follows one, and starts none", async () => {
    const load = vi.fn<() => Promise<object>>().mockRejectedValue(new Error("No file"));
    const used = firstUse(load);
    const work = vi.fn();
    used.runIfAsked(work);
    expect(load).not.toHaveBeenCalled();
    const asked = used.run(work);
    used.runIfAsked(work);
    await expect(asked).rejects.toThrow("No file");
    used.runIfAsked(work);
    await new Promise((done) => setImmediate(done));
    expect(work).not.toHaveBeenCalled();
    expect(load).toHaveBeenCalledOnce();
  });
});
