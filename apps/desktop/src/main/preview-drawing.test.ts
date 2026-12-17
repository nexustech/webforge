import { describe, expect, it, vi } from "vitest";
import type { PreviewOutcome } from "../shared/export-worker-protocol.js";
import type { PreviewBuilder } from "./preview-builder.js";
import type { PreviewDeps } from "./preview-deps.js";
import { createDrawing, type DrawingHooks } from "./preview-drawing.js";
import { siteContent } from "./site-content.test-helper.js";

const SITE_A = "11111111-1111-4111-8111-111111111111";
const BUILT: PreviewOutcome = { type: "previewed", full: true, changed: [], removed: [] };

/** Drawing over a fake opening, whose running preview the test can stop or replace. */
function drawingOf() {
  const serverOf = () => ({
    base: "/b/",
    listen: vi.fn(async () => 5001),
    showCapture: vi.fn(),
  });
  type Running = { server: ReturnType<typeof serverOf>; sessionId: string; shown: boolean };
  const state: { running: Running | undefined } = { running: undefined };
  const hooks: DrawingHooks = {
    current: () => true,
    running: () => state.running,
    start: async (sessionId) => {
      state.running ??= { server: serverOf(), sessionId, shown: false };
      return state.running;
    },
    stop: async () => {
      state.running = undefined;
    },
  };
  let onBuilt: (outcome: PreviewOutcome) => void = () => undefined;
  const builder = {
    request: vi.fn(),
    close: vi.fn(),
  } satisfies PreviewBuilder;
  const deps: Pick<PreviewDeps, "startBuilder" | "site" | "jobFor"> = {
    startBuilder: (built) => {
      onBuilt = built;
      return builder;
    },
    site: () => ({ staleReason: () => undefined, readMedia: async () => undefined }),
    jobFor: async (snapshot) => ({ type: "preview", snapshot, fonts: [], families: [] }),
  };
  return {
    drawing: createDrawing(deps, hooks),
    state,
    serverOf,
    builder,
    finish: (outcome: PreviewOutcome) => onBuilt(outcome),
  };
}

describe("createDrawing (5.22, #2511)", () => {
  it("sees a stop made while its build runs: it reads the running preview, never a copy", async () => {
    const { drawing, state, serverOf, builder, finish } = drawingOf();
    const draw = vi.fn(async () => "drawn");
    const drawn = drawing.render(SITE_A, siteContent("Now"), "index.html", draw);
    await vi.waitFor(() => expect(builder.request).toHaveBeenCalledOnce());
    const started = state.running;

    // While it builds, the site closes and opens again: a new server, not the one it started.
    state.running = { server: serverOf(), sessionId: SITE_A, shown: true };
    finish(BUILT);

    expect(await drawn).toBeUndefined();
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
    expect(await first).toBe("drawn");
    expect(state.running).toBeUndefined();

    const second = drawing.render(SITE_A, siteContent("Now"), "index.html", draw);
    await vi.waitFor(() => expect(builder.request).toHaveBeenCalledTimes(2));
    if (state.running !== undefined) state.running.shown = true;
    finish(BUILT);
    expect(await second).toBe("drawn");
    expect(state.running?.shown).toBe(true);
  });
});
