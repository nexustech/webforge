import {
  createSite,
  type NodeDoc,
  ownDrawingKey,
  type PublishDestination,
  type SiteDoc,
} from "@webforge/model";
import { testComponent, testNode } from "@webforge/model/testing";
import { codeHash, createPipeline, type PipelineResources } from "@webforge/pipeline";
import { loadNodeResources } from "@webforge/pipeline/node";
import { type DestinationPublisher, PublishError, type publisherFor } from "@webforge/publish";
import { siteLibrary } from "@webforge/site-components";
import { scaledTestTimeout } from "@webforge/test-utils/vitest";
import { fontFacesFor } from "@webforge/themes";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { componentsToBuild } from "../shared/component-list.js";
import type { PublishJob } from "../shared/export-worker-protocol.js";
import { type PublishChannel, runPublish } from "./run-publish.js";

// Timeouts (#1052): the first use of the worker's Node resources loads Tailwind, the image codecs
// and the fonts, and a build runs them: seconds alone, several times that on a busy machine. So
// these tests set their own timeouts.

let resources: PipelineResources | undefined;

/** The pipeline's Node resources, loaded once for the file: each load compiles the image codecs. */
async function loadResources(): Promise<PipelineResources> {
  resources ??= await loadNodeResources();
  return resources;
}

beforeAll(async () => {
  await loadResources();
}, scaledTestTimeout(60_000));

const destination: PublishDestination = {
  id: "6f1c1b6e-8a3e-4c1e-9d55-2f5c1e0a7b10",
  name: "Live",
  kind: "file-transfer",
  settings: { protocol: "ftps", host: "ftp.example.com", user: "rosa", folder: "/" },
};
const TRUSTED = "<script>trusted()</script>";
const UNTRUSTED = "<script>untrusted()</script>";

/** A new site whose Custom Code has a trusted head and an untrusted end of page. */
function site(): SiteDoc {
  const doc = createSite({
    name: "Rosa's",
    language: "en",
    homeTitle: "Home",
    notFoundTitle: "Oops",
  });
  doc.code = { ...doc.code, head: TRUSTED, bodyEnd: UNTRUSTED };
  return doc;
}

/** A publish of `doc`, with its font files as the main process sends them. */
async function job(doc: SiteDoc): Promise<PublishJob> {
  const { readFont } = await loadResources();
  const fonts = await Promise.all(
    fontFacesFor(doc.theme).map(async (face) => ({
      file: face.file,
      data: (await readFont(face)) ?? new Uint8Array(),
    })),
  );
  return {
    type: "publish",
    site: doc,
    destination,
    signIn: { password: "test-only-password" },
    trust: {},
    target: { site: { projectId: "rosas-bakery", destinationId: destination.id } },
    trustedCode: [codeHash(TRUSTED)],
    fonts,
    families: [],
  };
}

/** A publisher that takes what it's given and says it went live, or throws `error`. */
function fakePublisher(error?: PublishError) {
  const sent: { files?: ReadonlyMap<string, Uint8Array>; htaccess?: string | undefined } = {};
  const publisher: DestinationPublisher = {
    test: async () => ({ ok: true }),
    async *publish(build, _target, _signal, options) {
      options?.movedOn?.();
      sent.files = build.files;
      sent.htaccess = build.htaccess;
      yield { type: "preparing" };
      if (error !== undefined) throw error;
      yield { type: "uploading", path: "index.html", done: 1, total: 2 };
      yield {
        type: "published",
        url: "https://rosas.example/",
        uploaded: 2,
        unchanged: 0,
        removed: 1,
      };
      yield { type: "verifying", url: "https://rosas.example/" };
      yield { type: "verified", url: "https://rosas.example/", result: { status: "live" } };
    },
  };
  const make = vi.fn<typeof publisherFor>(() => publisher);
  return { sent, make };
}

function channel(make: typeof publisherFor, signal = new AbortController().signal): PublishChannel {
  return {
    readMedia: async () => undefined,
    signal,
    pipeline: createPipeline(),
    library: siteLibrary,
    publisherFor: make,
  };
}

describe("runPublish (4.5, ADR 0018 §1)", () => {
  it(
    "builds the site, sends it with the job's sign-in, and says what went live",
    async () => {
      const { sent, make } = fakePublisher();
      const stages: string[] = [];
      const movedOn = vi.fn();
      const publishing = await job(site());

      const outcome = await runPublish(publishing, loadResources, {
        ...channel(make),
        onProgress: (progress) => stages.push(progress.stage),
        movedOn,
      });

      // The publisher tells of its files' bytes through it (#2850).
      expect(movedOn).toHaveBeenCalledOnce();
      expect(outcome).toMatchObject({
        type: "published",
        url: "https://rosas.example/",
        uploaded: 2,
        removed: 1,
        check: "live",
      });
      // Netlify's own API: the job names no other.
      expect(make).toHaveBeenCalledWith(destination, publishing.signIn, publishing.trust, {});
      expect(stages).toEqual(
        expect.arrayContaining(["pages", "preparing", "uploading", "verifying"]),
      );
      // The code its owner trusts is built; the rest is left blank (#649).
      const home = new TextDecoder().decode(sent.files?.get("index.html"));
      expect(home).toContain("trusted()");
      expect(home).not.toContain("untrusted()");
    },
    scaledTestTimeout(60_000),
  );

  it(
    "sends the rules for a renamed page's old address an Apache host may take (5.15)",
    async () => {
      const { sent, make } = fakePublisher();
      const doc = site();
      doc.settings.search.keptAddresses = [{ from: "old-home.html", page: doc.homePageId }];

      await runPublish(await job(doc), loadResources, channel(make));

      expect(sent.files?.has("old-home.html")).toBe(true);
      expect(sent.htaccess).toContain("RewriteRule ^old-home(\\.html)?$ %1 [R=301,NC,L]");
    },
    scaledTestTimeout(60_000),
  );

  it(
    "sends no rules for a site with no old addresses",
    async () => {
      const { sent, make } = fakePublisher();
      await runPublish(await job(site()), loadResources, channel(make));
      expect(sent.htaccess).toBeUndefined();
    },
    scaledTestTimeout(60_000),
  );

  it("publishes to the API the job names: the E2E tests' mock Netlify (#70)", async () => {
    const { make } = fakePublisher();
    const publishing = {
      ...(await job(site())),
      netlifyApi: "http://127.0.0.1:51234/api/v1",
    };

    await runPublish(publishing, loadResources, channel(make));

    expect(make).toHaveBeenCalledWith(destination, publishing.signIn, publishing.trust, {
      netlifyApi: "http://127.0.0.1:51234/api/v1",
    });
  });

  it("puts a deploy Netlify still keeps back live, building and sending nothing (#70)", async () => {
    const { sent, make } = fakePublisher();
    const restore = vi.fn<NonNullable<DestinationPublisher["restore"]>>(async () =>
      (async function* () {
        yield {
          type: "published" as const,
          url: "https://rosas.netlify.app",
          uploaded: 0,
          unchanged: 0,
          removed: 0,
          version: "deploy-1",
          restored: true as const,
        };
        yield { type: "verifying" as const, url: "https://rosas.netlify.app" };
        yield {
          type: "verified" as const,
          url: "https://rosas.netlify.app",
          result: { status: "live" as const },
        };
      })(),
    );
    make.mockImplementation((...args) => ({
      ...(fakePublisher().make(...args) as DestinationPublisher),
      restore,
    }));
    const stages: string[] = [];

    const outcome = await runPublish(
      { ...(await job(site())), restore: "deploy-1" },
      loadResources,
      { ...channel(make), onProgress: (progress) => stages.push(progress.stage) },
    );

    expect(outcome).toMatchObject({
      type: "published",
      url: "https://rosas.netlify.app",
      uploaded: 0,
      version: "deploy-1",
      restored: true,
      check: "live",
    });
    expect(restore).toHaveBeenCalledWith("deploy-1", expect.any(AbortSignal));
    // Nothing was built: no page stage, and nothing went to publish.
    expect(stages).not.toContain("pages");
    expect(sent.files).toBeUndefined();
  });

  it("builds and publishes when Netlify no longer keeps the deploy (#70)", async () => {
    const { sent, make } = fakePublisher();
    const base = make;
    const restore = vi.fn(async () => undefined);
    const withRestore = vi.fn<typeof publisherFor>((...args) => ({
      ...(base(...args) as DestinationPublisher),
      restore,
    }));

    const outcome = await runPublish(
      { ...(await job(site())), restore: "deploy-gone" },
      loadResources,
      channel(withRestore),
    );

    expect(restore).toHaveBeenCalled();
    expect(outcome).toMatchObject({ type: "published", uploaded: 2 });
    expect(outcome).not.toHaveProperty("restored");
    expect(sent.files?.has("index.html")).toBe(true);
  });

  it("asks for what the site's own components drew rather than leave them out (C5, #2163)", async () => {
    const { sent, make } = fakePublisher();
    const card = testComponent("pricecard0000000");
    const own = { ...site(), components: { [card.id]: card } };

    // Whether the host can't restore the deploy, or no longer has it, or none was asked for.
    for (const restore of [undefined, "deploy-gone"]) {
      const { drawings: _none, ...undrawn } = await job(own);
      const outcome = await runPublish({ ...undrawn, restore }, loadResources, channel(make));
      expect(outcome).toEqual({ type: "drawings-needed" });
    }
    expect(sent.files).toBeUndefined();
    const drawn = await runPublish(
      { ...(await job(own)), drawings: {} },
      loadResources,
      channel(make),
    );
    expect(drawn).toMatchObject({ type: "published" });
  });

  it(
    "says which items the build left out, and nothing else it warned of (#2937)",
    async () => {
      const card = testComponent("pricecard0000000");
      const other = testComponent("openinghours0000");
      const own = (home: NodeDoc[]): SiteDoc => {
        const doc = { ...site(), components: { [card.id]: card, [other.id]: other } };
        doc.pages[doc.homePageId]?.doc.content.push(...home);
        return doc;
      };
      const publishOf = async (doc: SiteDoc) => {
        const drawings = { [ownDrawingKey(card, {})]: { problem: "code" as const } };
        return runPublish({ ...(await job(doc)), drawings }, loadResources, {
          ...channel(fakePublisher().make),
          library: componentsToBuild({ ...doc, drawings }),
        });
      };
      const broken = testNode("Image", "picture", { image: { mediaId: "deleted" } });
      const left = await publishOf(
        own([testNode(card.type, "a"), testNode(other.type, "b"), broken]),
      );

      expect(left).toMatchObject({
        type: "published",
        leftOut: {
          warningCount: 2,
          warnings: [
            { code: "item-faulty", page: "index", detail: card.descriptor.label },
            { code: "item-nothing-shown", page: "index", detail: other.descriptor.label },
          ],
        },
      });
      expect(await publishOf(own([broken]))).not.toHaveProperty("leftOut");
    },
    scaledTestTimeout(60_000),
  );

  it(
    "builds for Netlify when the destination is Netlify's, so its forms can send (4.2)",
    async () => {
      const pipeline = createPipeline();
      const build = vi.spyOn(pipeline, "build");
      const netlify: PublishDestination = {
        id: destination.id,
        name: "Live",
        kind: "netlify",
        siteId: "3f8e2a1c-5b6d-4e7f-8a9b-0c1d2e3f4a5b",
      };
      const publishing = { ...(await job(site())), destination: netlify, signIn: { token: "t" } };

      await runPublish(publishing, loadResources, {
        ...channel(fakePublisher().make),
        pipeline,
      });
      await runPublish(await job(site()), loadResources, {
        ...channel(fakePublisher().make),
        pipeline,
      });

      expect(build.mock.calls.map(([, , , options]) => options.host)).toEqual([
        "netlify",
        undefined,
      ]);
    },
    scaledTestTimeout(60_000),
  );

  it(
    "answers the publisher's failure by its code, and a cancel as cancelled",
    async () => {
      const otherSite = fakePublisher(new PublishError("other-site", "another project's folder"));
      expect(await runPublish(await job(site()), loadResources, channel(otherSite.make))).toEqual({
        type: "failed",
        code: "other-site",
        detail: "other-site",
      });

      const cancelled = fakePublisher(new PublishError("cancelled", "cancelled"));
      expect(await runPublish(await job(site()), loadResources, channel(cancelled.make))).toEqual({
        type: "cancelled",
      });
    },
    scaledTestTimeout(60_000),
  );

  it(
    "stops a cancelled build before anything is sent",
    async () => {
      const { make } = fakePublisher();
      const stop = new AbortController();
      stop.abort();

      expect(
        await runPublish(await job(site()), loadResources, channel(make, stop.signal)),
      ).toEqual({
        type: "cancelled",
      });
      expect(make).not.toHaveBeenCalled();
    },
    scaledTestTimeout(60_000),
  );
});
