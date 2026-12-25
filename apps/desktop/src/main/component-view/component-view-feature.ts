import {
  componentsChannels,
  componentsEvents,
  type DrawResult,
} from "../../shared/ipc/components.js";
import type { AppFeature } from "../app-feature.js";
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
 * now (R6), and the view's end with the site and with the editor's window, so a view never keeps
 * Webforge open. Nothing starts until the first draw, nor is it loaded: `load` is a test's own.
 */
export function componentViewFeature(
  { session, window, ...deps }: ComponentViewFeatureDeps,
  load = () => import("./drawing-in-views.js"),
): AppFeature {
  let drawing: ComponentDrawing | undefined;
  let loading: Promise<ComponentDrawing> | undefined;
  /** A new one as the site or the window goes: a draw that was still loading is no longer wanted. */
  let run = {};

  /** The drawing, loaded once, however many wait for it; one that can't be may be at the next draw. */
  const loaded = (): Promise<ComponentDrawing> => {
    loading ??= load().then(
      ({ drawingInViews }) => {
        drawing = drawingInViews({
          ...deps,
          onSpoiled: () => sendEvent(window(), componentsEvents.spoiled),
        });
        return drawing;
      },
      (error: unknown) => {
        loading = undefined;
        throw error;
      },
    );
    return loading;
  };

  const draw = async (...asked: Parameters<ComponentDrawing["draw"]>): Promise<DrawResult> => {
    const mine = run;
    const isClosed = () => mine !== run || !deps.mayStart();
    try {
      const { draw: drawNow } = drawing ?? (await loaded());
      if (isClosed()) return { status: "failed", reason: "closed" };
      return drawNow(...asked);
    } catch (error) {
      logFailure("Webforge could not load what draws a site's own components", error);
      return { status: "failed", reason: isClosed() ? "closed" : "unknown" };
    }
  };

  return {
    register(ipc, isTrustedSender) {
      registerDomain(ipc, isTrustedSender, componentsChannels, {
        draw: withProject(session, draw),
      });
    },
    site: {
      closed: () => {
        run = {};
        drawing?.forget();
      },
    },
    page: {
      gone: () => {
        run = {};
        drawing?.stop();
      },
    },
  };
}
