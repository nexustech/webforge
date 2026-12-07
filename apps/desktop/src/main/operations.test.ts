import { describe, expect, it, vi } from "vitest";
import { createOperations, readMediaOrAbort } from "./operations.js";

describe("operations (#1972)", () => {
  it("runs an id once at a time, answering a second run as the caller says", async () => {
    const operations = createOperations();
    let finish: (value: string) => void = () => undefined;
    const first = operations.run(
      "a",
      () => "refused",
      () =>
        new Promise<string>((done) => {
          finish = done;
        }),
    );
    await expect(
      operations.run(
        "a",
        () => "refused",
        async () => "second",
      ),
    ).resolves.toBe("refused");
    // Another id runs beside it.
    await expect(
      operations.run(
        "b",
        () => "refused",
        async () => "b ran",
      ),
    ).resolves.toBe("b ran");
    finish("first");
    await expect(first).resolves.toBe("first");
    // Done, its id runs again.
    await expect(
      operations.run(
        "a",
        () => "refused",
        async () => "again",
      ),
    ).resolves.toBe("again");
  });

  it("forgets an id whose work threw", async () => {
    const operations = createOperations();
    await expect(
      operations.run(
        "a",
        () => "refused",
        async () => {
          throw new Error("x");
        },
      ),
    ).rejects.toThrow("x");
    await expect(
      operations.run(
        "a",
        () => "refused",
        async () => "ran",
      ),
    ).resolves.toBe("ran");
  });

  it("aborts its own run's signal on cancel, and nothing for an id not under way", async () => {
    const operations = createOperations();
    operations.cancel("none");
    const run = operations.run(
      "a",
      () => false,
      (signal) =>
        new Promise<boolean>((done) =>
          signal.addEventListener("abort", () => done(signal.aborted)),
        ),
    );
    operations.cancel("a");
    await expect(run).resolves.toBe(true);
  });

  it("lets the work abort itself", async () => {
    const operations = createOperations();
    await expect(
      operations.run(
        "a",
        () => false,
        async (signal, abort) => {
          abort();
          return signal.aborted;
        },
      ),
    ).resolves.toBe(true);
  });
});

describe("readMediaOrAbort (#663, #1972)", () => {
  it("reads while the site is open, and aborts once it's replaced", async () => {
    let stale: string | undefined;
    const abort = vi.fn();
    const site = {
      staleReason: () => stale,
      readMedia: vi.fn(async (hash: string) => (hash === "kept" ? "bytes" : undefined)),
    };
    const read = readMediaOrAbort(site, abort);
    await expect(read("kept")).resolves.toBe("bytes");
    // Missing but the site still open: no abort.
    await expect(read("gone")).resolves.toBeUndefined();
    expect(abort).not.toHaveBeenCalled();
    stale = "replaced";
    await expect(read("kept")).resolves.toBeUndefined();
    expect(site.readMedia).toHaveBeenCalledTimes(2);
    expect(abort).toHaveBeenCalledOnce();
  });

  it("aborts when the site is replaced while a read is on its way", async () => {
    let stale: string | undefined;
    const abort = vi.fn();
    const read = readMediaOrAbort(
      {
        staleReason: () => stale,
        readMedia: async () => {
          stale = "replaced";
          return undefined;
        },
      },
      abort,
    );
    await expect(read("x")).resolves.toBeUndefined();
    expect(abort).toHaveBeenCalledOnce();
  });
});
