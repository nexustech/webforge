import type { PreviewJob, PreviewOutcome } from "../../shared/export-worker-protocol.js";
import type { PreviewPage } from "../../shared/ipc/preview.js";
import type { SiteContent } from "../../shared/ipc/site.js";
import type { NamedBuildFailure } from "../../shared/what-to-fix.js";
import { snapshotOf } from "../export/export-ipc.js";
import { log, logFailure } from "../log.js";
import { isCurrent, type PreviewDeps, pageUrl } from "./preview-deps.js";
import { CAPTURE_PATH, type PreviewServer } from "./preview-server.js";

/** The preview's running server as drawing sees it: read when needed, never kept (#2511). */
type Shown = {
  readonly server: Pick<PreviewServer, "base" | "listen" | "showCapture">;
  readonly sessionId: string;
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

/** Drawing a page of a site as it is now, apart from the preview's builds (5.22). */
export type Drawing = {
  /** Draws `page` of `site` with `draw`, one at a time, within a time: see `Preview.render`. */
  render<T>(
    sessionId: string,
    site: SiteContent,
    page: PreviewPage,
    draw: (url: string) => Promise<T>,
    options?: RenderOptions,
  ): Promise<Drawn<T>>;
};

/** How `Preview.render` draws a page: see there. */
export type RenderOptions = {
  readonly signal?: AbortSignal | undefined;
  readonly forPicture?: boolean | undefined;
};

/**
 * `site` built once, by a builder of its own so the editor's builds never drop it; none once
 * `stopped`, whose builder then closes (4.6, 5.22), or never starts if it already was (#2129).
 */
export async function buildOnce(
  deps: Pick<PreviewDeps, "startBuilder" | "site" | "jobFor">,
  sessionId: string,
  site: SiteContent,
  stopped?: AbortSignal,
  /** A build for a picture of one page alone (#2129). */
  pictureOnly?: PreviewJob["pictureOnly"],
): Promise<PreviewOutcome | undefined> {
  const job = {
    ...(await deps.jobFor(snapshotOf(site))),
    ...(pictureOnly === undefined ? {} : { pictureOnly }),
  };
  // Stopped while the job was made: an abort's listener added from here on would never be called.
  if (stopped?.aborted) return undefined;
  const media = deps.site(sessionId);
  return new Promise<PreviewOutcome | undefined>((resolve) => {
    const builder = deps.startBuilder(
      (outcome) => {
        builder.close();
        resolve(outcome);
      },
      (hash) => media.readMedia(hash),
    );
    stopped?.addEventListener(
      "abort",
      () => {
        builder.close();
        resolve(undefined);
      },
      { once: true },
    );
    builder.request(job);
  });
}

/** How long a page has to be built and drawn as a picture or a PDF, all told (5.22). */
const RENDER_MS = 180_000;

/** Nothing drawing yet. */
export function createDrawing(
  deps: Pick<PreviewDeps, "startBuilder" | "site" | "jobFor" | "renderMs">,
  hooks: DrawingHooks,
): Drawing {
  /** Builds `site` once and draws `page` of it with `draw` (5.22). */
  async function drawOnce<T>(
    sessionId: string,
    site: SiteContent,
    page: PreviewPage,
    draw: (url: string) => Promise<T>,
    stopped: AbortSignal,
    pictureOnly: PreviewJob["pictureOnly"],
  ): Promise<Drawn<T>> {
    if (!isCurrent(deps, sessionId)) return {};
    try {
      if (hooks.running()?.sessionId !== sessionId) await hooks.stop();
      const started = await hooks.start(sessionId);
      const { server } = started;
      try {
        // Given up on while the preview started (#2129): nothing built.
        if (stopped.aborted) return {};
        const built = await buildOnce(deps, sessionId, site, stopped, pictureOnly);
        if (built?.type !== "previewed") {
          if (built === undefined) return {};
          log.error("Webforge could not build a page to draw", { detail: built.detail });
          return built.problem === undefined ? {} : { problem: built.problem };
        }
        // The site closed, or another opened, while it built: its server has stopped.
        if (hooks.running()?.server !== server || stopped.aborted) return {};
        server.showCapture(built);
        try {
          const port = await server.listen("local");
          const url = pageUrl("127.0.0.1", port, `${server.base}${CAPTURE_PATH}`, page);
          return { drawn: await draw(url) };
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
    }
  }

  // One drawing at a time: each takes the server's capture files while it's drawn.
  let drawing: Promise<unknown> = Promise.resolve();

  return {
    render<T>(
      sessionId: string,
      site: SiteContent,
      page: PreviewPage,
      draw: (url: string) => Promise<T>,
      { signal, forPicture = false }: RenderOptions = {},
    ) {
      const turn = drawing.then((): Drawn<T> | Promise<Drawn<T>> => {
        // Given up on before its turn (#2129): nothing built, and the next goes at once.
        if (signal?.aborted) return {};
        // Built and drawn within a time, all told: a build that never answers mustn't keep the
        // saves off, nor hold every later one behind it. Its builder closes when time's up, or
        // when whoever asked gives up on it (#2129): the build ends, its capture files are taken
        // away in its own `finally`, and then the next drawing has its turn.
        const stopped = new AbortController();
        const ended =
          signal === undefined ? stopped.signal : AbortSignal.any([signal, stopped.signal]);
        // The page alone, by its path in the build (`about/team` for `about/team.html`).
        const pictureOnly = forPicture ? { page: page.slice(0, -".html".length) } : undefined;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const late = new Promise<Drawn<T>>((resolve) => {
          timer = setTimeout(() => {
            log.error("Webforge took too long to draw a page");
            stopped.abort();
            resolve({});
          }, deps.renderMs ?? RENDER_MS);
        });
        return Promise.race([
          drawOnce(sessionId, site, page, draw, ended, pictureOnly),
          late,
        ]).finally(() => clearTimeout(timer));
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
