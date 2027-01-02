import { FAKE_TOKEN, fakeNetlify } from "@webforge/test-utils/netlify";
import { describe, expect, it, vi } from "vitest";
import {
  deployStanding,
  type NetlifyOptions,
  netlifyClient,
  netlifyPublisher,
  netlifySiteAccess,
} from "./netlify.js";
import type { BuildOutput, PublishEvent } from "./publisher.js";

const bytes = (text: string) => new TextEncoder().encode(text);
const build = (files: Record<string, string>): BuildOutput => ({
  files: new Map(Object.entries(files).map(([path, text]) => [path, bytes(text)])),
});
const site = {
  "index.html": "<h1>Rosa's Bakery</h1>",
  "about.html": "<h1>About us</h1>",
  "assets/css/site.css": "body { color: brown }",
  "assets/img/logo.webp": "logo",
};

async function collect(events: AsyncIterable<PublishEvent>): Promise<PublishEvent[]> {
  const all: PublishEvent[] = [];
  for await (const event of events) all.push(event);
  return all;
}

async function setUp(more: Partial<NetlifyOptions> = {}, netlify = fakeNetlify()) {
  const options = {
    token: FAKE_TOKEN,
    fetch: netlify.fetch,
    pollIntervalMs: 1,
    retryBaseMs: 1,
    ...more,
  };
  const client = netlifyClient(options);
  const { id: siteId } = await client.createSite("rosas-bakery");
  return { netlify, client, publisher: netlifyPublisher(options), siteId };
}

const signal = () => new AbortController().signal;

/** What `asked` came to: the failure it ended in, or what it gave. */
const outcomeOf = (asked: Promise<unknown> | undefined) => asked?.catch((error: unknown) => error);
/** Cancelled: in time as far as Netlify says, or not known. */
const cancelled = (unsure: boolean) => ({ name: "PublishError", code: "cancelled", unsure });

/**
 * Netlify, with the person pressing Cancel around the first request `method` `path`: as it's sent,
 * once it's `done` but its answer hasn't come, or with that answer. `lost` drops the answer.
 * `cancelLimitMs` is given only where Netlify never settles the deploy, so it's always reached.
 */
async function cancelledAt(
  method: string,
  path: RegExp,
  when: "sent" | "done" | "lost" | "answered",
  cancelLimitMs = 600_000,
) {
  const controller = new AbortController();
  const netlify = fakeNetlify();
  const hit = { armed: false };
  const fetching: typeof fetch = async (input, init) => {
    const { pathname } = new URL(String(input));
    if (!hit.armed || (init?.method ?? "GET") !== method || !path.test(pathname)) {
      return netlify.fetch(input, init);
    }
    hit.armed = false;
    if (when === "sent") controller.abort();
    const response = await netlify.fetch(input, init);
    controller.abort();
    if (when === "lost") throw new TypeError("fetch failed");
    // As a request `fetch` was told to stop ends, though Netlify has done what it asked.
    if (when === "done") init?.signal?.throwIfAborted();
    return response;
  };
  const up = await setUp({ fetch: fetching, cancelLimitMs }, netlify);
  return {
    ...up,
    signal: controller.signal,
    arm: () => {
      hit.armed = true;
    },
    asked: (what: RegExp) => netlify.requests.filter((r) => what.test(`${r.method} ${r.path}`)),
  };
}

describe("netlifyPublisher.publish", () => {
  it("uploads every file on the first deploy, assets first and index.html last", async () => {
    const { netlify, publisher, siteId } = await setUp();

    const events = await collect(publisher.publish(build(site), { siteId }, signal()));

    expect(netlify.uploads()).toEqual([
      "assets/css/site.css",
      "assets/img/logo.webp",
      "about.html",
      "index.html",
    ]);
    expect(events[0]).toEqual({ type: "preparing" });
    expect(events.filter((e) => e.type === "uploading")).toHaveLength(4);
    expect(events.at(-1)).toEqual({
      type: "published",
      url: "https://rosas-bakery.netlify.app",
      uploaded: 4,
      unchanged: 0,
      removed: 0,
      // The deploy, for the check that follows.
      version: expect.any(String),
    });
    expect(netlify.live(siteId, "index.html")).toBe(site["index.html"]);
  });

  it("uploads only the changed file when re-deploying", async () => {
    const { netlify, publisher, siteId } = await setUp();
    await collect(publisher.publish(build(site), { siteId }, signal()));
    netlify.requests.length = 0;

    const edited = { ...site, "about.html": "<h1>About Rosa</h1>" };
    const events = await collect(publisher.publish(build(edited), { siteId }, signal()));

    expect(netlify.uploads()).toEqual(["about.html"]);
    expect(events.at(-1)).toMatchObject({ uploaded: 1, unchanged: 3 });
    expect(netlify.live(siteId, "about.html")).toBe("<h1>About Rosa</h1>");
  });

  it("uploads files with the same content once", async () => {
    const { netlify, publisher, siteId } = await setUp();

    await collect(
      publisher.publish(build({ "a.html": "same", "b.html": "same" }), { siteId }, signal()),
    );

    expect(netlify.uploads()).toEqual(["a.html"]);
  });

  it("encodes paths with spaces and special characters", async () => {
    const { netlify, publisher, siteId } = await setUp();

    await collect(
      publisher.publish(build({ "assets/img/my photo#1.webp": "x" }), { siteId }, signal()),
    );

    expect(netlify.uploads()).toEqual(["assets/img/my%20photo%231.webp"]);
    expect(netlify.live(siteId, "assets/img/my photo#1.webp")).toBe("x");
  });

  it("waits while Netlify processes the deploy", async () => {
    const { netlify, publisher, siteId } = await setUp();
    netlify.processing(3);

    const events = await collect(publisher.publish(build(site), { siteId }, signal()));

    expect(events.at(-1)?.type).toBe("published");
    expect(
      netlify.requests.filter((r) => r.path.startsWith("/deploys/") && r.method === "GET"),
    ).toHaveLength(4);
  });

  it("tells that it's moving at each answer while Netlify processes the deploy (#2850)", async () => {
    const { netlify, publisher, siteId } = await setUp();
    await collect(publisher.publish(build(site), { siteId }, signal()));
    netlify.processing(3);
    const movedOn = vi.fn();

    // The same site again: nothing to send, only the wait.
    await collect(publisher.publish(build(site), { siteId }, signal(), movedOn));

    expect(movedOn).toHaveBeenCalledTimes(4);
  });

  it("fails when Netlify cannot process the deploy", async () => {
    const { netlify, publisher, siteId } = await setUp();
    netlify.processing(0, "error");

    await expect(
      collect(publisher.publish(build(site), { siteId }, signal())),
    ).rejects.toMatchObject({
      code: "rejected",
    });
  });

  it("gives up when the deploy does not finish in time", async () => {
    const netlify = fakeNetlify();
    const options = {
      token: FAKE_TOKEN,
      fetch: netlify.fetch,
      pollIntervalMs: 1,
      pollTimeoutMs: 5,
    };
    const { id: siteId } = await netlifyClient(options).createSite();
    netlify.processing(1_000_000);

    await expect(
      collect(netlifyPublisher(options).publish(build(site), { siteId }, signal())),
    ).rejects.toMatchObject({ code: "timeout" });
  });

  it("stops when cancelled, before index.html goes up", async () => {
    const { netlify, publisher, siteId } = await setUp();
    const controller = new AbortController();

    const events: PublishEvent[] = [];
    const run = (async () => {
      for await (const event of publisher.publish(build(site), { siteId }, controller.signal)) {
        events.push(event);
        if (event.type === "uploading" && event.path === "about.html") controller.abort();
      }
    })();

    await expect(run).rejects.toMatchObject({ code: "cancelled" });
    expect(netlify.uploads()).not.toContain("index.html");
    expect(netlify.live(siteId, "index.html")).toBeUndefined();
  });

  it("stops while waiting for Netlify when cancelled", async () => {
    const netlify = fakeNetlify();
    const options = { token: FAKE_TOKEN, fetch: netlify.fetch, pollIntervalMs: 60_000 };
    const { id: siteId } = await netlifyClient(options).createSite();
    const controller = new AbortController();

    const run = collect(
      netlifyPublisher(options).publish(build(site), { siteId }, controller.signal),
    );
    setTimeout(() => controller.abort(), 20);

    await expect(run).rejects.toMatchObject({ code: "cancelled" });
  });

  it.each([
    [401, "unauthorized"],
    [403, "unauthorized"],
    [404, "not-found"],
    [422, "rejected"],
    [429, "rate-limited"],
    [500, "failed"],
  ] as const)("reports Netlify's %i as %s", async (status, code) => {
    const { netlify, publisher, siteId } = await setUp();
    // 429 and 5xx are retried three times before they count.
    netlify.failNext("PUT", /\/files\//, status, { times: 4 });

    await expect(
      collect(publisher.publish(build(site), { siteId }, signal())),
    ).rejects.toMatchObject({
      name: "PublishError",
      code,
    });
  });

  it("waits out Netlify's rate limit and carries on", async () => {
    const { netlify, publisher, siteId } = await setUp();
    netlify.failNext("PUT", /\/files\//, 429, { times: 2, headers: { "Retry-After": "0" } });
    netlify.failNext("POST", /\/deploys$/, 429, {
      headers: { "X-RateLimit-Reset": String(Math.floor(Date.now() / 1000) - 1) },
    });

    const events = await collect(publisher.publish(build(site), { siteId }, signal()));

    expect(events.at(-1)).toMatchObject({ type: "published", uploaded: 4 });
  });

  it("retries an upload after a network error or a 5xx", async () => {
    const { netlify, publisher, siteId } = await setUp();
    netlify.failNext("PUT", /\/files\//, "network");
    netlify.failNext("PUT", /\/files\//, 503);

    const events = await collect(publisher.publish(build(site), { siteId }, signal()));

    expect(events.at(-1)).toMatchObject({ type: "published", uploaded: 4 });
  });

  it("does not retry starting a deploy that failed with a 5xx, which may have happened", async () => {
    const { netlify, publisher, siteId } = await setUp();
    netlify.failNext("POST", /\/deploys$/, 502);

    await expect(
      collect(publisher.publish(build(site), { siteId }, signal())),
    ).rejects.toMatchObject({
      code: "failed",
    });
    expect(
      netlify.requests.filter((r) => r.method === "POST" && r.path.endsWith("/deploys")),
    ).toHaveLength(1);
  });

  it("stops retrying when cancelled", async () => {
    const netlify = fakeNetlify();
    const options = { token: FAKE_TOKEN, fetch: netlify.fetch, retryBaseMs: 60_000 };
    const { id: siteId } = await netlifyClient(options).createSite();
    netlify.failNext("PUT", /\/files\//, "network");
    const controller = new AbortController();

    const run = collect(
      netlifyPublisher(options).publish(build(site), { siteId }, controller.signal),
    );
    setTimeout(() => controller.abort(), 20);

    await expect(run).rejects.toMatchObject({ code: "cancelled" });
  });

  it("never puts the token in error messages", async () => {
    const { netlify, publisher, siteId } = await setUp();
    netlify.failNext("POST", /\/deploys$/, 500);

    const error = await collect(publisher.publish(build(site), { siteId }, signal())).catch(
      (e: unknown) => e,
    );

    expect(String((error as Error).message)).not.toContain(FAKE_TOKEN);
    expect((error as Error).message).toBe(`Netlify answered 500 to POST /sites/${siteId}/deploys`);
  });
});

/** The deploy id a publish of `files` went live as. */
async function deployOf(
  publisher: Awaited<ReturnType<typeof setUp>>["publisher"],
  siteId: string,
  files: Record<string, string>,
) {
  const events = await collect(publisher.publish(build(files), { siteId }, signal()));
  const published = events.find((event) => event.type === "published");
  if (published?.type !== "published" || published.version === undefined) {
    throw new Error("not published");
  }
  return published.version;
}

describe("a publish cancelled once Netlify may have it all (#3144)", () => {
  const CHANGED = { ...site, "index.html": "<h1>New menu</h1>" };
  const OLD_HOME = site["index.html"];
  const CANCEL = /^POST .*\/cancel$/;

  /** Where Cancel is pressed, and what is published: with nothing to send, the first site again. */
  const MOMENTS = [
    ["the deploy is made, with nothing to send", "POST", /\/deploys$/, "answered", site],
    ["the last file has arrived", "PUT", /index\.html$/, "done", CHANGED],
    ["Netlify works on it", "GET", /\/deploys\/[^/]+$/, "answered", CHANGED],
  ] as const;

  for (const [moment, method, path, when, files] of MOMENTS) {
    describe(`as ${moment}`, () => {
      const publishing = async (
        does: "stops" | "too-late" | "ignored",
        { polls = 1_000_000, limitMs }: { polls?: number; limitMs?: number } = {},
      ) => {
        const run = await cancelledAt(method, path, when, limitMs);
        await deployOf(run.publisher, run.siteId, site);
        run.netlify.processing(polls);
        run.netlify.cancelling(does);
        run.arm();
        const outcome = await outcomeOf(
          collect(run.publisher.publish(build(files), { siteId: run.siteId }, run.signal)),
        );
        expect(run.asked(CANCEL)).toHaveLength(1);
        return { ...run, outcome, home: run.netlify.live(run.siteId, "index.html") };
      };
      const published = { type: "published", url: "https://rosas-bakery.netlify.app" };

      it("is cancelled, the live site left as it was, when Netlify stops it", async () => {
        const { outcome, home } = await publishing("stops");
        expect(outcome).toMatchObject(cancelled(false));
        expect(home).toBe(OLD_HOME);
      });

      it("is published when it had just gone live", async () => {
        const { outcome, home } = await publishing("too-late");
        expect((outcome as PublishEvent[]).at(-1)).toMatchObject(published);
        expect(home).toBe(files["index.html"]);
      });

      it("is published when Netlify carries on, and it goes live", async () => {
        const { outcome, home } = await publishing("ignored", { polls: 3 });
        expect((outcome as PublishEvent[]).at(-1)).toMatchObject(published);
        expect(home).toBe(files["index.html"]);
      });

      it("is unsure when Netlify hasn't settled it in time", async () => {
        const { outcome } = await publishing("ignored", { limitMs: 50 });
        expect(outcome).toMatchObject(cancelled(true));
      });
    });
  }

  it("is cancelled when the deploy is gone, and unsure when Netlify can't be reached", async () => {
    for (const [status, unsure] of [
      [404, false],
      ["network", true],
    ] as const) {
      const run = await cancelledAt("PUT", /index\.html$/, "done");
      run.netlify.failNext("POST", /\/cancel$/, status);
      run.netlify.failNext("GET", /^\/deploys\//, status, { times: 4 });
      run.arm();
      const { publisher, siteId } = run;
      await expect(
        collect(publisher.publish(build(site), { siteId }, run.signal)),
      ).rejects.toMatchObject(cancelled(unsure));
    }
  });

  it("reads what became of the deploy when Netlify never answers the cancel", async () => {
    const netlify = fakeNetlify();
    const controller = new AbortController();
    const hangs: typeof fetch = async (input, init) => {
      if (String(input).endsWith("/cancel")) {
        return new Promise((_, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        });
      }
      const response = await netlify.fetch(input, init);
      if (init?.method === "PUT" && String(input).endsWith("index.html")) controller.abort();
      return response;
    };
    const { publisher, siteId } = await setUp({ fetch: hangs, cancelLimitMs: 5_000 }, netlify);

    const events = await collect(publisher.publish(build(site), { siteId }, controller.signal));

    expect(events.at(-1)).toMatchObject({ type: "published" });
  });

  it("is unsure when what became of asking for the deploy isn't known", async () => {
    const run = await cancelledAt("POST", /\/deploys$/, "lost");
    run.arm();
    await expect(
      collect(run.publisher.publish(build(site), { siteId: run.siteId }, run.signal)),
    ).rejects.toMatchObject(cancelled(true));
  });

  it("asks for no deploy again once cancelled, and is sure of one Netlify refused", async () => {
    for (const status of [429, 422]) {
      const run = await cancelledAt("POST", /\/deploys$/, "answered");
      run.netlify.failNext("POST", /\/deploys$/, status);
      run.arm();
      await expect(
        collect(run.publisher.publish(build(site), { siteId: run.siteId }, run.signal)),
      ).rejects.toMatchObject(cancelled(false));
      expect(run.asked(/^POST .*\/deploys$/)).toHaveLength(1);
    }
  });

  it("is sure at once with files still to send, though Netlify never answers", async () => {
    const netlify = fakeNetlify();
    const asked = Promise.withResolvers<void>();
    const silent: typeof fetch = (input, init) => {
      if (!String(input).endsWith("/cancel")) return netlify.fetch(input, init);
      asked.resolve();
      return new Promise(() => undefined);
    };
    const { publisher, siteId } = await setUp({ fetch: silent }, netlify);
    const controller = new AbortController();
    const run = (async () => {
      for await (const event of publisher.publish(build(site), { siteId }, controller.signal)) {
        if (event.type === "uploading" && event.path === "index.html") controller.abort();
      }
    })();
    await expect(run).rejects.toMatchObject(cancelled(false));
    await asked.promise;
    expect(netlify.uploads()).not.toContain("index.html");
  });

  it("says it's finishing once everything is sent", async () => {
    const { publisher, siteId } = await setUp();
    const events = await collect(publisher.publish(build(site), { siteId }, signal()));
    expect(events.slice(-4).map(({ type }) => type)).toEqual([
      "uploading",
      "mayGoLive",
      "finishing",
      "published",
    ]);
  });
});

describe("a publish that fails once Netlify may have it all (#3178)", () => {
  /** How a publish of `files` ends, and what it told, with `before` making Netlify fail. */
  async function failing(
    before: (netlify: ReturnType<typeof fakeNetlify>) => void,
    { files = site, pollTimeoutMs = 60_000 }: { files?: typeof site; pollTimeoutMs?: number } = {},
  ) {
    const { netlify, publisher, siteId } = await setUp({ pollTimeoutMs });
    if (files !== site) await deployOf(publisher, siteId, site);
    before(netlify);
    const events: PublishEvent[] = [];
    const error = await outcomeOf(
      (async () => {
        for await (const event of publisher.publish(build(files), { siteId }, signal())) {
          events.push(event);
        }
      })(),
    );
    return { error, told: events.some(({ type }) => type === "mayGoLive") };
  }
  const LAST = /\/files\/index\.html$/;
  const POLL = /^\/deploys\/[^/]+$/;

  it("tells of it, by the deploy, just before the last file, or at once with none to send", async () => {
    const { netlify, publisher, siteId } = await setUp();
    const uploadsThen: number[] = [];
    const versions: (string | undefined)[] = [];
    for (let time = 0; time < 2; time++) {
      for await (const event of publisher.publish(build(site), { siteId }, signal())) {
        if (event.type === "mayGoLive") uploadsThen.push(netlify.uploads().length);
        if (event.type === "mayGoLive" || event.type === "published") versions.push(event.version);
      }
    }
    // Three of four sent; then, published again, the four from before and nothing new.
    expect(uploadsThen).toEqual([3, 4]);
    expect(versions[0]).toBe(versions[1]);
    expect(versions[2]).toBe(versions[3]);
    expect(versions[0]).not.toBe(versions[2]);
  });

  it.each([400, 401, 403, 404, 422])(
    "is sure when Netlify refuses the last file: %i",
    async (s) => {
      const { error, told } = await failing((netlify) => netlify.failNext("PUT", LAST, s));
      expect(error).toMatchObject({ name: "PublishError", unsure: false });
      expect(told).toBe(true);
    },
  );

  it("is unsure when that refusal follows a try nobody answered", async () => {
    for (const lost of ["network", 500] as const) {
      const { error } = await failing((netlify) => {
        netlify.failNext("PUT", LAST, lost);
        netlify.failNext("PUT", LAST, 422);
      });
      expect(error).toMatchObject({ code: "rejected", unsure: true });
    }
  });

  it.each(["network", 500] as const)("is unsure when the last file ends in %s", async (status) => {
    const { error } = await failing((n) => n.failNext("PUT", LAST, status, { times: 4 }));
    expect(error).toMatchObject({ unsure: true });
  });

  it("is sure of a file before the last, whatever becomes of it", async () => {
    const { error, told } = await failing((netlify) => {
      netlify.failNext("PUT", /about\.html$/, "network");
      netlify.failNext("PUT", /about\.html$/, 422);
    });
    expect(error).toMatchObject({ code: "rejected", unsure: false });
    expect(told).toBe(false);
  });

  it.each([
    ["network", "network"],
    [500, "failed"],
    [401, "unauthorized"],
    [429, "rate-limited"],
  ] as const)("is unsure when waiting for it ends in %s", async (status, code) => {
    const { error } = await failing((n) => n.failNext("GET", POLL, status, { times: 4 }));
    expect(error).toMatchObject({ code, unsure: true });
  });

  it("is unsure when Netlify takes too long", async () => {
    const { error } = await failing((n) => n.processing(1_000_000), { pollTimeoutMs: 5 });
    expect(error).toMatchObject({ code: "timeout", unsure: true });
  });

  it.each(["error", "canceled", "cancelled", "rejected"])(
    "is sure, and stops waiting, when the deploy ends as %s",
    async (state) => {
      const { error } = await failing((netlify) => netlify.processing(0, state));
      expect(error).toMatchObject({ code: "rejected", unsure: false });
    },
  );

  it("is sure when the deploy is gone", async () => {
    const { error } = await failing((netlify) => netlify.failNext("GET", POLL, 404));
    expect(error).toMatchObject({ code: "not-found", unsure: false });
  });

  it("says the same of a restore, told of just before it's asked for", async () => {
    for (const [status, unsure] of [
      ["network", true],
      [500, true],
      [422, false],
    ] as const) {
      const { netlify, publisher, siteId } = await setUp();
      const first = await deployOf(publisher, siteId, site);
      netlify.failNext("POST", /\/restore$/, status);
      const askedThen: number[] = [];
      const error = await outcomeOf(
        publisher.restore?.(first, { siteId }, signal(), () => {
          askedThen.push(netlify.requests.filter(({ path }) => path.endsWith("/restore")).length);
        }),
      );
      expect(error).toMatchObject({ unsure });
      expect(askedThen).toEqual([0]);
    }
  });

  it("tells of no restore of a deploy Netlify no longer has", async () => {
    const { publisher, siteId } = await setUp();
    const mayGoLive = vi.fn();
    expect(await publisher.restore?.("gone", { siteId }, signal(), mayGoLive)).toBeUndefined();
    expect(mayGoLive).not.toHaveBeenCalled();
  });
});

describe("deployStanding (#3178)", () => {
  /** A publish of the site that Netlify is still at work on, nobody waiting for it. */
  async function left() {
    const up = await setUp({ pollTimeoutMs: 1 });
    up.netlify.processing(1_000_000);
    let deployId = "";
    await outcomeOf(
      (async () => {
        const run = up.publisher.publish(build(site), { siteId: up.siteId }, signal());
        for await (const event of run) if (event.type === "mayGoLive") deployId = event.version;
      })(),
    );
    const sentAt = new Date();
    const standing = (more: { restored?: boolean; siteId?: string; now?: number } = {}) => {
      const { now, ...about } = more;
      const asked = { siteId: up.siteId, deployId, sentAt, ...about };
      return deployStanding(up.client, asked, now === undefined ? {} : { now });
    };
    return { ...up, deployId, sentAt, standing };
  }
  const at = expect.stringMatching(/^\d{4}-.*Z$/);

  it("is working, then live once the site serves it, and replaced once it serves another", async () => {
    const { netlify, siteId, standing } = await left();
    expect(await standing()).toEqual({ standing: "working" });
    netlify.finishDeploys();
    expect(await standing()).toEqual({ standing: "live", at });
    netlify.publishElsewhere(siteId);
    expect(await standing()).toEqual({ standing: "replaced", at });
    // A restored one had been live before: that says nothing of the restore.
    expect(await standing({ restored: true })).toEqual({ standing: "unknown" });
  });

  it("isn't known when it's ready, not served, and Netlify never says it was live", async () => {
    const { netlify, standing } = await left();
    netlify.finishDeploys("ready", { served: false });
    expect(await standing()).toEqual({ standing: "unknown" });
  });

  it.each(["error", "canceled", "cancelled", "rejected"])("has stopped as %s", async (state) => {
    const { netlify, standing } = await left();
    netlify.finishDeploys(state);
    expect(await standing()).toEqual({ standing: "stopped" });
  });

  it("has stopped when a file it waits for hasn't come in ten minutes", async () => {
    const { netlify, client, publisher, siteId } = await setUp();
    netlify.failNext("PUT", /index\.html$/, "network", { times: 4 });
    let deployId = "";
    await outcomeOf(
      (async () => {
        for await (const event of publisher.publish(build(site), { siteId }, signal())) {
          if (event.type === "mayGoLive") deployId = event.version;
        }
      })(),
    );
    const sentAt = new Date(0);
    const after = (minutes: number) =>
      deployStanding(client, { siteId, deployId, sentAt }, { now: minutes * 60_000 });
    expect(await after(9)).toEqual({ standing: "working" });
    expect(await after(11)).toEqual({ standing: "stopped" });
  });

  it("isn't known once the deploy has gone, or for another site's", async () => {
    const { netlify, deployId, standing } = await left();
    netlify.finishDeploys();
    expect(await standing({ siteId: "another" })).toEqual({ standing: "unknown" });
    netlify.dropDeploy(deployId);
    expect(await standing()).toEqual({ standing: "unknown" });
  });

  it("fails while Netlify can't be asked", async () => {
    const { netlify, standing } = await left();
    netlify.unreachable(true);
    await expect(standing()).rejects.toMatchObject({ code: "network" });
  });
});

describe("a restore cancelled (#3144)", () => {
  /** A restore of the site's first deploy, a newer one live, with Cancel pressed as given. */
  async function restoring(
    ...at: readonly [method: string, path: RegExp, when: "sent" | "done" | "lost" | "answered"]
  ) {
    const run = await cancelledAt(...at);
    const first = await deployOf(run.publisher, run.siteId, site);
    await deployOf(run.publisher, run.siteId, { ...site, "index.html": "<h1>New menu</h1>" });
    run.arm();
    const restore = () =>
      outcomeOf(run.publisher.restore?.(first, { siteId: run.siteId }, run.signal));
    return { ...run, restore, home: () => run.netlify.live(run.siteId, "index.html") };
  }
  const RESTORE = /\/restore$/;
  const restored = { type: "published", restored: true, url: "https://rosas-bakery.netlify.app" };

  it("restores nothing when it's cancelled before the restore is sent", async () => {
    const { restore, asked, home } = await restoring("GET", /\/deploys\/[^/]+$/, "answered");
    expect(await restore()).toMatchObject(cancelled(false));
    expect(asked(RESTORE)).toHaveLength(0);
    expect(home()).toBe("<h1>New menu</h1>");
  });

  it.each([
    ["as it's sent", "POST", RESTORE, "sent"],
    ["before its answer comes", "POST", RESTORE, "done"],
    ["as the site's address is read", "GET", /\/sites\/[^/]+$/, "done"],
  ] as const)("is live once the restore is sent: cancelled %s", async (_, method, path, when) => {
    const { restore, home } = await restoring(method, path, when);
    expect(await restore()).toMatchObject(restored);
    expect(home()).toBe(site["index.html"]);
  });

  it("is unsure when the restore's answer is lost, and sure when it's refused", async () => {
    const lost = await restoring("POST", RESTORE, "lost");
    expect(await lost.restore()).toMatchObject(cancelled(true));

    for (const status of [429, 404]) {
      const refused = await restoring("POST", RESTORE, "answered");
      refused.netlify.failNext("POST", RESTORE, status);
      expect(await refused.restore()).toMatchObject(cancelled(false));
      expect(refused.asked(RESTORE)).toHaveLength(1);
      expect(refused.home()).toBe("<h1>New menu</h1>");
    }
  });

  it("is live, at the restore's own address, though the site can't be read after it", async () => {
    const { netlify, publisher, siteId } = await setUp();
    const first = await deployOf(publisher, siteId, site);
    netlify.failNext("GET", /^\/sites\//, "network", { times: 4 });
    expect(await publisher.restore?.(first, { siteId }, signal())).toMatchObject(restored);
  });
});

describe("netlifyPublisher.restore (#70)", () => {
  it("puts an earlier deploy Netlify still keeps back live, sending nothing", async () => {
    const { netlify, publisher, siteId } = await setUp();
    const first = await deployOf(publisher, siteId, site);
    await deployOf(publisher, siteId, { ...site, "index.html": "<h1>New menu</h1>" });
    const sent = netlify.uploads().length;

    const restored = await publisher.restore?.(first, { siteId }, signal());

    expect(restored).toEqual({
      type: "published",
      url: "https://rosas-bakery.netlify.app",
      uploaded: 0,
      unchanged: 0,
      removed: 0,
      version: first,
      restored: true,
    });
    expect(netlify.live(siteId, "index.html")).toBe("<h1>Rosa's Bakery</h1>");
    expect(netlify.uploads()).toHaveLength(sent);
    // Netlify itself says it's the deploy the site serves.
    if (restored === undefined) throw new Error("not restored");
    expect(await publisher.verify?.(restored, { siteId }, signal())).toEqual({ status: "live" });
  });

  it("gives nothing for a deploy Netlify no longer keeps, or never made, restoring nothing", async () => {
    const { netlify, publisher, siteId } = await setUp();
    const first = await deployOf(publisher, siteId, site);
    await deployOf(publisher, siteId, { ...site, "index.html": "<h1>New menu</h1>" });
    netlify.dropDeploy(first);

    expect(await publisher.restore?.(first, { siteId }, signal())).toBeUndefined();
    expect(await publisher.restore?.("no-such-deploy", { siteId }, signal())).toBeUndefined();
    expect(netlify.live(siteId, "index.html")).toBe("<h1>New menu</h1>");
    expect(netlify.requests.some(({ path }) => path.endsWith("/restore"))).toBe(false);
  });

  it("gives nothing for another site's deploy, or one that isn't ready (#3145)", async () => {
    const { netlify, client, publisher, siteId } = await setUp();
    const other = await client.createSite("the-other-shop");
    const theirs = await deployOf(publisher, other.id, site);
    const waiting = await client.createDeploy(siteId, { "/a.txt": "not-sent" });

    expect(await publisher.restore?.(theirs, { siteId }, signal())).toBeUndefined();
    expect(await publisher.restore?.(waiting.id, { siteId }, signal())).toBeUndefined();
    expect(netlify.requests.some(({ path }) => path.endsWith("/restore"))).toBe(false);
  });

  it.each([401, 403])("gives nothing for a deploy this account may not see: %i", async (status) => {
    const { netlify, publisher, siteId } = await setUp();
    const first = await deployOf(publisher, siteId, site);

    netlify.failNext("GET", /^\/deploys\//, status);
    expect(await publisher.restore?.(first, { siteId }, signal())).toBeUndefined();
    expect(netlify.requests.some(({ path }) => path.endsWith("/restore"))).toBe(false);
  });

  it("fails, never building again, when Netlify can't say whether it has it (#3145)", async () => {
    const { netlify, publisher, siteId } = await setUp();
    const first = await deployOf(publisher, siteId, site);
    const restoring = () => publisher.restore?.(first, { siteId }, signal());

    // The sign-in itself is refused, for the site too.
    netlify.failNext("GET", /^\/deploys\//, 401);
    netlify.failNext("GET", /^\/sites\//, 401);
    await expect(restoring()).rejects.toMatchObject({ code: "unauthorized" });
    netlify.failNext("GET", /^\/deploys\//, "network", { times: 4 });
    await expect(restoring()).rejects.toMatchObject({ code: "network" });
    // Answering again, it's restored.
    await expect(restoring()).resolves.toMatchObject({ restored: true });
  });
});

describe("netlifySiteAccess (4.4b's warning, #70)", () => {
  /** A Netlify site, and its own address answering `answer` (or failing, or never answering). */
  async function siteAnswering(answer: Response | "fails" | "hangs") {
    const netlify = fakeNetlify();
    const client = netlifyClient({ token: FAKE_TOKEN, fetch: netlify.fetch, retryBaseMs: 1 });
    const { id: siteId } = await client.createSite("rosas-bakery");
    const asked: { url: string; redirect: RequestInit["redirect"] }[] = [];
    const fetchSite: typeof fetch = async (input, init) => {
      asked.push({ url: String(input), redirect: init?.redirect });
      if (answer === "fails") throw new TypeError("fetch failed");
      if (answer === "hangs") {
        return new Promise((_resolve, reject) =>
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason)),
        );
      }
      return answer;
    };
    return { client, siteId, asked, options: { fetchSite, timeoutMs: 50 } };
  }
  const redirect = (location: string) =>
    new Response(null, { status: 302, headers: { Location: location } });

  it("is protected when visitors are sent to Netlify's login, asking the site's own address", async () => {
    const { client, siteId, asked, options } = await siteAnswering(
      redirect("https://app.netlify.com/edge-access/rosas?redirect=%2F"),
    );

    expect(await netlifySiteAccess(client, siteId, options)).toBe("protected");
    // Netlify's record of the site names the address; the redirect isn't followed.
    expect(asked).toEqual([{ url: "https://rosas-bakery.netlify.app", redirect: "manual" }]);
  });

  it("is public for the site itself, or a redirect anywhere else", async () => {
    for (const answer of [
      new Response("<h1>Rosa's Bakery</h1>", { status: 200 }),
      new Response(null, { status: 404 }),
      redirect("https://www.rosasbakery.co.uk/"),
      redirect("https://app.netlify.com/login"),
      redirect("https://evil.example/edge-access/x"),
      new Response(null, { status: 301 }),
    ]) {
      const { client, siteId, options } = await siteAnswering(answer);
      expect(await netlifySiteAccess(client, siteId, options)).toBe("public");
    }
  });

  it("fails, naming no address, when the site can't be asked or doesn't answer in time", async () => {
    const failing = await siteAnswering("fails");
    const error = await netlifySiteAccess(failing.client, failing.siteId, failing.options).catch(
      (e: unknown) => e,
    );
    expect(error).toMatchObject({ code: "network" });
    expect(String((error as Error).message)).not.toContain("netlify.app");

    const hanging = await siteAnswering("hangs");
    await expect(
      netlifySiteAccess(hanging.client, hanging.siteId, hanging.options),
    ).rejects.toMatchObject({
      code: "timeout",
    });
    // A site Netlify doesn't know: as its API says.
    await expect(
      netlifySiteAccess(failing.client, "00000000-0000-4000-8000-0000000000ff", failing.options),
    ).rejects.toMatchObject({ code: "not-found" });
  });
});

describe("netlifyPublisher.test", () => {
  it("passes for a site the token can reach", async () => {
    const { publisher, siteId } = await setUp();

    await expect(publisher.test({ siteId })).resolves.toEqual({ ok: true });
  });

  it("reports a missing site or a refused token", async () => {
    const netlify = fakeNetlify();

    await expect(
      netlifyPublisher({ token: FAKE_TOKEN, fetch: netlify.fetch }).test({ siteId: "gone" }),
    ).resolves.toEqual({ ok: false, code: "not-found" });
    await expect(
      netlifyPublisher({ token: "wrong", fetch: netlify.fetch }).test({ siteId: "gone" }),
    ).resolves.toEqual({ ok: false, code: "unauthorized" });
  });

  it("reports an unreachable Netlify as a network problem", async () => {
    const offline: typeof fetch = () => Promise.reject(new TypeError("fetch failed"));

    await expect(
      netlifyPublisher({ token: FAKE_TOKEN, fetch: offline, retryBaseMs: 1 }).test({ siteId: "s" }),
    ).resolves.toEqual({
      ok: false,
      code: "network",
    });
  });
});

describe("netlifyClient", () => {
  it("lists sites and the signed-in user", async () => {
    const { client } = await setUp();

    await expect(client.currentUser()).resolves.toEqual({ id: "user-1" });
    await expect(client.listSites()).resolves.toEqual([
      expect.objectContaining({
        name: "rosas-bakery",
        ssl_url: "https://rosas-bakery.netlify.app",
      }),
    ]);
  });

  /** A Netlify that answers its list of sites with `pageOf`, and every request it was sent. */
  const listing = (pageOf: (page: number) => Response) => {
    const asked: { url: string; token: string | null }[] = [];
    const client = netlifyClient({
      token: FAKE_TOKEN,
      retryBaseMs: 1,
      fetch: async (input, init) => {
        const url = String(input);
        asked.push({ url, token: new Headers(init?.headers).get("Authorization") });
        return pageOf(Number(new URL(url).searchParams.get("page")));
      },
    });
    return { client, asked };
  };
  const NEXT = { Link: '<https://elsewhere.example/sites?page=2>; rel="next"' };
  const sitesPage = (names: readonly string[], headers: Record<string, string> = {}) =>
    Response.json(
      names.map((name) => ({ id: name, name })),
      { headers },
    );

  it("lists every site of an account that has more than 100 (#3145)", async () => {
    const { netlify, client } = await setUp();
    for (let made = 1; made < 201; made++) await client.createSite(`shop-${made}`);
    netlify.requests.length = 0;

    const names = (await client.listSites()).map(({ name }) => name);

    expect(names).toHaveLength(201);
    expect(names.at(-1)).toBe("shop-200");
    expect(netlify.requests).toHaveLength(3);
  });

  it("asks Netlify alone for the next page, whatever address its answer names (#3145)", async () => {
    // "a" moved to the second page as the first was read.
    const { client, asked } = listing((page) =>
      page === 1 ? sitesPage(["a", "b"], NEXT) : sitesPage(["a", "c"], { Link: '<x>; rel="prev"' }),
    );

    expect((await client.listSites()).map(({ name }) => name)).toEqual(["a", "b", "c"]);
    expect(asked.map(({ url }) => new URL(url).origin)).toEqual([
      "https://api.netlify.com",
      "https://api.netlify.com",
    ]);
  });

  it("gives no part of a list whose next page fails (#3145)", async () => {
    const { client } = listing((page) =>
      page === 1 ? sitesPage(["a"], NEXT) : new Response("{}", { status: 401 }),
    );

    await expect(client.listSites()).rejects.toMatchObject({ code: "unauthorized" });
  });

  it("gives up on a list that never ends (#3145)", async () => {
    const { client, asked } = listing((page) => sitesPage([`site-${page}`], NEXT));

    await expect(client.listSites()).rejects.toMatchObject({ code: "failed" });
    expect(asked).toHaveLength(100);
  });

  describe("with a time limit, for a call somebody waits for (#3138)", () => {
    /** Takes the connection and never answers, until the call is given up. */
    const silent: typeof fetch = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });

    it("fails as a timeout when Netlify never answers", async () => {
      const client = netlifyClient({ token: FAKE_TOKEN, fetch: silent, timeLimitMs: 20 });

      for (const call of [
        client.currentUser(),
        client.listSites(),
        client.getSite("s"),
        client.getDeploy("d"),
        client.createSite("shop"),
      ]) {
        await expect(call).rejects.toMatchObject({ code: "timeout" });
      }
    });

    it("gives every page of a list the one limit", async () => {
      let answered = 0;
      const slow: typeof fetch = async (input, init) => {
        if (answered++ < 2) return sitesPage(["a"], NEXT);
        return silent(input, init);
      };
      const client = netlifyClient({ token: FAKE_TOKEN, fetch: slow, timeLimitMs: 50 });

      await expect(client.listSites()).rejects.toMatchObject({ code: "timeout" });
      expect(answered).toBe(3);
    });

    it("ends at once when Netlify asks for a longer wait than is left, saying so", async () => {
      const netlify = fakeNetlify();
      const client = netlifyClient({
        token: FAKE_TOKEN,
        fetch: netlify.fetch,
        timeLimitMs: 5_000,
      });
      netlify.failNext("GET", /^\/user$/, 429, { headers: { "Retry-After": "60" } });

      // One that waited until its limit ran out would say `timeout`.
      await expect(client.currentUser()).rejects.toMatchObject({ code: "rate-limited" });
    });

    it("is cancelled, not timed out, when the person stops it", async () => {
      const client = netlifyClient({ token: FAKE_TOKEN, fetch: silent, timeLimitMs: 5_000 });
      const stop = new AbortController();
      const call = client.currentUser(stop.signal);
      stop.abort();

      await expect(call).rejects.toMatchObject({ code: "cancelled" });
    });

    it("has none for a publish, whose requests are never given up on", async () => {
      const signals: unknown[] = [];
      const watching: typeof fetch = async (_input, init) => {
        signals.push(init?.signal);
        return Response.json({ id: "u" });
      };
      await netlifyClient({ token: FAKE_TOKEN, fetch: watching }).currentUser();
      expect(signals).toEqual([undefined]);
    });
  });

  it("checks through Netlify that the deploy just made is the one the site serves (#600 review)", async () => {
    const { netlify, client, publisher, siteId } = await setUp();
    const last = async (files: Record<string, string>) => {
      const event = (await collect(publisher.publish(build(files), { siteId }, signal()))).at(-1);
      if (event?.type !== "published") throw new Error("not published");
      return event;
    };
    const first = await last(site);
    const second = await last({ ...site, "about.html": "<h1>About us, again</h1>" });

    expect(second.version).toBeDefined();
    expect(await publisher.verify?.(second, { siteId }, signal())).toEqual({ status: "live" });
    // Another deploy published since: the one just made isn't what the site serves.
    await client.restoreDeploy(siteId, first.version ?? "");
    expect(await publisher.verify?.(second, { siteId }, signal())).toEqual({
      status: "different",
    });
    // Netlify not answering, whatever the retries.
    netlify.failNext("GET", /^\/sites\//, "network", { times: 20 });
    expect(await publisher.verify?.(second, { siteId }, signal())).toEqual({
      status: "unreachable",
    });
  });

  it("restores an earlier deploy", async () => {
    const { netlify, client, publisher, siteId } = await setUp();
    const [first] = (await collect(publisher.publish(build(site), { siteId }, signal()))).slice(-1);
    await collect(
      publisher.publish(build({ ...site, "index.html": "<h1>New</h1>" }), { siteId }, signal()),
    );

    const version = first?.type === "published" ? first.version : undefined;
    const restored = await client.restoreDeploy(siteId, version ?? "");

    expect(restored.state).toBe("current");
    expect(netlify.live(siteId, "index.html")).toBe(site["index.html"]);
  });

  it("lists the forms Netlify detected", async () => {
    const { client, publisher, siteId } = await setUp();
    const contact = '<form name="contact" method="POST" data-netlify="true"></form>';
    await collect(
      publisher.publish(build({ ...site, "contact.html": contact }), { siteId }, signal()),
    );

    await expect(client.listForms(siteId)).resolves.toEqual([
      { id: "form-contact", name: "contact", paths: ["/contact.html"] },
    ]);
  });

  it("creates sites with form detection on, which Netlify Forms need (4.2, ADR 0006 decision 6)", async () => {
    const netlify = fakeNetlify();
    const options = { token: FAKE_TOKEN, fetch: netlify.fetch };
    const sent: unknown[] = [];
    const watching: typeof fetch = async (input, init) => {
      if (init?.method === "POST" && String(input).endsWith("/sites")) {
        sent.push(JSON.parse(String(init.body)));
      }
      return netlify.fetch(input, init);
    };

    await netlifyClient({ ...options, fetch: watching }).createSite("rosas-bakery");

    expect(sent).toEqual([
      { name: "rosas-bakery", processing_settings: { ignore_html_forms: false } },
    ]);
  });

  it("still creates the site when Netlify refuses the form detection field (ADR 0006 decision 6)", async () => {
    const netlify = fakeNetlify();
    const sent: unknown[] = [];
    const watching: typeof fetch = async (input, init) => {
      if (init?.method === "POST" && String(input).endsWith("/sites")) {
        sent.push(JSON.parse(String(init.body)));
      }
      return netlify.fetch(input, init);
    };
    netlify.failNext("POST", /^\/sites$/, 422);

    const site = await netlifyClient({ token: FAKE_TOKEN, fetch: watching }).createSite("rosas");

    expect(site.name).toBe("rosas");
    expect(sent).toEqual([
      { name: "rosas", processing_settings: { ignore_html_forms: false } },
      { name: "rosas" },
    ]);
    // Any other failure isn't tried again without it.
    netlify.failNext("POST", /^\/sites$/, 401);
    await expect(
      netlifyClient({ token: FAKE_TOKEN, fetch: watching }).createSite(),
    ).rejects.toMatchObject({ code: "unauthorized" });
    expect(sent).toHaveLength(3);
  });

  it("rejects a response it does not understand", async () => {
    const odd: typeof fetch = async () => new Response(JSON.stringify({ unexpected: true }));

    await expect(
      netlifyClient({ token: FAKE_TOKEN, fetch: odd }).getSite("s"),
    ).rejects.toMatchObject({
      code: "failed",
      message: "Netlify sent an unexpected response to GET /sites/s",
    });
  });

  it("rejects a response that is not JSON", async () => {
    const html: typeof fetch = async () => new Response("<html>maintenance</html>");

    await expect(
      netlifyClient({ token: FAKE_TOKEN, fetch: html }).currentUser(),
    ).rejects.toMatchObject({
      code: "failed",
    });
  });
});
