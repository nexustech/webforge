import { describe, expect, it } from "vitest";
import { createOpenQueue } from "./open-queue.js";

/** A promise to settle by hand, and whether it has been. */
function held<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

/** Lets every waiting continuation run. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("createOpenQueue (#1778)", () => {
  it("runs one switch at a time, and gives each its own result", async () => {
    const queue = createOpenQueue();
    const first = held<string>();
    const started: string[] = [];

    const one = queue.run(
      async () => {
        started.push("one");
        return first.promise;
      },
      () => "superseded",
    );
    const two = queue.run(
      async () => {
        started.push("two");
        return "two";
      },
      () => "superseded",
    );
    await settle();
    expect(started).toEqual(["one"]);

    first.resolve("one");
    expect(await one).toBe("one");
    expect(await two).toBe("two");
    expect(started).toEqual(["one", "two"]);
  });

  it("finishes the switch that runs, and collapses those waiting to the last asked for", async () => {
    const queue = createOpenQueue();
    const first = held<string>();
    const opened: string[] = [];
    const open = (site: string) =>
      queue.run(
        async () => {
          opened.push(site);
          return site === "One" ? first.promise : site;
        },
        () => `${site} superseded`,
      );

    // Three hand-offs while the first open is held: only the first and the last open.
    const results = [open("One"), open("Two"), open("Three"), open("Four")];
    await settle();
    first.resolve("One");

    expect(await Promise.all(results)).toEqual([
      "One",
      "Two superseded",
      "Three superseded",
      "Four",
    ]);
    expect(opened).toEqual(["One", "Four"]);
  });

  it("frees the queue when a switch throws or rejects, and its caller gets the error", async () => {
    const queue = createOpenQueue();
    const thrown = queue.run(
      () => {
        throw new Error("no window");
      },
      () => "superseded",
    );
    const rejected = queue.run(
      async () => {
        throw new Error("disk full");
      },
      () => "superseded",
    );
    const next = queue.run(
      async () => "opened",
      () => "superseded",
    );

    await expect(thrown).rejects.toThrow("no window");
    // Rejected was waiting when Next came, so it gave way to it.
    expect(await rejected).toBe("superseded");
    expect(await next).toBe("opened");
    await expect(
      queue.run(
        async () => {
          throw new Error("disk full");
        },
        () => "superseded",
      ),
    ).rejects.toThrow("disk full");
    expect(
      await queue.run(
        async () => "after",
        () => "superseded",
      ),
    ).toBe("after");
  });

  it("runs the request waiting after a switch that was canceled, never dropping it", async () => {
    const queue = createOpenQueue();
    const asking = held<string>();
    const canceled = queue.run(
      async () => asking.promise,
      () => "superseded",
    );
    const handedOver = queue.run(
      async () => "opened",
      () => "superseded",
    );

    // The person cancels what the first switch asked (a damaged site's backups, say).
    asking.resolve("canceled");

    expect(await canceled).toBe("canceled");
    expect(await handedOver).toBe("opened");
  });

  it("refuses a switch asked for from inside another, at once, rather than waiting forever", async () => {
    const queue = createOpenQueue();
    const inner = queue.run(
      async () =>
        queue.run(
          async () => "inner",
          () => "superseded",
        ),
      () => "superseded",
    );

    await expect(inner).rejects.toThrow("asked for another while it ran");
    // The queue is free again.
    expect(
      await queue.run(
        async () => "next",
        () => "superseded",
      ),
    ).toBe("next");
  });
});
