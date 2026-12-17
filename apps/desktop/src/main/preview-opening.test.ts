import { describe, expect, it, vi } from "vitest";
import type { PreviewBuilder } from "./preview-builder.js";
import { createOpening } from "./preview-opening.js";
import type { PreviewServer } from "./preview-server.js";

const SITE_A = "11111111-1111-4111-8111-111111111111";
const SITE_B = "22222222-2222-4222-8222-222222222222";

/** An opening over fake servers and builders, recording the order things stop in. */
function openingOf() {
  const order: string[] = [];
  const phoneStoppedListeners: (() => void)[] = [];
  const startServer = vi.fn(
    () =>
      ({
        base: "/b/",
        phoneBase: () => "/p/",
        onPhoneStopped: (listener: () => void) => phoneStoppedListeners.push(listener),
        onWatch: () => undefined,
        listen: async () => 5001,
        close: async () => {
          order.push("server");
        },
      }) as Partial<PreviewServer> as PreviewServer,
  );
  const startBuilder = vi.fn(
    (): PreviewBuilder => ({
      request: () => undefined,
      close: () => {
        order.push("builder");
      },
    }),
  );
  const hooks = { stopping: vi.fn(() => order.push("stopping")), phoneStopped: vi.fn() };
  const opening = createOpening(
    {
      startServer,
      startBuilder,
      site: () => ({ staleReason: () => undefined, readMedia: async () => undefined }),
      jobFor: async (snapshot) => ({ type: "preview", snapshot, fonts: [], families: [] }),
    },
    hooks,
  );
  return { opening, order, hooks, startServer, idle: () => phoneStoppedListeners.at(-1)?.() };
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
    const { opening, order, startServer } = openingOf();
    const first = await opening.start(SITE_A);
    expect(await opening.start(SITE_A)).toBe(first);
    const second = await opening.start(SITE_B);
    expect(second).not.toBe(first);
    expect(opening.running()).toBe(second);
    expect(startServer).toHaveBeenCalledTimes(2);
    expect(order).toEqual(["stopping", "builder", "server"]);
  });

  it("passes on its server's own stop of the phone's listener", async () => {
    const { opening, hooks, idle } = openingOf();
    await opening.start(SITE_A);
    idle();
    expect(hooks.phoneStopped).toHaveBeenCalledOnce();
  });
});
