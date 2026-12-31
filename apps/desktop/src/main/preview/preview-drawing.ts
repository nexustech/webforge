import { startTimeLimit } from "@webforge/publish/time-limit";
import type { PreviewJob, PreviewOutcome } from "../../shared/export-worker-protocol.js";
import type { PreviewPage } from "../../shared/ipc/preview.js";
import type { BuildProgress, SiteContent } from "../../shared/ipc/site.js";
import type { NamedBuildFailure, NotDrawn } from "../../shared/what-to-fix.js";
import { snapshotOf } from "../export/export-ipc.js";
import { createTurns } from "../in-turn.js";
import { log, logFailure } from "../log.js";
import { unlessStopped } from "../unless-stopped.js";
import { isCurrent, NotDrawnError, type PreviewDeps, pageUrl } from "./preview-deps.js";
import { CAPTURE_PATH, type PreviewServer } from "./preview-server.js";

/**
 * The preview's running server as drawing sees it: re-read through `running()` after each await, as
 * a stop replaces it at any time (#2511).
 */
type Shown = {
  readonly server: Pick<PreviewServer, "base" | "listen" | "showCapture">;
  readonly sessionId: string;
  /** Aborted as it stops: the site closed, or another opened. */
  readonly stopped: AbortSignal;
  readonly shown: boolean;
};

/** What drawing reaches of the preview's opening, which `createPreview` gives it (#2511). */
export type DrawingHooks = {
  /** The running preview now: a stop replaces it at any time. */
  readonly running: () => Shown | undefined;
  readonly start: (sessionId: string) => Promise<Shown>;
  readonly stop: () => Promise<void>;
};

/**
 * What drawing a page gave: `drawn`, or, when it couldn't be, the `problem` that stopped its build
 * if it names what the person can fix (#2859), else neither.
 */
export type Drawn<T> = { readonly drawn?: T; readonly problem?: NamedBuildFailure | NotDrawn };

/**
 * Draws the page at `url`. `signal` aborts when it's given up on: the next drawing may start then,
 * so it has to stop what it's doing (#2577).
 */
export type DrawPage<T> = (url: string, signal: AbortSignal) => Promise<T>;

/** Drawing a page of a site as it is now, apart from the preview's builds (5.22). */
export type Drawing = {
  /** Draws `page` of `site` with `draw`, one at a time, within a time: see `Preview.render`. */
  render<T>(
    sessionId: string,
    site: SiteContent,
    page: PreviewPage,
    draw: DrawPage<T>,
    options?: RenderOptions,
  ): Promise<Drawn<T>>;
};

/** How `Preview.render` draws a page: see there. */
export type RenderOptions = {
  readonly signal?: AbortSignal | undefined;
  readonly forPicture?: boolean | undefined;
  /** Told each step of the site's build, for a person waiting on it (#2909). */
  readonly onProgress?: ((progress: BuildProgress) => void) | undefined;
};

/** How {@link buildOnce} builds. */
export type BuildOnceOptions = {
  /** A build for a picture of one page alone (#2129). */
  readonly pictureOnly?: PreviewJob["pictureOnly"];
  /**
   * Whether it's built without one of the site's own components that couldn't be drawn just then
   * (C5), as a preview is; else it rejects with a `NotDrawnError`.
   */
  readonly goesOn: boolean;
  /** Told as the build is asked for: from here its builder's own limit holds (#2849). */
  readonly building?: (() => void) | undefined;
  /** Told each step of the build, which is then asked for every one (`everyStep`, #2909). */
  readonly onProgress?: ((progress: BuildProgress) => void) | undefined;
};

/**
 * `site` built once, by a builder of its own so the editor's builds never drop it; none once
 * `stopped`, whose builder then closes (4.6, 5.22), or never starts if it already was (#2129). The
 * builder ends a build that stops moving, however long one that moves takes (#2842).
 */
export async function buildOnce(
  deps: Pick<PreviewDeps, "startBuilder" | "site" | "jobFor">,
  sessionId: string,
  site: SiteContent,
  stopped: AbortSignal,
  { goesOn, pictureOnly, building, onProgress }: BuildOnceOptions,
): Promise<PreviewOutcome | undefined> {
  const made = await unlessStopped(
    deps.jobFor(snapshotOf(site), site.sources ?? {}, { signal: stopped, onProgress, goesOn }),
    stopped,
  );
  // Stopped while the job was made: an abort's listener added from here on would never be called.
  if (made === undefined || stopped.aborted) return undefined;
  const job = {
    ...made,
    ...(pictureOnly === undefined ? {} : { pictureOnly }),
    ...(onProgress === undefined ? {} : { everyStep: true }),
  };
  const media = deps.site(sessionId);
  building?.();
  const { promise: built, resolve } = Promise.withResolvers<PreviewOutcome>();
  const builder = deps.startBuilder(resolve, (hash) => media.readMedia(hash), onProgress);
  try {
    builder.request(job);
    return await unlessStopped(built, stopped);
  } finally {
    builder.close();
  }
}

/**
 * How long drawing a page may take (5.22). A site's or a version's picture has it for everything,
 * its build of one page included. A page saved as a picture or a PDF has it to get ready, then
 * again to be drawn: its build is of the whole site, and has the builder's own limit (#2849).
 */
const RENDER_MS = 180_000;

/** Nothing drawing yet. */
export function createDrawing(
  deps: Pick<PreviewDeps, "startBuilder" | "site" | "jobFor" | "renderMs">,
  hooks: DrawingHooks,
): Drawing {
  /**
   * Builds `site` once and draws `page` of it with `draw` (5.22), until `signal` gives it up, the
   * preview stops or its time is over. It then ends without waiting for its fonts, its build or
   * `draw`, and puts away what it made first, so nothing of it reaches the next drawing (#2577).
   */
  async function drawOnce<T>(
    sessionId: string,
    site: SiteContent,
    page: PreviewPage,
    draw: DrawPage<T>,
    { signal, forPicture = false, onProgress }: RenderOptions,
  ): Promise<Drawn<T>> {
    if (!isCurrent(deps, sessionId)) return {};
    const late = new AbortController();
    const time = startTimeLimit(deps.renderMs ?? RENDER_MS, () => {
      log.error("Webforge took too long to draw a page");
      late.abort();
    });
    const givenUp = signal === undefined ? late.signal : AbortSignal.any([late.signal, signal]);
    /** Stops `started` if it was started for this drawing, and shown to nobody since (#1561). */
    const putAway = async (started: Shown) => {
      // It stops being the running one at once: only its closing is waited for, within the time.
      if (hooks.running() === started && !started.shown) await unlessStopped(hooks.stop(), givenUp);
    };
    try {
      if (hooks.running()?.sessionId !== sessionId) await unlessStopped(hooks.stop(), givenUp);
      // Given up on while the one before stopped: nothing started.
      if (givenUp.aborted) return {};
      const starting = hooks.start(sessionId);
      const started = await unlessStopped(starting, givenUp);
      if (started === undefined) {
        // Given up on while it started (#2129): put away if it does.
        void starting.then(putAway).catch(() => undefined);
        return {};
      }
      const { server } = started;
      const ended = AbortSignal.any([givenUp, started.stopped]);
      try {
        const built = await buildOnce(
          deps,
          sessionId,
          site,
          ended,
          forPicture
            ? // The page alone, by its path in the build (`about/team` for `about/team.html`).
              { goesOn: true, pictureOnly: { page: page.slice(0, -".html".length) } }
            : // The person keeps the file, so it mustn't lack a section without saying so.
              { goesOn: false, building: time.stop, onProgress },
        );
        if (!forPicture) time.restart();
        if (built?.type !== "previewed") {
          if (built === undefined) return {};
          log.error("Webforge could not build a page to draw", { detail: built.detail });
          return built.problem === undefined ? {} : { problem: built.problem };
        }
        // The site closed, or another opened, while it built: its server has stopped.
        if (hooks.running()?.server !== server || ended.aborted) return {};
        server.showCapture(built);
        try {
          const port = await unlessStopped(server.listen("local"), ended);
          if (port === undefined) return {};
          const url = pageUrl("127.0.0.1", port, `${server.base}${CAPTURE_PATH}`, page);
          const drawn = await unlessStopped(draw(url, ended), ended);
          return drawn === undefined ? {} : { drawn };
        } finally {
          server.showCapture(undefined);
        }
      } finally {
        await putAway(started);
      }
    } catch (error) {
      if (error instanceof NotDrawnError) return { problem: error.problem };
      logFailure("Webforge could not draw a page", error);
      return {};
    } finally {
      time.stop();
    }
  }

  // One drawing at a time: each takes the server's capture files while it's drawn.
  const inTurn = createTurns();

  return {
    render<T>(
      sessionId: string,
      site: SiteContent,
      page: PreviewPage,
      draw: DrawPage<T>,
      options: RenderOptions = {},
    ) {
      const { signal } = options;
      return inTurn(
        () => drawOnce(sessionId, site, page, draw, options),
        // Given up on before its turn (#2129): nothing built, and it answers at once.
        signal === undefined ? undefined : { signal, answer: (): Drawn<T> => ({}) },
      );
    },
  };
}
