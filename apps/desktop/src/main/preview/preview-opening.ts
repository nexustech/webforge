import type { PreviewJob } from "../../shared/export-worker-protocol.js";
import type { SiteContent } from "../../shared/ipc/site.js";
import { snapshotOf } from "../export/export-ipc.js";
import { log } from "../log.js";
import type { PreviewBuilder } from "./preview-builder.js";
import type { PreviewDeps } from "./preview-deps.js";
import { problemMessage } from "./preview-problem.js";
import type { OpenBrowsers, PreviewScope, PreviewServer } from "./preview-server.js";

/**
 * The preview's server and builder, for one opening. `shown` once a browser or a phone has been
 * given its address: a drawing (5.22, #1561) stops one it started that nothing has shown since,
 * so a version's picture never leaves a server and a builder running that nobody asked for.
 */
type Running = {
  readonly server: PreviewServer;
  readonly builder: PreviewBuilder;
  readonly sessionId: string;
  /** Aborted as it stops: a build of its own for a page or a version ends with it (#2849). */
  readonly stopped: AbortSignal;
  shown: boolean;
};

/** What the opening tells the preview of (#2511). */
export type OpeningHooks = {
  /** It's stopping: before its builder and its server, as the phone's check must stop first. */
  readonly stopping: () => void;
  /** Its server stopped the phone's listener by itself, unused. */
  readonly phoneStopped: () => void;
};

/**
 * One opening of the site's preview (3.2, #2511): its server and builder, and the latest site to
 * build, built only while a browser shows it.
 */
export type Opening = {
  /** The running preview, read when needed: a stop replaces it at any time. */
  running(): Running | undefined;
  /** The preview of opening `sessionId`: the running one, or a new one in place of another's. */
  start(sessionId: string): Promise<Running>;
  /** Stops the running preview, if any, and forgets the site taken. */
  stop(): Promise<void>;
  /**
   * Takes `site`, opening `sessionId`'s, as the latest to build, and builds it at once if a browser
   * shows that opening's preview or waits for a page of it. One whose fonts take longer never
   * replaces a later one.
   */
  take(sessionId: string, site: SiteContent): Promise<void>;
  /**
   * Starts `sessionId`'s preview listening on `scope`, shown from now on; its server, port and
   * base, or none when it was stopped meanwhile, or that listener was: nothing opens there (#2577).
   */
  listen(
    sessionId: string,
    scope: PreviewScope,
    host?: string,
  ): Promise<
    { readonly server: PreviewServer; readonly port: number; readonly base: string } | undefined
  >;
};

/** None running yet. */
export function createOpening(
  deps: Pick<PreviewDeps, "startServer" | "startBuilder" | "site" | "jobFor">,
  hooks: OpeningHooks,
): Opening {
  let running: Running | undefined;
  /** Aborts the running preview's `stopped`. */
  let stopRunning = new AbortController();
  /** The latest site taken: its job, and its images, which a problem names as Media does (#2859). */
  let latest: { readonly job: PreviewJob; readonly media: SiteContent["media"] } | undefined;
  /** The one last asked to be built. */
  let requested: typeof latest;
  // Each site taken in turn: one whose fonts take longer to read never replaces a later one.
  let taken = 0;
  /** Whether the latest is still being taken: its build is asked for as it ends (#2881). */
  let taking = false;
  /** Gives up what making the job of the latest site taken still has to draw (C5). */
  let replaced = new AbortController();
  /**
   * What was open as the first build since the last good one was asked for: a browser opened after
   * it is told if a build fails (#2859).
   */
  let since: OpenBrowsers | undefined;
  /** The same for the first build asked for that's still waiting behind the one under way (#2881). */
  let behind: OpenBrowsers | undefined;

  /** Whether a build is coming: one under way or waiting, or a site being taken to build. */
  const coming = () => taking || (running?.builder.busy() ?? false);

  /** Builds the latest site taken, if it hasn't been. */
  const build = () => {
    if (running === undefined || latest === undefined || latest === requested) return;
    requested = latest;
    const open = running.server.openNow();
    since ??= open;
    if (running.builder.busy()) behind ??= open;
    running.builder.request(latest.job);
  };

  const stop = async () => {
    hooks.stopping();
    const stopping = running;
    running = undefined;
    latest = undefined;
    requested = undefined;
    since = undefined;
    behind = undefined;
    if (stopping === undefined) return;
    stopRunning.abort();
    stopping.builder.close();
    await stopping.server.close();
  };

  const start = async (sessionId: string) => {
    if (running?.sessionId === sessionId) return running;
    // Another opening's: `open` and `phone` stop it before they take the site, which this keeps.
    if (running !== undefined) await stop();
    const site = deps.site(sessionId);
    const server = deps.startServer();
    const builder = deps.startBuilder(
      (outcome) => {
        if (outcome.type === "previewed") {
          since = behind;
          behind = undefined;
          server.update(outcome, coming());
          return;
        }
        // The next build is still one since the last good one: `since` is older than it.
        behind = undefined;
        log.error("Webforge could not build the preview", { detail: outcome.detail });
        // An edit since is being built: its outcome is the one to tell.
        if (builder.busy()) return;
        // One made while nothing watched hasn't been asked for: it may have fixed this already.
        if (latest !== requested) {
          build();
          return;
        }
        const { problem } = outcome;
        // Nothing for the person to fix, so the next page asked for tries again: never by itself,
        // or a build that always fails would go on for ever. A problem waits for the edit.
        if (problem === undefined) {
          requested = undefined;
          since = undefined;
          server.failed(undefined, undefined, coming());
        } else server.failed(problemMessage(problem, requested?.media ?? []), since, coming());
      },
      (hash) => site.readMedia(hash),
    );
    // A browser that starts watching gets the latest edits built.
    server.onWatch(() => {
      build();
      return coming();
    });
    server.onPhoneStopped(hooks.phoneStopped);
    stopRunning = new AbortController();
    running = { server, builder, sessionId, stopped: stopRunning.signal, shown: false };
    return running;
  };

  return {
    running: () => running,
    start,
    stop,
    async take(sessionId, site) {
      const turn = ++taken;
      taking = true;
      // The one before it is no longer wanted, nor what it still has to draw.
      replaced.abort();
      replaced = new AbortController();
      const { signal } = replaced;
      let job: PreviewJob;
      try {
        job = await deps.jobFor(snapshotOf(site), site.sources ?? {}, { signal, goesOn: true });
      } catch (error) {
        if (turn === taken) {
          taking = false;
          if (!coming()) running?.server.notComing();
        }
        throw error;
      }
      if (turn !== taken) return;
      // In one step: nothing sees the site taken and its build not asked for.
      taking = false;
      latest = { job, media: site.media };
      if (running?.sessionId === sessionId && running.server.watching() > 0) build();
    },
    async listen(sessionId, scope, host) {
      const started = await start(sessionId);
      started.shown = true;
      const { server } = started;
      const port = await server.listen(scope, host);
      const base = scope === "network" ? server.phoneBase() : server.base;
      if (started.stopped.aborted || base === undefined) return undefined;
      build();
      return { server, port, base };
    },
  };
}
