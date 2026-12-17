import { afterEach, describe, expect, it, vi } from "vitest";
import { createOpenedWaiters } from "./preview-waiting.js";

afterEach(() => {
  vi.useRealTimers();
});

const SITE_A = "11111111-1111-4111-8111-111111111111";
const SITE_B = "22222222-2222-4222-8222-222222222222";

describe("createOpenedWaiters (#1255)", () => {
  it("tells each waiter for an opening the address opened, once, and no one else", async () => {
    const waiters = createOpenedWaiters();
    const first = waiters.next(SITE_A, 60_000);
    const second = waiters.next(SITE_A, 60_000);
    const other = waiters.next(SITE_B, 50);

    expect(waiters.opened(SITE_A, "http://127.0.0.1:5001/x/index.html")).toBe("opened");
    expect(await first).toBe("http://127.0.0.1:5001/x/index.html");
    expect(await second).toBe("http://127.0.0.1:5001/x/index.html");
    // Answered once: a later open tells no one.
    expect(waiters.opened(SITE_A, null)).toBe("failed");
    // The other opening's waiter heard nothing, and gave up in its time.
    expect(await other).toBeNull();
  });

  it("gives up with null when no open comes in time", async () => {
    vi.useFakeTimers();
    const waiters = createOpenedWaiters();
    const next = waiters.next(SITE_A, 1_000);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await next).toBeNull();
    // Gone once it's given up: an open after it isn't told to it.
    expect(waiters.opened(SITE_A, "http://127.0.0.1:5001/x/index.html")).toBe("opened");
  });
});
