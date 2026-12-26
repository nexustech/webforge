import { afterEach, describe, expect, it, vi } from "vitest";
import { SITE_A, SITE_B } from "./preview.test-helper.js";
import { createOpenedWaiters } from "./preview-waiting.js";

afterEach(() => {
  vi.useRealTimers();
});

describe("createOpenedWaiters (#1255)", () => {
  it("tells each waiter for an opening the address opened, once, and no one else", async () => {
    const waiters = createOpenedWaiters();
    const first = waiters.next(SITE_A, 60_000);
    const second = waiters.next(SITE_A, 60_000);
    const other = waiters.next(SITE_B, 50);

    expect(waiters.opened(SITE_A, "http://127.0.0.1:5001/x/index.html")).toBe("opened");
    expect(await first).toBe("http://127.0.0.1:5001/x/index.html");
    expect(await second).toBe("http://127.0.0.1:5001/x/index.html");
    // Answered once: a later open tells only who has asked since.
    const third = waiters.next(SITE_A, 60_000);
    expect(waiters.opened(SITE_A, "http://127.0.0.1:5001/x/about.html")).toBe("opened");
    expect(await third).toBe("http://127.0.0.1:5001/x/about.html");
    expect(await first).toBe("http://127.0.0.1:5001/x/index.html");
    // The other opening's waiter heard nothing, and gave up in its time.
    expect(await other).toBeNull();
  });

  it("gives up with null when no open comes in time", async () => {
    vi.useFakeTimers();
    const waiters = createOpenedWaiters();
    const next = waiters.next(SITE_A, 1_000);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await next).toBeNull();
    // One waiting after it is still told the next open's address.
    const later = waiters.next(SITE_A, 60_000);
    waiters.opened(SITE_A, "http://127.0.0.1:5001/x/index.html");
    expect(await later).toBe("http://127.0.0.1:5001/x/index.html");
  });
});
