import type { PreviewOutcome } from "../shared/export-worker-protocol.js";
import type { PreviewPage } from "../shared/ipc/preview.js";
import type { SiteContent } from "../shared/ipc/site.js";
import { snapshotOf } from "./export-ipc.js";
import { log } from "./log.js";
import { codeOf, type PreviewDeps, pageUrl, RENDER_MS } from "./preview-deps.js";
import { CAPTURE_PATH, type PreviewServer } from "./preview-server.js";

/** The preview's running server as drawing sees it: read when needed, never kept (#2511). */
type Shown = {
  readonly server: Pick<PreviewServer, "base" | "listen" | "showCapture">;
  readonly sessionId: string;
  readonly shown: boolean;
};

/** What drawing reaches of the preview's opening, which `createPreview` gives it (#2511). */
export type DrawingHooks = {
  /** Whether opening `sessionId` is still the open site's. */
  readonly current: (sessionId: string) => boolean;
  /** The running preview now: a stop replaces it at any time. */
  readonly running: () => Shown | undefined;
  readonly start: (sessionId: string) => Promise<Shown>;
  readonly stop: () => Promise<void>;
};

/** Building a site once, apart from the preview's builds, and drawing a page of it (4.6, 5.22). */
export type Drawing = {
  /**
   * `site` built once, by a builder of its own so the editor's builds never drop it; none once
   * `stopped`, whose builder then closes.
   */
  buildOnce(
    sessionId: string,
    site: SiteContent,
    stopped?: AbortSignal,
  ): Promise<PreviewOutcome | undefined>;
  /** Draws `page` of `site` with `draw`, one at a time, within a time: see `Preview.render`. */
  render<T>(
    sessionId: string,
    site: SiteContent,
    page: PreviewPage,
    draw: (url: string) => Promise<T>,
  ): Promise<T | undefined>;
};

/** Nothing drawing yet. */
export function createDrawing(
  deps: Pick<PreviewDeps, "startBuilder" | "site" | "jobFor" | "renderMs">,
  hooks: DrawingHooks,
): Drawing {
  const buildOnce: Drawing["buildOnce"] = async (sessionId, site, stopped) => {
    const job = await deps.jobFor(snapshotOf(site));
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
  };

  /** Builds `site` once and draws `page` of it with `draw` (5.22). */
  async function drawOnce<T>(
    sessionId: string,
    site: SiteContent,
    page: PreviewPage,
    draw: (url: string) => Promise<T>,
    stopped: AbortSignal,
  ): Promise<T | undefined> {
    if (!hooks.current(sessionId)) return undefined;
    try {
      if (hooks.running()?.sessionId !== sessionId) await hooks.stop();
      const started = await hooks.start(sessionId);
      const { server } = started;
      try {
        const built = await buildOnce(sessionId, site, stopped);
        if (built?.type !== "previewed") {
          if (built !== undefined) {
            log.error("Webforge could not build a page to draw", { detail: built.detail });
          }
          return undefined;
        }
        // The site closed, or another opened, while it built: its server has stopped.
        if (hooks.running()?.server !== server || stopped.aborted) return undefined;
        server.showCapture(built);
        try {
          const port = await server.listen("local");
          return await draw(pageUrl("127.0.0.1", port, `${server.base}${CAPTURE_PATH}`, page));
        } finally {
          server.showCapture(undefined);
        }
      } finally {
        // Started for this drawing, and shown to nobody since: stopped again (#1561).
        if (hooks.running() === started && !started.shown) await hooks.stop();
      }
    } catch (error) {
      log.error("Webforge could not draw a page", { code: codeOf(error) });
      return undefined;
    }
  }

  // One drawing at a time: each takes the server's capture files while it's drawn.
  let drawing: Promise<unknown> = Promise.resolve();

  return {
    buildOnce,
    render(sessionId, site, page, draw) {
      const turn = drawing.then(() => {
        // Built and drawn within a time, all told: a build that never answers mustn't keep the
        // saves off, nor hold every later one behind it. Its builder closes when time's up.
        const stopped = new AbortController();
        let timer: ReturnType<typeof setTimeout> | undefined;
        const late = new Promise<undefined>((resolve) => {
          timer = setTimeout(() => {
            log.error("Webforge took too long to draw a page");
            stopped.abort();
            resolve(undefined);
          }, deps.renderMs ?? RENDER_MS);
        });
        return Promise.race([drawOnce(sessionId, site, page, draw, stopped.signal), late]).finally(
          () => clearTimeout(timer),
        );
      });
      drawing = turn.catch(() => undefined);
      return turn;
    },
  };
}
