// @vitest-environment happy-dom
import { toast } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import type { PublishDestination } from "@webforge/model";
import { testComponent } from "@webforge/model/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import type {
  PublishApi,
  PublishDrawings,
  PublishResult,
  SettledPublish,
} from "../../shared/ipc/publish.js";
import type { ReadVersionSiteResult } from "../../shared/ipc/versions.js";
import { createPublishRequests } from "../editor/publish-requests.js";
import type { MeasuredSite } from "../editor/window-services.js";
import { setFailureLog } from "../log.js";
import { ownDrawingsForTest, sessionWith } from "../testing/fixtures.js";
import { fakePreloadApi } from "../testing/preload.js";
import { LIVE, publishable } from "./destinations.test-helper.js";
import { createPublishController } from "./publish-controller.js";

afterEach(() => {
  vi.restoreAllMocks();
  setFailureLog(undefined);
});

const ROSAS: PublishDestination = {
  id: "6f1c1b6e-8a3e-4c1e-9d55-2f5c1e0a7b10",
  name: "Rosa's Bakery",
  kind: "file-transfer",
  settings: {
    protocol: "sftp",
    host: "sftp.rosasbakery.co.uk",
    user: "rosa",
    folder: "/public_html",
    url: "https://www.rosasbakery.co.uk",
    signIn: "password",
  },
};

const VERSION = { id: "2a3b4c5d-6e7f-4a8b-9c0d-1e2f3a4b5c6d", name: "Before the menu" };

/** A site Site Check lets publish, a heading on its home page left out (#1512) when `leftOut`. */
function siteOf(leftOut = false) {
  const site = publishable();
  if (leftOut) {
    site.pages[site.homePageId]?.doc.content.push({
      type: "Heading",
      props: { id: "kept", text: "Opening soon", hidden: true },
    });
  }
  return site;
}

function setUp({
  canSignIn = Promise.resolve(true),
  own = false,
  onSettled = vi.fn(() => () => undefined),
}: {
  canSignIn?: Promise<boolean>;
  /** Whether the site has a component of its own. */
  own?: boolean;
  onSettled?: PublishApi["onSettled"];
} = {}) {
  const api = fakePreloadApi({
    publish: { onProgress: vi.fn(() => () => undefined), onSettled },
  });
  vi.mocked(api.netlify.status).mockImplementation(async () => ({
    canSignIn: await canSignIn,
  }));
  vi.mocked(api.versions.readSite).mockResolvedValue({ status: "ok", site: siteOf(true) });
  vi.mocked(api.publish.publish).mockResolvedValue(LIVE);
  const requests = createPublishRequests();
  const site = siteOf();
  if (own) {
    const card = testComponent("pricecard0000000");
    site.components = { [card.id]: card };
  }
  const session = sessionWith(site);
  const drawings = ownDrawingsForTest(session);
  const told = vi.spyOn(drawings, "told");
  const pageSizes = createStore<MeasuredSite | undefined>()(() => undefined);
  const publishedYear = createStore<number | undefined>(() => undefined);
  const controller = createPublishController({
    api,
    session,
    drawings,
    codeTrust: {
      confirm: vi.fn(async () => ({ go: true, keeps: () => true, allowListConfirmed: true })),
    },
    publishedYear,
    requests,
    toFix: createStore<number>(() => 0),
    pageSizes,
    showSiteCheck: vi.fn(),
    sessionId: () => "session",
  });
  return { api, requests, controller, told, site, pageSizes, publishedYear };
}

describe("Publish's controller (#2007)", () => {
  it("gives Site Check the page sizes of the open site it published (#2286)", async () => {
    const { api, controller, site, pageSizes } = setUp();
    const sizes = { pages: [], leftOut: { untrusted: false, other: false } };
    vi.mocked(api.publish.publish).mockResolvedValue({ ...LIVE, sizes });
    expect(pageSizes.getState()).toBeUndefined();
    controller.publish(ROSAS);
    await vi.waitFor(() => expect(pageSizes.getState()).toBeDefined());
    expect(pageSizes.getState()).toMatchObject({ sizes, site, codeLeftOut: [] });
  });

  it("reads whether Netlify's sign-in is offered: loading, then ready", async () => {
    const { controller } = setUp();
    expect(controller.state.getState().canSignIn).toEqual({ status: "loading" });
    await vi.waitFor(() =>
      expect(controller.state.getState().canSignIn).toEqual({ status: "ready", value: true }),
    );
  });

  it("says Netlify's sign-in couldn't be read, and logs it", async () => {
    const failures: string[] = [];
    setFailureLog(async (context) => {
      failures.push(context);
    });
    const { controller } = setUp({ canSignIn: Promise.reject(new Error("offline")) });
    await vi.waitFor(() =>
      expect(controller.state.getState().canSignIn).toEqual({ status: "failed" }),
    );
    expect(failures).toEqual(["publish.netlify"]);
  });

  it("starts one publish at a time: a second, while the first runs, isn't started, and says why", async () => {
    const { api, controller, requests } = setUp();
    let finish: (result: PublishResult) => void = () => undefined;
    vi.mocked(api.publish.publish).mockImplementation(
      () =>
        new Promise((done) => {
          finish = done;
        }),
    );
    controller.open();
    controller.publish(ROSAS);
    expect(controller.state.getState().open).toBe(false);
    // Site Check's page sizes wait for it (#2286).
    expect(requests.running.getState()).toBe(true);
    controller.publish(ROSAS);
    await vi.waitFor(() => expect(api.publish.publish).toHaveBeenCalledOnce());
    // Said in a notice (#3138).
    const said = toast.getHistory().map((each) => ("title" in each ? each.title : undefined));
    expect(said).toContain(t("publish.run.busy"));

    // Once it's finished, another starts.
    finish(LIVE);
    await vi.waitFor(() => expect(requests.running.getState()).toBe(false));
    await vi.waitFor(() => {
      controller.publish(ROSAS);
      expect(api.publish.publish).toHaveBeenCalledTimes(2);
    });
  });

  describe("a Republish that needs the password again (#2581)", () => {
    /** Republishes `VERSION`, main's answer held: what settles it. */
    async function republishing() {
      const { api, requests, controller } = setUp();
      let finish: (result: PublishResult) => void = () => undefined;
      vi.mocked(api.publish.publish).mockImplementation(
        () =>
          new Promise((done) => {
            finish = done;
          }),
      );
      requests.republish(VERSION);
      controller.publish(ROSAS);
      await vi.waitFor(() => expect(api.publish.publish).toHaveBeenCalledOnce());
      return { controller, finish: (result: PublishResult) => finish(result) };
    }

    it("opens Publish for the version again when it's closed", async () => {
      const { controller, finish } = await republishing();
      finish({ status: "sign-in-needed" });
      await vi.waitFor(() =>
        expect(controller.state.getState()).toMatchObject({ open: true, version: VERSION }),
      );
    });

    it("leaves a Publish the person opened meanwhile as they opened it", async () => {
      const { controller, finish } = await republishing();
      const failed = vi.spyOn(toast, "error");
      controller.open();
      finish({ status: "sign-in-needed" });
      // Once the flow has said it needs the password: what would open it for the version.
      await vi.waitFor(() =>
        expect(failed).toHaveBeenCalledWith(t("publish.failed.republishSignInNeeded")),
      );
      expect(controller.state.getState()).toMatchObject({ open: true, version: undefined });
    });
  });

  it("opens for a version to republish, counting what of it isn't published, read once", async () => {
    const { api, requests, controller } = setUp();
    requests.republish(VERSION);
    expect(controller.state.getState()).toMatchObject({ open: true, version: VERSION });
    await vi.waitFor(() =>
      expect(controller.state.getState().versionUnpublished).toEqual({
        id: VERSION.id,
        count: { status: "ready", value: 1 },
      }),
    );

    controller.close();
    requests.republish(VERSION);
    expect(api.versions.readSite).toHaveBeenCalledOnce();
    // File › Publish… publishes the open site, not the version.
    controller.open();
    expect(controller.state.getState().version).toBeUndefined();
  });

  it("reads a version again at its next Republish when it couldn't be read", async () => {
    const { api, requests, controller } = setUp();
    vi.mocked(api.versions.readSite).mockResolvedValueOnce({ status: "not-found" });
    requests.republish(VERSION);
    await vi.waitFor(() =>
      expect(controller.state.getState().versionUnpublished.count).toEqual({ status: "failed" }),
    );

    requests.republish(VERSION);
    await vi.waitFor(() =>
      expect(controller.state.getState().versionUnpublished.count).toEqual({
        status: "ready",
        value: 1,
      }),
    );
    expect(api.versions.readSite).toHaveBeenCalledTimes(2);
  });

  it("stops answering Republish once disposed", () => {
    const { api, requests, controller } = setUp();
    controller.dispose();
    requests.republish(VERSION);
    expect(controller.state.getState().open).toBe(false);
    expect(api.versions.readSite).not.toHaveBeenCalled();
  });

  it("changes nothing a read brings once disposed", async () => {
    const signIn = Promise.withResolvers<boolean>();
    const { api, requests, controller } = setUp({ canSignIn: signIn.promise });
    const read = Promise.withResolvers<ReadVersionSiteResult>();
    vi.mocked(api.versions.readSite).mockReturnValueOnce(read.promise);
    requests.republish(VERSION);
    const before = controller.state.getState();

    controller.dispose();
    signIn.resolve(true);
    read.resolve({ status: "ok", site: siteOf(true) });
    await Promise.resolve();
    await new Promise((done) => setTimeout(done, 0));
    expect(controller.state.getState()).toBe(before);
  });

  describe("a version's count, read twice before either answers", () => {
    const OTHER = { id: "3b4c5d6e-7f8a-4b9c-8d0e-2f3a4b5c6d7e", name: "After the menu" };

    it("keeps the latest read's answer when an older one answers after it", async () => {
      const { api, requests, controller } = setUp();
      const first = Promise.withResolvers<ReadVersionSiteResult>();
      const latest = Promise.withResolvers<ReadVersionSiteResult>();
      vi.mocked(api.versions.readSite)
        .mockReturnValueOnce(first.promise)
        .mockResolvedValueOnce({ status: "ok", site: siteOf() })
        .mockReturnValueOnce(latest.promise);
      requests.republish(VERSION);
      requests.republish(OTHER);
      requests.republish(VERSION);

      latest.resolve({ status: "ok", site: siteOf(true) });
      await vi.waitFor(() =>
        expect(controller.state.getState().versionUnpublished).toEqual({
          id: VERSION.id,
          count: { status: "ready", value: 1 },
        }),
      );
      first.resolve({ status: "not-found" });
      await new Promise((done) => setTimeout(done, 0));
      expect(controller.state.getState().versionUnpublished.count).toEqual({
        status: "ready",
        value: 1,
      });
    });

    it("drops the answer for a version asked for before another", async () => {
      const { api, requests, controller } = setUp();
      const first = Promise.withResolvers<ReadVersionSiteResult>();
      const second = Promise.withResolvers<ReadVersionSiteResult>();
      vi.mocked(api.versions.readSite)
        .mockReturnValueOnce(first.promise)
        .mockReturnValueOnce(second.promise);
      requests.republish(VERSION);
      requests.republish(OTHER);

      first.resolve({ status: "ok", site: siteOf(true) });
      await new Promise((done) => setTimeout(done, 0));
      expect(controller.state.getState().versionUnpublished).toEqual({
        id: OTHER.id,
        count: { status: "loading" },
      });
      second.resolve({ status: "ok", site: siteOf() });
      await vi.waitFor(() =>
        expect(controller.state.getState().versionUnpublished.count).toEqual({
          status: "ready",
          value: 0,
        }),
      );
    });
  });

  describe("what a publish leaves out (#2937)", () => {
    const DRAWN = { status: "drawn", drawings: { "a:1": { problem: "code" } } } as const;
    /** A set-up whose `drawings` calls are answered by hand, in turn. */
    const asked = () => {
      const run = setUp({ own: true });
      const answers: PromiseWithResolvers<PublishDrawings>[] = [];
      vi.mocked(run.api.publish.drawings).mockImplementation(() => {
        const next = Promise.withResolvers<PublishDrawings>();
        answers.push(next);
        return next.promise;
      });
      const idAt = (nth: number) => vi.mocked(run.api.publish.drawings).mock.calls[nth]?.[1];
      return { ...run, answers, idAt };
    };
    const settled = () => new Promise((done) => setTimeout(done, 0));

    it("is asked for as it opens, and handed on as it comes", async () => {
      const { controller, answers, told } = asked();
      controller.open();
      expect(controller.state.getState().checking).toBe(true);
      answers[0]?.resolve(DRAWN);
      await vi.waitFor(() => expect(told).toHaveBeenCalledWith(DRAWN.drawings));
      expect(controller.state.getState().checking).toBe(false);
    });

    it("is cancelled as Publish closes or starts a publish, whose late answer changes nothing", async () => {
      for (const end of ["close", "publish"] as const) {
        const { api, controller, answers, idAt, told } = asked();
        controller.open();
        if (end === "close") controller.close();
        else controller.publish(ROSAS);
        expect(api.publish.cancel).toHaveBeenCalledWith(idAt(0));
        expect(controller.state.getState().checking).toBe(false);
        if (end === "publish") {
          await vi.waitFor(() => expect(api.publish.publish).toHaveBeenCalled());
        }
        answers[0]?.resolve(DRAWN);
        await settled();
        expect(told).not.toHaveBeenCalled();
      }
    });

    it("goes by the latest opening's answer alone", async () => {
      const { controller, answers, told } = asked();
      controller.open();
      controller.close();
      controller.open();
      answers[0]?.resolve({ status: "drawn", drawings: {} });
      await settled();
      expect(told).not.toHaveBeenCalled();
      expect(controller.state.getState().checking).toBe(true);
      answers[1]?.resolve(DRAWN);
      await vi.waitFor(() => expect(told).toHaveBeenCalledExactlyOnceWith(DRAWN.drawings));
    });

    it("isn't asked for a saved version, and is said when it fails, until it's asked again (#3138)", async () => {
      const failures: string[] = [];
      setFailureLog(async (context) => {
        failures.push(context);
      });
      const { api, controller, requests, answers, told } = asked();
      requests.republish(VERSION);
      expect(api.publish.drawings).not.toHaveBeenCalled();
      controller.open();
      answers[0]?.reject(new Error("gone"));
      await vi.waitFor(() => expect(controller.state.getState().checking).toBe(false));
      expect(failures).toEqual(["publish.drawings"]);
      expect(told).not.toHaveBeenCalled();
      expect(controller.state.getState().unchecked).toBe(true);
      controller.open();
      expect(controller.state.getState().unchecked).toBe(false);
      answers[1]?.resolve({ status: "unknown" });
      await vi.waitFor(() => expect(controller.state.getState().unchecked).toBe(true));
      requests.republish(VERSION);
      expect(controller.state.getState().unchecked).toBe(false);
      controller.dispose();
    });
  });

  describe("a Netlify site whose visitors get its log-in page (ADR 0006 decision 6)", () => {
    const NETLIFY: PublishDestination = {
      id: "7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c0d",
      name: "Rosa's Netlify",
      kind: "netlify",
      siteId: "0d1e2f3a-4b5c-4d6e-8f7a-8b9c0d1e2f3a",
    };

    it("says so on Your site is live, once checked", async () => {
      const { api, controller } = setUp();
      vi.mocked(api.netlify.checkAccess).mockResolvedValue({
        status: "checked",
        protected: true,
      });
      controller.publish(NETLIFY);
      await vi.waitFor(() =>
        expect(controller.outcomes.state.getState().shown).toMatchObject({
          kind: "live",
          visitors: "protected",
        }),
      );
      expect(api.netlify.checkAccess).toHaveBeenCalledWith(
        "session",
        { saved: NETLIFY.id },
        NETLIFY.kind === "netlify" ? NETLIFY.siteId : undefined,
      );
    });

    it("says so when that couldn't be checked, a call that fails logged too (#3138)", async () => {
      const failures: string[] = [];
      setFailureLog(async (context) => {
        failures.push(context);
      });
      for (const fails of [true, false]) {
        const { api, controller } = setUp();
        const { checkAccess } = api.netlify;
        if (fails) vi.mocked(checkAccess).mockRejectedValue(new Error("offline"));
        else vi.mocked(checkAccess).mockResolvedValue({ status: "failed", reason: "timeout" });
        controller.publish(NETLIFY);
        await vi.waitFor(() =>
          expect(controller.outcomes.state.getState().shown).toMatchObject({
            kind: "live",
            visitors: "unchecked",
          }),
        );
      }
      expect(failures).toEqual(["publish.netlify.access"]);
    });

    it("says nothing when visitors can see it", async () => {
      const { api, controller } = setUp();
      vi.mocked(api.netlify.checkAccess).mockResolvedValue({ status: "checked", protected: false });
      controller.publish(NETLIFY);
      await vi.waitFor(() => expect(api.netlify.checkAccess).toHaveBeenCalled());
      await new Promise((done) => setTimeout(done, 0));
      const { shown } = controller.outcomes.state.getState();
      expect(shown).toMatchObject({ kind: "live" });
      expect(shown).not.toHaveProperty("visitors");
    });
  });
});

describe("what became of earlier publishes (#3178, #3233)", () => {
  const found: SettledPublish = {
    outcome: "live",
    destination: ROSAS,
    sentAt: "2026-12-31T10:04:00.000Z",
  };
  /** A window whose next `settle` calls find `finds`, said once each has been answered, as it can be. */
  function settling(finds: SettledPublish) {
    const heard = new Set<Parameters<PublishApi["onSettled"]>[0]>();
    const say = (session: string, one = finds) => {
      for (const listener of heard) listener(session, one);
    };
    const up = setUp({
      onSettled: vi.fn((listener) => {
        heard.add(listener);
        return () => heard.delete(listener);
      }),
    });
    vi.mocked(up.api.publish.settle).mockImplementation(async (session) => {
      setTimeout(() => {
        // Another site's isn't this one's.
        say("another", { ...finds, outcome: "not-live" });
        say(session);
      });
      return null;
    });
    const success = vi.spyOn(toast, "success").mockReturnValue("good");
    const error = vi.spyOn(toast, "error").mockReturnValue("bad");
    const listed = vi.fn();
    up.requests.onPublished(listed);
    return { ...up, heard, say, success, error, listed };
  }

  it("is asked for as the window opens, said once, and shown in Version History", async () => {
    const up = settling(found);
    up.controller.opened();
    await vi.waitFor(() => expect(up.success).toHaveBeenCalledOnce());
    expect(up.api.publish.settle).toHaveBeenCalledExactlyOnceWith("session", { opening: true });
    expect(up.error).not.toHaveBeenCalled();
    expect(up.listed).toHaveBeenCalledOnce();
    expect(up.publishedYear.getState()).toBe(2026);
  });

  it("is asked for as each publish ends, however it does", async () => {
    const up = settling({ ...found, sentAt: new Date(Date.now() + 60_000).toISOString() });
    vi.mocked(up.api.publish.publish).mockResolvedValue({
      status: "failed",
      reason: "network",
      unsure: true,
    });
    up.controller.publish(ROSAS);
    await vi.waitFor(() => expect(up.success).toHaveBeenCalledOnce());
    expect(up.api.publish.settle).toHaveBeenCalledExactlyOnceWith("session", { opening: false });
    expect(up.requests.running.getState()).toBe(false);
  });

  it("says nothing of one sent before a publish there went live, but lists it", async () => {
    const up = settling({ ...found, outcome: "replaced" });
    up.controller.publish(ROSAS);
    await vi.waitFor(() => expect(up.listed).toHaveBeenCalledTimes(2));
    expect(up.error).not.toHaveBeenCalled();
  });

  it("says nothing of one a later publish overtook, but lists it", () => {
    const up = settling(found);
    up.say("session", { ...found, outcome: "overtaken" });
    expect(up.listed).toHaveBeenCalledOnce();
    expect(up.success).not.toHaveBeenCalled();
    expect(up.error).not.toHaveBeenCalled();
  });

  it("says nothing of one sent before another it heard had gone live", () => {
    const up = settling(found);
    up.say("session");
    up.say("session", { ...found, outcome: "not-live", sentAt: "2026-12-31T10:03:00.000Z" });
    expect(up.success).toHaveBeenCalledOnce();
    expect(up.error).not.toHaveBeenCalled();
    up.say("session", { ...found, outcome: "not-live", sentAt: "2026-12-31T10:05:00.000Z" });
    expect(up.error).toHaveBeenCalledOnce();
  });

  it("says that an older one is live now, though a later one had gone live, and no other older one", () => {
    const up = settling(found);
    up.say("session");
    up.say("session", { ...found, sentAt: "2026-12-31T10:03:00.000Z" });
    expect(up.success).toHaveBeenCalledTimes(2);
    up.say("session", { ...found, outcome: "not-live" });
    expect(up.error).not.toHaveBeenCalled();
  });

  it("stops listening once the window's Publish has gone", () => {
    const up = settling(found);
    expect(up.heard.size).toBe(1);
    up.controller.dispose();
    expect(up.heard.size).toBe(0);
  });
});
