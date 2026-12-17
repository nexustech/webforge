import { DEFAULT_THEME, type SiteSnapshot } from "@webforge/model";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PreviewJob, PreviewOutcome } from "../shared/export-worker-protocol.js";
import { previewChannels } from "../shared/ipc/preview.js";
import type { SiteContent } from "../shared/ipc/site.js";
import { fakeIpc, trustedSender } from "./fake-ipc.test-helper.js";
import { IPC_FAILED } from "./ipc.js";
import type { PreviewBuilder } from "./preview-builder.js";
import {
  createPreview,
  type PageSaves,
  type Preview,
  type PreviewDeps,
  previewFeature,
  savePage,
} from "./preview-ipc.js";
import type { PreviewBuild, PreviewServer } from "./preview-server.js";

/** The site as the renderer sends it, named `name`. */
const site = (name: string): SiteContent => ({
  snapshot: {
    name,
    language: "en",
    theme: DEFAULT_THEME,
    layout: { header: [], footer: [] },
    pages: [
      { id: "home", path: "index", title: "Home", doc: { root: { props: {} }, content: [] } },
    ],
    media: [],
  },
  media: [],
  documents: [],
});

const BASE = "/0123456789abcdef0123456789abcdef/";
/** The phone's own base, a secret apart from this computer's (S9). */
const PHONE_BASE = "/fedcba9876543210fedcba9876543210/";

afterEach(() => {
  vi.useRealTimers();
});

/** Page saves that are never asked for. */
const PAGE_SAVES: PageSaves = {
  chooseFile: async () => undefined,
  capture: async () => ({ data: new Uint8Array(), cut: false }),
  write: async () => undefined,
};

/** The opening of the site the window was loaded for, and the one a hand-off opens (#663). */
const SITE_A = "11111111-1111-4111-8111-111111111111";
const SITE_B = "22222222-2222-4222-8222-222222222222";

/** A preview over a fake server and builder, recording what they were asked. */
function previewOf(overrides: Partial<PreviewDeps> = {}) {
  const watchers: (() => void)[] = [];
  const phoneStoppedListeners: (() => void)[] = [];
  let watching = 0;
  const server = {
    base: BASE,
    phoneBase: () => PHONE_BASE,
    onPhoneStopped: (listener: () => void) => phoneStoppedListeners.push(listener),
    listen: vi.fn(async (scope: "local" | "network", _host?: string) =>
      scope === "local" ? 5001 : 5002,
    ),
    stop: vi.fn(async (_scope: "local" | "network") => undefined),
    update: vi.fn((_build: PreviewBuild) => undefined),
    showVersion: vi.fn((_build: PreviewBuild) => undefined),
    showCapture: vi.fn((_build: PreviewBuild | undefined) => undefined),
    show: vi.fn((_page: string) => undefined),
    watching: () => watching,
    onWatch: (listener: () => void) => watchers.push(listener),
    failed: vi.fn(() => undefined),
    close: vi.fn(async () => undefined),
  } satisfies PreviewServer;
  let onBuilt: (outcome: PreviewOutcome) => void = () => undefined;
  // The builder's way to the site's Media, and the opening that is open now.
  let readMedia: Parameters<PreviewDeps["startBuilder"]>[1] = async () => undefined;
  const opened = { sessionId: SITE_A as string | undefined };
  const media = vi.fn(async (_sessionId: string, _hash: string) => undefined);
  const builder = {
    request: vi.fn((_job: PreviewJob) => undefined),
    close: vi.fn(() => undefined),
  } satisfies PreviewBuilder;
  const deps: PreviewDeps = {
    startServer: vi.fn(() => server),
    startBuilder: vi.fn((built, read) => {
      onBuilt = built;
      readMedia = read;
      return builder;
    }),
    site: (sessionId) => ({
      staleReason: () =>
        opened.sessionId === undefined
          ? "no-site"
          : opened.sessionId === sessionId
            ? undefined
            : "stale-session",
      readMedia: (hash) => media(sessionId, hash),
    }),
    jobFor: async (snapshot: SiteSnapshot) => ({
      type: "preview",
      snapshot,
      fonts: [],
      families: [],
    }),
    openInBrowser: vi.fn(async () => true),
    networkAddress: () => "192.168.1.23",
    hasAddress: () => true,
    phoneStopped: vi.fn(() => undefined),
    ...overrides,
  };
  const built = () => builder.request.mock.calls.map(([job]) => job.snapshot.name);
  return {
    preview: createPreview(deps),
    deps,
    server,
    builder,
    built,
    watch: () => {
      watching++;
      for (const watcher of watchers) watcher();
    },
    finish: (outcome: PreviewOutcome) => onBuilt(outcome),
    /** The server stops the phone's listener by itself, unused. */
    idle: () => {
      for (const listener of phoneStoppedListeners) listener();
    },
    /** What the builder asks for: a file's bytes, from the site the preview was started for. */
    read: (hash: string) => readMedia(hash),
    opened,
    media,
  };
}

describe("createPreview (3.2)", () => {
  it("builds with the Media of the opening it was started for (#663)", async () => {
    const { preview, read, media } = previewOf();
    await preview.open(SITE_A, site("Bakery"), "index.html");

    await read("a".repeat(64));
    expect(media).toHaveBeenCalledWith(SITE_A, "a".repeat(64));
  });

  it("changes nothing for an opening a hand-off has replaced (#663)", async () => {
    const { preview, built, opened, deps } = previewOf();
    await preview.open(SITE_A, site("Bakery"), "index.html");
    opened.sessionId = SITE_B;

    expect(await preview.open(SITE_A, site("Old"), "index.html")).toBe("failed");
    await preview.update(SITE_A, site("Old"));
    expect(await preview.phone(SITE_A, site("Old"), "index.html")).toEqual({ status: "offline" });
    expect(built()).toEqual(["Bakery"]);
    expect(deps.openInBrowser).toHaveBeenCalledOnce();
  });

  it("starts afresh for the next opening, never with the last one's Media (#663)", async () => {
    const { preview, server, builder, opened, deps, read, media } = previewOf();
    await preview.open(SITE_A, site("Bakery"), "index.html");
    opened.sessionId = SITE_B;
    // An update for the next opening, before it has opened the preview, builds nothing.
    await preview.update(SITE_B, site("Salon"));
    expect(builder.request).toHaveBeenCalledOnce();

    expect(await preview.open(SITE_B, site("Salon"), "index.html")).toBe("opened");
    expect(builder.close).toHaveBeenCalledOnce();
    expect(server.close).toHaveBeenCalledOnce();
    expect(deps.startBuilder).toHaveBeenCalledTimes(2);
    await read("b".repeat(64));
    expect(media).toHaveBeenLastCalledWith(SITE_B, "b".repeat(64));
  });

  it("starts on this computer, builds the site and opens it at the page shown", async () => {
    const { preview, deps, server, built } = previewOf();

    expect(await preview.open(SITE_A, site("Bakery"), "services/our cakes.html")).toBe("opened");

    expect(server.listen).toHaveBeenCalledWith("local", undefined);
    expect(built()).toEqual(["Bakery"]);
    expect(deps.openInBrowser).toHaveBeenCalledWith(
      `http://127.0.0.1:5001${BASE}services/our%20cakes.html`,
    );
    // Opened again: the same server, nothing new to build.
    await preview.open(SITE_A, site("Bakery"), "index.html");
    expect(deps.startServer).toHaveBeenCalledOnce();
  });

  it("tells who asked the address of the page it opens next, for that opening only (#1255)", async () => {
    const { preview, deps } = previewOf();

    // Asked before the open the Preview command starts, as the window asks.
    const next = preview.nextOpened(SITE_A);
    const other = preview.nextOpened(SITE_B, 50);
    await preview.open(SITE_A, site("Bakery"), "index.html");

    expect(await next).toBe(`http://127.0.0.1:5001${BASE}index.html`);
    expect(await other).toBeNull();
    // One that doesn't open is told so, as is one nothing opens for in time.
    vi.mocked(deps.openInBrowser).mockResolvedValueOnce(false);
    const failed = preview.nextOpened(SITE_A);
    await preview.open(SITE_A, site("Bakery"), "index.html");
    expect(await failed).toBeNull();
    expect(await preview.nextOpened(SITE_A, 10)).toBeNull();
    // No open follows (the code question declined): told at once, not after the minute.
    const declined = preview.nextOpened(SITE_A);
    preview.cancelNext(SITE_A);
    expect(await declined).toBeNull();
  });

  it("previews a version apart: built once by a builder of its own, under its own path (4.6)", async () => {
    const { preview, deps, server, builder, finish } = previewOf();

    const opening = preview.openVersion(SITE_A, site("Before"), "services/about.html");
    await vi.waitFor(() => expect(builder.request).toHaveBeenCalledOnce());
    const build: PreviewOutcome = { type: "previewed", full: true, changed: [], removed: [] };
    finish(build);

    expect(await opening).toBe("opened");
    // The live preview's builder, and the version's, which closes once it has built.
    expect(deps.startBuilder).toHaveBeenCalledTimes(2);
    expect(builder.close).toHaveBeenCalledOnce();
    expect(server.showVersion).toHaveBeenCalledWith(build);
    expect(server.update).not.toHaveBeenCalled();
    expect(deps.openInBrowser).toHaveBeenCalledWith(
      `http://127.0.0.1:5001${BASE}__webforge/version/services/about.html`,
    );
  });

  it("draws a page of the site as it is now, built once apart, then takes it away (5.22)", async () => {
    const { preview, deps, server, builder, finish } = previewOf();
    const draw = vi.fn(async (url: string) => {
      // Served while it's drawn.
      expect(server.showCapture).toHaveBeenLastCalledWith(build);
      return url;
    });
    const build: PreviewOutcome = { type: "previewed", full: true, changed: [], removed: [] };

    const drawing = preview.render(SITE_A, site("Now"), "services/about.html", draw);
    await vi.waitFor(() => expect(builder.request).toHaveBeenCalledOnce());
    finish(build);

    expect(await drawing).toBe(
      `http://127.0.0.1:5001${BASE}__webforge/capture/services/about.html`,
    );
    expect(builder.request.mock.calls[0]?.[0].snapshot.name).toBe("Now");
    expect(server.showCapture).toHaveBeenLastCalledWith(undefined);
    expect(server.update).not.toHaveBeenCalled();
    expect(deps.openInBrowser).not.toHaveBeenCalled();
    // No preview was open: what the drawing started stops with it, its own build's builder and
    // the preview's (#1561).
    expect(builder.close).toHaveBeenCalledTimes(2);
    expect(server.close).toHaveBeenCalledOnce();
  });

  it("leaves a preview open before a drawing, or opened while it draws, running (#1561)", async () => {
    const build: PreviewOutcome = { type: "previewed", full: true, changed: [], removed: [] };
    const draw = vi.fn(async () => "drawn");

    const before = previewOf();
    await before.preview.open(SITE_A, site("Bakery"), "index.html");
    const drawn = before.preview.render(SITE_A, site("Now"), "index.html", draw);
    // The preview's own build, then the drawing's.
    await vi.waitFor(() => expect(before.builder.request).toHaveBeenCalledTimes(2));
    before.finish(build);
    expect(await drawn).toBe("drawn");
    expect(before.server.close).not.toHaveBeenCalled();

    const during = previewOf();
    const drawing = during.preview.render(SITE_A, site("Now"), "index.html", draw);
    await vi.waitFor(() => expect(during.builder.request).toHaveBeenCalledOnce());
    await during.preview.open(SITE_A, site("Bakery"), "index.html");
    during.finish(build);
    expect(await drawing).toBe("drawn");
    expect(during.server.close).not.toHaveBeenCalled();
  });

  it("draws nothing whose build failed, nor for another opening, and takes it away after a failed drawing (5.22)", async () => {
    const { preview, server, builder, finish, opened } = previewOf();
    const draw = vi.fn(async () => "drawn");
    const failing = preview.render(SITE_A, site("Now"), "index.html", draw);
    await vi.waitFor(() => expect(builder.request).toHaveBeenCalledOnce());
    finish({ type: "preview-failed", detail: "missing-font" });
    expect(await failing).toBeUndefined();
    expect(draw).not.toHaveBeenCalled();

    const throwing = preview.render(SITE_A, site("Now"), "index.html", async () => {
      throw new Error("No window");
    });
    await vi.waitFor(() => expect(builder.request).toHaveBeenCalledTimes(2));
    finish({ type: "previewed", full: true, changed: [], removed: [] });
    expect(await throwing).toBeUndefined();
    expect(server.showCapture).toHaveBeenLastCalledWith(undefined);

    opened.sessionId = SITE_B;
    expect(await preview.render(SITE_A, site("Now"), "index.html", draw)).toBeUndefined();
    expect(draw).not.toHaveBeenCalled();
  });

  it("gives up on a page that takes too long to build, closing its builder, and draws the next (5.22)", async () => {
    const { preview, builder, finish } = previewOf({ renderMs: 200 });
    const draw = vi.fn(async () => "drawn");

    // Its build never answers: its builder closes, and the preview it started stops.
    expect(await preview.render(SITE_A, site("Now"), "index.html", draw)).toBeUndefined();
    expect(builder.close).toHaveBeenCalledTimes(2);
    expect(draw).not.toHaveBeenCalled();

    // The next isn't held behind it.
    const next = preview.render(SITE_A, site("Next"), "index.html", draw);
    await vi.waitFor(() => expect(builder.request).toHaveBeenCalledTimes(2));
    finish({ type: "previewed", full: true, changed: [], removed: [] });
    expect(await next).toBe("drawn");
  });

  it("previews no version whose build failed, nor one for another opening", async () => {
    const { preview, deps, server, builder, finish, opened } = previewOf();
    const opening = preview.openVersion(SITE_A, site("Before"), "index.html");
    await vi.waitFor(() => expect(builder.request).toHaveBeenCalledOnce());
    finish({ type: "preview-failed", detail: "missing-font" });

    expect(await opening).toBe("failed");
    expect(server.showVersion).not.toHaveBeenCalled();

    // Closed while it built: its stopped server isn't started again.
    const closing = preview.openVersion(SITE_A, site("Before"), "index.html");
    await vi.waitFor(() => expect(builder.request).toHaveBeenCalledTimes(2));
    await preview.close();
    finish({ type: "previewed", full: true, changed: [], removed: [] });
    expect(await closing).toBe("failed");
    expect(server.showVersion).not.toHaveBeenCalled();

    opened.sessionId = SITE_B;
    expect(await preview.openVersion(SITE_A, site("Before"), "index.html")).toBe("failed");
    expect(deps.openInBrowser).not.toHaveBeenCalled();
  });

  it("says so when the browser couldn't open, or the server couldn't start", async () => {
    expect(
      await previewOf({ openInBrowser: async () => false }).preview.open(
        SITE_A,
        site("A"),
        "index.html",
      ),
    ).toBe("failed");
    const broken = previewOf();
    broken.server.listen.mockRejectedValueOnce(
      Object.assign(new Error("in use"), { code: "EADDRINUSE" }),
    );
    expect(await broken.preview.open(SITE_A, site("A"), "index.html")).toBe("failed");
  });

  it("builds the latest site only while a browser shows it", async () => {
    const { preview, built, watch } = previewOf();
    // Nothing to do before it's opened.
    await preview.update(SITE_A, site("Before"));
    expect(built()).toEqual([]);

    await preview.open(SITE_A, site("One"), "index.html");
    // Nobody watching yet: kept for later.
    await preview.update(SITE_A, site("Two"));
    await preview.update(SITE_A, site("Three"));
    expect(built()).toEqual(["One"]);

    // A browser starts watching: the latest is built, once.
    watch();
    watch();
    expect(built()).toEqual(["One", "Three"]);
    await preview.update(SITE_A, site("Four"));
    expect(built()).toEqual(["One", "Three", "Four"]);
  });

  it("never lets a site whose fonts took longer replace a later one", async () => {
    let release: () => void = () => undefined;
    const slow = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { preview, built, watch } = previewOf({
      jobFor: async (snapshot) => {
        if (snapshot.name === "Slow") await slow;
        return { type: "preview", snapshot, fonts: [], families: [] };
      },
    });
    await preview.open(SITE_A, site("One"), "index.html");
    watch();

    const late = preview.update(SITE_A, site("Slow"));
    await preview.update(SITE_A, site("Fast"));
    release();
    await late;

    expect(built()).toEqual(["One", "Fast"]);
  });

  it("serves each build, and follows the editor to the page shown", async () => {
    const { preview, server, finish } = previewOf();
    await preview.open(SITE_A, site("One"), "index.html");
    const build: PreviewBuild = { type: "previewed", full: true, changed: [], removed: [] };

    finish(build);
    finish({ type: "preview-failed", detail: "missing-font" });
    preview.show("about.html");

    expect(server.update.mock.calls).toEqual([[build]]);
    // A failed build answers the pages waiting for the first one at once.
    expect(server.failed).toHaveBeenCalledOnce();
    expect(server.show).toHaveBeenCalledWith("about.html");
  });

  it("gives a phone its address on the network, or says there's no network", async () => {
    const { preview, server, built } = previewOf();
    expect(await preview.phone(SITE_A, site("Bakery"), "about.html")).toEqual({
      status: "ready",
      url: `http://192.168.1.23:5002${PHONE_BASE}about.html`,
    });
    // On the one address chosen, never every network the computer is on.
    expect(server.listen).toHaveBeenCalledWith("network", "192.168.1.23");
    expect(built()).toEqual(["Bakery"]);

    // Stop Phone Preview stops that listener only.
    await preview.stopPhone();
    expect(server.stop).toHaveBeenCalledExactlyOnceWith("network");

    const offline = previewOf({ networkAddress: () => undefined });
    expect(await offline.preview.phone(SITE_A, site("Bakery"), "index.html")).toEqual({
      status: "offline",
    });
    expect(offline.server.listen).not.toHaveBeenCalled();
  });

  it("tells the window when the phone's listener stops by itself: unused, or off its network (S9)", async () => {
    vi.useFakeTimers();
    let connected = true;
    const { preview, server, deps, idle } = previewOf({ hasAddress: () => connected });
    await preview.phone(SITE_A, site("Bakery"), "index.html");
    // Unused for a while: the server stopped it.
    idle();
    expect(deps.phoneStopped).toHaveBeenCalledTimes(1);

    // The computer leaves the Wi-Fi: its listener stops within a few seconds.
    await preview.phone(SITE_A, site("Bakery"), "index.html");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(server.stop).not.toHaveBeenCalled();
    connected = false;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(server.stop).toHaveBeenCalledExactlyOnceWith("network");
    expect(deps.phoneStopped).toHaveBeenCalledTimes(2);
    // And it isn't checked for any more.
    await vi.advanceTimersByTimeAsync(20_000);
    expect(server.stop).toHaveBeenCalledTimes(1);

    // Stopped by the person: nothing more is checked either.
    connected = true;
    await preview.phone(SITE_A, site("Bakery"), "index.html");
    await preview.stopPhone();
    connected = false;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(server.stop).toHaveBeenCalledTimes(2);
    expect(deps.phoneStopped).toHaveBeenCalledTimes(2);
  });

  it("keeps watching a phone listener started while the last one was closing (S9)", async () => {
    vi.useFakeTimers();
    let connected = true;
    const { preview, server, deps } = previewOf({ hasAddress: () => connected });
    await preview.phone(SITE_A, site("Bakery"), "index.html");
    // Off the Wi-Fi: the window is told at once, while the listener is still closing.
    let closed: () => void = () => undefined;
    server.stop.mockImplementationOnce(
      () =>
        new Promise<undefined>((resolve) => {
          closed = () => resolve(undefined);
        }),
    );
    connected = false;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(deps.phoneStopped).toHaveBeenCalledOnce();

    // Back on, and the person asks again before that close is done.
    connected = true;
    await preview.phone(SITE_A, site("Bakery"), "index.html");
    closed();
    await vi.advanceTimersByTimeAsync(0);
    expect(deps.phoneStopped).toHaveBeenCalledOnce();

    // The new listener has its own check.
    connected = false;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(server.stop).toHaveBeenCalledTimes(2);
    expect(deps.phoneStopped).toHaveBeenCalledTimes(2);
  });

  it("stops the server and the builder when closed; the next open starts afresh", async () => {
    const { preview, deps, server, builder, built } = previewOf();
    await preview.open(SITE_A, site("One"), "index.html");

    await preview.close();
    expect(builder.close).toHaveBeenCalled();
    expect(server.close).toHaveBeenCalled();
    await preview.update(SITE_A, site("Two"));
    expect(built()).toEqual(["One"]);

    await preview.open(SITE_A, site("Three"), "index.html");
    expect(deps.startServer).toHaveBeenCalledTimes(2);
  });

  it("closes the phone's check, then the builder, then the server, once; the rest wait on (#2511)", async () => {
    vi.useFakeTimers();
    let connected = true;
    const { preview, deps, server, builder } = previewOf({ hasAddress: () => connected });
    const order: string[] = [];
    builder.close.mockImplementation(() => {
      order.push("builder");
    });
    server.close.mockImplementation(async () => {
      order.push("server");
    });
    await preview.phone(SITE_A, site("Bakery"), "index.html");
    // Asked before the Preview command runs (#1255): a close doesn't answer it.
    const next = preview.nextOpened(SITE_A, 60_000);

    await preview.close();
    expect(order).toEqual(["builder", "server"]);
    // The phone's check stopped with it: off the Wi-Fi now, nothing is stopped or told.
    connected = false;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(server.stop).not.toHaveBeenCalled();
    expect(deps.phoneStopped).not.toHaveBeenCalled();
    // A second close finds nothing to stop.
    await preview.close();
    expect(order).toEqual(["builder", "server"]);

    // The next open, of a preview started afresh, answers who waited.
    await preview.open(SITE_A, site("Bakery"), "index.html");
    expect(await next).toBe(`http://127.0.0.1:5001${BASE}index.html`);
  });

  it("draws nothing once closed while the page builds (#2511)", async () => {
    const { preview, server, builder, finish } = previewOf();
    const draw = vi.fn(async () => "drawn");
    const drawing = preview.render(SITE_A, site("Now"), "index.html", draw);
    await vi.waitFor(() => expect(builder.request).toHaveBeenCalledOnce());

    // The site closes while the drawing's build runs: the drawing sees its server has stopped.
    await preview.close();
    finish({ type: "previewed", full: true, changed: [], removed: [] });

    expect(await drawing).toBeUndefined();
    expect(draw).not.toHaveBeenCalled();
    expect(server.showCapture).not.toHaveBeenCalled();
    expect(server.close).toHaveBeenCalledOnce();
  });
});

describe("previewFeature (3.2)", () => {
  /** The preview's calls over a preview of their own, registered as the app registers them. */
  function setUp() {
    const fake = fakeIpc();
    const made = previewOf();
    previewFeature({ preview: made.preview, saves: PAGE_SAVES }).register?.(
      fake.ipc,
      trustedSender,
    );
    return { ...made, fake };
  }

  it("opens the preview at a page of its own, never anywhere else", async () => {
    const { fake, deps } = setUp();
    expect(await fake.invoke(previewChannels.open, SITE_A, site("Bakery"), "about.html")).toBe(
      "opened",
    );

    for (const page of [
      "../secret.html",
      "/etc/passwd.html",
      "https://example.com/a.html",
      "a.txt",
    ]) {
      await expect(
        fake.invoke(previewChannels.open, SITE_A, site("Bakery"), page),
        page,
      ).rejects.toThrow(IPC_FAILED);
    }
    expect(deps.openInBrowser).toHaveBeenCalledOnce();
  });

  it("takes changes and the page shown", async () => {
    expect(await setUp().fake.invoke(previewChannels.update, SITE_A, site("Bakery"))).toBe(null);
    expect(await setUp().fake.invoke(previewChannels.show, "about.html")).toBe(null);
  });

  it("refuses a call without its opening of the site (#663)", async () => {
    await expect(
      setUp().fake.invokeRaw(previewChannels.open, site("A"), "index.html"),
    ).rejects.toThrow(IPC_FAILED);
  });

  it("refuses a renderer it does not trust", async () => {
    await expect(
      setUp().fake.invokeFrom(
        "https://elsewhere.example/",
        previewChannels.open,
        SITE_A,
        site("A"),
        "index.html",
      ),
    ).rejects.toThrow(IPC_FAILED);
  });
});

describe("savePage (5.22)", () => {
  const PAGE = { page: "index.html", name: "Home", width: 375, kind: "png" } as const;
  /** Saves over `preview`, whose drawing gives `drawn`, to `chosen`. */
  function saving(chosen: string | undefined, write: PageSaves["write"] = async () => undefined) {
    const drawn = { data: new Uint8Array([1, 2, 3]), cut: false };
    /** The pages drawn: their opening and file. */
    const drew: [string, string][] = [];
    const render: Preview["render"] = async (sessionId, _site, page, draw) => {
      drew.push([sessionId, page]);
      return draw("http://x/");
    };
    const saves: PageSaves = {
      chooseFile: vi.fn(async () => chosen),
      capture: vi.fn(async () => drawn),
      write: vi.fn(write),
    };
    return { render, saves, drawn, drew };
  }

  it("asks where first: a cancel draws and writes nothing", async () => {
    const { render, saves, drew } = saving(undefined);
    expect(await savePage({ render }, saves, SITE_A, site("Now"), PAGE)).toEqual({
      status: "canceled",
    });
    expect(saves.chooseFile).toHaveBeenCalledWith("Home", "png");
    expect(drew).toEqual([]);
    expect(saves.write).not.toHaveBeenCalled();
  });

  it("draws the page at its device width and writes it where chosen, named by its file only", async () => {
    const { render, saves, drawn, drew } = saving("/Users/sam/Desktop/Home.png");
    expect(await savePage({ render }, saves, SITE_A, site("Now"), PAGE)).toEqual({
      status: "saved",
      fileName: "Home.png",
      cut: false,
    });
    expect(drew).toEqual([[SITE_A, "index.html"]]);
    expect(saves.capture).toHaveBeenCalledWith("http://x/", 375, "png");
    expect(saves.write).toHaveBeenCalledWith("/Users/sam/Desktop/Home.png", drawn.data);
  });

  it("says why a page wasn't saved: not drawn, or not written", async () => {
    const { saves } = saving("/x/Home.png");
    expect(
      await savePage({ render: async () => undefined }, saves, SITE_A, site("Now"), PAGE),
    ).toEqual({ status: "failed", reason: "draw" });
    expect(saves.write).not.toHaveBeenCalled();
    const failing = (code: string) => async () => {
      throw Object.assign(new Error("No"), { code });
    };
    for (const [code, reason] of [
      ["EACCES", "not-allowed"],
      ["EPERM", "not-allowed"],
      ["ENOSPC", "disk-full"],
      ["EIO", "write"],
    ] as const) {
      const { render, saves: writing } = saving("/x/Home.png", failing(code));
      expect(await savePage({ render }, writing, SITE_A, site("Now"), PAGE)).toEqual({
        status: "failed",
        reason,
      });
    }
  });
});

describe("previewFeature (A12)", () => {
  it("handles the preview calls, and stops the preview when the site closes", () => {
    const close = vi.fn(async () => undefined);
    const preview = { close } as Partial<Preview> as Preview;
    const feature = previewFeature({ preview, saves: PAGE_SAVES });
    const fake = fakeIpc();

    feature.register?.(fake.ipc, trustedSender);
    feature.site?.closed?.();

    expect(fake.channels()).toHaveLength(9);
    expect(close).toHaveBeenCalledOnce();
  });
});
