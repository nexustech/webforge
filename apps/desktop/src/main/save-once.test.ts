import { describe, expect, it } from "vitest";
import { createSaveOnce } from "./save-once.js";

/** A save made once per key over saves the test settles one by one, in the order they began. */
function setUp() {
  const once = createSaveOnce<string>((result) => result === "failed");
  const saves: { resolve: (result: string) => void; reject: (error: Error) => void }[] = [];
  const save = () =>
    new Promise<string>((resolve, reject) => {
      saves.push({ resolve, reject });
    });
  /** Settles save `n` (from 0) with `result`, or throws it, then lets each caller go on. */
  const settle = async (n: number, result: string | Error) => {
    const pending = saves[n];
    if (pending === undefined) throw new Error(`no save ${n}`);
    if (result instanceof Error) pending.reject(result);
    else pending.resolve(result);
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  return { once, saves, save, settle };
}

describe("a save made once per key (#2557)", () => {
  it("saves once for a key's callers, and says which caller's save it was", async () => {
    const { once, saves, save, settle } = setUp();
    const first = once.run("site", save);
    const second = once.run("site", save);
    await settle(0, "version-1");

    expect(await first).toEqual({ own: true, result: "version-1" });
    expect(await second).toEqual({ own: false, result: "version-1" });
    expect(await once.run("site", save)).toEqual({ own: false, result: "version-1" });
    expect(saves).toHaveLength(1);
  });

  it("saves each key apart", async () => {
    const { once, saves, save } = setUp();
    void once.run("site", save);
    void once.run("other", save);
    expect(saves).toHaveLength(2);
  });

  it("has a caller that waited on a failed save save again itself", async () => {
    const { once, saves, save, settle } = setUp();
    const first = once.run("site", save);
    const second = once.run("site", save);
    await settle(0, "failed");
    expect(await first).toEqual({ own: true, result: "failed" });
    expect(saves).toHaveLength(2);
    await settle(1, "version-2");

    expect(await second).toEqual({ own: true, result: "version-2" });
  });

  it("forgets a save that rejects: its caller hears of it, and one that waited saves again", async () => {
    const { once, saves, save, settle } = setUp();
    const first = once.run("site", save);
    const second = once.run("site", save);
    const firstRejects = expect(first).rejects.toThrow("disk full");
    await settle(0, new Error("disk full"));
    await firstRejects;
    expect(saves).toHaveLength(2);
    await settle(1, "version-2");

    expect(await second).toEqual({ own: true, result: "version-2" });
    expect(await once.run("site", save)).toEqual({ own: false, result: "version-2" });
  });

  it("saves anew after forget", async () => {
    const { once, saves, save, settle } = setUp();
    const first = once.run("site", save);
    await settle(0, "version-1");
    await first;
    once.forget("site");
    void once.run("site", save);

    expect(saves).toHaveLength(2);
  });

  it("leaves the newer save when one from before forget fails late", async () => {
    const { once, saves, save, settle } = setUp();
    const stale = once.run("site", save);
    once.forget("site");
    const next = once.run("site", save);
    await settle(1, "version-2");
    await next;
    await settle(0, "failed");
    await stale;

    expect(await once.run("site", save)).toEqual({ own: false, result: "version-2" });
    expect(saves).toHaveLength(2);
  });

  it("has a caller that waited from before forget save nothing when that save fails", async () => {
    const { once, saves, save, settle } = setUp();
    const first = once.run("site", save);
    const waiting = once.run("site", save);
    once.forget("site");
    await settle(0, "failed");
    await first;

    expect(saves).toHaveLength(1);
    expect(await waiting).toEqual({ own: false, result: "failed" });
    // The key's next save is for whoever asks now.
    void once.run("site", save);
    expect(saves).toHaveLength(2);
  });
});
