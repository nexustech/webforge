import {
  type CheckResult,
  componentsChannels,
  componentsEvents,
  type DrawResult,
} from "../../shared/ipc/components.js";
import type { AppFeature } from "../app-feature.js";
import { firstUse } from "../first-use.js";
import { registerDomain } from "../ipc.js";
import { logFailure } from "../log.js";
import { type EventWindow, sendEvent } from "../send-event.js";
import { type OpenProject, withProject } from "../with-site.js";
import type { ComponentDrawing } from "./component-drawing.js";
import type { DrawingInViewsDeps } from "./drawing-in-views.js";

/** What {@link componentViewFeature} is made with. */
export type ComponentViewFeatureDeps = Omit<DrawingInViewsDeps, "onSpoiled"> & {
  readonly session: OpenProject;
  /** The editor's window, told when some of what was drawn no longer holds. */
  readonly window: () => EventWindow | undefined;
};

/**
 * The drawing of a site's own components as a feature (6.23, ADR 0028): its call, for the site open
 * now (R6), the check of one before it's added (C8, #2166), and the views' end with the site and with the editor's window, so a view never keeps
 * Webforge open. Its `draw` is for main's own builds too (C5). Nothing starts until the first draw, nor is it loaded: `load` is a test's own.
 */
export function componentViewFeature(
  { session, window, ...deps }: ComponentViewFeatureDeps,
  load = () => import("./drawing-in-views.js"),
): AppFeature & Pick<ComponentDrawing, "draw"> {
  const onSpoiled = () => sendEvent(window(), componentsEvents.spoiled);
  const views = firstUse(async () => (await load()).drawingInViews({ ...deps, onSpoiled }));
  /** A new one as the site or the window goes: what was still loading is no longer wanted. */
  let run = {};

  /** What `ask` gets from the views, or why it can't, for a site and a window still open. */
  const ofViews = async <R>(
    ask: (loaded: Awaited<ReturnType<typeof views.get>>) => Promise<R>,
  ): Promise<R | { status: "failed"; reason: "closed" | "unknown" }> => {
    const mine = run;
    const isClosed = () => mine !== run || !deps.mayStart();
    try {
      const loaded = await views.get();
      if (isClosed()) return { status: "failed", reason: "closed" };
      return await ask(loaded);
    } catch (error) {
      logFailure("Webforge could not load what draws a site's own components", error);
      return { status: "failed", reason: isClosed() ? "closed" : "unknown" };
    }
  };

  const draw = (...asked: Parameters<ComponentDrawing["draw"]>): Promise<DrawResult> =>
    ofViews(({ drawing }) => drawing.draw(...asked));

  // For the site open now, though nothing of it is read: the check ends as it closes.
  const check = (_projectId: string, source: string): Promise<CheckResult> =>
    ofViews((loaded) => loaded.check.check(source));

  return {
    draw,
    register(ipc, isTrustedSender) {
      registerDomain(ipc, isTrustedSender, componentsChannels, {
        draw: withProject(session, draw),
        check: withProject(session, check),
      });
    },
    site: {
      closed: () => {
        run = {};
        views.loaded()?.drawing.forget();
        views.loaded()?.check.stop();
      },
    },
    page: {
      gone: () => {
        run = {};
        views.loaded()?.drawing.stop();
        views.loaded()?.check.stop();
      },
    },
  };
}
