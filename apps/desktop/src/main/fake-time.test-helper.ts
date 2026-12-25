import { vi } from "vitest";

/**
 * Time that passes only as a test moves it, for the real limits: `AbortSignal.timeout` too, which
 * fake timers don't reach, so a limit set with it can't pass a test by never running out. A test
 * puts both back itself (`vi.useRealTimers`, `vi.restoreAllMocks`).
 */
export function fakeTime(): void {
  vi.useFakeTimers();
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const timeout = new AbortController();
    setTimeout(() => timeout.abort(new DOMException("timed out", "TimeoutError")), ms);
    return timeout.signal;
  });
}

/**
 * `pause.ts` over the timers a test moves, which don't reach Node's own promise timer:
 * `vi.mock("../pause.js", async () => (await import("../fake-time.test-helper.js")).fakePause)`.
 */
export const fakePause = {
  pause: (ms: number, signal: AbortSignal) =>
    new Promise<void>((resolve) => {
      if (signal.aborted) return resolve();
      const timer = setTimeout(resolve, ms);
      signal.addEventListener("abort", () => {
        clearTimeout(timer);
        resolve();
      });
    }),
};
