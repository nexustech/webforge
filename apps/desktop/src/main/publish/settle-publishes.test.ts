import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PublishDestination, SiteDoc } from "@webforge/model";
import { netlifyClient } from "@webforge/publish/light";
import { ProjectStore } from "@webforge/storage";
import { FAKE_TOKEN, fakeNetlify } from "@webforge/test-utils/netlify";
import { scaledTestTimeout, tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, describe, expect, it, type MockInstance, vi } from "vitest";
import type { PublishOutcome } from "../../shared/export-worker-protocol.js";
import { publishChannels, type SettledPublish } from "../../shared/ipc/publish.js";
import type { ExportRunner } from "../export/export-worker-client.js";
import { fakeIpc, trustedSender } from "../fake-ipc.test-helper.js";
import type { SiteStore } from "../site/site-store.js";
import { saveVersion } from "../site/site-versions.js";
import { type PublishRunDeps, publishRunFeature } from "./publish-run.js";
import { LIVE, publishableSite } from "./publish-run.test-helper.js";
import { createPublishStage } from "./publish-stage.js";
import {
  createUnsettledPublishes,
  type UnsettledPublish,
  type UnsettledPublishes,
} from "./unsettled-publishes.js";

// A publish followed from just before its website may change to what became of it (#3178, #3233),
// with a real site file and record, and the stand-in for Netlify answering.

const SESSION = "0c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f";
const host: PublishDestination = {
  id: "6f1c1b6e-8a3e-4c1e-9d55-2f5c1e0a7b10",
  name: "Live",
  kind: "file-transfer",
  settings: { protocol: "ftps", host: "ftp.example.com", user: "rosa", folder: "/" },
};
const START = Date.parse("2027-01-02T10:00:00.000Z");

const tempDir = tempDirFactory("webforge-settle-");
const open = new Set<ProjectStore>();
afterEach(() => {
  for (const store of open) store.close();
  open.clear();
  vi.restoreAllMocks();
});

type Options = Parameters<ExportRunner["publish"]>[1];

/** A site with a web host and a Netlify site to publish to, and the app that publishes it. */
async function app(change?: (site: SiteDoc) => void) {
  const path = join(tempDir(), "site.wforge");
  const dir = tempDir();
  const net = fakeNetlify();
  net.processing(1_000_000);
  const client = netlifyClient({ token: FAKE_TOKEN, fetch: net.fetch });
  const { id: siteId } = await client.createSite("rosas-bakery");
  const netlify: PublishDestination = {
    id: "0b6a2c1e-7b3d-4a5e-9c8f-1d2e3f4a5b6c",
    name: "Netlify",
    kind: "netlify",
    siteId,
  };
  let store = ProjectStore.create(path, { name: "Rosa's" });
  store.saveSite(publishableSite(change));
  store.writeMeta("publishDestinations", [host, netlify]);
  open.add(store);

  let time = START;
  let siteOpen = true;
  let token: string | undefined = FAKE_TOKEN;
  /** How the worker's publish goes. */
  let goes = async (_options: Options): Promise<PublishOutcome> => LIVE;
  const settled: SettledPublish[] = [];
  const pause = vi.fn(async (_signal: AbortSignal): Promise<void> => {
    time += 5_000;
  });
  const signInFor = vi.fn<PublishRunDeps["secrets"]["signInFor"]>(async (_project, to) => {
    if (to.kind !== "netlify") return { signIn: { password: "test-only-password" }, trust: {} };
    return token === undefined ? undefined : { signIn: { token }, trust: {} };
  });
  const stage = createPublishStage();
  const now = () => new Date(time);

  let added = vi.fn() as MockInstance<UnsettledPublishes["add"]>;
  const launch = () => {
    const unsettled = createUnsettledPublishes({ dir, now });
    added = vi.spyOn(unsettled, "add");
    const siteStore: Pick<SiteStore, "withStore"> = {
      withStore: async (_kind, work, none) => (siteOpen ? work(store) : none("no-site")),
    };
    const deps: PublishRunDeps = {
      site: () => ({
        ...siteStore,
        staleReason: () => (siteOpen ? undefined : "no-site"),
        readMedia: async () => undefined,
        saveVersion: async (version) => saveVersion(siteStore as SiteStore, version),
      }),
      secrets: { signInFor },
      trusted: async () => () => true,
      fontsOf: async () => ({ fonts: [], families: [] }),
      drawOwn: async () => ({ status: "drawn" }),
      runner: {
        publish: (_job, options) => goes(options),
        checkDrawings: async ({ drawings }) => ({ type: "drawings-checked", drawings }),
      },
      sendProgress: () => undefined,
      sendSettled: (session, one) => {
        expect(session).toBe(SESSION);
        settled.push(one);
      },
      unsettled,
      stage,
      pause,
      fetch: net.fetch,
      versionsKept: () => 30,
      flush: async () => "saved",
      holdManifest: () => () => undefined,
      openExternal: async () => undefined,
      now,
      netlifyApi: undefined,
    };
    const ipc = fakeIpc();
    const feature = publishRunFeature(deps);
    feature.register?.(ipc.ipc, trustedSender);
    return { ipc, unsettled, feature };
  };
  let running = launch();
  let operations = 0;
  const nextOperation = () => `1d2e3f40-5b6c-4d7e-8f80-${String(++operations).padStart(12, "0")}`;

  const made = {
    net,
    netlify,
    settled,
    stage,
    pause,
    signInFor,
    /** The record's file, as it is on the disk. */
    onDisk: () => readFileSync(join(dir, "unsettled-publishes.json"), "utf8"),
    store: () => store,
    /** Each publish written down. */
    get added() {
      return added;
    },
    /** A copy of the site's file as it is now. */
    copy: async () => {
      const to = join(tempDir(), "copy.wforge");
      await store.backupTo(to);
      return to;
    },
    versions: () => store.listVersions(),
    records: (): Promise<readonly UnsettledPublish[]> => running.unsettled.of(store.info.projectId),
    feature: () => running.feature,
    pass: (ms: number) => {
      time += ms;
    },
    signedOut: () => {
      token = undefined;
    },
    /**
     * Publishes, the worker's part going as `how`; `versionId` republishes it. What `how` throws, an
     * `expect` in it included, fails the test: main would only report that the publish failed.
     */
    publish: async (to: PublishDestination, how: typeof goes, versionId?: string) => {
      const thrown: unknown[] = [];
      goes = async (options) => {
        try {
          return await how(options);
        } catch (error) {
          thrown.push(error);
          throw error;
        }
      };
      const operation = nextOperation();
      const result = await running.ipc.invoke(publishChannels.publish, SESSION, to.id, operation, {
        replaceOtherSite: false,
        ...(versionId === undefined ? {} : { versionId }),
      });
      if (thrown.length > 0) throw thrown[0];
      return result;
    },
    cancelLast: () =>
      running.ipc.invoke(
        publishChannels.cancel,
        `1d2e3f40-5b6c-4d7e-8f80-${String(operations).padStart(12, "0")}`,
      ),
    /** A deploy Netlify has every file of, as the worker tells main just before. */
    deploying: async (options: Options): Promise<string> => {
      const created = await client.createDeploy(siteId, {});
      options.onPoint?.({ point: "may-go-live", deploy: created.id });
      return created.id;
    },
    closeSite: () => {
      siteOpen = false;
    },
    /** The app again, with the site's file as it is now, or another copy of it. */
    reopen: async (readOnly = false, file = path) => {
      await running.feature.quit?.();
      store.close();
      open.delete(store);
      store = ProjectStore.open(file, { readOnly });
      open.add(store);
      siteOpen = true;
      running = launch();
    },
    settle: (opening = true) => running.ipc.invoke(publishChannels.settle, SESSION, { opening }),
  };
  return made;
}

type App = Awaited<ReturnType<typeof app>>;
const failed: PublishOutcome = { type: "failed", code: "network", detail: "network" };
const unsure: PublishOutcome = { ...failed, unsure: true };

/** A publish to Netlify the app quit during, and its deploy. */
async function quitDuring(site: App, versionId?: string): Promise<string> {
  let deploy = "";
  const passed = Promise.withResolvers<void>();
  void site.publish(
    site.netlify,
    async (options) => {
      deploy = await site.deploying(options);
      passed.resolve();
      return new Promise(() => undefined);
    },
    versionId,
  );
  await passed.promise;
  await site.feature().quit?.();
  site.closeSite();
  return deploy;
}

describe("a publish to Netlify nobody heard the end of (#3178)", () => {
  it("is recorded when the site is next opened, as live when it was sent, and said once", async () => {
    const site = await app();
    const deploy = await quitDuring(site);
    const sent = site.versions();
    expect(sent).toMatchObject([{ reason: "on-publish", publishedTo: undefined }]);
    expect(await site.records()).toEqual([
      {
        to: "netlify",
        projectId: site.store().info.projectId,
        destinationId: site.netlify.id,
        siteId: expect.any(String),
        deployId: deploy,
        how: "publish",
        versionId: sent[0]?.id,
        sentAt: "2027-01-02T10:00:00.000Z",
      },
    ]);
    // No sign-in, no address and nothing of the site (standards §4).
    for (const secret of [FAKE_TOKEN, "Rosa", "http"]) expect(site.onDisk()).not.toContain(secret);
    site.net.finishDeploys();
    await site.reopen();
    await site.settle();

    expect(site.settled).toEqual([
      { outcome: "live", destination: site.netlify, sentAt: "2027-01-02T10:00:00.000Z" },
    ]);
    const [version] = site.versions();
    expect(version?.publishedTo).toMatchObject({
      destinationId: site.netlify.id,
      check: "live",
      deploy,
    });
    expect(site.store().readMeta("lastPublishedAt")).toBe(version?.publishedTo?.publishedAt);
    expect(await site.records()).toEqual([]);
    await site.settle();
    expect(site.settled).toHaveLength(1);
  });

  it(
    "waits for Netlify to finish, asking again, and through a lost connection",
    async () => {
      const site = await app();
      expect(
        await site.publish(site.netlify, async (options) => {
          await site.deploying(options);
          return unsure;
        }),
      ).toEqual({ status: "failed", reason: "network", unsure: true });
      expect(site.versions()).toHaveLength(1);

      site.net.unreachable(true);
      let asked = 0;
      site.pause.mockImplementation(async () => {
        asked += 1;
        site.pass(5_000);
        if (asked === 1) site.net.unreachable(false);
        if (asked === 2) site.net.finishDeploys();
      });
      await site.settle(false);
      expect(asked).toBe(2);
      expect(site.settled).toMatchObject([{ outcome: "live" }]);
    },
    scaledTestTimeout(60_000),
  );

  it("gives up after two minutes, keeping it for the next opening", async () => {
    const site = await app();
    await quitDuring(site);
    await site.reopen();
    await site.settle();
    expect(site.pause).toHaveBeenCalledTimes(24);
    expect(site.settled).toEqual([]);
    expect(await site.records()).toHaveLength(1);
  });

  it("says that it went live and the website was published again since, keeping the version to go back to", async () => {
    const site = await app();
    const deploy = await quitDuring(site);
    site.net.finishDeploys();
    const { siteId } = (await site.records())[0] as { siteId: string };
    site.net.publishElsewhere(siteId);
    await site.reopen();
    await site.settle();
    expect(site.settled).toMatchObject([{ outcome: "replaced" }]);
    expect(site.versions()[0]?.publishedTo).toMatchObject({ check: "different", deploy });
    // What's live isn't this site's last publish.
    expect(site.store().readMeta("lastPublishedAt")).toBeUndefined();
  });

  it.each([
    ["deleted", {}, []],
    ["the person's own once they renamed it", { name: "Menu" }, [{ renamed: "Menu" }]],
    ["the person's own once they kept it", { kept: true }, [{ kept: false }]],
  ])("says that it didn't go live, its version %s", async (_, update, left) => {
    const site = await app();
    await quitDuring(site);
    const id = site.versions()[0]?.id ?? "";
    site.store().updateVersion(id, update);
    site.net.finishDeploys("error");
    await site.reopen();
    await site.settle();
    expect(site.settled).toMatchObject([{ outcome: "not-live" }]);
    expect(site.versions()).toMatchObject(left.map((one) => ({ ...one, reason: "manual" })));
    expect(await site.records()).toEqual([]);
  });

  it("says nothing, and leaves the version, when Netlify can't say or no longer has it, asked for two minutes", async () => {
    for (const becomes of ["gone", "not served"] as const) {
      const site = await app();
      const deploy = await quitDuring(site);
      if (becomes === "gone") site.net.dropDeploy(deploy);
      else site.net.finishDeploys("ready", { served: false });
      await site.reopen();
      await site.settle();
      expect(site.pause).toHaveBeenCalledTimes(24);
      expect(site.settled).toEqual([]);
      expect(await site.records()).toEqual([]);
      expect(site.versions()).toMatchObject([{ reason: "on-publish", publishedTo: undefined }]);
    }
  });

  it("hears that it went live when Netlify says so only after it's ready", async () => {
    const site = await app();
    const only = await quitDuring(site);
    site.net.finishDeploys("ready", { served: false });
    site.pause.mockImplementationOnce(async () => {
      site.net.finishDeploys("ready", { only });
    });
    await site.reopen();
    await site.settle();
    expect(site.settled).toMatchObject([{ outcome: "live" }]);
  });

  /** One the connection dropped on, its last file never sent, then one that went live. */
  const overtaken = async (site: App, becomes: string) => {
    await site.publish(site.netlify, async (options) => {
      await site.deploying(options);
      return unsure;
    });
    site.pass(60_000);
    site.net.finishDeploys(becomes);
    await site.publish(site.netlify, async (options) => {
      const version = await site.deploying(options);
      site.net.finishDeploys();
      return { ...LIVE, version };
    });
    expect(site.versions()).toHaveLength(2);
    site.pass(11 * 60_000);
    await site.reopen();
    await site.settle();
  };

  it.each([
    ["stopped, its version going", "uploading", 1],
    ["went live before it, recorded on its version", "ready", 2],
  ])(
    "isn't told to the person when a later publish there has gone live: one that %s",
    async (_, becomes, left) => {
      const site = await app();
      await overtaken(site, becomes);
      // Only for Version History to be listed again.
      expect(site.settled).toMatchObject([{ outcome: "overtaken" }]);
      expect(await site.records()).toEqual([]);
      const versions = site.versions();
      expect(versions).toHaveLength(left);
      for (const { publishedTo } of versions) expect(publishedTo).toBeDefined();
    },
  );

  it.each([
    ["ready", "live"],
    ["error", "not-live"],
  ])(
    "says what became of the newest, %s, when Netlify finished an older one after it was sent",
    async (becomes, outcome) => {
      const site = await app();
      const first = await quitDuring(site);
      await site.reopen();
      site.pass(60_000);
      const second = await quitDuring(site);
      // By Netlify's clock, long after both were sent.
      site.net.finishDeploys("ready", { only: first });
      site.net.finishDeploys(becomes, { only: second });
      await site.reopen();
      await site.settle();
      const sentAt = "2027-01-02T10:01:00.000Z";
      expect(site.settled.at(-1)).toMatchObject({ outcome, sentAt });
      expect(site.settled).toHaveLength(2);
      expect(site.versions().at(-1)?.publishedTo?.publishedAt).toBe("2027-01-02T10:00:00.000Z");
    },
  );

  it("says that an older one is what the website shows, though a later one had gone live", async () => {
    const site = await app();
    const first = await quitDuring(site);
    await site.reopen();
    site.pass(60_000);
    await site.publish(site.netlify, async (options) => ({
      ...LIVE,
      version: await site.deploying(options),
    }));
    site.net.finishDeploys("ready", { only: first });
    await site.settle();
    expect(site.settled).toMatchObject([{ outcome: "live", sentAt: "2027-01-02T10:00:00.000Z" }]);
  });

  it("records a version republished on that version, and never deletes it", async () => {
    for (const state of ["ready", "error"]) {
      const site = await app();
      const mine = site.store().saveVersion("Menu", "manual").id;
      await quitDuring(site, mine);
      expect(site.versions()).toHaveLength(1);
      expect(await site.records()).toMatchObject([{ how: "republish", versionId: mine }]);
      site.net.finishDeploys(state);
      await site.reopen();
      await site.settle();
      const outcome = state === "ready" ? "live" : "not-live";
      expect(site.settled).toMatchObject([{ outcome, republished: true }]);
      expect(site.versions()).toMatchObject([{ id: mine, reason: "manual" }]);
      expect(site.versions()[0]?.publishedTo !== undefined).toBe(state === "ready");
    }
  });

  /** A publish the app quit during, and a republish of its version it quit during too. */
  const sentTwice = async (site: App) => {
    const first = await quitDuring(site);
    const id = site.versions()[0]?.id ?? "";
    await site.reopen();
    return { id, first, second: await quitDuring(site, id) };
  };

  it("takes back a version sent twice once neither went live, and not before", async () => {
    const site = await app();
    const { id, first } = await sentTwice(site);
    expect(await site.records()).toMatchObject([
      { how: "publish", versionId: id },
      { how: "republish", versionId: id },
    ]);
    site.net.finishDeploys("error", { only: first });
    await site.reopen();
    await site.settle();
    expect(site.settled).toEqual([]);
    expect(site.versions()).toMatchObject([{ id, reason: "on-publish" }]);
    expect(await site.records()).toHaveLength(2);

    site.net.finishDeploys("error");
    await site.settle();
    expect(site.settled).toMatchObject([{ outcome: "not-live" }, { outcome: "not-live" }]);
    expect(site.versions()).toEqual([]);
    expect(await site.records()).toEqual([]);
  });

  it("keeps a version sent twice when Netlify can't say what became of one", async () => {
    const site = await app();
    const { id, second } = await sentTwice(site);
    site.net.dropDeploy(second);
    site.net.finishDeploys("error");
    await site.reopen();
    await site.settle();
    expect(await site.records()).toEqual([]);
    await site.settle();
    expect(site.versions()).toMatchObject([{ id, reason: "on-publish" }]);
  });

  it("tells a restore by the site serving it alone, as its deploy was live before", async () => {
    const site = await app();
    const mine = site.store().saveVersion("Menu", "manual").id;
    const first = await quitDuring(site, mine);
    site.net.finishDeploys();
    const { siteId } = (await site.records())[0] as { siteId: string };
    await site.reopen();
    await site.settle();
    site.net.publishElsewhere(siteId);

    const restoring = (ended: PublishOutcome) =>
      site.publish(
        site.netlify,
        async (options) => {
          options.onPoint?.({ point: "may-go-live", deploy: first });
          return ended;
        },
        mine,
      );
    await restoring(unsure);
    expect(await site.records()).toMatchObject([{ how: "restore", versionId: mine }]);
    await site.settle(false);
    expect(site.settled).toHaveLength(1);
    expect(await site.records()).toEqual([]);
    expect(site.versions()).toHaveLength(1);
  });

  it("leaves a version alone that was published again since", async () => {
    const site = await app();
    await quitDuring(site);
    const id = site.versions()[0]?.id ?? "";
    const later = {
      destinationId: host.id,
      publishedAt: "2099-01-01T00:00:00.000Z",
      check: "live" as const,
    };
    site.store().recordPublish(id, later);
    site.store().writeMeta("lastPublishedAt", later.publishedAt);
    site.net.finishDeploys();
    await site.reopen();
    await site.settle();
    // To another website, so this one's own end is still news.
    expect(site.settled).toMatchObject([{ outcome: "live" }]);
    expect(site.versions()[0]?.publishedTo).toEqual(later);
    expect(site.store().readMeta("lastPublishedAt")).toBe(later.publishedAt);
  });

  it.each([
    ["a file it can only read", async (site: App) => site.reopen(true)],
    [
      "a copy without the version",
      async (site: App) => {
        const id = site.versions()[0]?.id ?? "";
        await site.reopen();
        site.store().deleteVersion(id);
      },
    ],
    [
      "no sign-in",
      async (site: App) => {
        await site.reopen();
        site.signedOut();
      },
    ],
  ])("asks nothing with %s, and keeps it", async (_, reopened) => {
    const site = await app();
    await quitDuring(site);
    site.net.finishDeploys();
    await reopened(site);
    const before = site.net.requests.length;
    await site.settle();
    expect(site.net.requests).toHaveLength(before);
    expect(site.settled).toEqual([]);
    expect(await site.records()).toHaveLength(1);
  });

  it.each([
    ["only read", true],
    ["an older copy without the version", false],
  ])(
    "is kept when a file %s lacks its destination, for the site itself to hear",
    async (_, readOnly) => {
      const site = await app();
      await quitDuring(site);
      site.net.finishDeploys();
      await site.reopen();
      const whole = await site.copy();
      site.store().writeMeta("publishDestinations", []);
      if (!readOnly) site.store().deleteVersion(site.versions()[0]?.id ?? "");
      await site.reopen(readOnly);
      await site.settle();
      expect(await site.records()).toHaveLength(1);

      await site.reopen(false, whole);
      await site.settle();
      expect(site.settled).toMatchObject([{ outcome: "live" }]);
    },
  );

  it("asks once of a sign-in Netlify refuses, and keeps it", async () => {
    const site = await app();
    await quitDuring(site);
    await site.reopen();
    site.net.failNext("GET", /deploys/, 401);
    await site.settle();
    expect(site.pause).not.toHaveBeenCalled();
    expect(await site.records()).toHaveLength(1);
  });

  it("forgets one whose destination was removed, or given another site, asking nothing", async () => {
    for (const destinations of [
      () => [host],
      (site: App) => [
        host,
        { ...site.netlify, siteId: "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d" } as PublishDestination,
      ],
    ]) {
      const site = await app();
      await quitDuring(site);
      await site.reopen();
      site.store().writeMeta("publishDestinations", destinations(site));
      const before = site.net.requests.length;
      await site.settle();
      expect(site.net.requests).toHaveLength(before);
      expect(await site.records()).toEqual([]);
      expect(site.versions()).toHaveLength(1);
    }
  });

  it("reads no keychain and asks nobody when there's nothing to find out", async () => {
    const site = await app();
    const before = site.net.requests.length;
    const read = vi.spyOn(site.store(), "listVersions");
    await site.settle();
    expect(read).not.toHaveBeenCalled();
    expect(site.signInFor).not.toHaveBeenCalled();
    expect(site.net.requests).toHaveLength(before);
  });

  it("stops asking once the site closes or another publish starts, and never asks of one running", async () => {
    const site = await app();
    await quitDuring(site);
    await site.reopen();
    for (const stop of ["the site closes", "another publish starts"] as const) {
      const waits = Promise.withResolvers<AbortSignal>();
      site.pause.mockImplementation(
        (signal) =>
          new Promise((resolve) => {
            signal.addEventListener("abort", () => resolve());
            waits.resolve(signal);
          }),
      );
      const asking = site.settle();
      const signal = await waits.promise;
      const asked = site.net.requests.length;
      if (stop === "the site closes") site.feature().site?.closed?.();
      else await site.publish(host, async () => failed);
      expect(signal.aborted).toBe(true);
      await asking;
      expect(site.net.requests).toHaveLength(asked);
    }

    // One still running says how it ends itself: a window that loads again leaves it alone.
    const publishing = Promise.withResolvers<PublishOutcome>();
    const passed = Promise.withResolvers<void>();
    const ended = site.publish(host, async (options) => {
      options.onPoint?.({ point: "changing" });
      passed.resolve();
      return publishing.promise;
    });
    await passed.promise;
    await vi.waitFor(async () => expect(await site.records()).toHaveLength(2));
    site.signedOut();
    await site.settle();
    expect(site.settled).toEqual([]);
    publishing.resolve(LIVE);
    await ended;
  });
});

describe("the version saved as it is sent to Netlify (#3178)", () => {
  it("is the one its publish records once it's live, and no older one goes before then", async () => {
    const site = await app();
    const daily = Array.from({ length: 31 }, () => site.store().saveVersion("", "daily").id);
    let during: number | undefined;
    const result = await site.publish(site.netlify, async (options) => {
      const version = await site.deploying(options);
      await vi.waitFor(async () => expect(await site.records()).toHaveLength(1));
      during = site.versions().length;
      return { ...LIVE, version };
    });
    expect(result).toMatchObject({ status: "published", versionSaved: true });
    expect(during).toBe(32);
    const versions = site.versions();
    expect(versions.filter(({ reason }) => reason === "on-publish")).toHaveLength(1);
    expect(versions[0]?.publishedTo?.destinationId).toBe(site.netlify.id);
    // Only now do the oldest go.
    expect(versions.map(({ id }) => id)).not.toContain(daily[0]);
    expect(await site.records()).toEqual([]);
  });

  it("is taken back when the publish is known not to have gone live", async () => {
    const site = await app();
    const result = await site.publish(site.netlify, async (options) => {
      await site.deploying(options);
      return { type: "cancelled" };
    });
    expect(result).toEqual({ status: "cancelled" });
    expect(site.versions()).toEqual([]);
    expect(await site.records()).toEqual([]);
  });

  it("is saved once it's live instead, when it couldn't be before", async () => {
    const site = await app();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const save = vi.spyOn(site.store(), "saveVersion").mockImplementationOnce(() => {
      throw new Error("disk full");
    });
    const result = await site.publish(site.netlify, async (options) => ({
      ...LIVE,
      version: await site.deploying(options),
    }));
    expect(save).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ versionSaved: true });
    expect(site.versions()).toHaveLength(1);
    expect(await site.records()).toEqual([]);
  });

  it("keeps the last one really published, beside it, when older ones go", async () => {
    const site = await app();
    await site.publish(site.netlify, async (options) => ({
      ...LIVE,
      version: await site.deploying(options),
    }));
    const live = site.versions()[0]?.id;
    site.pass(60_000);
    await quitDuring(site);
    const sent = site.versions()[0]?.id;
    site.store().pruneAutoVersions(0);
    expect(site.versions().map(({ id }) => id)).toEqual([sent, live]);
  });
});

describe("a publish to a web host that closing cut off (#3233)", () => {
  /** One the site closed during, once its website had begun to change. */
  const cutOff = async (site: App, versionId?: string) => {
    await site.publish(
      host,
      async (options) => {
        options.onPoint?.({ point: "changing" });
        await vi.waitFor(async () => expect(await site.records()).toHaveLength(1));
        site.closeSite();
        return { type: "cancelled", partWay: true };
      },
      versionId,
    );
    await site.reopen();
    site.pass(60_000);
  };
  const AT = "2027-01-02T10:00:00.000Z";

  it("is said at each opening, asking nobody, until a publish there goes live", async () => {
    const site = await app();
    await cutOff(site);
    expect(site.versions()).toEqual([]);
    site.signInFor.mockClear();
    await site.settle();
    const said = { outcome: "cut-off", destination: host, sentAt: AT };
    expect(site.settled).toEqual([said]);
    await site.settle();
    expect(site.settled).toEqual([said, said]);
    // Not as a publish ends: the person has just been told of that one.
    await site.settle(false);
    expect(site.settled).toHaveLength(2);
    expect(site.signInFor).not.toHaveBeenCalled();

    // Nothing needed sending: the website is whole all the same.
    await site.publish(host, async () => ({ ...LIVE, uploaded: 0, nothingChanged: true }));
    expect(await site.records()).toEqual([]);
  });

  it("says when a version was published there before, and when it was a republish", async () => {
    const site = await app();
    await site.publish(host, async () => LIVE);
    site.pass(60_000);
    const mine = site.versions()[0]?.id;
    await cutOff(site, mine);
    await site.settle();
    expect(site.settled).toMatchObject([{ outcome: "cut-off", republished: true, earlier: true }]);
  });

  it("isn't written down before the website changes, nor kept once the person is told", async () => {
    const site = await app();
    await site.publish(host, async (options) => {
      options.onProgress?.({ stage: "uploading", done: 0, total: 3 });
      expect(site.added).not.toHaveBeenCalled();
      options.onPoint?.({ point: "changing" });
      await vi.waitFor(async () => expect(await site.records()).toHaveLength(1));
      expect(site.added).toHaveBeenCalledOnce();
      return { ...failed, partWay: true };
    });
    expect(await site.records()).toEqual([]);
  });

  it("goes once every file is there, though the site closes as it's checked", async () => {
    const site = await app();
    await site.publish(host, async (options) => {
      options.onPoint?.({ point: "changing" });
      options.onProgress?.({ stage: "verifying" });
      await site.feature().quit?.();
      expect(await site.records()).toEqual([]);
      site.closeSite();
      return LIVE;
    });
    expect(await site.records()).toEqual([]);
  });

  it.each([
    ["a second that stops before it changes anything leaves the first", false, 1],
    ["a second the person is told of takes its place", true, 0],
  ])("%s", async (_, changes, left) => {
    const site = await app();
    await cutOff(site);
    await site.publish(host, async (options) => {
      if (changes) options.onPoint?.({ point: "changing" });
      return changes ? { ...failed, partWay: true } : failed;
    });
    const records = await site.records();
    expect(records).toHaveLength(left);
    for (const { sentAt } of records) expect(sentAt).toBe(AT);
  });

  it("is one record for each destination: a second cut off takes the first's place", async () => {
    const site = await app();
    await cutOff(site);
    const mine = site.store().saveVersion("Menu", "manual").id;
    await cutOff(site, mine);
    expect(await site.records()).toMatchObject([
      { sentAt: "2027-01-02T10:01:00.000Z", republished: true },
    ]);
  });

  it.each<[string, readonly PublishDestination[]]>([
    ["removed", []],
    ["pointed at another folder", [{ ...host, settings: { ...host.settings, folder: "/shop" } }]],
  ])(
    "isn't said once its destination is %s, as in an older copy, and is for the site itself",
    async (_, left) => {
      const site = await app();
      await cutOff(site);
      const whole = await site.copy();
      site.store().writeMeta("publishDestinations", [site.netlify, ...left]);
      await site.settle();
      expect(site.settled).toEqual([]);
      await site.reopen(false, whole);
      await site.settle();
      expect(site.settled).toMatchObject([{ outcome: "cut-off" }]);
    },
  );

  it("is forgotten, unsaid, once the file holds a later publish there, from another computer say", async () => {
    const site = await app();
    await cutOff(site);
    const { id } = site.store().saveVersion("Menu", "manual");
    const there = { destinationId: host.id, check: "live" as const };
    site.store().recordPublish(id, { ...there, publishedAt: "2027-01-02T09:00:00.000Z" });
    await site.settle();
    expect(site.settled).toMatchObject([{ outcome: "cut-off" }]);
    site.store().recordPublish(id, { ...there, publishedAt: "2027-01-02T10:00:30.000Z" });
    await site.settle();
    expect(site.settled).toHaveLength(1);
    expect(await site.records()).toEqual([]);
  });
});

describe("whether closing would leave a publish unfinished (#3178, #3233)", () => {
  it("is so from the first change to a web host until every file is there", async () => {
    const site = await app();
    await site.publish(host, async (options) => {
      options.onProgress?.({ stage: "uploading", done: 0, total: 3 });
      expect(site.stage.now()).toBeUndefined();
      options.onPoint?.({ point: "changing" });
      const now = site.stage.now();
      expect(now).toMatchObject({ host: "web-host" });
      options.onProgress?.({ stage: "verifying" });
      expect(site.stage.now()).toBeUndefined();
      expect(now?.over.aborted).toBe(true);
      return LIVE;
    });
  });

  it("is so on Netlify once it may go live, until it ends or the person cancels", async () => {
    const site = await app();
    await site.publish(site.netlify, async (options) => {
      await site.deploying(options);
      expect(site.stage.now()).toMatchObject({ host: "netlify" });
      return unsure;
    });
    expect(site.stage.now()).toBeUndefined();
    await site.publish(site.netlify, async (options) => {
      await site.deploying(options);
      await site.cancelLast();
      expect(site.stage.now()).toBeUndefined();
      return { type: "cancelled" };
    });
  });
});
