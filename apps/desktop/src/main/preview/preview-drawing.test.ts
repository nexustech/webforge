import type { SiteSnapshot } from "@webforge/model";
import { describe, expect, it, vi } from "vitest";
import type { PreviewOutcome } from "../../shared/export-worker-protocol.js";
import { siteContent } from "../site/site-content.test-helper.js";
import { fakePreview, fakePreviewServer, SITE_A } from "./preview.test-helper.js";
import type { PreviewDeps } from "./preview-deps.js";
import { createDrawing, type DrawingHooks } from "./preview-drawing.js";

const BUILT: PreviewOutcome = { type: "previewed", full: true, changed: [], removed: [] };

/** Drawing over a fake opening, whose running preview the test can stop or replace. */
function drawingOf(overrides: Partial<PreviewDeps> = {}) {
  const fake = fakePreview(overrides);
  type Running = {
    server: ReturnType<typeof fakePreviewServer>["server"];
    sessionId: string;
    shown: boolean;
  };
  const state: { running: Running | undefined } = { running: undefined };
  const hooks: DrawingHooks = {
    running: () => state.running,
    start: async (sessionId) => {
      state.running ??= { server: fakePreviewServer().server, sessionId, shown: false };
      return state.running;
    },
    stop: async () => {
      state.running = undefined;
    },
  };
  return { drawing: createDrawing(fake.deps, hooks), state, ...fake };
}

describe("createDrawing (5.22, #2511)", () => {
  it("builds a picture's page alone, and a page saved or printed as the whole site (#2129)", async () => {
    const { drawing, builder, finish } = drawingOf();
    const draw = vi.fn(async () => "drawn");
    const picture = drawing.render(SITE_A, siteContent("Now"), "services/about.html", draw, {
      forPicture: true,
    });
    await vi.waitFor(() => expect(builder.request).toHaveBeenCalledOnce());
    expect(builder.request.mock.calls[0]?.[0]).toMatchObject({
      pictureOnly: { page: "services/about" },
    });
    finish(BUILT);
    await picture;

    const saved = drawing.render(SITE_A, siteContent("Now"), "index.html", draw);
    await vi.waitFor(() => expect(builder.request).toHaveBeenCalledTimes(2));
    expect(builder.request.mock.calls[1]?.[0]).not.toHaveProperty("pictureOnly");
    finish(BUILT);
    await saved;
  });

  it("gives the problem that stopped its build, and nothing for a failure that names none (#2859)", async () => {
    const { drawing, builder, finish } = drawingOf();
    const draw = vi.fn(async () => "drawn");
    const problem = { code: "image-too-tall", image: "menu" } as const;
    const named = drawing.render(SITE_A, siteContent("Now"), "index.html", draw);
    await vi.waitFor(() => expect(builder.request).toHaveBeenCalledOnce());
    finish({ type: "preview-failed", detail: "image-too-tall", problem });
    expect(await named).toEqual({ problem });

    const unnamed = drawing.render(SITE_A, siteContent("Now"), "index.html", draw);
    await vi.waitFor(() => expect(builder.request).toHaveBeenCalledTimes(2));
    finish({ type: "preview-failed", detail: "missing-font" });
    expect(await unnamed).toEqual({});
    expect(draw).not.toHaveBeenCalled();
  });

  it("sees a stop made while its build runs: it reads the running preview, never a copy", async () => {
    const { drawing, state, builder, finish } = drawingOf();
    const draw = vi.fn(async () => "drawn");
    const drawn = drawing.render(SITE_A, siteContent("Now"), "index.html", draw);
    await vi.waitFor(() => expect(builder.request).toHaveBeenCalledOnce());
    const started = state.running;

    // While it builds, the site closes and opens again: a new server, not the one it started.
    state.running = { server: fakePreviewServer().server, sessionId: SITE_A, shown: true };
    finish(BUILT);

    expect(await drawn).toEqual({});
    expect(draw).not.toHaveBeenCalled();
    expect(started?.server.showCapture).not.toHaveBeenCalled();
    // The new preview was shown: the drawing leaves it running.
    expect(state.running?.shown).toBe(true);
  });

  it("stops the preview it started once drawn, unless something showed it meanwhile (#1561)", async () => {
    const { drawing, state, builder, finish } = drawingOf();
    const draw = vi.fn(async () => "drawn");

    const first = drawing.render(SITE_A, siteContent("Now"), "index.html", draw);
    await vi.waitFor(() => expect(builder.request).toHaveBeenCalledOnce());
    finish(BUILT);
    expect(await first).toEqual({ drawn: "drawn" });
    expect(state.running).toBeUndefined();

    const second = drawing.render(SITE_A, siteContent("Now"), "index.html", draw);
    await vi.waitFor(() => expect(builder.request).toHaveBeenCalledTimes(2));
    if (state.running !== undefined) state.running.shown = true;
    finish(BUILT);
    expect(await second).toEqual({ drawn: "drawn" });
    expect(state.running?.shown).toBe(true);
  });

  it("draws one page at a time, and gives up on one that takes too long, closing its builder", async () => {
    const { drawing, builder, finish } = drawingOf({ renderMs: 1_000 });
    vi.useFakeTimers();
    try {
      const draw = vi.fn(async (url: string) => url);
      const late = drawing.render(SITE_A, siteContent("Late"), "index.html", draw);
      const next = drawing.render(SITE_A, siteContent("Next"), "index.html", draw);
      await vi.advanceTimersByTimeAsync(0);
      // The second waits for the first: one build asked for so far.
      expect(builder.request).toHaveBeenCalledOnce();

      await vi.advanceTimersByTimeAsync(1_000);
      expect(await late).toEqual({});
      expect(builder.close).toHaveBeenCalledOnce();

      // Then the next is built and drawn.
      await vi.advanceTimersByTimeAsync(0);
      expect(builder.request).toHaveBeenCalledTimes(2);
      finish(BUILT);
      expect((await next).drawn).toMatch(/^http:\/\/127\.0\.0\.1:5001\/.*\/index\.html$/);
      expect(draw).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("builds nothing for a drawing given up before its turn, and the next goes at once (#2129)", async () => {
    const { drawing, builder, built, finish } = drawingOf();
    const draw = vi.fn(async (url: string) => url);
    const givenUp = new AbortController();

    const first = drawing.render(SITE_A, siteContent("First"), "index.html", draw);
    const dropped = drawing.render(SITE_A, siteContent("Dropped"), "index.html", draw, {
      signal: givenUp.signal,
    });
    const next = drawing.render(SITE_A, siteContent("Next"), "index.html", draw);
    await vi.waitFor(() => expect(builder.request).toHaveBeenCalledOnce());
    givenUp.abort();
    finish(BUILT);

    expect((await first).drawn).toMatch(/index\.html$/);
    // The next is the second built: the one given up never was.
    await vi.waitFor(() => expect(builder.request).toHaveBeenCalledTimes(2));
    expect(built()).toEqual(["First", "Next"]);
    expect(await dropped).toEqual({});
    finish(BUILT);
    expect((await next).drawn).toMatch(/index\.html$/);
  });

  it("starts no builder for a drawing given up while its job is made (#2129)", async () => {
    let jobMade: (() => void) | undefined;
    const { drawing, deps, builder } = drawingOf({
      jobFor: (snapshot) =>
        new Promise((resolve) => {
          jobMade = () => resolve({ type: "preview", snapshot, fonts: [], families: [] });
        }),
    });
    const givenUp = new AbortController();

    const dropped = drawing.render(SITE_A, siteContent("Dropped"), "index.html", vi.fn(), {
      signal: givenUp.signal,
    });
    await vi.waitFor(() => expect(jobMade).toBeDefined());
    givenUp.abort();
    jobMade?.();

    expect(await dropped).toEqual({});
    expect(deps.startBuilder).not.toHaveBeenCalled();
    expect(builder.request).not.toHaveBeenCalled();
  });

  it("builds nothing for a drawing given up while its preview starts (#2129)", async () => {
    const jobFor = vi.fn(async (snapshot: SiteSnapshot) => ({
      type: "preview" as const,
      snapshot,
      fonts: [],
      families: [],
    }));
    const { deps, state } = drawingOf({ jobFor });
    let started: (() => void) | undefined;
    const hooks: DrawingHooks = {
      running: () => state.running,
      start: (sessionId) =>
        new Promise((resolve) => {
          started = () => {
            state.running = { server: fakePreviewServer().server, sessionId, shown: false };
            resolve(state.running);
          };
        }),
      stop: async () => {
        state.running = undefined;
      },
    };
    const slow = createDrawing(deps, hooks);
    const givenUp = new AbortController();

    const dropped = slow.render(SITE_A, siteContent("Dropped"), "index.html", vi.fn(), {
      signal: givenUp.signal,
    });
    await vi.waitFor(() => expect(started).toBeDefined());
    givenUp.abort();
    started?.();

    expect(await dropped).toEqual({});
    expect(jobFor).not.toHaveBeenCalled();
    expect(deps.startBuilder).not.toHaveBeenCalled();
    // The preview it started, shown to nobody, is stopped again.
    await vi.waitFor(() => expect(state.running).toBeUndefined());
  });

  it("closes the builder of a drawing given up while it builds, shows no capture, and draws the next (#2129)", async () => {
    const { drawing, state, builder, finish } = drawingOf();
    const draw = vi.fn(async (url: string) => url);
    const givenUp = new AbortController();

    const dropped = drawing.render(SITE_A, siteContent("Dropped"), "index.html", draw, {
      signal: givenUp.signal,
    });
    const next = drawing.render(SITE_A, siteContent("Next"), "index.html", draw);
    await vi.waitFor(() => expect(builder.request).toHaveBeenCalledOnce());
    const started = state.running;
    givenUp.abort();

    await vi.waitFor(() => expect(builder.close).toHaveBeenCalledOnce());
    expect(await dropped).toEqual({});
    expect(started?.server.showCapture).not.toHaveBeenCalled();
    // Its preview, started for it and shown to nobody, is stopped before the next drawing starts.
    await vi.waitFor(() => expect(builder.request).toHaveBeenCalledTimes(2));
    expect(state.running).not.toBe(started);
    finish(BUILT);
    expect((await next).drawn).toMatch(/index\.html$/);
    expect(draw).toHaveBeenCalledOnce();
  });
});
