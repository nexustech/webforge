import {
  type CheckResult,
  type ChosenComponentFile,
  componentsChannels,
  componentsEvents,
  type DraftDrawn,
  type DrawResult,
  type TypesAsked,
} from "../../shared/ipc/components.js";
import type { AppFeature } from "../app-feature.js";
import { firstUse } from "../first-use.js";
import { registerDomain } from "../ipc.js";
import { logFailure } from "../log.js";
import { createOperations } from "../operations.js";
import { type EventWindow, sendEvent } from "../send-event.js";
import { type OpenProject, staleFailure, withProject, withSite } from "../with-site.js";
import { createAiDrafts } from "./ai-drafts.js";
import type { ComponentDrawing } from "./component-drawing.js";
import type { DrawingInViewsDeps } from "./drawing-in-views.js";

/** What {@link componentViewFeature} is made with. */
export type ComponentViewFeatureDeps = Omit<DrawingInViewsDeps, "onSpoiled"> & {
  readonly session: OpenProject;
  /** The editor's window, told when some of what was drawn no longer holds. */
  readonly window: () => EventWindow | undefined;
  /** Asks the person for a component's file (C7, #2165); undefined when they cancel. */
  readonly chooseFile: () => Promise<string | undefined>;
};

/**
 * The drawing of a site's own components as a feature (6.23, ADR 0028): its call, for the site open
 * now (R6), the choice of a file to add one from (C7, #2165), the check of one before it's added (C8,
 * #2166), and the views' end with the site and with the editor's window, so a view never keeps
 * Webforge open. It draws an AI's component before its code is kept too (C12, #2170), told by `sent` of
 * what AIs write. Its `draw` is for main's own builds too (C5). Nothing starts until the first draw, nor is it loaded: `load` is a test's own.
 */
export function componentViewFeature(
  { session, window, chooseFile, ...deps }: ComponentViewFeatureDeps,
  load = () => import("./drawing-in-views.js"),
): AppFeature &
  Pick<ComponentDrawing, "draw"> & {
    /** An AI sent `source` as a component's code. */
    sent(source: string): void;
  } {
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

  /** What may be drawn though nobody has kept it. */
  const drafts = createAiDrafts();

  /** The checks and the draws of a draft asked for, by the ids their windows gave them. */
  const checks = createOperations();

  // For the site open now, though nothing of it is read: the check ends as it closes. Its id is known
  // before anything is waited for, so a cancel can come as early as it likes.
  const check = async (
    _projectId: string,
    operationId: string,
    source: string,
    types?: TypesAsked,
  ): Promise<CheckResult> => {
    const passed = drafts.opening();
    const result = await checks.run<CheckResult>(
      operationId,
      () => ({ status: "failed", reason: "unknown" }),
      (cancelled) => ofViews((loaded) => loaded.check.check(source, cancelled, types)),
    );
    // What its types say is for the code view alone: the review of an AI's has none of it.
    if (result.status === "passed" && types === undefined) passed(result);
    return result;
  };

  const codeView = async (_sessionId: string, now: "opened" | "closed"): Promise<null> => {
    // silent: a check says by itself that types couldn't be checked, and `ofViews` has logged why.
    if (now === "opened") await ofViews(async ({ typeCheck }) => typeCheck.open());
    else endTypes();
    return null;
  };

  /** The code view has gone, or its site or its window: nobody needs the type check. */
  const endTypes = () => views.runIfAsked(({ typeCheck }) => typeCheck.close());

  const drawDraft = async (
    _sessionId: string,
    operationId: string,
    source: string,
    props: Readonly<Record<string, unknown>>,
  ): Promise<DraftDrawn> => {
    const known = drafts.of(source);
    // Not compiled, run or even loaded for.
    if (known === undefined) return { drawing: { status: "untrusted" }, warnings: [] };
    const drawing = await checks.run<DrawResult>(
      operationId,
      () => ({ status: "failed", reason: "unknown" }),
      (cancelled) => ofViews((loaded) => loaded.drafts.draw(known.draft, props, cancelled)),
    );
    return { drawing, warnings: known.warnings };
  };

  const chooseAndRead = async (sessionId: string): Promise<ChosenComponentFile> => {
    try {
      const path = await chooseFile();
      // Another site may have opened while the dialog waited: its file isn't read for that one.
      const reason = session.staleReason(sessionId);
      if (reason !== undefined) return staleFailure(reason);
      if (path === undefined) return { status: "cancelled" };
      const { readComponentFile } = await import("./component-file.js");
      return await readComponentFile(path);
    } catch (error) {
      logFailure("Webforge could not ask for a component's file", error);
      return { status: "failed", reason: "unknown" };
    }
  };

  /** Ends what an AI's component may still be drawn for. */
  const endDrafts = () => {
    drafts.clear();
    views.loaded()?.drafts.stop();
  };

  return {
    draw,
    sent: drafts.sent,
    register(ipc, isTrustedSender) {
      registerDomain(ipc, isTrustedSender, componentsChannels, {
        draw: withProject(session, draw),
        check: withProject(session, check),
        codeView: withSite(session, codeView, () => null),
        drawDraft: withSite(session, drawDraft, (reason) => ({
          drawing: staleFailure(reason),
          warnings: [],
        })),
        cancelCheck: async (operationId) => {
          checks.cancel(operationId);
          return null;
        },
        chooseFile: withSite(session, chooseAndRead, staleFailure),
      });
    },
    site: {
      closed: () => {
        run = {};
        views.loaded()?.drawing.forget();
        views.loaded()?.check.stop();
        views.loaded()?.typeCheck.forget();
        endDrafts();
      },
    },
    page: {
      // A new page knows nothing of what an AI wrote to the last, and has no code view open.
      loading: () => {
        endDrafts();
        endTypes();
      },
      gone: () => {
        run = {};
        views.loaded()?.drawing.stop();
        views.loaded()?.check.stop();
        endDrafts();
        endTypes();
      },
    },
  };
}
