import { describe, expect, it, vi } from "vitest";
import { unlessStopped } from "./unless-stopped.js";

const never = new Promise<never>(() => undefined);

describe("unlessStopped", () => {
  it("gives what the work gives, or its failure, leaving no listener", async () => {
    const { signal } = new AbortController();
    const removed = vi.spyOn(signal, "removeEventListener");
    expect(await unlessStopped(Promise.resolve("done"), signal)).toBe("done");
    await expect(unlessStopped(Promise.reject(new Error("no")), signal)).rejects.toThrow("no");
    await vi.waitFor(() => expect(removed).toHaveBeenCalledTimes(2));
  });

  it("gives nothing as soon as it's stopped, or when it was before", async () => {
    const stopping = new AbortController();
    const stopped = unlessStopped(never, stopping.signal);
    stopping.abort();
    expect(await stopped).toBeUndefined();
    expect(await unlessStopped(never, stopping.signal)).toBeUndefined();
  });

  it("drops a failure that comes after it's stopped", async () => {
    const failing = Promise.withResolvers<never>();
    const stopping = new AbortController();
    const stopped = unlessStopped(failing.promise, stopping.signal);
    stopping.abort();
    failing.reject(new Error("too late"));
    expect(await stopped).toBeUndefined();
  });
});
