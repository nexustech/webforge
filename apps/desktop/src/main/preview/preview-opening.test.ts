import { describe, expect, it, vi } from "vitest";
import { siteContent } from "../site/site-content.test-helper.js";
import { fakePreview, SITE_A, SITE_B } from "./preview.test-helper.js";
import { createOpening } from "./preview-opening.js";

/** An opening over a fake server and builder, recording the order things stop in. */
function openingOf() {
  const fake = fakePreview();
  const order: string[] = [];
  fake.builder.close.mockImplementation(() => {
    order.push("builder");
  });
  fake.server.close.mockImplementation(async () => {
    order.push("server");
  });
  const hooks = { stopping: vi.fn(() => order.push("stopping")), phoneStopped: vi.fn() };
  return { opening: createOpening(fake.deps, hooks), order, hooks, ...fake };
}

describe("createOpening (3.2, #2511)", () => {
  it("tells the preview it's stopping before it closes the builder, then the server", async () => {
    const { opening, order, hooks } = openingOf();
    await opening.start(SITE_A);
    await opening.stop();
    expect(order).toEqual(["stopping", "builder", "server"]);
    // Stopping with none running still tells it: the phone's check stops whatever runs.
    await opening.stop();
    expect(hooks.stopping).toHaveBeenCalledTimes(2);
    expect(order).toEqual(["stopping", "builder", "server", "stopping"]);
  });

  it("keeps one opening's preview, and stops it for another's", async () => {
    const { opening, order, deps } = openingOf();
    const first = await opening.start(SITE_A);
    expect(await opening.start(SITE_A)).toBe(first);
    const second = await opening.start(SITE_B);
    expect(second).not.toBe(first);
    expect(opening.running()).toBe(second);
    expect(deps.startServer).toHaveBeenCalledTimes(2);
    expect(order).toEqual(["stopping", "builder", "server"]);
  });

  it("builds the latest site taken, once, and nothing it has built already", async () => {
    const { opening, built, watch } = openingOf();
    // Nothing running yet: nothing to build with.
    await opening.take(SITE_A, siteContent("First"));
    expect(built()).toEqual([]);

    await opening.start(SITE_A);
    // Nothing shows it: kept until something does.
    await opening.take(SITE_A, siteContent("Second"));
    expect(built()).toEqual([]);
    watch();
    watch();
    expect(built()).toEqual(["Second"]);
    // Shown: built as it's taken, unless it's another opening's.
    await opening.take(SITE_A, siteContent("Third"));
    await opening.take(SITE_B, siteContent("Another"));
    expect(built()).toEqual(["Second", "Third"]);
    // Stopped: the site taken is forgotten.
    await opening.stop();
    await opening.start(SITE_A);
    watch();
    expect(built()).toEqual(["Second", "Third"]);
  });

  it("gives up what an edit replaced still has to draw (C5)", async () => {
    const fake = fakePreview();
    const signals: (AbortSignal | undefined)[] = [];
    const { jobFor } = fake.deps;
    const opening = createOpening(
      {
        ...fake.deps,
        jobFor: (snapshot, sources, options) => {
          signals.push(options.signal);
          return jobFor(snapshot, sources, options);
        },
      },
      { stopping: () => undefined, phoneStopped: () => undefined },
    );
    await opening.start(SITE_A);
    const first = opening.take(SITE_A, siteContent("First"));
    await opening.take(SITE_A, siteContent("Second"));
    await first;
    expect(signals.map((signal) => signal?.aborted)).toEqual([true, false]);
  });

  it("never lets a site whose fonts take longer replace one taken after it", async () => {
    const fake = fakePreview();
    let first: (() => void) | undefined;
    const jobFor = fake.deps.jobFor;
    const opening = createOpening(
      {
        ...fake.deps,
        jobFor: async (snapshot, ...rest) => {
          if (snapshot.name === "Slow") await new Promise<void>((resolve) => (first = resolve));
          return jobFor(snapshot, ...rest);
        },
      },
      { stopping: () => undefined, phoneStopped: () => undefined },
    );
    await opening.start(SITE_A);
    const slow = opening.take(SITE_A, siteContent("Slow"));
    await opening.take(SITE_A, siteContent("Fast"));
    first?.();
    await slow;
    fake.watch();
    expect(fake.built()).toEqual(["Fast"]);
  });

  it("passes on its server's own stop of the phone's listener", async () => {
    const { opening, hooks, idle } = openingOf();
    await opening.start(SITE_A);
    idle();
    expect(hooks.phoneStopped).toHaveBeenCalledOnce();
  });
});
