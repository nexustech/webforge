import { afterEach, describe, expect, it, vi } from "vitest";
import type { PreviewOutcome } from "../../shared/export-worker-protocol.js";
import { previewChannels, type SavePageProgress } from "../../shared/ipc/preview.js";
import { fakeIpc, trustedSender } from "../fake-ipc.test-helper.js";
import { fakeWorker } from "../fake-worker.test-helper.js";
import { IPC_FAILED } from "../ipc.js";
import { siteContent as site, withPicture } from "../site/site-content.test-helper.js";
import { BASE, fakePreview, PHONE_BASE, SITE_A, SITE_B } from "./preview.test-helper.js";
import { createPreviewBuilder } from "./preview-builder.js";
import {
  createPreview,
  type PageSaves,
  type Preview,
  type PreviewDeps,
  previewFeature,
  savePage,
} from "./preview-ipc.js";
import type { PreviewBuild } from "./preview-server.js";

afterEach(() => {
  vi.useRealTimers();
});

/** Page saves that are never asked for. */
const PAGE_SAVES: PageSaves = {
  chooseFile: async () => undefined,
  capture: async () => ({ data: new Uint8Array(), cut: false }),
  write: async () => undefined,
};

/** A preview over a fake server and builder, recording what they were asked. */
function previewOf(overrides: Partial<PreviewDeps> = {}) {
  const fake = fakePreview(overrides);
  return { preview: createPreview(fake.deps), ...fake };
}

/** A version that did not open, for no reason the person can put right. */
const NOT_OPENED = { status: "failed", reason: "not-opened" };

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

    expect(await opening).toEqual({ status: "opened" });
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

    expect((await drawing).drawn).toBe(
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
    expect(await drawn).toEqual({ drawn: "drawn" });
    expect(before.server.close).not.toHaveBeenCalled();

    const during = previewOf();
    const drawing = during.preview.render(SITE_A, site("Now"), "index.html", draw);
    await vi.waitFor(() => expect(during.builder.request).toHaveBeenCalledOnce());
    await during.preview.open(SITE_A, site("Bakery"), "index.html");
    during.finish(build);
    expect(await drawing).toEqual({ drawn: "drawn" });
    expect(during.server.close).not.toHaveBeenCalled();
  });

  it("draws nothing whose build failed, nor for another opening, and takes it away after a failed drawing (5.22)", async () => {
    const { preview, server, builder, finish, opened } = previewOf();
    const draw = vi.fn(async () => "drawn");
    const failing = preview.render(SITE_A, site("Now"), "index.html", draw);
    await vi.waitFor(() => expect(builder.request).toHaveBeenCalledOnce());
    finish({ type: "preview-failed", detail: "missing-font" });
    expect(await failing).toEqual({});
    expect(draw).not.toHaveBeenCalled();

    const throwing = preview.render(SITE_A, site("Now"), "index.html", async () => {
      throw new Error("No window");
    });
    await vi.waitFor(() => expect(builder.request).toHaveBeenCalledTimes(2));
    finish({ type: "previewed", full: true, changed: [], removed: [] });
    expect(await throwing).toEqual({});
    expect(server.showCapture).toHaveBeenLastCalledWith(undefined);

    opened.sessionId = SITE_B;
    expect(await preview.render(SITE_A, site("Now"), "index.html", draw)).toEqual({});
    expect(draw).not.toHaveBeenCalled();
  });

  it("gives up on a picture that takes too long to build, closing its builder, and draws the next (5.22)", async () => {
    const { preview, builder, finish } = previewOf({ renderMs: 200 });
    const draw = vi.fn(async () => "drawn");

    // Its build never answers: its builder closes, and the preview it started stops.
    expect(
      await preview.render(SITE_A, site("Now"), "index.html", draw, { forPicture: true }),
    ).toEqual({});
    expect(builder.close).toHaveBeenCalledTimes(2);
    expect(draw).not.toHaveBeenCalled();

    // The next isn't held behind it.
    const next = preview.render(SITE_A, site("Next"), "index.html", draw);
    await vi.waitFor(() => expect(builder.request).toHaveBeenCalledTimes(2));
    finish({ type: "previewed", full: true, changed: [], removed: [] });
    expect(await next).toEqual({ drawn: "drawn" });
  });

  it("names the page or image that stopped a version being previewed (#2882)", async () => {
    const { preview, builder, finish } = previewOf();
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const problems = [
      { code: "image-too-tall", image: "menu" },
      { code: "unreadable-image", image: "menu" },
      { code: "reserved-name", page: "Contact us" },
    ] as const;
    for (const [at, problem] of problems.entries()) {
      const opening = preview.openVersion(
        SITE_A,
        withPicture(site("Before"), "Menu 2026.png"),
        "index.html",
      );
      await vi.waitFor(() => expect(builder.request).toHaveBeenCalledTimes(at + 1));
      finish({ type: "preview-failed", detail: problem.code, problem });
      const { code: reason, ...toFix } = problem;
      expect(await opening).toEqual({ status: "failed", reason, ...toFix });
    }
    expect(JSON.stringify(error.mock.calls)).not.toContain("Contact us");
    error.mockRestore();
  });

  it("closes a version's builder when the site closes, not once it has built (#2577)", async () => {
    const { preview, builder, finish } = previewOf();
    const opening = preview.openVersion(SITE_A, site("Before"), "index.html");
    await vi.waitFor(() => expect(builder.request).toHaveBeenCalledOnce());
    await preview.close();

    // Answered at once, its build unanswered: the version's builder closed, and the preview's.
    expect(await opening).toEqual(NOT_OPENED);
    expect(builder.close).toHaveBeenCalledTimes(2);
    finish({ type: "previewed", full: true, changed: [], removed: [] });
  });

  it("gives up on a version whose build never answers (#2577)", async () => {
    vi.useFakeTimers();
    const silent = fakeWorker();
    const { preview, deps } = previewOf({
      startBuilder: (onBuilt, readMedia) => {
        return createPreviewBuilder(() => silent.worker, {
          onBuilt,
          readMedia,
        });
      },
    });
    const opening = preview.openVersion(SITE_A, site("Before"), "index.html");
    await vi.advanceTimersByTimeAsync(10 * 60_000);

    expect(await opening).toEqual(NOT_OPENED);
    expect(silent.worker.kill).toHaveBeenCalled();
    expect(deps.openInBrowser).not.toHaveBeenCalled();
  });

  it("previews no version whose build failed, nor one for another opening", async () => {
    const { preview, deps, server, builder, finish, opened } = previewOf();
    const opening = preview.openVersion(SITE_A, site("Before"), "index.html");
    await vi.waitFor(() => expect(builder.request).toHaveBeenCalledOnce());
    finish({ type: "preview-failed", detail: "missing-font" });

    expect(await opening).toEqual(NOT_OPENED);
    expect(server.showVersion).not.toHaveBeenCalled();

    // Closed while it built: its stopped server isn't started again.
    const closing = preview.openVersion(SITE_A, site("Before"), "index.html");
    await vi.waitFor(() => expect(builder.request).toHaveBeenCalledTimes(2));
    await preview.close();
    finish({ type: "previewed", full: true, changed: [], removed: [] });
    expect(await closing).toEqual(NOT_OPENED);
    expect(server.showVersion).not.toHaveBeenCalled();

    opened.sessionId = SITE_B;
    expect(await preview.openVersion(SITE_A, site("Before"), "index.html")).toEqual(NOT_OPENED);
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

    expect(server.update.mock.calls).toEqual([[build, false]]);
    // A failed build answers the pages waiting for the first one at once.
    expect(server.failed).toHaveBeenCalledOnce();
    expect(server.show).toHaveBeenCalledWith("about.html");
  });

  it("names what stopped a build, as Media does, in the words the page shows (#2859)", async () => {
    const { preview, server, finish } = previewOf();
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await preview.open(SITE_A, withPicture(site("One"), "Menu 2026.png"), "index.html");

    finish({
      type: "preview-failed",
      detail: "image-too-tall",
      problem: { code: "image-too-tall", image: "menu" },
    });
    finish({
      type: "preview-failed",
      detail: "unreadable-image",
      problem: { code: "unreadable-image", image: "gone" },
    });
    finish({
      type: "preview-failed",
      detail: "reserved-name",
      problem: { code: "reserved-name", page: "Contact us" },
    });

    expect(server.failed.mock.calls.map(([message]) => message)).toEqual([
      "The preview can't be shown: the image “Menu 2026.png” is too tall. An image can be up to 16,383 pixels tall. In Webforge, crop it in Media, or replace it with a shorter one, then reload this page.",
      "The preview can't be shown: the image “An image” is larger than 50 megapixels, or its file is damaged. In Webforge, replace it in Media, then reload this page.",
      "The preview can't be shown: Windows keeps the name of the page “Contact us”, or its folder's, for itself. In Webforge, rename it in the Pages panel, then reload this page.",
    ]);
    // Only the codes are logged.
    expect(JSON.stringify(error.mock.calls)).not.toMatch(/Menu 2026|Contact us/);
    error.mockRestore();
  });

  it("builds a site changed since instead of telling a failure it may have fixed (#2859)", async () => {
    const { preview, server, built, finish } = previewOf();
    await preview.open(SITE_A, withPicture(site("One"), "Menu 2026.png"), "index.html");
    // Nobody watching yet, so it isn't built at once.
    await preview.update(SITE_A, site("Without it"));
    expect(built()).toEqual(["One"]);

    finish({
      type: "preview-failed",
      detail: "image-too-tall",
      problem: { code: "image-too-tall", image: "menu" },
    });

    expect(built()).toEqual(["One", "Without it"]);
    expect(server.failed).not.toHaveBeenCalled();
  });

  it("builds again for the next page asked for after a failure that names nothing, never by itself (#2859)", async () => {
    const { preview, built, watch, finish } = previewOf();
    await preview.open(SITE_A, site("One"), "index.html");

    // Before a good build, and after one.
    finish({ type: "preview-failed", detail: "worker-exit-1" });
    expect(built()).toEqual(["One"]);
    watch();
    expect(built()).toEqual(["One", "One"]);
    finish({ type: "previewed", full: true, changed: [], removed: [] });
    await preview.update(SITE_A, site("Two"));
    finish({ type: "preview-failed", detail: "timeout" });
    expect(built()).toEqual(["One", "One", "Two"]);
    watch();
    expect(built()).toEqual(["One", "One", "Two", "Two"]);
  });

  it("waits for an edit after a failure that names what to fix (#2859)", async () => {
    const { preview, built, watch, finish } = previewOf();
    await preview.open(SITE_A, site("One"), "index.html");
    finish({
      type: "preview-failed",
      detail: "image-too-tall",
      problem: { code: "image-too-tall", image: "menu" },
    });

    watch();
    expect(built()).toEqual(["One"]);
    await preview.update(SITE_A, site("Fixed"));
    expect(built()).toEqual(["One", "Fixed"]);
  });

  it("leaves a failure untold when an edit since is being built (#2859)", async () => {
    const { preview, server, builder, finish } = previewOf();
    await preview.open(SITE_A, site("One"), "index.html");
    builder.busy.mockReturnValue(true);

    finish({ type: "preview-failed", detail: "worker-exit-1" });
    expect(server.failed).not.toHaveBeenCalled();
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

  it.each([
    ["the site closes", (preview: Preview) => preview.close()],
    ["Stop Phone Preview is chosen", (preview: Preview) => preview.stopPhone()],
  ])(
    "gives no address, and keeps no check, when %s while it starts (#2577)",
    async (_when, stop) => {
      vi.useFakeTimers();
      let connected = true;
      const { preview, server, deps } = previewOf({ hasAddress: () => connected });
      let base: string | undefined = PHONE_BASE;
      vi.spyOn(server, "phoneBase").mockImplementation(() => base);
      server.stop.mockImplementation(async () => {
        base = undefined;
      });
      let listening: (port: 5002) => void = () => undefined;
      server.listen.mockImplementationOnce(
        () =>
          new Promise<5002>((resolve) => {
            listening = resolve;
          }),
      );

      const phone = preview.phone(SITE_A, site("Bakery"), "index.html");
      await vi.waitFor(() => expect(server.listen).toHaveBeenCalledOnce());
      listening(5002);
      // As its listener starts, before the check does.
      await stop(preview);

      expect(await phone).toEqual({ status: "offline" });
      connected = false;
      await vi.advanceTimersByTimeAsync(20_000);
      expect(deps.phoneStopped).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    },
  );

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

    expect(await drawing).toEqual({});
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
    previewFeature({
      preview: made.preview,
      saves: PAGE_SAVES,
      sendSaveProgress: vi.fn(),
    }).register?.(fake.ipc, trustedSender);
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
  /** One save, which nothing cancels unless the test does, and the stages it told. */
  function saveRun(signal: AbortSignal = new AbortController().signal) {
    const stages: string[] = [];
    const onProgress = (progress: SavePageProgress) => stages.push(progress.stage);
    return { signal, onProgress, stages };
  }
  /** The drawing's own signal, which its capture is given (#2577). */
  const DRAWING = new AbortController().signal;
  /** Saves over `preview`, whose drawing gives `drawn`, to `chosen`. */
  function saving(chosen: string | undefined, write: PageSaves["write"] = async () => undefined) {
    const drawn = { data: new Uint8Array([1, 2, 3]), cut: false };
    /** The pages drawn: their opening and file. */
    const drew: [string, string][] = [];
    const render: Preview["render"] = async (sessionId, _site, page, draw) => {
      drew.push([sessionId, page]);
      return { drawn: await draw("http://x/", DRAWING) };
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
    const run = saveRun();
    expect(await savePage({ render }, saves, SITE_A, site("Now"), PAGE, run)).toEqual({
      status: "canceled",
    });
    // Nor is the window told of a save, whose notice would start (#2909).
    expect(run.stages).toEqual([]);
    expect(saves.chooseFile).toHaveBeenCalledWith("Home", "png");
    expect(drew).toEqual([]);
    expect(saves.write).not.toHaveBeenCalled();
  });

  it("draws the page at its device width and writes it where chosen, named by its file only", async () => {
    const { render, saves, drawn, drew } = saving("/Users/sam/Desktop/Home.png");
    expect(await savePage({ render }, saves, SITE_A, site("Now"), PAGE, saveRun())).toEqual({
      status: "saved",
      fileName: "Home.png",
      cut: false,
    });
    expect(drew).toEqual([[SITE_A, "index.html"]]);
    expect(saves.capture).toHaveBeenCalledWith("http://x/", 375, "png", DRAWING);
    expect(saves.write).toHaveBeenCalledWith("/Users/sam/Desktop/Home.png", drawn.data);
  });

  it("names the page or image that stopped a page being saved (#2859)", async () => {
    const { saves } = saving("/x/Home.png");
    for (const [problem, result] of [
      [
        { code: "image-too-tall", image: "menu" },
        { status: "failed", reason: "image-too-tall", image: "menu" },
      ],
      [
        { code: "reserved-name", page: "Contact" },
        { status: "failed", reason: "reserved-name", page: "Contact" },
      ],
    ] as const) {
      const render = async () => ({ problem });
      expect(await savePage({ render }, saves, SITE_A, site("Now"), PAGE, saveRun())).toEqual(
        result,
      );
    }
    expect(saves.write).not.toHaveBeenCalled();
  });

  it("says why a page wasn't saved: not drawn, or not written", async () => {
    const { saves } = saving("/x/Home.png");
    expect(
      await savePage({ render: async () => ({}) }, saves, SITE_A, site("Now"), PAGE, saveRun()),
    ).toEqual({
      status: "failed",
      reason: "draw",
    });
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
      expect(await savePage({ render }, writing, SITE_A, site("Now"), PAGE, saveRun())).toEqual({
        status: "failed",
        reason,
      });
    }
  });
});

describe("saving a page, followed and cancelled (#2909)", () => {
  const PAGE = { page: "index.html", name: "Home", width: 375, kind: "pdf" } as const;
  const FIRST = "33333333-3333-4333-8333-333333333333";
  const SECOND = "44444444-4444-4444-8444-444444444444";
  const BUILT: PreviewOutcome = { type: "previewed", full: true, changed: [], removed: [] };

  /** The app's own calls over a preview whose builds, dialog and drawings the test answers. */
  function setUp(overrides: Partial<PreviewDeps> = {}) {
    const made = previewOf(overrides);
    const fake = fakeIpc();
    /** Answers the drawings under way, in turn. */
    const captures: (() => void)[] = [];
    const saves = {
      chooseFile: vi.fn<PageSaves["chooseFile"]>(async () => "/x/Home.pdf"),
      capture: vi.fn<PageSaves["capture"]>(
        () =>
          new Promise((resolve) => {
            captures.push(() => resolve({ data: new Uint8Array([1]), cut: false }));
          }),
      ),
      write: vi.fn<PageSaves["write"]>(async () => undefined),
    };
    const told: [string, SavePageProgress][] = [];
    previewFeature({
      preview: made.preview,
      saves,
      sendSaveProgress: (operationId, progress) => told.push([operationId, progress]),
    }).register?.(fake.ipc, trustedSender);
    const { builder, finish } = made;
    return {
      ...made,
      saves,
      captures,
      told,
      save: (operationId: string) =>
        fake.invoke(previewChannels.savePage, SITE_A, site("Now"), PAGE, operationId),
      cancel: (operationId: string) => fake.invoke(previewChannels.cancelSavePage, operationId),
      /** Waits for build `count`, and answers it. */
      build: async (count: number) => {
        await vi.waitFor(() => expect(builder.request).toHaveBeenCalledTimes(count));
        finish(BUILT);
      },
      /** Waits for drawing `count`. */
      drawing: (count: number) => vi.waitFor(() => expect(captures).toHaveLength(count)),
      /** Something else drawn first, which a save then waits for: a site's picture. */
      picture: () =>
        made.preview.render(SITE_A, site("Picture"), "index.html", async () => "drawn", {
          forPicture: true,
        }),
    };
  }

  it("cancelled while it waits its turn, ends at once and builds nothing; the next is saved", async () => {
    const { save, cancel, build, drawing, picture, captures, saves, built, builder } = setUp();
    const before = picture();
    await vi.waitFor(() => expect(builder.request).toHaveBeenCalledOnce());
    const saved = save(FIRST);
    await vi.waitFor(() => expect(saves.chooseFile).toHaveBeenCalledOnce());
    await cancel(FIRST);

    // Answered with the picture still under way.
    expect(await saved).toEqual({ status: "canceled" });
    expect(built()).toEqual(["Picture"]);
    await build(1);
    await before;

    const next = save(SECOND);
    await build(2);
    await drawing(1);
    captures[0]?.();
    expect(await next).toMatchObject({ status: "saved" });
    expect(saves.write).toHaveBeenCalledOnce();
  });

  it("cancelled while the site is built, closes the builder and writes nothing; the next is saved", async () => {
    const { save, cancel, build, drawing, captures, saves, builder } = setUp();
    const saved = save(FIRST);
    await vi.waitFor(() => expect(builder.request).toHaveBeenCalledOnce());
    await cancel(FIRST);

    expect(await saved).toEqual({ status: "canceled" });
    expect(builder.close).toHaveBeenCalled();
    expect(saves.capture).not.toHaveBeenCalled();

    const next = save(SECOND);
    await build(2);
    await drawing(1);
    captures[0]?.();
    expect(await next).toMatchObject({ status: "saved" });
    expect(saves.write).toHaveBeenCalledOnce();
  });

  it("cancelled while the page is drawn, stops the drawing and writes nothing; the next is saved", async () => {
    const { save, cancel, build, drawing, captures, saves } = setUp();
    const saved = save(FIRST);
    await build(1);
    await drawing(1);
    await cancel(FIRST);

    // The first drawing never answers: neither this save nor the next waits for it.
    expect(await saved).toEqual({ status: "canceled" });
    expect(saves.capture.mock.calls[0]?.[3].aborted).toBe(true);

    const next = save(SECOND);
    await build(2);
    await drawing(2);
    captures[1]?.();
    expect(await next).toMatchObject({ status: "saved" });
    expect(saves.write).toHaveBeenCalledOnce();
  });

  it("cancelled as its drawing finishes, writes nothing", async () => {
    const { saves } = setUp();
    const cancelled = new AbortController();
    const render = async <T>() => {
      cancelled.abort();
      return { drawn: { data: new Uint8Array([1]), cut: false } as T };
    };
    expect(
      await savePage({ render }, saves, SITE_A, site("Now"), PAGE, {
        signal: cancelled.signal,
        onProgress: () => undefined,
      }),
    ).toEqual({ status: "canceled" });
    expect(saves.write).not.toHaveBeenCalled();
  });

  it("leaves a save alone when another is cancelled, and refuses an id already under way", async () => {
    const { save, cancel, build, drawing, captures, saves } = setUp();
    const saved = save(FIRST);
    expect(await save(FIRST)).toEqual({ status: "canceled" });
    expect(saves.chooseFile).toHaveBeenCalledOnce();
    await cancel(SECOND);
    await build(1);
    await drawing(1);
    captures[0]?.();
    expect(await saved).toEqual({ status: "saved", fileName: "Home.pdf", cut: false });
  });

  it("tells each stage by the save's id, once a file is chosen and not before", async () => {
    const worker = fakeWorker();
    const { save, saves, drawing, captures, told } = setUp({
      // The preview's own builder, over a stand-in worker.
      startBuilder: (onBuilt, readMedia, onProgress) =>
        createPreviewBuilder(() => worker.worker, { onBuilt, readMedia, onProgress }),
    });
    const { promise: chosen, resolve: choose } = Promise.withResolvers<string>();
    saves.chooseFile.mockReturnValueOnce(chosen);
    const saved = save(FIRST);
    await vi.waitFor(() => expect(saves.chooseFile).toHaveBeenCalledOnce());
    expect(told).toEqual([]);

    choose("/x/Home.pdf");
    await vi.waitFor(() => expect(worker.jobs).toHaveLength(1));
    // Every step of it is asked for, as the person is shown them.
    expect(worker.jobs[0]).toMatchObject({ everyStep: true });
    const id = worker.jobs[0]?.id;
    const images = { stage: "images", done: 2, total: 12 } as const;
    worker.send({ message: "progress", id, progress: images });
    worker.answer({ id, ...BUILT });
    await drawing(1);
    captures[0]?.();
    await saved;

    expect(told).toEqual([
      [FIRST, { stage: "starting" }],
      [FIRST, images],
      [FIRST, { stage: "drawing" }],
    ]);
  });

  describe("when the site closes, writes nothing", () => {
    /** The site closes, as the app closes it. */
    const close = async ({ opened, preview }: ReturnType<typeof setUp>) => {
      opened.sessionId = undefined;
      await preview.close();
    };

    it("with the dialog still open", async () => {
      const made = setUp();
      const { promise: chosen, resolve: choose } = Promise.withResolvers<string>();
      made.saves.chooseFile.mockReturnValueOnce(chosen);
      const saved = made.save(FIRST);
      await vi.waitFor(() => expect(made.saves.chooseFile).toHaveBeenCalledOnce());
      await close(made);
      choose("/x/Home.pdf");
      expect(await saved).toMatchObject({ status: "failed" });
      expect(made.builder.request).not.toHaveBeenCalled();
      expect(made.saves.write).not.toHaveBeenCalled();
    });

    it("while it's built", async () => {
      const made = setUp();
      const saved = made.save(FIRST);
      await vi.waitFor(() => expect(made.builder.request).toHaveBeenCalledOnce());
      await close(made);
      expect(await saved).toMatchObject({ status: "failed" });
      expect(made.saves.write).not.toHaveBeenCalled();
    });

    it("while it's drawn, even if the drawing then finishes", async () => {
      const made = setUp();
      const saved = made.save(FIRST);
      await made.build(1);
      await made.drawing(1);
      await close(made);
      made.captures[0]?.();
      expect(await saved).toMatchObject({ status: "failed" });
      expect(made.saves.write).not.toHaveBeenCalled();
    });
  });
});

describe("previewFeature (A12)", () => {
  it("handles the preview calls, and stops the preview when the site closes", () => {
    const close = vi.fn(async () => undefined);
    const preview = { close } as Partial<Preview> as Preview;
    const feature = previewFeature({ preview, saves: PAGE_SAVES, sendSaveProgress: vi.fn() });
    const fake = fakeIpc();

    feature.register?.(fake.ipc, trustedSender);
    feature.site?.closed?.();

    expect(fake.channels()).toHaveLength(10);
    expect(close).toHaveBeenCalledOnce();
  });
});
