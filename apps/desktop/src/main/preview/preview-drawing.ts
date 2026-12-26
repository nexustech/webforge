import type { PreviewJob, PreviewOutcome } from "../../shared/export-worker-protocol.js";
import type { PreviewPage } from "../../shared/ipc/preview.js";
import type { SiteContent } from "../../shared/ipc/site.js";
import type { NamedBuildFailure } from "../../shared/what-to-fix.js";
import { snapshotOf } from "../export/export-ipc.js";
import { log, logFailure } from "../log.js";
import { isCurrent, type PreviewDeps, pageUrl } from "./preview-deps.js";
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
export type Drawn<T> = { readonly drawn?: T; readonly problem?: NamedBuildFailure };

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
};

/** `work`'s result, or none as soon as `stopped`: whatever it comes to after that is dropped. */
function unlessStopped<T>(work: Promise<T>, stopped: AbortSignal): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const stop = () => resolve(undefined);
    if (stopped.aborted) stop();
    else stopped.addEventListener("abort", stop, { once: true });
    work.then(resolve, reject).finally(() => stopped.removeEventListener("abort", stop));
  });
}

/** How {@link buildOnce} builds. */
export type BuildOnceOptions = {
  /** A build for a picture of one page alone (#2129). */
  readonly pictureOnly?: PreviewJob["pictureOnly"];
  /** Told as the build is asked for: from here its builder's own limit holds (#2849). */
  readonly building?: (() => void) | undefined;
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
  { pictureOnly, building }: BuildOnceOptions = {},
): Promise<PreviewOutcome | undefined> {
  const made = await unlessStopped(deps.jobFor(snapshotOf(site)), stopped);
  // Stopped while the job was made: an abort's listener added from here on would never be called.
  if (made === undefined || stopped.aborted) return undefined;
  const job = { ...made, ...(pictureOnly === undefined ? {} : { pictureOnly }) };
  const media = deps.site(sessionId);
  building?.();
  return new Promise<PreviewOutcome | undefined>((resolve) => {
    const end = (outcome: PreviewOutcome | undefined) => {
      stopped.removeEventListener("abort", stop);
      builder.close();
      resolve(outcome);
    };
    const stop = () => end(undefined);
    const builder = deps.startBuilder(end, (hash) => media.readMedia(hash));
    stopped.addEventListener("abort", stop, { once: true });
    builder.request(job);
  });
}

/**
 * How long drawing a page may take (5.22). A site's or a version's picture has it for everything,
 * its build of one page included. A page saved as a picture or a PDF has it to get ready, then
 * again to be drawn: its build is of the whole site, and has the builder's own limit (#2849).
 */
const RENDER_MS = 180_000;

/** A time that `over` is called at the end of, unless it's stopped or started again first. */
function countdown(ms: number, over: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => clearTimeout(timer);
  return {
    start: () => {
      stop();
      timer = setTimeout(over, ms);
    },
    stop,
  };
}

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
    { signal, forPicture = false }: RenderOptions,
  ): Promise<Drawn<T>> {
    if (!isCurrent(deps, sessionId)) return {};
    const late = new AbortController();
    const time = countdown(deps.renderMs ?? RENDER_MS, () => {
      log.error("Webforge took too long to draw a page");
      late.abort();
    });
    time.start();
    try {
      if (hooks.running()?.sessionId !== sessionId) await hooks.stop();
      const started = await hooks.start(sessionId);
      const { server } = started;
      const ended = AbortSignal.any([
        late.signal,
        started.stopped,
        ...(signal === undefined ? [] : [signal]),
      ]);
      try {
        // Given up on while the preview started (#2129): nothing built.
        if (ended.aborted) return {};
        const built = await buildOnce(
          deps,
          sessionId,
          site,
          ended,
          forPicture
            ? // The page alone, by its path in the build (`about/team` for `about/team.html`).
              { pictureOnly: { page: page.slice(0, -".html".length) } }
            : { building: time.stop },
        );
        if (built?.type !== "previewed") {
          if (built === undefined) return {};
          log.error("Webforge could not build a page to draw", { detail: built.detail });
          return built.problem === undefined ? {} : { problem: built.problem };
        }
        // The site closed, or another opened, while it built: its server has stopped.
        if (hooks.running()?.server !== server || ended.aborted) return {};
        if (!forPicture) time.start();
        server.showCapture(built);
        try {
          const port = await server.listen("local");
          const url = pageUrl("127.0.0.1", port, `${server.base}${CAPTURE_PATH}`, page);
          const drawn = await unlessStopped(draw(url, ended), ended);
          return drawn === undefined ? {} : { drawn };
        } finally {
          server.showCapture(undefined);
        }
      } finally {
        // Started for this drawing, and shown to nobody since: stopped again (#1561).
        if (hooks.running() === started && !started.shown) await hooks.stop();
      }
    } catch (error) {
      logFailure("Webforge could not draw a page", error);
      return {};
    } finally {
      time.stop();
    }
  }

  // One drawing at a time: each takes the server's capture files while it's drawn.
  let drawing: Promise<unknown> = Promise.resolve();

  return {
    render<T>(
      sessionId: string,
      site: SiteContent,
      page: PreviewPage,
      draw: DrawPage<T>,
      options: RenderOptions = {},
    ) {
      const turn = drawing.then((): Drawn<T> | Promise<Drawn<T>> => {
        // Given up on before its turn (#2129): nothing built, and the next goes at once.
        if (options.signal?.aborted) return {};
        return drawOnce(sessionId, site, page, draw, options);
      });
      // Waited on, not kept: a drawing's result can be a whole picture or PDF.
      drawing = turn.then(
        () => undefined,
        () => undefined,
      );
      return turn;
    },
  };
}
