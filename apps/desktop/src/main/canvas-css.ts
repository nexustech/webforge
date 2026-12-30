import { errorCode } from "@webforge/errors";
import type { ComponentProblem, Theme, ThemeTokens } from "@webforge/model";
import type { CatalogueFont } from "@webforge/themes";
import type { CheckTriedJob, ItemHtmlRequest, JobOf } from "../shared/export-worker-protocol.js";
import type {
  CanvasCssRequest,
  CanvasCssResult,
  ClassCatalogueResult,
  ClassCssResult,
  ItemHtmlResult,
} from "../shared/ipc/canvas.js";
import { canvasChannels } from "../shared/ipc/canvas.js";
import type { AppFeature } from "./app-feature.js";
import { registerDomain } from "./ipc.js";
import { log } from "./log.js";
import type { JobFailure } from "./worker-channel.js";
import type { WorkerProcess } from "./worker-process.js";
import { createWorkerRequests } from "./worker-requests.js";

/** What the canvas styles worker answers; see {@link createCanvasStyles}. */
export type CanvasStyles = {
  /** The site CSS the canvas shows the page with (1.12). */
  readonly compileCss: (request: CanvasCssRequest) => Promise<CanvasCssResult>;
  /** Every class a site with `theme` supports, for the CSS classes field (#276). */
  readonly classCatalogue: (theme: Theme) => Promise<ClassCatalogueResult>;
  /** The CSS each of `classes` produces with `theme`. */
  readonly classCss: (theme: Theme, classes: readonly string[]) => Promise<ClassCssResult>;
  /** An item of a page as the export writes it, for the CSS tab (3.14). */
  readonly itemHtml: (request: ItemHtmlRequest) => Promise<ItemHtmlResult>;
  /** What a component drew has wrong with it, for its check (C8, #2166); undefined for no answer. */
  readonly checkTried: (
    job: Omit<CheckTriedJob, "type">,
  ) => Promise<readonly ComponentProblem[] | undefined>;
  /**
   * Starts the worker before the first request, while the editor loads (#894), so the canvas's
   * first CSS doesn't wait for it to start. A worker that fails or exits meanwhile is started again
   * by the first request, as after any exit.
   */
  readonly start: () => void;
};

/** Why a canvas compile failed: the channel's reason, the worker's answer, or the fonts' list. */
type CompileFailure = JobFailure | "css-failed" | "families-failed";

/**
 * Whether a compile that failed as `reason` may pass if sent again (#2595). A worker that exited,
 * couldn't start or be reached, ran out of time or sent a message that isn't the channel's is
 * replaced by the next job: a message another kind of job's answer broke fails every job waiting
 * on that worker, the canvas's too. The downloaded fonts are listed again. The worker's own
 * `unexpected` too: the compile catches its own failures (`css-failed`), so a job that throws past
 * it is the process's fault, not the site's. Not an invalid job, the compile's own failure, or a
 * channel closed as the app quits, which fail the same way each time.
 */
function worthRetrying(reason: CompileFailure): boolean {
  return (
    reason.startsWith("worker-exit-") ||
    reason === "worker-start-failed" ||
    reason === "worker-unreachable" ||
    reason === "timeout" ||
    reason === "invalid-worker-message" ||
    reason === "unexpected" ||
    reason === "families-failed"
  );
}

/** Logs a failed canvas compile, its reason and no more (standards §4), and says so to the canvas. */
function compileFailed(reason: CompileFailure, code?: string): CanvasCssResult {
  // The Add panel's and Theme Studio's previews compile the same way: a site's styles, not only the
  // canvas's.
  log.warn("Webforge could not compile a site's styles", { job: "compile-css", reason, code });
  return { status: "failed", retry: worthRetrying(reason) };
}

/**
 * How long a compile may take before it counts as failed, and its worker is stopped (#2595): the
 * canvas's, and the Add panel's and Theme Studio's previews, which compile the same way. Compiles go
 * to the worker one at a time, each timed from when it's sent, so a burst of previews counts no
 * time waiting behind each other, and none can make the canvas's run out. Jobs of other kinds still
 * run beside a compile, and can add to its time. The other jobs keep
 * {@link JOB_TIMEOUT_MS}. A cold start loads the pipeline: on Windows CI the slowest of 693
 * openings, from Create to the canvas styled with the worker started cold, took 2.2 s (`pnpm
 * ci-openings`, 16–17 Dec 2026), and openings on a loaded developer's machine up to 8.4 s
 * (`e2e/app/budget.ts`). A timeout replaces the worker, so the next try starts cold again: this
 * leaves a slow machine's cold start room, over twice that, while a hung worker is replaced in time
 * for the canvas's next try to show the page well before a person gives up (it was 60 s).
 */
const COMPILE_TIMEOUT_MS = 20_000;

/**
 * How long reading what a component drew may take, for its check (C8, #2166), from when it's sent:
 * after a compile under way, whose time would count and which a timeout would end too. Nothing else
 * runs in the worker meanwhile, so it's well under {@link COMPILE_TIMEOUT_MS}: a read that's stuck is
 * what ends, and a compile waiting beside it is tried again at once. HTML written to be slow took up
 * to 4.7 s on a busy computer, an ordinary component's under 1 s, and loading the pipeline first
 * takes about 2 s.
 */
const CHECK_TIMEOUT_MS = 10_000;

/** How long any other job may take before it counts as failed, and its worker is stopped. */
const JOB_TIMEOUT_MS = 60_000;

/**
 * The canvas's styles, from one long-lived utility process (see {@link createWorkerRequests}), so
 * a recompile costs no process start: the site CSS (1.12) and the class catalogue (#276), which
 * loads Tailwind the same way. `families` gives the downloaded fonts a theme uses (2.2), which the
 * renderer never names itself. Anything unexpected, a timeout or an exit fails the request instead
 * of trusting it.
 */
export function createCanvasStyles(
  startWorker: () => WorkerProcess,
  timeoutMs = JOB_TIMEOUT_MS,
  families?: (theme: ThemeTokens) => Promise<CatalogueFont[]>,
): CanvasStyles {
  const request = createWorkerRequests<
    "compile-css" | "class-catalogue" | "class-css" | "item-html" | "check-tried"
  >(startWorker, timeoutMs);
  // The compile last sent or waiting its turn, until it ends (see COMPILE_TIMEOUT_MS). `run`
  // answers a failure rather than rejecting, but a rejection would still pass the turn on, never
  // stopping every compile after it.
  let compiling: Promise<unknown> | undefined;
  const afterCompiles = <T>(send: () => Promise<T>): Promise<T> =>
    compiling === undefined ? send() : compiling.then(send, send);
  const compileInTurn = (job: JobOf<"compile-css">) => {
    const limit = Math.min(timeoutMs, COMPILE_TIMEOUT_MS);
    const turn = afterCompiles(() => request.run(job, limit));
    compiling = turn;
    const ended = () => {
      if (compiling === turn) compiling = undefined;
    };
    void turn.then(ended, ended);
    return turn;
  };
  return {
    start: request.start,
    compileCss: async (css) => {
      let used: CatalogueFont[];
      try {
        used = families === undefined ? [] : await families(css.theme);
      } catch (error) {
        return compileFailed("families-failed", errorCode(error));
      }
      const result = await compileInTurn({ type: "compile-css", ...css, families: used });
      if (!result.ok) return compileFailed(result.reason);
      const { outcome } = result;
      return outcome.type === "css"
        ? { status: "compiled", css: outcome.css, bodyClass: outcome.bodyClass }
        : compileFailed(outcome.type);
    },
    classCatalogue: async (theme) => {
      const outcome = await request({ type: "class-catalogue", theme });
      return outcome?.type === "class-catalogue"
        ? {
            status: "loaded",
            classes: outcome.classes,
            variants: outcome.variants,
            variables: outcome.variables,
          }
        : { status: "failed" };
    },
    classCss: async (theme, classes) => {
      const outcome = await request({ type: "class-css", theme, classes: [...classes] });
      return outcome?.type === "class-css" && outcome.css.length === classes.length
        ? { status: "css", css: outcome.css }
        : { status: "failed" };
    },
    itemHtml: async (item) => {
      const outcome = await request({ type: "item-html", ...item });
      return outcome?.type === "item-html"
        ? { status: "html", html: outcome.html }
        : { status: "failed" };
    },
    checkTried: async (job) => {
      const limit = Math.min(timeoutMs, CHECK_TIMEOUT_MS);
      const result = await afterCompiles(() => request.run({ type: "check-tried", ...job }, limit));
      return result.ok ? result.outcome.problems : undefined;
    },
  };
}

/** What the canvas's styles work with (#2003). */
export type CanvasStylesDeps = {
  readonly styles: CanvasStyles;
  /** Whether a site is open, so the worker starts as the window opens with one (#894). */
  readonly hasSite: () => boolean;
};

/**
 * The canvas's styles as a feature (1.12, #985, #2003): its calls, and its worker started as the
 * window opens with a site, while the editor loads (#894). Never for the start screen, which may
 * never open a site.
 */
export function canvasStylesFeature(deps: CanvasStylesDeps): AppFeature {
  return {
    register(ipc, isTrustedSender) {
      const { styles } = deps;
      registerDomain(ipc, isTrustedSender, canvasChannels, {
        compileCss: styles.compileCss,
        classCatalogue: styles.classCatalogue,
        classCss: styles.classCss,
        itemHtml: styles.itemHtml,
      });
    },
    started: () => {
      if (deps.hasSite()) deps.styles.start();
    },
  };
}
