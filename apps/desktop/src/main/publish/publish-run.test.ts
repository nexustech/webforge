import { join } from "node:path";
import { ownDrawingKey, type PublishDestination, pageId, type SiteDoc } from "@webforge/model";
import { testComponent, testImage, testNode } from "@webforge/model/testing";
import { codeHash } from "@webforge/pipeline/light";
import { ProjectStore } from "@webforge/storage";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PublishJob, PublishOutcome } from "../../shared/export-worker-protocol.js";
import { publishChannels } from "../../shared/ipc/publish.js";
import { type DrawnForBuild, drawOwnComponents } from "../component-view/site-drawings.js";
import type { ExportRunner } from "../export/export-worker-client.js";
import { fakeIpc, trustedSender } from "../fake-ipc.test-helper.js";
import {
  type ClosableWindow,
  createFlushOnClose,
  type RequestFlush,
  SAVE_FIRST_WAIT_MS,
} from "../flush-on-close.js";
import { UNWATCHED_CLOSE_STEPS } from "../flush-on-close.test-helper.js";
import type { SiteStore } from "../site/site-store.js";
import { saveVersion } from "../site/site-versions.js";
import { type PublishRunDeps, publishRunFeature } from "./publish-run.js";
import { LIVE, publishableSite, unwatchedFollowing } from "./publish-run.test-helper.js";

const SESSION = "0c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f";
const OPERATION = "1d2e3f40-5b6c-4d7e-8f80-9a0b1c2d3e4f";
const TRUSTED = "<script>trusted()</script>";
const UNTRUSTED = "<script>untrusted()</script>";
/** A script from another site, which the owner trusts: publishing it is a Must fix (X5). */
const EXTERNAL = '<script src="https://cdn.example.com/widget.js"></script>';

const destination: PublishDestination = {
  id: "6f1c1b6e-8a3e-4c1e-9d55-2f5c1e0a7b10",
  name: "Live",
  kind: "file-transfer",
  settings: { protocol: "ftps", host: "ftp.example.com", user: "rosa", folder: "/" },
};

const tempDir = tempDirFactory();
const open: ProjectStore[] = [];
afterEach(() => {
  for (const store of open.splice(0)) store.close();
});

/** A site that passes the publish gate, its code half trusted. */
const publishable = (change: (site: SiteDoc) => void = () => undefined): SiteDoc =>
  publishableSite((site) => {
    site.code = { ...site.code, head: TRUSTED, bodyEnd: UNTRUSTED };
    change(site);
  });

/**
 * Publish's handlers over a site file holding `site` and `destination`, open as `SESSION`; with
 * `saved`, a version of that site saved before `site`, which `republish` publishes (4.6b).
 */
function handlers({
  saved,
  site = publishable(),
  outcome = async (): Promise<PublishOutcome> => LIVE,
  signedIn = true,
  siteOpen = true,
  saveFails = false,
  flushWith,
  to = destination,
  netlifyApi,
  drawOwn = async () => ({ status: "drawn" }),
  checked = async ({ drawings }) => ({ type: "drawings-checked", drawings }),
}: {
  readonly site?: SiteDoc;
  /** The destination published to; an SFTP host by default. */
  readonly to?: PublishDestination;
  /** Netlify's API, as an unpackaged app launched by the E2E tests has it (#70). */
  readonly netlifyApi?: string;
  readonly outcome?: (job: PublishJob, signal: AbortSignal | undefined) => Promise<PublishOutcome>;
  readonly signedIn?: boolean;
  readonly siteOpen?: boolean;
  readonly saveFails?: boolean;
  /** How the window's flush goes; at once by default. */
  readonly flushWith?: RequestFlush;
  readonly saved?: SiteDoc;
  /** What the site's own components draw (C5); nothing by default. */
  readonly drawOwn?: PublishRunDeps["drawOwn"];
  /** What the worker's check says of those; that they're as they were by default. */
  readonly checked?: ExportRunner["checkDrawings"];
} = {}) {
  const store = ProjectStore.create(join(tempDir(), "site.wforge"), { name: "Rosa's" });
  open.push(store);
  let versionId = "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b";
  if (saved !== undefined) {
    store.saveSite(saved);
    versionId = store.saveVersion("Before the menu", "manual").id;
  }
  store.saveSite(site);
  store.writeMeta("publishDestinations", [to]);
  const runner = {
    publish: vi.fn<ExportRunner["publish"]>(async (job, options) => {
      options.onProgress?.({ stage: "uploading", done: 1, total: 12 });
      return outcome(job, options.signal);
    }),
    checkDrawings: vi.fn<ExportRunner["checkDrawings"]>(checked),
  };
  const sendProgress = vi.fn();
  const openExternal = vi.fn(async (_url: string) => undefined);
  // The manifests held now, as Clean up would keep them.
  const held = new Set<unknown>();
  const holdManifest = vi.fn((manifest: unknown) => {
    held.add(manifest);
    return () => {
      held.delete(manifest);
    };
  });
  // What happened, in order: the window's flush, then each read of the site's file.
  const order: string[] = [];
  const flush = vi.fn<RequestFlush>(async (waitMs) => {
    order.push("flush");
    return flushWith?.(waitMs) ?? "saved";
  });
  const siteStore: Pick<SiteStore, "withStore"> = {
    withStore: async (_kind, work, none) => {
      order.push("read");
      return siteOpen ? work(store) : none("no-site");
    },
  };
  const deps: PublishRunDeps = {
    site: () => ({
      ...siteStore,
      staleReason: () => (siteOpen ? undefined : "no-site"),
      readMedia: async () => undefined,
      saveVersion: async (version) =>
        saveFails
          ? { status: "failed", reason: "read-only" }
          : saveVersion(siteStore as SiteStore, version),
    }),
    secrets: {
      signInFor: async () =>
        signedIn ? { signIn: { password: "test-only-password" }, trust: {} } : undefined,
    },
    trusted: async () => (text: string) => text === TRUSTED || text === EXTERNAL,
    fontsOf: async () => ({ fonts: [], families: [] }),
    drawOwn,
    runner,
    sendProgress,
    versionsKept: () => 30,
    flush,
    holdManifest,
    openExternal,
    now: () => new Date("2026-11-01T14:02:00Z"),
    netlifyApi,
    ...unwatchedFollowing(),
  };
  const fake = fakeIpc();
  publishRunFeature(deps).register?.(fake.ipc, trustedSender);
  const publish = (replaceOtherSite = false) =>
    fake.invoke(publishChannels.publish, SESSION, to.id, OPERATION, { replaceOtherSite });
  const republish = (id = versionId) =>
    fake.invoke(publishChannels.publish, SESSION, to.id, OPERATION, {
      replaceOtherSite: false,
      versionId: id,
    });
  return {
    store,
    runner,
    sendProgress,
    invoke: fake.invoke,
    publish,
    republish,
    versionId,
    order,
    openExternal,
    held,
    holdManifest,
    flush,
  };
}

/** The job the runner was given. */
const jobOf = (runner: { publish: ReturnType<typeof vi.fn<ExportRunner["publish"]>> }) => {
  const job = runner.publish.mock.calls[0]?.[0];
  if (job === undefined) throw new Error("Nothing published");
  return job;
};

describe("Publish (4.5, ADR 0018)", () => {
  it("publishes the site as stored, then saves the version it built, recording where it went", async () => {
    const { store, runner, sendProgress, publish } = handlers();
    const manifest = store.readManifest();

    expect(await publish()).toEqual({
      status: "published",
      url: "https://rosas.example/",
      check: "live",
      uploaded: 12,
      unchanged: 0,
      removed: 1,
      versionSaved: true,
    });
    const job = jobOf(runner);
    expect(job).toMatchObject({
      type: "publish",
      destination,
      signIn: { password: "test-only-password" },
      target: { site: { projectId: store.info.projectId, destinationId: destination.id } },
    });
    expect(job.target.replaceOtherSite).toBeUndefined();
    expect(sendProgress).toHaveBeenCalledWith(OPERATION, {
      stage: "uploading",
      done: 1,
      total: 12,
    });

    const [version] = store.listVersions();
    expect(version).toMatchObject({
      reason: "on-publish",
      name: "",
      publishedTo: {
        destinationId: destination.id,
        publishedAt: "2026-11-01T14:02:00.000Z",
        check: "live",
      },
    });
    expect(store.readVersion(version?.id ?? "")?.map(({ id, kind }) => ({ id, kind }))).toEqual(
      manifest.map(({ id, kind }) => ({ id, kind })),
    );
    // When it went live, kept apart from the versions for Site Check (F-CM-8).
    expect(store.readMeta("lastPublishedAt")).toBe("2026-11-01T14:02:00.000Z");
  });

  it("tells the window what the open site's pages weigh, never a saved version's (#2286)", async () => {
    const sizes = { pages: [], leftOut: { untrusted: false, other: false } };
    const { publish, republish } = handlers({
      saved: publishable(),
      outcome: async () => ({ ...LIVE, sizes }),
    });
    expect(await publish()).toMatchObject({ status: "published", sizes });
    const again = await republish();
    expect(again).toMatchObject({ status: "published" });
    expect(again).not.toHaveProperty("sizes");
  });

  it("logs a code when they couldn't be worked out, never for a deploy made live again (#2286)", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const logged = () => error.mock.calls.filter(([line]) => String(line).includes("page sizes"));
    await handlers({
      saved: publishable(),
      outcome: async () => ({ ...LIVE, restored: true }),
    }).publish();
    expect(logged()).toEqual([]);
    await handlers({ saved: publishable(), outcome: async () => LIVE }).publish();
    expect(logged()).toEqual([["Webforge could not work out the page sizes (code=sizes-missing)"]]);
    error.mockRestore();
  });

  it("sends a publish to Netlify to the API main was given, and nothing else there (#70)", async () => {
    const mock = "http://127.0.0.1:51234/api/v1";
    const netlify: PublishDestination = {
      id: "0b6a2c1e-7b3d-4a5e-9c8f-1d2e3f4a5b6c",
      name: "Netlify",
      kind: "netlify",
      siteId: "3c9b6a2e-1d4f-4e8a-9b7c-5a6d7e8f9a0b",
    };
    const toNetlify = handlers({ to: netlify, netlifyApi: mock });
    await toNetlify.publish();
    expect(jobOf(toNetlify.runner).netlifyApi).toBe(mock);

    // An SFTP host's job names no Netlify API; nor does one without the E2E tests' mock.
    const toHost = handlers({ netlifyApi: mock });
    await toHost.publish();
    expect(jobOf(toHost.runner).netlifyApi).toBeUndefined();
    const toNetlifyItself = handlers({ to: netlify });
    await toNetlifyItself.publish();
    expect(jobOf(toNetlifyItself.runner).netlifyApi).toBeUndefined();
  });

  it("republishes a version Netlify still keeps by its deploy, there only (#70)", async () => {
    const netlify: PublishDestination = {
      id: "0b6a2c1e-7b3d-4a5e-9c8f-1d2e3f4a5b6c",
      name: "Netlify",
      kind: "netlify",
      siteId: "3c9b6a2e-1d4f-4e8a-9b7c-5a6d7e8f9a0b",
    };
    const restored = async (job: PublishJob): Promise<PublishOutcome> =>
      job.restore === undefined ? LIVE : { ...LIVE, uploaded: 0, restored: true };
    const went = (destinationId: string) => ({
      destinationId,
      publishedAt: "2026-10-30T09:00:00.000Z",
      check: "live" as const,
      deploy: "deploy-7",
    });

    // Last live on this Netlify destination: its deploy is named, and the result says it's back.
    const here = handlers({ to: netlify, saved: publishable(), outcome: restored });
    here.store.recordPublish(here.versionId, went(netlify.id));
    expect(await here.republish()).toMatchObject({ status: "published", restored: true });
    expect(jobOf(here.runner).restore).toBe("deploy-7");

    // Live on another destination, or never: built as before.
    const elsewhere = handlers({ to: netlify, saved: publishable(), outcome: restored });
    elsewhere.store.recordPublish(elsewhere.versionId, went(destination.id));
    expect(await elsewhere.republish()).not.toHaveProperty("restored");
    expect(jobOf(elsewhere.runner).restore).toBeUndefined();
    const never = handlers({ to: netlify, saved: publishable(), outcome: restored });
    await never.republish();
    expect(jobOf(never.runner).restore).toBeUndefined();

    // A publish of the site as it is never restores, nor does a host that keeps no deploys.
    const fresh = handlers({ to: netlify, saved: publishable(), outcome: restored });
    fresh.store.recordPublish(fresh.versionId, went(netlify.id));
    await fresh.publish();
    expect(jobOf(fresh.runner).restore).toBeUndefined();
    const host = handlers({ saved: publishable(), outcome: restored });
    host.store.recordPublish(host.versionId, went(destination.id));
    await host.republish();
    expect(jobOf(host.runner).restore).toBeUndefined();
  });

  describe("a site with components of its own (C5, #2163)", () => {
    const card = testComponent("pricecard0000000", { place: "section" });
    const DRAWN = { "a:1": { html: "<p>Cakes</p>" } };
    /** `site` with one on its home page, and one on a draft. */
    const withCards = (site: SiteDoc): SiteDoc => {
      const home = site.pages[site.homePageId];
      if (home === undefined) throw new Error("no home page");
      const placed = (id: string) => testNode(card.type, `${id}card00000000`, { text: id });
      const draftId = pageId("draftpage0000000");
      return {
        ...site,
        components: { [card.id]: { ...card, source: TRUSTED } },
        pageOrder: [...site.pageOrder, draftId],
        pages: {
          ...site.pages,
          [site.homePageId]: {
            ...home,
            doc: { ...home.doc, content: [...home.doc.content, placed("home")] },
          },
          [draftId]: {
            ...home,
            id: draftId,
            title: "Draft",
            slug: "draft",
            settings: { ...home.settings, draft: true },
            doc: { ...home.doc, content: [placed("draft")] },
          },
        },
      };
    };
    const draws = (...answers: DrawnForBuild[]) => {
      const drawOwn = vi.fn<PublishRunDeps["drawOwn"]>();
      for (const answer of answers) drawOwn.mockResolvedValueOnce(answer);
      return drawOwn;
    };

    it("draws only what goes live, from the trusted code, and sends it with the job", async () => {
      const drawOwn = draws({ status: "drawn", drawings: DRAWN });
      const { publish, runner } = handlers({ site: withCards(publishable()), drawOwn });

      expect(await publish()).toMatchObject({ status: "published" });
      const [shown, sources] = drawOwn.mock.calls[0] ?? [];
      const texts = shown?.pages.flatMap(({ doc }) => doc.content.map((node) => node.props.text));
      expect(texts).toContain("home");
      expect(texts).not.toContain("draft");
      expect(sources).toEqual({ [card.id]: TRUSTED });
      expect(jobOf(runner).drawings).toEqual(DRAWN);
      // The worker is told of the pages' code alone: a component's is no code of a page (#2165).
      expect(jobOf(runner).trustedCode).toEqual([codeHash(TRUSTED, "site")]);
    });

    it("draws one with the picture chosen for it, and without one gone from Media", async () => {
      const framed = testComponent("photocard0000000", {
        place: "section",
        fields: { photo: { kind: "media", label: "Photo" } },
        defaults: {},
      });
      const cake = testImage("cake");
      const placed = (id: string) =>
        testNode(framed.type, `${id}photo0000000`, { photo: { mediaId: id } });
      const site = publishable((made) => {
        made.components[framed.id] = { ...framed, source: TRUSTED };
        made.media[cake.id] = cake;
        made.pages[made.homePageId]?.doc.content.push(placed("cake"), placed("gone"));
      });
      const html = (props: object) =>
        "photo" in props && props.photo ? "<p>One</p>" : "<p>No</p>";
      const drawOwn: PublishRunDeps["drawOwn"] = (shown, sources, options) =>
        drawOwnComponents(shown, sources, {
          ...options,
          draw: async (_, props) => ({ status: "drawn", html: html(props) }),
        });
      const { publish, runner } = handlers({ site, drawOwn });

      expect(await publish()).toMatchObject({ status: "published" });
      expect(jobOf(runner).drawings).toEqual({
        [ownDrawingKey(framed, placed("cake").props)]: { html: "<p>One</p>" },
        [ownDrawingKey(framed, {})]: { html: "<p>No</p>" },
      });
    });

    it("gives no code its owner hasn't trusted to be drawn", async () => {
      const site = withCards(publishable());
      const drawOwn = draws({ status: "drawn", drawings: {} });
      await handlers({
        site: { ...site, components: { [card.id]: { ...card, source: "steal()" } } },
        drawOwn,
      }).publish();
      expect(drawOwn.mock.calls[0]?.[1]).toEqual({ [card.id]: "" });
    });

    it("sends and saves nothing when one can't be drawn just then, or it's cancelled", async () => {
      for (const [answer, result] of [
        [
          { status: "not-drawn", problem: { code: "not-drawn", item: "Card", place: "footer" } },
          { status: "failed", reason: "not-drawn", item: "Card", place: "footer" },
        ],
        [{ status: "cancelled" }, { status: "cancelled" }],
      ] as const) {
        const site = withCards(publishable());
        const { publish, runner, store } = handlers({ site, drawOwn: draws(answer) });
        expect(await publish()).toEqual(result);
        expect(runner.publish).not.toHaveBeenCalled();
        expect(store.listVersions()).toEqual([]);
      }
    });

    /** `withCards`, its one on the home page drawn from `props`, and a button that links to it. */
    const linkedCard = () => {
      const site = withCards(publishable());
      const home = site.pages[site.homePageId];
      if (home === undefined) throw new Error("no home page");
      const props = { text: "home", advanced: { anchorId: "prices" } };
      const target = testNode(card.type, "homecard00000000", props);
      const link = testNode("Button", "button0000000000", {
        label: "See our prices",
        link: { kind: "page", pageId: site.homePageId, anchor: "prices" },
      });
      const content = [target, testNode("Section", "holder0000000000", { content: [link] })];
      const linked: SiteDoc = {
        ...site,
        pages: { ...site.pages, [site.homePageId]: { ...home, doc: { ...home.doc, content } } },
      };
      return { site: linked, key: ownDrawingKey(card, props) };
    };
    const CAKES = { html: "<p>Cakes</p>" };

    it("gates the site on what the worker's check leaves of them, and tells the window", async () => {
      const { site, key } = linkedCard();
      const drawOwn = async (): Promise<DrawnForBuild> => ({
        status: "drawn",
        drawings: { [key]: CAKES },
      });
      const shown = handlers({ site, drawOwn });
      expect(await shown.publish()).toMatchObject({ status: "published" });
      expect(shown.runner.checkDrawings.mock.calls[0]?.[0]).toMatchObject({
        type: "check-drawings",
        drawings: { [key]: CAKES },
      });

      // The link's section is left out, which only the worker's reading of its HTML shows.
      const drawings = { [key]: { problem: "loose-in-table" as const } };
      const leftOut = handlers({
        site,
        drawOwn,
        checked: async () => ({ type: "drawings-checked", drawings }),
      });
      expect(await leftOut.publish()).toEqual({ status: "must-fix", count: 1, drawings });
      expect(leftOut.runner.publish).not.toHaveBeenCalled();
    });

    it("sends nothing when they couldn't be checked, or it's cancelled meanwhile", async () => {
      for (const [answer, result] of [
        [
          { type: "failed", detail: "timeout" },
          { status: "failed", reason: "failed" },
        ],
        [{ type: "cancelled" }, { status: "cancelled" }],
      ] as const) {
        const { publish, runner } = handlers({
          site: withCards(publishable()),
          drawOwn: draws({ status: "drawn", drawings: DRAWN }),
          checked: async () => answer,
        });
        expect(await publish()).toEqual(result);
        expect(runner.publish).not.toHaveBeenCalled();
      }
    });

    describe("what Publish asks for before it starts (#2937)", () => {
      const ask = (run: ReturnType<typeof handlers>) =>
        run.invoke(publishChannels.drawings, SESSION, OPERATION);

      it("draws what would go live, saved first, and publishes nothing", async () => {
        const drawOwn = draws({ status: "drawn", drawings: DRAWN });
        const drawings = { "a:1": { problem: "loose-in-table" as const } };
        const run = handlers({
          site: withCards(publishable()),
          drawOwn,
          checked: async () => ({ type: "drawings-checked", drawings }),
        });

        expect(await ask(run)).toEqual({ status: "drawn", drawings });
        expect(run.order).toEqual(["flush", "read"]);
        const [shown, sources, options] = drawOwn.mock.calls[0] ?? [];
        expect(JSON.stringify(shown?.pages)).not.toContain("draftcard");
        expect(sources).toEqual({ [card.id]: TRUSTED });
        expect(options).toMatchObject({ goesOn: true, triesAgain: true });
        expect(run.runner.publish).not.toHaveBeenCalled();
        expect(run.store.listVersions()).toEqual([]);
      });

      it("gives no code its owner hasn't trusted to be drawn", async () => {
        const site = withCards(publishable());
        const drawOwn = draws({ status: "drawn", drawings: {} });
        site.components = { [card.id]: { ...card, source: "steal()" } };
        await ask(handlers({ site, drawOwn }));
        expect(drawOwn.mock.calls[0]?.[1]).toEqual({ [card.id]: "" });
      });

      it("knows nothing when it's cancelled, the site has closed, or they can't be checked", async () => {
        const site = withCards(publishable());
        const unknown = { status: "unknown" };
        const held = handlers({
          site,
          drawOwn: (_site, _sources, options) =>
            new Promise((resolve) =>
              options?.signal?.addEventListener("abort", () => resolve({ status: "cancelled" })),
            ),
        });
        const asked = ask(held);
        await vi.waitFor(() => expect(held.order).toContain("read"));
        await held.invoke(publishChannels.cancel, OPERATION);
        expect(await asked).toEqual(unknown);

        const closed = draws();
        expect(await ask(handlers({ site, drawOwn: closed, siteOpen: false }))).toEqual(unknown);
        expect(closed).not.toHaveBeenCalled();
        const failing = handlers({
          site,
          drawOwn: draws({ status: "drawn", drawings: DRAWN }),
          checked: async () => ({ type: "failed", detail: "timeout" }),
        });
        expect(await ask(failing)).toEqual(unknown);
      });
    });

    it("tells the window what the build left out (#2937)", async () => {
      const leftOut = {
        warnings: [{ code: "item-faulty" as const, page: "index", detail: "Card" }],
        warningCount: 1,
      };
      const outcome = async (): Promise<PublishOutcome> => ({ ...LIVE, leftOut });
      expect(await handlers({ outcome }).publish()).toMatchObject({ leftOut });
      expect(await handlers().publish()).not.toHaveProperty("leftOut");
    });

    /** A version of `saved` whose deploy Netlify no longer has, ready to republish. */
    const goneFromNetlify = (saved: SiteDoc, drawOwn: PublishRunDeps["drawOwn"]) => {
      const netlify: PublishDestination = {
        id: "0b6a2c1e-7b3d-4a5e-9c8f-1d2e3f4a5b6c",
        name: "Netlify",
        kind: "netlify",
        siteId: "3c9b6a2e-1d4f-4e8a-9b7c-5a6d7e8f9a0b",
      };
      const run = handlers({
        to: netlify,
        saved,
        drawOwn,
        outcome: async (job) => (job.drawings === undefined ? { type: "drawings-needed" } : LIVE),
      });
      run.store.recordPublish(run.versionId, {
        destinationId: netlify.id,
        publishedAt: "2026-10-30T09:00:00.000Z",
        check: "live",
        deploy: "deploy-7",
      });
      return run;
    };

    it("gates a version again once it's drawn, its deploy gone", async () => {
      const { site, key } = linkedCard();
      const drawings = { [key]: { problem: "values" as const } };
      const run = goneFromNetlify(site, draws({ status: "drawn", drawings }));

      expect(await run.republish()).toEqual({ status: "must-fix", count: 1, drawings });
      // Only the try at restoring it.
      expect(run.runner.publish).toHaveBeenCalledOnce();
    });

    it("draws a version its host may restore only once its deploy is gone", async () => {
      const drawOwn = draws({ status: "drawn", drawings: DRAWN });
      const run = goneFromNetlify(withCards(publishable()), drawOwn);

      expect(await run.republish()).toMatchObject({ status: "published" });
      const [first, second] = run.runner.publish.mock.calls.map(([job]) => job);
      expect(first).toMatchObject({ restore: "deploy-7" });
      expect(first?.drawings).toBeUndefined();
      expect(second?.drawings).toEqual(DRAWN);
      expect(second?.restore).toBeUndefined();
      expect(drawOwn).toHaveBeenCalledOnce();
    });
  });

  it("has the window save what the person sees before it reads the site (A4)", async () => {
    const { order, publish } = handlers();
    await publish();
    expect(order.slice(0, 2)).toEqual(["flush", "read"]);
  });

  it("publishes nothing once a window that doesn't answer has had its time (#3018)", async () => {
    // The close path's own request, with a window that never says whether it has saved: never
    // blocks for ever, and never puts out a site it can't vouch for.
    const flushOnClose = createFlushOnClose({ ...UNWATCHED_CLOSE_STEPS });
    flushOnClose.register(fakeIpc().ipc, trustedSender);
    const silent = {
      on: vi.fn(),
      close: vi.fn(),
      isDestroyed: () => false,
      webContents: { send: vi.fn(), isCrashed: () => false, on: vi.fn() },
    } satisfies ClosableWindow;
    const waits: (number | undefined)[] = [];
    const { publish, order, runner } = handlers({
      flushWith: (waitMs) => {
        waits.push(waitMs);
        return flushOnClose.requestFlush(silent, 20);
      },
    });

    expect(await publish()).toEqual({ status: "failed", reason: "no-answer" });
    expect(silent.webContents.send).toHaveBeenCalledWith("app:flush", expect.any(Number), false);
    expect(waits).toEqual([SAVE_FIRST_WAIT_MS]);
    expect(order).toEqual(["flush"]);
    expect(runner.publish).not.toHaveBeenCalled();
  });

  it("publishes nothing while the latest changes aren't saved, but still republishes a version (#3018)", async () => {
    const { publish, republish, order, runner } = handlers({
      saved: publishable(),
      flushWith: async () => "not-saved",
    });

    expect(await publish()).toEqual({ status: "failed", reason: "not-saved" });
    expect(order).toEqual(["flush"]);
    expect(runner.publish).not.toHaveBeenCalled();

    expect(await republish()).toMatchObject({ status: "published" });
  });

  it.each([
    ["went live", LIVE],
    ["failed", { type: "failed", code: "network", detail: "network" }],
    ["was cancelled", { type: "cancelled" }],
  ] as const)(
    "holds the manifest it read while it publishes, and lets go once it %s",
    async (_, end) => {
      let heldDuring = 0;
      const { publish, held, holdManifest, store } = handlers({
        outcome: async () => {
          heldDuring = held.size;
          return end;
        },
      });
      await publish();

      expect(heldDuring).toBe(1);
      expect(holdManifest).toHaveBeenCalledWith(store.readManifest());
      expect(held.size).toBe(0);
      // Only a publish that went live is recorded as one (F-CM-8).
      expect(store.readMeta("lastPublishedAt")).toBe(
        end.type === "published" ? "2026-11-01T14:02:00.000Z" : undefined,
      );
    },
  );

  it("lets go of the manifest when the gate stops it", async () => {
    const { publish, held, holdManifest } = handlers({
      site: publishable((site) => {
        site.settings.address = {};
      }),
    });
    expect(await publish()).toMatchObject({ status: "must-fix" });
    expect(holdManifest).toHaveBeenCalledOnce();
    expect(held.size).toBe(0);
  });

  it("builds only the code its owner trusts here (#649)", async () => {
    const { runner, publish } = handlers();
    await publish();

    const { site } = jobOf(runner);
    expect(site.code.head).toBe(TRUSTED);
    expect(site.code.bodyEnd).toBe("");
    expect(jobOf(runner).trustedCode).toHaveLength(1);
  });

  it("passes on leave to replace another site's folder, once the person agreed (A8)", async () => {
    const { runner, publish } = handlers();
    await publish(true);
    expect(jobOf(runner).target.replaceOtherSite).toBe(true);
  });

  it("stops at the gate with what must be fixed, building and saving nothing (§4)", async () => {
    const { store, runner, publish } = handlers({
      site: publishable((site) => {
        site.settings.address = {};
      }),
    });

    expect(await publish()).toEqual({ status: "must-fix", count: 1 });
    expect(runner.publish).not.toHaveBeenCalled();
    expect(store.listVersions()).toEqual([]);
  });

  it("asks for the sign-in again when none is saved for the destination as it is (S2)", async () => {
    const { runner, publish } = handlers({ signedIn: false });
    expect(await publish()).toEqual({ status: "sign-in-needed" });
    expect(runner.publish).not.toHaveBeenCalled();
  });

  it.each([
    [
      { type: "failed", code: "reserved-name", detail: "reserved-name", page: "Contact us" },
      { status: "failed", reason: "reserved-name", page: "Contact us" },
    ],
    [
      { type: "failed", code: "unreadable-image", detail: "unreadable-image", image: "huge-photo" },
      { status: "failed", reason: "unreadable-image", image: "huge-photo" },
    ],
    [
      { type: "failed", code: "image-too-tall", detail: "image-too-tall", image: "menu" },
      { status: "failed", reason: "image-too-tall", image: "menu" },
    ],
  ] as const)(
    "names the page or image a failed publish needs fixed (#2632)",
    async (outcome, result) => {
      const failed = handlers({ outcome: async () => outcome });
      // The worker's detail stays in main.
      expect(await failed.publish()).toEqual(result);
    },
  );

  it("saves no version for a publish that failed or was cancelled", async () => {
    const failed = handlers({
      outcome: async () => ({ type: "failed", code: "other-site", detail: "other-site" }),
    });
    expect(await failed.publish()).toEqual({ status: "failed", reason: "other-site" });
    expect(failed.store.listVersions()).toEqual([]);

    // Cancel stops it: the worker sees the signal, and nothing is saved.
    const cancelled = handlers({
      outcome: async (_job, signal) =>
        new Promise<PublishOutcome>((resolve) => {
          signal?.addEventListener("abort", () => resolve({ type: "cancelled" }));
        }),
    });
    const publishing = cancelled.publish();
    await vi.waitFor(() => expect(cancelled.runner.publish).toHaveBeenCalled());
    expect(await cancelled.invoke(publishChannels.cancel, OPERATION)).toBeNull();
    expect(await publishing).toEqual({ status: "cancelled" });
    expect(cancelled.store.listVersions()).toEqual([]);
  });

  it.each([
    ["Netlify", "deploy-9"],
    ["a web host", undefined],
  ])(
    "records a publish to %s whose cancel came too late, and says so (#3144)",
    async (_, version) => {
      const live = Promise.withResolvers<PublishOutcome>();
      const { invoke, publish, runner, store } = handlers({ outcome: () => live.promise });
      const publishing = publish();
      await vi.waitFor(() => expect(runner.publish).toHaveBeenCalled());
      await invoke(publishChannels.cancel, OPERATION);
      live.resolve({ ...LIVE, check: "unchecked", ...(version === undefined ? {} : { version }) });

      expect(await publishing).toMatchObject({
        status: "published",
        check: "unchecked",
        versionSaved: true,
        tooLate: true,
      });
      const [saved] = store.listVersions();
      expect(saved?.publishedTo).toMatchObject({
        destinationId: destination.id,
        check: "unchecked",
      });
      expect(saved?.publishedTo?.deploy).toBe(version);
    },
  );

  it("doesn't say a cancel was too late when nothing on the website changed (#3197)", async () => {
    const live = Promise.withResolvers<PublishOutcome>();
    const { invoke, publish, runner } = handlers({ outcome: () => live.promise });
    const publishing = publish();
    await vi.waitFor(() => expect(runner.publish).toHaveBeenCalled());
    await invoke(publishChannels.cancel, OPERATION);
    live.resolve({ ...LIVE, uploaded: 0, removed: 0, nothingChanged: true });

    const result = await publishing;
    expect(result).toMatchObject({ status: "published", versionSaved: true });
    expect(result).not.toHaveProperty("tooLate");
  });

  it("names what the host refused to remove, for a publish and a republish alike (#3197)", async () => {
    const refused = { pages: 1, documents: 1, others: 3, paths: ["index.html", "files/menu.pdf"] };
    const told = {
      pages: 1,
      documents: 1,
      others: 3,
      listed: [
        { address: "https://rosas.example/index.html", title: "Home" },
        { address: "https://rosas.example/files/menu.pdf" },
      ],
    };
    const { publish, republish } = handlers({
      saved: publishable(),
      outcome: async () => ({ ...LIVE, refused }),
    });
    expect(await publish()).toMatchObject({ status: "published", refused: told });
    expect(await republish()).toMatchObject({ status: "published", refused: told });
    expect(await handlers().publish()).not.toHaveProperty("refused");
  });

  it("passes on that the host's .htaccess was put back (#3249)", async () => {
    const { publish } = handlers({ outcome: async () => ({ ...LIVE, rulesPutBack: true }) });
    expect(await publish()).toMatchObject({ status: "published", rulesPutBack: true });
    expect(await handlers().publish()).not.toHaveProperty("rulesPutBack");
  });

  it("says nothing of a cancel for a publish nobody cancelled (#3144)", async () => {
    expect(await handlers().publish()).not.toHaveProperty("tooLate");
  });

  it("records nothing, and says it can't tell, when the host couldn't say (#3144)", async () => {
    const { publish, store } = handlers({
      outcome: async () => ({ type: "cancelled", unsure: true }),
    });
    expect(await publish()).toEqual({ status: "cancelled", unsure: true });
    expect(store.listVersions()).toEqual([]);
  });

  it("says that a cancelled one stopped part-way, and whether there's a version to go back to (#3177)", async () => {
    const stopped: PublishOutcome = { type: "cancelled", partWay: true };
    const first = handlers({ saved: publishable(), outcome: async () => stopped });
    // One was saved by hand, but never published.
    expect(await first.publish()).toEqual({ status: "cancelled", partWay: true });
    first.store.recordPublish(first.versionId, {
      destinationId: destination.id,
      publishedAt: "2026-10-30T09:00:00.000Z",
      check: "live",
    });
    expect(await first.publish()).toEqual({ status: "cancelled", partWay: true, canGoBack: true });
    // Nothing more to say of one that changed nothing.
    const early = handlers({ outcome: async () => ({ type: "cancelled" }) });
    expect(await early.publish()).toEqual({ status: "cancelled" });
  });

  it("says that a failed one stopped part-way (#3177)", async () => {
    const outcome: PublishOutcome = { type: "failed", code: "network", detail: "network" };
    const partWay = handlers({ outcome: async () => ({ ...outcome, partWay: true }) });
    expect(await partWay.publish()).toEqual({
      status: "failed",
      reason: "network",
      partWay: true,
    });
  });

  it("passes on that the host's whole copy has its old name (#3249)", async () => {
    const code = "rules-unfinished";
    const outcome: PublishOutcome = { type: "failed", code, detail: code, oldCopy: true };
    const { publish } = handlers({ outcome: async () => outcome });
    expect(await publish()).toEqual({ status: "failed", reason: code, oldCopy: true });
  });

  it("saves the version that was sent, not the site as it's been edited since, for a late cancel (#3177)", async () => {
    const live = Promise.withResolvers<PublishOutcome>();
    const { invoke, publish, runner, store } = handlers({ outcome: () => live.promise });
    const sent = store.readManifest();
    const publishing = publish();
    await vi.waitFor(() => expect(runner.publish).toHaveBeenCalled());
    store.saveSite(
      publishable((site) => {
        site.settings.general.name = "Edited meanwhile";
      }),
    );
    expect(store.readManifest()).not.toEqual(sent);
    await invoke(publishChannels.cancel, OPERATION);
    live.resolve(LIVE);

    expect(await publishing).toMatchObject({ status: "published", tooLate: true });
    expect(store.readVersionManifest(store.listVersions()[0]?.id ?? "")).toEqual(sent);
  });

  it("still says the site is live when its version couldn't be saved", async () => {
    const { store, publish } = handlers({ saveFails: true });
    expect(await publish()).toMatchObject({ status: "published", versionSaved: false });
    expect(store.listVersions()).toEqual([]);
    // It went live all the same.
    expect(store.readMeta("lastPublishedAt")).toBe("2026-11-01T14:02:00.000Z");
  });

  it("opens only where a publish of its own went live (Open, 4.5)", async () => {
    const { invoke, publish, openExternal } = handlers();
    expect(await invoke(publishChannels.openLive, OPERATION)).toBe(false);
    await publish();
    expect(await invoke(publishChannels.openLive, OPERATION)).toBe(true);
    expect(openExternal).toHaveBeenCalledWith("https://rosas.example/");
    expect(await invoke(publishChannels.openLive, "2e3f4051-6c7d-4e8f-9091-a1b2c3d4e5f6")).toBe(
      false,
    );
    expect(openExternal).toHaveBeenCalledOnce();
  });

  it("answers for no other site, and no destination it doesn't have", async () => {
    expect(await handlers({ siteOpen: false }).publish()).toEqual({
      status: "failed",
      reason: "no-site",
    });
    const { invoke } = handlers();
    expect(
      await invoke(
        publishChannels.publish,
        SESSION,
        "0b9a8f6e-3c2d-4e1f-8a7b-6c5d4e3f2a10",
        OPERATION,
        {
          replaceOtherSite: false,
        },
      ),
    ).toEqual({ status: "failed", reason: "no-destination" });
  });
});

describe("Republish a version (4.6b, ADR 0018 §3)", () => {
  /** The site as it was: its own name, and its home page called otherwise. */
  const before = () =>
    publishable((site) => {
      site.settings.general.name = "Rosa's, as it was";
    });

  it("publishes the saved version, not the site as it is, and records where it went on it", async () => {
    const { store, runner, republish, versionId, flush, holdManifest } = handlers({
      saved: before(),
    });

    expect(await republish()).toMatchObject({ status: "published", versionSaved: true });
    const { site } = jobOf(runner);
    expect(site.settings.general.name).toBe("Rosa's, as it was");
    // Gated and built like any publish: only the code its owner trusts here (#649).
    expect(site.code.head).toBe(TRUSTED);
    expect(site.code.bodyEnd).toBe("");
    // The version is in the file already: nothing for the window to save, nothing new saved.
    expect(flush).not.toHaveBeenCalled();
    expect(holdManifest).toHaveBeenCalledWith(store.readVersionManifest(versionId));
    const versions = store.listVersions();
    expect(versions).toHaveLength(1);
    expect(versions[0]).toMatchObject({
      id: versionId,
      reason: "manual",
      publishedTo: {
        destinationId: destination.id,
        publishedAt: "2026-11-01T14:02:00.000Z",
        check: "live",
      },
    });
    // When it went live, for Site Check's year (F-CM-8), as a publish of the site records it.
    expect(store.readMeta("lastPublishedAt")).toBe("2026-11-01T14:02:00.000Z");
  });

  it("won't republish a version with a script from another site, building nothing (A6, X5)", async () => {
    const { store, runner, republish } = handlers({
      saved: publishable((site) => {
        site.code = { ...site.code, head: EXTERNAL };
      }),
    });

    expect(await republish()).toEqual({ status: "must-fix", count: 1 });
    expect(runner.publish).not.toHaveBeenCalled();
    expect(store.listVersions()[0]?.publishedTo).toBeUndefined();
    expect(store.readMeta("lastPublishedAt")).toBeUndefined();
  });

  it("gates the version, not the site as it is: a site with something to fix republishes a version without", async () => {
    const { runner, republish } = handlers({
      saved: before(),
      site: publishable((site) => {
        site.settings.address = {};
      }),
    });
    expect(await republish()).toMatchObject({ status: "published" });
    expect(runner.publish).toHaveBeenCalledOnce();
  });

  it("records it on the version when its cancel came too late, saving no other (#3177)", async () => {
    const live = Promise.withResolvers<PublishOutcome>();
    const { invoke, republish, runner, store, versionId } = handlers({
      saved: before(),
      outcome: () => live.promise,
    });
    const publishing = republish();
    await vi.waitFor(() => expect(runner.publish).toHaveBeenCalled());
    await invoke(publishChannels.cancel, OPERATION);
    live.resolve(LIVE);

    expect(await publishing).toMatchObject({ status: "published", tooLate: true });
    const versions = store.listVersions();
    expect(versions.map(({ id }) => id)).toEqual([versionId]);
    expect(versions[0]?.publishedTo).toMatchObject({ destinationId: destination.id });
  });

  it("records nothing on the version when the republish fails or is cancelled", async () => {
    const { store, republish, held } = handlers({
      saved: before(),
      outcome: async () => ({ type: "failed", code: "network", detail: "network" }),
    });
    expect(await republish()).toEqual({ status: "failed", reason: "network" });
    expect(store.listVersions()[0]?.publishedTo).toBeUndefined();
    expect(store.readMeta("lastPublishedAt")).toBeUndefined();
    expect(held.size).toBe(0);
  });

  it("says when the version is no longer in the site, or can't be read", async () => {
    const gone = handlers({ saved: before() });
    expect(await gone.republish("0f1e2d3c-4b5a-4968-8776-655443322110")).toEqual({
      status: "failed",
      reason: "no-version",
    });
    expect(gone.runner.publish).not.toHaveBeenCalled();

    // A version from a newer Webforge's site format.
    const newer = handlers({
      saved: { ...before(), formatVersion: 999 } as unknown as SiteDoc,
    });
    expect(await newer.republish()).toEqual({ status: "failed", reason: "unreadable-version" });
    expect(newer.runner.publish).not.toHaveBeenCalled();
  });

  it("still says the site is live when the version went while it was republished", async () => {
    let deleted = false;
    const setUp = handlers({
      saved: before(),
      outcome: async () => {
        deleted = setUp.store.deleteVersion(setUp.versionId);
        return LIVE;
      },
    });
    expect(await setUp.republish()).toMatchObject({ status: "published", versionSaved: false });
    expect(deleted).toBe(true);
    expect(setUp.store.readMeta("lastPublishedAt")).toBe("2026-11-01T14:02:00.000Z");
  });
});
