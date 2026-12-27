import { ownDrawingKey } from "@webforge/model";
import { testComponent, testNode } from "@webforge/model/testing";
import { loadNodeResources } from "@webforge/pipeline/node";
import { sampleSite } from "@webforge/test-utils";
import { scaledTestTimeout } from "@webforge/test-utils/vitest";
import { afterEach, expect, it, vi } from "vitest";
import { type FromWorker, fromWorkerSchema } from "../shared/worker-channel-protocol.js";

// The entry's wiring, for what no E2E test would miss: a preview's progress shows nowhere, but
// without it a long build is stopped as stuck (#2842); and the CSS tab says "hidden" of an item it
// finds no drawing for, as it does of one that is (#2163).

vi.mock("./bundled-resources.js", () => ({
  loadBundledResources: () => loadNodeResources(),
  loadStyleResources: () => loadNodeResources(),
}));
vi.mock("./crash-handlers.js", () => ({ installWorkerCrashHandlers: () => {} }));

afterEach(() => {
  Reflect.deleteProperty(process, "parentPort");
  vi.resetModules();
});

/** The worker, started: what it posts, and a job for it. */
async function startWorker() {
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
  const send = (job: object) => receive?.({ data: { message: "job", id: 7, job } });
  return { posted, send };
}

it(
  "sends a preview's progress to the main process",
  async () => {
    const { posted, send } = await startWorker();
    // Without its photo, which the site still names: nothing to encode.
    const snapshot = { ...sampleSite(), media: [] };
    send({ type: "preview", snapshot, fonts: [], families: [] });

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
      () => expect(posted.at(-1)).toMatchObject({ message: "outcome" }),
      scaledTestTimeout(50_000),
    );
  },
  scaledTestTimeout(120_000),
);

it(
  "gives the CSS tab a component of the site's own with a picture chosen (#2163)",
  async () => {
    const { posted, send } = await startWorker();
    const card = testComponent("photocard0000000", {
      place: "section",
      fields: { photo: { kind: "media", label: "Photo" } },
      defaults: {},
    });
    // A build has no source.
    const { id, type, contract, descriptor } = card;
    const node = testNode(type, "card", { photo: { mediaId: "hero-photo" } });
    const site = sampleSite();
    const [home, ...others] = site.pages;
    if (home === undefined) throw new Error("no home page");
    const snapshot = {
      ...site,
      // As the tab sends it: no picture is read, so there are only their sizes.
      media: [],
      components: { [id]: { id, type, contract, descriptor } },
      drawings: { [ownDrawingKey(card, node.props)]: { html: "<p>Cakes</p>" } },
      pages: [{ ...home, doc: { ...home.doc, content: [node] } }, ...others],
    };
    const sizes = { "hero-photo": { width: 1600, height: 1000 } };
    send({ type: "item-html", snapshot, sizes, pageId: home.id, nodeId: "card" });

    await vi.waitFor(
      () => expect(posted.at(-1)).toMatchObject({ message: "outcome" }),
      scaledTestTimeout(50_000),
    );
    expect(JSON.stringify(posted.at(-1))).toContain("<p>Cakes</p>");
  },
  scaledTestTimeout(120_000),
);
