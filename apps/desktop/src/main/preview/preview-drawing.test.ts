import type { SiteSnapshot } from "@webforge/model";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PreviewOutcome } from "../../shared/export-worker-protocol.js";
import { fakeWorker } from "../fake-worker.test-helper.js";
import { siteContent } from "../site/site-content.test-helper.js";
import { fakePreview, fakePreviewServer, SITE_A } from "./preview.test-helper.js";
import { createPreviewBuilder } from "./preview-builder.js";
import { NotDrawnError, type PreviewDeps } from "./preview-deps.js";
import { createDrawing, type DrawingHooks } from "./preview-drawing.js";

const MINUTE = 60_000;

afterEach(() => {
  vi.useRealTimers();
});

const BUILT: PreviewOutcome = { type: "previewed", full: true, changed: [], removed: [] };

/** Drawing over a fake opening, whose running preview the test can stop or replace. */
function drawingOf(overrides: Partial<PreviewDeps> = {}) {
  const fake = fakePreview(overrides);
  type Running = {
    server: ReturnType<typeof fakePreviewServer>["server"];
    sessionId: string;
    stopped: AbortSignal;
    shown: boolean;
  };
  const state: { running: Running | undefined } = { running: undefined };
  let stopping = new AbortController();
  const stop = async () => {
    state.running = undefined;
    stopping.abort();
  };
  const hooks: DrawingHooks = {
    running: () => state.running,
    start: async (sessionId) => {
      if (state.running === undefined) {
        stopping = new AbortController();
        const { server } = fakePreviewServer();
        state.running = { server, sessionId, stopped: stopping.signal, shown: false };
      }
      return state.running;
    },
    stop,
  };
  return { drawing: createDrawing(fake.deps, hooks), hooks, state, stop, ...fake };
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
    // Nobody is shown either's steps, so neither asks for every one (#2909).
    for (const [job] of builder.request.mock.calls) expect(job).not.toHaveProperty("everyStep");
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
    state.running = {
      server: fakePreviewServer().server,
      sessionId: SITE_A,
      stopped: new AbortController().signal,
      shown: true,
    };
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

  it("draws one page at a time, and gives up on a picture that takes too long, closing its builder", async () => {
    vi.useFakeTimers();
    const { drawing, builder, finish } = drawingOf();
    const draw = vi.fn(async (url: string) => url);
    // Its build never answers.
    const late = drawing.render(SITE_A, siteContent("Late"), "index.html", draw, {
      forPicture: true,
    });
    const next = drawing.render(SITE_A, siteContent("Next"), "index.html", draw);
    await vi.advanceTimersByTimeAsync(3 * MINUTE - 1);
    // The second waits for the first: one build asked for so far.
    expect(builder.request).toHaveBeenCalledOnce();

    // Three minutes in all: it never holds a person's save for as long as a whole site's build.
    await vi.advanceTimersByTimeAsync(1);
    expect(await late).toEqual({});
    expect(builder.close).toHaveBeenCalledOnce();

    // Then the next is built and drawn.
    await vi.advanceTimersByTimeAsync(0);
    expect(builder.request).toHaveBeenCalledTimes(2);
    finish(BUILT);
    expect((await next).drawn).toMatch(/^http:\/\/127\.0\.0\.1:5001\/.*\/index\.html$/);
    expect(draw).toHaveBeenCalledOnce();
  });

  it("gives up on a page whose fonts never come, and draws the next (#2849)", async () => {
    vi.useFakeTimers();
    let asked = 0;
    const { drawing, deps, finish } = drawingOf({
      jobFor: (snapshot) =>
        asked++ === 0
          ? new Promise(() => undefined)
          : Promise.resolve({ type: "preview", snapshot, fonts: [], families: [] }),
    });
    const stuck = drawing.render(SITE_A, siteContent("Stuck"), "index.html", vi.fn());
    const next = drawing.render(SITE_A, siteContent("Next"), "index.html", async () => "drawn");
    await vi.advanceTimersByTimeAsync(3 * MINUTE);
    expect(await stuck).toEqual({});

    await vi.advanceTimersByTimeAsync(0);
    expect(deps.startBuilder).toHaveBeenCalledOnce();
    finish(BUILT);
    expect(await next).toEqual({ drawn: "drawn" });
  });

  it("gives a drawing three minutes from its build's end, then leaves the next alone (#2849, #2577)", async () => {
    vi.useFakeTimers();
    const { drawing, state, builder, finish } = drawingOf();
    let drawnLate: (value: string) => void = () => undefined;
    const slow = drawing.render(
      SITE_A,
      siteContent("Slow"),
      "index.html",
      () =>
        new Promise<string>((resolve) => {
          drawnLate = resolve;
        }),
    );
    let nextDrawn: (value: string) => void = () => undefined;
    const next = drawing.render(
      SITE_A,
      siteContent("Next"),
      "index.html",
      () =>
        new Promise<string>((resolve) => {
          nextDrawn = resolve;
        }),
    );
    const ended = vi.fn();
    void slow.then(ended);
    // A build of twenty minutes, which this has no limit of its own for.
    await vi.advanceTimersByTimeAsync(20 * MINUTE);
    const first = state.running?.server;
    finish(BUILT);
    await vi.advanceTimersByTimeAsync(3 * MINUTE - 1);
    expect(ended).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(await slow).toEqual({});
    // What it made is put away before the next starts.
    expect(first?.showCapture).toHaveBeenLastCalledWith(undefined);
    expect(first?.showCapture).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(0);
    expect(builder.request).toHaveBeenCalledTimes(2);
    finish(BUILT);
    await vi.advanceTimersByTimeAsync(0);
    const second = state.running;
    expect(second?.server).not.toBe(first);

    // The late one answers while the next is drawn: its page and its preview stay.
    drawnLate("late");
    await vi.advanceTimersByTimeAsync(0);
    expect(state.running).toBe(second);
    expect(second?.server.showCapture).toHaveBeenCalledExactlyOnceWith(BUILT);
    expect(first?.showCapture).toHaveBeenCalledTimes(2);
    nextDrawn("next");
    expect(await next).toEqual({ drawn: "next" });
  });

  const never = new Promise<never>(() => undefined);
  it.each<{
    what: string;
    stick: (made: ReturnType<typeof drawingOf>) => void;
    drawn: Awaited<ReturnType<ReturnType<typeof drawingOf>["drawing"]["render"]>>;
  }>([
    {
      what: "the one before stops",
      stick: ({ hooks }) => vi.spyOn(hooks, "stop").mockReturnValueOnce(never),
      drawn: {},
    },
    {
      what: "its preview starts",
      stick: ({ hooks }) => vi.spyOn(hooks, "start").mockReturnValueOnce(never),
      drawn: {},
    },
    {
      what: "its server starts listening",
      stick: ({ hooks }) => {
        const { start } = hooks;
        vi.spyOn(hooks, "start").mockImplementationOnce(async (sessionId) => {
          const started = await start(sessionId);
          vi.spyOn(started.server, "listen").mockReturnValueOnce(never);
          return started;
        });
      },
      drawn: {},
    },
    {
      what: "its own preview closes, once drawn",
      stick: ({ hooks, stop }) =>
        vi
          .spyOn(hooks, "stop")
          .mockResolvedValueOnce(undefined)
          .mockImplementationOnce(async () => {
            await stop();
            return never;
          }),
      drawn: { drawn: "drawn" },
    },
  ])("waits three minutes at most while $what, and draws the next (#2849)", async (stuck) => {
    vi.useFakeTimers();
    const made = drawingOf();
    // Each build is done as soon as it's asked for.
    made.builder.request.mockImplementation(() => {
      queueMicrotask(() => made.finish(BUILT));
      return undefined;
    });
    stuck.stick(made);
    const ended = vi.fn();
    const first = made.drawing.render(
      SITE_A,
      siteContent("Stuck"),
      "index.html",
      async () => "drawn",
    );
    const next = made.drawing.render(SITE_A, siteContent("Next"), "index.html", async () => "next");
    void first.then(ended);
    await vi.advanceTimersByTimeAsync(3 * MINUTE - 1);
    expect(ended).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(await first).toEqual(stuck.drawn);
    expect(await next).toEqual({ drawn: "next" });
  });

  it("tells a drawing given up on to stop, and draws the next though it never answers (#2577)", async () => {
    const { drawing, builder, finish } = drawingOf();
    const givenUp = new AbortController();
    let told: AbortSignal | undefined;
    const dropped = drawing.render(
      SITE_A,
      siteContent("Dropped"),
      "index.html",
      (_url, signal) => {
        told = signal;
        return new Promise<string>(() => undefined);
      },
      { signal: givenUp.signal },
    );
    const next = drawing.render(SITE_A, siteContent("Next"), "index.html", async () => "drawn");
    await vi.waitFor(() => expect(builder.request).toHaveBeenCalledOnce());
    finish(BUILT);
    await vi.waitFor(() => expect(told).toBeDefined());
    expect(told?.aborted).toBe(false);

    givenUp.abort();
    expect(told?.aborted).toBe(true);
    expect(await dropped).toEqual({});
    await vi.waitFor(() => expect(builder.request).toHaveBeenCalledTimes(2));
    finish(BUILT);
    expect(await next).toEqual({ drawn: "drawn" });
  });

  describe("a page's build, by the preview's own builder (#2849)", () => {
    /** Drawing whose builds go to stand-in workers, each driven by the test. */
    function drawingWithWorkers() {
      const workers: ReturnType<typeof fakeWorker>[] = [];
      const made = drawingOf({
        startBuilder: (onBuilt, readMedia) =>
          createPreviewBuilder(
            () => {
              const worker = fakeWorker();
              workers.push(worker);
              return worker.worker;
            },
            { onBuilt, readMedia },
          ),
      });
      return { ...made, workers };
    }

    it("goes on for as long as it moves, then is drawn", async () => {
      vi.useFakeTimers();
      const { drawing, workers } = drawingWithWorkers();
      const saved = drawing.render(SITE_A, siteContent("Large"), "index.html", async () => "drawn");
      for (let done = 0; done < 4; done++) {
        await vi.advanceTimersByTimeAsync(9 * MINUTE);
        const progress = { stage: "images", done, total: 4 };
        workers[0]?.send({ message: "progress", id: 0, progress });
      }
      workers[0]?.send({ message: "outcome", id: 0, outcome: BUILT });

      expect(await saved).toEqual({ drawn: "drawn" });
    });

    it("ends once it has been silent for ten minutes, and the next has its turn", async () => {
      vi.useFakeTimers();
      const { drawing, workers } = drawingWithWorkers();
      const draw = vi.fn(async () => "drawn");
      const stuck = drawing.render(SITE_A, siteContent("Stuck"), "index.html", draw);
      const next = drawing.render(SITE_A, siteContent("Next"), "index.html", draw);
      await vi.advanceTimersByTimeAsync(10 * MINUTE - 1);
      expect(workers).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(await stuck).toEqual({});
      expect(draw).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(0);
      workers[1]?.send({ message: "outcome", id: 0, outcome: BUILT });
      expect(await next).toEqual({ drawn: "drawn" });
    });

    it("ends as the site closes, and the next site's drawing has its turn", async () => {
      vi.useFakeTimers();
      const { drawing, stop, workers } = drawingWithWorkers();
      const closed = drawing.render(SITE_A, siteContent("Closed"), "index.html", vi.fn());
      const next = drawing.render(SITE_A, siteContent("Next"), "index.html", async () => "drawn");
      await vi.advanceTimersByTimeAsync(0);
      await stop();

      expect(await closed).toEqual({});
      expect(workers[0]?.worker.kill).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(0);
      workers[1]?.send({ message: "outcome", id: 0, outcome: BUILT });
      expect(await next).toEqual({ drawn: "drawn" });
    });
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

  it("saves no page that lacks an item that couldn't be drawn, naming it, but takes a picture (C5)", async () => {
    const problem = { code: "not-drawn", item: "Price card", page: "Home" } as const;
    const { drawing, builder, finish } = drawingOf({
      jobFor: async (snapshot, _sources, { goesOn }) => {
        if (!goesOn) throw new NotDrawnError(problem);
        return { type: "preview", snapshot, fonts: [], families: [] };
      },
    });
    const site = siteContent("Bakery");
    expect(await drawing.render(SITE_A, site, "index.html", vi.fn())).toEqual({ problem });
    expect(builder.request).not.toHaveBeenCalled();

    const draw = async (url: string) => url;
    const picture = drawing.render(SITE_A, site, "index.html", draw, { forPicture: true });
    await vi.waitFor(() => expect(builder.request).toHaveBeenCalled());
    finish(BUILT);
    expect((await picture).drawn).toMatch(/index\.html$/);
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
            const { server } = fakePreviewServer();
            const stopped = new AbortController().signal;
            state.running = { server, sessionId, stopped, shown: false };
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
