import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
function setUp(answers: Record<string, "readable" | "unreadable" | "failed" | "newer" | "held">) {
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
  return { check: createBackupCheck(readers), readers, asked, stop, reached };
}

describe("createBackupCheck (#3164)", () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
  afterEach(() => void vi.useRealTimers());

  it("looks at the newest first, and no further than the first that will do", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { check, asked, stop } = setUp({ [a ?? ""]: "unreadable" });

    expect(await check(backups)).toEqual({
      states: new Map([
        [a, "unreadable"],
        [b, "readable"],
      ]),
      stopped: false,
    });
    expect(asked).toEqual([a, b]);
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("gives up after 5 seconds in all, its thread stopped, with what it knows by then", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { check, asked, stop, reached } = setUp({
      [a ?? ""]: "unreadable",
      [b ?? ""]: "held",
    });
    const checking = check(backups);
    // One limit for them all, not one for each.
    await reached;
    vi.advanceTimersByTime(4_999);
    await new Promise((resolve) => setImmediate(resolve));
    expect(stop).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);

    expect(await checking).toEqual({ states: new Map([[a, "unreadable"]]), stopped: false });
    expect(stop).toHaveBeenCalledTimes(1);
    // The next isn't asked once the thread has gone.
    await new Promise((resolve) => setImmediate(resolve));
    expect(asked).not.toContain(c);
  });

  it("doesn't know of one that failed, and says so when Webforge quits", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const failing = setUp({ [a ?? ""]: "failed" });
    // The next one may be readable, which is better.
    expect((await failing.check(backups)).states).toEqual(
      new Map([
        [a, "unknown"],
        [b, "readable"],
      ]),
    );

    const quitting = setUp({ [a ?? ""]: "held" });
    const checking = quitting.check(backups);
    await quitting.reached;
    await quitting.readers.closing();
    expect(await checking).toEqual({ states: new Map(), stopped: true });
  });

  it("tells a backup from a newer version from one nothing can read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { check } = setUp({ [a ?? ""]: "newer", [b ?? ""]: "unreadable" });
    expect((await check(backups)).states).toEqual(
      new Map([
        [a, "newer"],
        [b, "unreadable"],
        [c, "readable"],
      ]),
    );
  });

  it("goes on while the open site is saved, which stops only a version being read", async () => {
    const { check, readers, stop, reached } = setUp({ [a ?? ""]: "held" });
    const checking = check(backups);
    await reached;
    readers.stopReadingVersions();
    expect(stop).not.toHaveBeenCalled();
    vi.advanceTimersByTime(CHECK_LIMIT_MS);
    await checking;
  });
});
