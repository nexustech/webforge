import { afterEach, describe, expect, it, vi } from "vitest";
import type { CheckResult } from "../../shared/ipc/components.js";
import { setFailureLog } from "../log.js";
import { componentChecker } from "./check-component.js";

afterEach(() => setFailureLog(undefined));

function setUp(check: () => Promise<CheckResult>) {
  const api = { check: vi.fn(check), cancelCheck: vi.fn(async () => null) };
  return { api, checker: componentChecker(api, () => "site-1") };
}

describe("the check of code an AI has just written (#2169)", () => {
  it("asks main for it, for the site that's open, and gives its verdict", async () => {
    const { api, checker } = setUp(async () => ({
      status: "refused",
      problems: [{ code: "clock", line: 3 }],
    }));
    const verdict = await checker("the code", new AbortController().signal);
    expect(api.check).toHaveBeenCalledWith("site-1", expect.any(String), "the code");
    expect(verdict).toEqual({
      status: "refused",
      problems: [{ problem: expect.any(String), lines: [3] }],
    });
    expect(api.cancelCheck).not.toHaveBeenCalled();
  });

  it("ends the very check it asked for when its asker gives up, so the next one starts (#3157)", async () => {
    // As main runs them: one at a time, the next once the first has ended.
    const ends = new Map<string, () => void>();
    let running = Promise.resolve();
    const api = {
      check: vi.fn((_session: string, id: string, source: string): Promise<CheckResult> => {
        const before = running;
        const hung = source === "hangs";
        const ended = new Promise<void>((resolve) => ends.set(id, resolve));
        running = before.then(() => (hung ? ended : undefined));
        return running.then(() => ({ status: "refused", problems: [{ code: "clock" }] }));
      }),
      cancelCheck: vi.fn(async (id: string) => {
        ends.get(id)?.();
        return null;
      }),
    };
    const checker = componentChecker(api, () => "site-1");
    const first = new AbortController();
    void checker("hangs", first.signal);
    const second = checker("fine", new AbortController().signal);
    first.abort();
    expect(await second).toMatchObject({ status: "refused" });
    expect(api.cancelCheck).toHaveBeenCalledExactlyOnceWith(api.check.mock.calls[0]?.[1]);
  });

  it("asks for nothing once its asker has given up", async () => {
    const { api, checker } = setUp(async () => ({ status: "refused", problems: [] }));
    expect(await checker("the code", AbortSignal.abort())).toEqual({ status: "failed" });
    expect(api.check).not.toHaveBeenCalled();
  });

  it("says it couldn't be checked when main couldn't, logging no code", async () => {
    const log = vi.fn(async (_context: string, _code: string) => null);
    setFailureLog(log);
    const { checker } = setUp(() => Promise.reject(new Error("SECRET-CODE")));
    expect(await checker("SECRET-CODE", new AbortController().signal)).toEqual({
      status: "failed",
    });
    expect(log).toHaveBeenCalledOnce();
    expect(JSON.stringify(log.mock.calls)).not.toContain("SECRET-CODE");
  });
});
