import { loadNodeResources } from "@webforge/pipeline/node";
import { sampleSite } from "@webforge/test-utils";
import { scaledTestTimeout } from "@webforge/test-utils/vitest";
import { afterEach, expect, it, vi } from "vitest";
import { type FromWorker, fromWorkerSchema } from "../shared/worker-channel-protocol.js";

// The entry's wiring, for what no E2E test would miss: a preview's progress shows nowhere, but
// without it a long build is stopped as stuck (#2842).

vi.mock("./bundled-resources.js", () => ({
  loadBundledResources: () => loadNodeResources(),
  loadStyleResources: () => loadNodeResources(),
}));
vi.mock("./crash-handlers.js", () => ({ installWorkerCrashHandlers: () => {} }));

afterEach(() => {
  Reflect.deleteProperty(process, "parentPort");
});

it(
  "sends a preview's progress to the main process",
  async () => {
    const posted: FromWorker[] = [];
    let receive: ((event: { data: unknown }) => void) | undefined;
    Object.defineProperty(process, "parentPort", {
      configurable: true,
      value: {
        postMessage: (message: unknown) => posted.push(fromWorkerSchema.parse(message)),
        on: (_event: "message", listener: typeof receive) => {
          receive = listener;
        },
      },
    });
    await import("./export-worker.js");

    // Without its photo, which the site still names: nothing to encode.
    const snapshot = { ...sampleSite(), media: [] };
    const job = { type: "preview", snapshot, fonts: [], families: [] };
    receive?.({ data: { message: "job", id: 7, job } });

    // The first event, before the build ends for want of the site's fonts.
    await vi.waitFor(
      () =>
        expect(posted).toContainEqual({
          message: "progress",
          id: 7,
          progress: expect.objectContaining({ stage: "images" }),
        }),
      scaledTestTimeout(50_000),
    );
    // Its build ends before the port goes.
    await vi.waitFor(
      () => expect(posted.at(-1)?.message).toBe("outcome"),
      scaledTestTimeout(50_000),
    );
  },
  scaledTestTimeout(120_000),
);
