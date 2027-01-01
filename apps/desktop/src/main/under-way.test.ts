import { describe, expect, it, vi } from "vitest";
import { createUnderWay } from "./under-way.js";

describe("createUnderWay (#2999)", () => {
  it("is idle at once with nothing under way, and hands back what the work answers", async () => {
    const works = createUnderWay();
    await works.idle();
    expect(await works.track(Promise.resolve(3))).toBe(3);
    await expect(works.track(Promise.reject(new Error("no")))).rejects.toThrow("no");
    await works.idle();
  });

  it("waits for all of it, what fails and what starts meanwhile included", async () => {
    const works = createUnderWay();
    const first = Promise.withResolvers<void>();
    const second = Promise.withResolvers<void>();
    void works.track(first.promise).catch(() => undefined);
    const idle = vi.fn();
    const waited = works.idle().then(idle);

    void works.track(second.promise);
    first.reject(new Error("no"));
    await new Promise((resolve) => setTimeout(resolve));
    expect(idle).not.toHaveBeenCalled();

    second.resolve();
    await waited;
    expect(idle).toHaveBeenCalledOnce();
  });
});
