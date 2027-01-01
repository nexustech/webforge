import { describe, expect, it, vi } from "vitest";
import { CHECK_LIMIT_MS, createBackupCheck } from "./backup-check.js";
import type { BackupInfo } from "./backups.js";
import { createSiteReaders } from "./site/site-readers.js";
import type { StorageWriter } from "./storage-writer.js";

const backups: readonly BackupInfo[] = ["a", "b", "c"].map((name) => ({
  path: `/backups/${name}.wforge`,
  takenAt: new Date(0),
}));
const [a, b, c] = backups.map(({ path }) => path);

/** A thread that answers each backup as `answers` says, or never until it's stopped. */
function setUp(answers: Record<string, "readable" | "unreadable" | "failed" | "held">) {
  let end: () => void = () => undefined;
  const stop = vi.fn(async () => end());
  const asked: string[] = [];
  let held: () => void = () => undefined;
  const reached = new Promise<void>((resolve) => {
    held = resolve;
  });
  const ask = ((_type: string, { path }: { path: string }) => {
    asked.push(path);
    const status = answers[path] ?? "readable";
    if (status !== "held") return Promise.resolve({ status });
    held();
    return new Promise((resolve) => {
      end = () => resolve({ status: "failed" });
    });
  }) as unknown as StorageWriter["ask"];
  const readers = createSiteReaders(() => ({ ask, stop }));
  let late: () => void = () => undefined;
  const timers = {
    setTimeout: vi.fn((callback: () => void, _ms: number) => {
      late = callback;
      return 1;
    }),
    clearTimeout: vi.fn(),
  };
  const check = createBackupCheck(readers, timers);
  return { check, readers, timers, asked, stop, reached, outOfTime: () => late() };
}

const readable = (state: string) => state === "readable";

describe("createBackupCheck (#3164)", () => {
  it("looks at the newest first, and no further than the first that will do", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { check, asked, stop, timers } = setUp({ [a ?? ""]: "unreadable" });

    expect(await check(backups, readable)).toEqual({
      states: new Map([
        [a, "unreadable"],
        [b, "readable"],
      ]),
      stopped: false,
    });
    expect(asked).toEqual([a, b]);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(timers.clearTimeout).toHaveBeenCalled();
  });

  it("gives up after 5 seconds in all, its thread stopped, with what it knows by then", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { check, asked, stop, timers, reached, outOfTime } = setUp({
      [a ?? ""]: "unreadable",
      [b ?? ""]: "held",
    });
    const checking = check(backups, readable);
    await reached;
    expect(stop).not.toHaveBeenCalled();
    outOfTime();

    expect(await checking).toEqual({ states: new Map([[a, "unreadable"]]), stopped: false });
    expect(stop).toHaveBeenCalledTimes(1);
    // One limit for them all, and the next isn't asked once the thread has gone.
    expect(timers.setTimeout.mock.calls.map(([, ms]) => ms)).toEqual([CHECK_LIMIT_MS]);
    expect(CHECK_LIMIT_MS).toBe(5_000);
    await new Promise((resolve) => setImmediate(resolve));
    expect(asked).not.toContain(c);
  });

  it("doesn't know of one that failed, and says so when Webforge quits", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const failing = setUp({ [a ?? ""]: "failed" });
    expect((await failing.check(backups, readable)).states.get(a ?? "")).toBe("unknown");

    const quitting = setUp({ [a ?? ""]: "held" });
    const checking = quitting.check(backups, readable);
    await quitting.reached;
    await quitting.readers.closing();
    expect(await checking).toEqual({ states: new Map(), stopped: true });
  });

  it("goes on while the open site is saved, which stops only a version being read", async () => {
    const { check, readers, stop, reached, outOfTime } = setUp({ [a ?? ""]: "held" });
    const checking = check(backups, readable);
    await reached;
    readers.stopReadingVersions();
    expect(stop).not.toHaveBeenCalled();
    outOfTime();
    await checking;
  });
});
