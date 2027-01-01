import { QUIET_ACTION_TOAST, toast } from "@webforge/editor-ui";
import { type RefusalText, t } from "@webforge/i18n";
import type { SiteDoc } from "@webforge/model";
import { blockingCount, type CheckMode, checkSite } from "@webforge/site-check";
import type { Catalogue } from "@webforge/site-components/catalogue-data";
import type { BuildProgress } from "../../shared/ipc/site.js";
import { reportFailure } from "../log.js";

/**
 * The steps every build of the site shares, for Export (3.1, 3.3), Publish (4.5) and Republish
 * (4.6) to compose (#668, architecture review 2 A17): Site Check's gate, then the build with its
 * progress in a toast that can cancel it.
 */

/** What {@link gateOnSiteCheck} tells the person, and where it sends them. */
type GateOptions = {
  /**
   * The toast for `count` things to fix first: "2 things must be fixed before exporting: fix them
   * in Site Check, then export." A listed refusal (#2033).
   */
  readonly blocked: (count: number) => RefusalText;
  /** Shows the Site Check panel, where each finding has its place and, often, a *Fix*. */
  readonly showSiteCheck: () => void;
  /**
   * Whether the owner has confirmed the addresses Settings' Custom Code allows (#649): until then
   * they allow nothing, as the site's file may come from anyone.
   */
  readonly allowListConfirmed: boolean;
  /** For a publish to Netlify, whose forms send only there (4.2). */
  readonly host?: "netlify" | undefined;
  /** The site's components as data, its own included (#2158): the session's list's. */
  readonly catalogue: Catalogue;
};

/**
 * Whether `site` can be built in `mode` (X5): nothing Site Check lists as *Must fix* there. If
 * something is, it says how many and shows Site Check. Publishing's rules are the stricter
 * (ADR 0016); main checks again before it publishes (ADR 0018 §4).
 */
export function gateOnSiteCheck(site: SiteDoc, mode: CheckMode, options: GateOptions): boolean {
  const blocking = blockingCount(
    checkSite(
      {
        site,
        catalogue: options.catalogue,
        allowListConfirmed: options.allowListConfirmed,
        ...(options.host === undefined ? {} : { host: options.host }),
      },
      mode,
    ),
  );
  if (blocking === 0) return true;
  toast.error(options.blocked(blocking));
  options.showSiteCheck();
  return false;
}

/** What {@link runWithProgress} shows and does. */
type ProgressOptions<Progress, Result> = {
  /** The toast's title while it runs: "Exporting…". */
  readonly working: string;
  /** The line under it for each stage reached: "Converting images (3 of 12)". */
  readonly describe: (progress: Progress) => string;
  /** The Cancel button's label. */
  readonly cancelLabel: string;
  /** The toast's title once Cancel is pressed, until the work answers: "Stopping…". */
  readonly cancelling: string;
  /** Asks the work to stop; it still answers, with its own outcome. */
  readonly cancel: () => Promise<unknown>;
  /**
   * Whether the work, having reached `progress`, is past what a cancel can stop: a cancel that
   * failed then isn't offered again, as what it was to stop is done (a publish that is live).
   */
  readonly pastCancel?: (progress: Progress) => boolean;
  /** Runs the work, telling `onProgress` each stage it reaches. */
  readonly run: (onProgress: (progress: Progress) => void) => Promise<Result>;
  /** The outcome when `run` throws, which is reported under `failureKey`. */
  readonly failed: Result;
  readonly failureKey: string;
  /**
   * How long the work goes on before the toast shows (`LOADING_DELAY_MS`, #1745), for work that is
   * often quick and shows its own result, as a Media import does: quicker work shows nothing flash
   * past. Without it the toast shows at once, as export's and publishing's do.
   */
  readonly after?: number;
};

/** The ids of toasts that show after a while, which the caller can dismiss before they do. */
let delayedToasts = 0;

/**
 * Runs a build with its progress as a loading toast whose Cancel button stops it (3.1): pressed,
 * the toast says it's stopping until the work answers, and later progress leaves it be. A cancel
 * that fails is said, and the toast goes back to how far the work has come, with its Cancel
 * (#3138). The outcome comes back with the toast's id, for the caller to dismiss before it says the outcome
 * in a notice of its own, which opens in front of any that came since and stays (#2873).
 */
export async function runWithProgress<Progress, Result>(
  options: ProgressOptions<Progress, Result>,
): Promise<{ readonly result: Result; readonly progress: string | number }> {
  // Once it's cancelling or done, progress no longer changes the toast.
  let quiet = false;
  let done = false;
  const cancelButton = {
    label: options.cancelLabel,
    onClick: async (event: { preventDefault(): void }) => {
      // The toast stays until the work answers; it says it's stopping meanwhile.
      event.preventDefault();
      quiet = true;
      toast.loading(options.cancelling, { id: progress, description: null, action: null });
      try {
        await options.cancel();
      } catch (error) {
        // said: build.cancelFailed
        reportFailure(`${options.failureKey}.cancel`, error);
        // Done meanwhile: its outcome is what's said.
        if (done) return;
        quiet = false;
        const past = reachedYet !== undefined && options.pastCancel?.(reachedYet) === true;
        toast.loading(options.working, {
          id: progress,
          description: reachedYet === undefined ? null : options.describe(reachedYet),
          action: past ? null : cancelButton,
        });
        if (!past) toast.error(t("build.cancelFailed"));
      }
    },
  };
  // Its Cancel is quiet: a long task's only button needn't stand out (#1014).
  let shown = options.after === undefined;
  // The last stage reached: what a delayed toast shows with, and one whose cancel failed again.
  let reachedYet: Progress | undefined;
  delayedToasts += 1;
  const progress: string | number = shown
    ? toast.loading(options.working, { action: cancelButton, className: QUIET_ACTION_TOAST })
    : `progress-${delayedToasts}`;
  const timer = shown
    ? undefined
    : setTimeout(() => {
        if (quiet) return;
        shown = true;
        toast.loading(options.working, {
          id: progress,
          action: cancelButton,
          className: QUIET_ACTION_TOAST,
          ...(reachedYet === undefined ? {} : { description: options.describe(reachedYet) }),
        });
      }, options.after);
  const show = (reached: Progress) => {
    reachedYet = reached;
    if (quiet || !shown) return;
    toast.loading(options.working, {
      id: progress,
      description: options.describe(reached),
      action: cancelButton,
    });
  };
  try {
    return { result: await options.run(show), progress };
  } catch (error) {
    // said: runWithProgress() gives its caller `failed`, the outcome it then says.
    reportFailure(options.failureKey, error);
    return { result: options.failed, progress };
  } finally {
    quiet = true;
    done = true;
    clearTimeout(timer);
  }
}

/** Which one a stage is at, as the person counts them: main counts those done, from 0. */
export const countedFromOne = ({ done, total }: { done: number; total: number }) => ({
  done: Math.min(done + 1, total),
  total,
});

/** What a build of the site has reached, under the toast's title: "Preparing image 3 of 12". */
export function buildProgressText(progress: BuildProgress): string {
  switch (progress.stage) {
    case "components":
    case "images":
    case "pages":
      return t(`build.progress.${progress.stage}`, countedFromOne(progress));
    default:
      return t(`build.progress.${progress.stage}`);
  }
}

/** Runs `work`, telling `onProgress` what `listen` hears of operation `operationId` until it ends. */
export async function withProgressOf<Progress, Result>(
  listen: FollowedOperation<Progress, Result>["listen"],
  operationId: string,
  onProgress: (progress: Progress) => void,
  work: () => Promise<Result>,
): Promise<Result> {
  const stop = listen((of, progress) => {
    if (of === operationId) onProgress(progress);
  });
  try {
    return await work();
  } finally {
    stop();
  }
}

/** What {@link followOperation} runs, and how the caller shows its progress. */
type FollowedOperation<Progress, Result> = {
  /** Listens to every operation's progress, by its id. Returns a stop function. */
  readonly listen: (listener: (operationId: string, progress: Progress) => void) => () => void;
  /** Asks main for the work, as operation `operationId`. */
  readonly request: (operationId: string) => Promise<Result>;
  /** Asks main to stop operation `operationId`. */
  readonly cancel: (operationId: string) => Promise<unknown>;
  /** Shows the work's notice once it has started (`runWithProgress`), and gives its outcome. */
  readonly show: (
    work: Pick<ProgressOptions<Progress, Result>, "cancel" | "run">,
  ) => Promise<Result>;
};

/**
 * Runs `request` as an operation of its own (A14) whose first step may be a system dialog: once
 * main tells its first progress, and not before, `show` puts up the notice, so none covers the
 * dialog, and none shows if nothing follows it. `first` is that progress, if any came, and
 * `stopped` whether the notice's Cancel was pressed, and main took it: one that failed stops
 * nothing (#3138).
 */
export async function followOperation<Progress, Result>({
  listen,
  request,
  cancel,
  show,
}: FollowedOperation<Progress, Result>): Promise<{
  readonly result: Result;
  readonly stopped: boolean;
  readonly first?: Progress;
}> {
  const operationId = crypto.randomUUID();
  const started = Promise.withResolvers<Progress>();
  // The first progress starts the notice; the notice's own listener takes the rest.
  let reached: (progress: Progress) => void = started.resolve;
  const stopListening = listen((id, progress) => {
    if (id === operationId) reached(progress);
  });
  try {
    const answer = request(operationId);
    const first = await Promise.race([started.promise, answer.then(() => undefined)]);
    if (first === undefined) return { result: await answer, stopped: false };
    let stopped = false;
    const result = await show({
      cancel: async () => {
        stopped = true;
        try {
          return await cancel(operationId);
        } catch (error) {
          stopped = false;
          throw error;
        }
      },
      run: (onProgress) => {
        reached = onProgress;
        onProgress(first);
        return answer;
      },
    });
    return { result, stopped, first };
  } finally {
    stopListening();
  }
}
