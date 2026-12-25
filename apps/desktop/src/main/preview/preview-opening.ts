import type { PreviewJob } from "../../shared/export-worker-protocol.js";
import type { SiteContent } from "../../shared/ipc/site.js";
import { snapshotOf } from "../export/export-ipc.js";
import { log } from "../log.js";
import type { PreviewBuilder } from "./preview-builder.js";
import type { PreviewDeps } from "./preview-deps.js";
import { problemMessage } from "./preview-problem.js";
import type { PreviewScope, PreviewServer } from "./preview-server.js";

/**
 * The preview's server and builder, for one opening. `shown` once a browser or a phone has been
 * given its address: a drawing (5.22, #1561) stops one it started that nothing has shown since,
 * so a version's picture never leaves a server and a builder running that nobody asked for.
 */
type Running = {
  readonly server: PreviewServer;
  readonly builder: PreviewBuilder;
  readonly sessionId: string;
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
  /** Takes `site` as the latest to build; one whose fonts take longer never replaces a later one. */
  take(site: SiteContent): Promise<void>;
  /** Builds the latest site taken, if it hasn't been. */
  build(): void;
  /** Starts `sessionId`'s preview listening on `scope`, shown from now on; its port and base. */
  listen(
    sessionId: string,
    scope: PreviewScope,
    host?: string,
  ): Promise<{ readonly port: number; readonly base: string }>;
};

/** None running yet. */
export function createOpening(
  deps: Pick<PreviewDeps, "startServer" | "startBuilder" | "site" | "jobFor">,
  hooks: OpeningHooks,
): Opening {
  let running: Running | undefined;
  /** The latest site taken: its job, and its images, which a problem names as Media does (#2859). */
  let latest: { readonly job: PreviewJob; readonly media: SiteContent["media"] } | undefined;
  /** The one last asked to be built. */
  let requested: typeof latest;
  // Each site taken in turn: one whose fonts take longer to read never replaces a later one.
  let taken = 0;

  const build = () => {
    if (running === undefined || latest === undefined || latest === requested) return;
    requested = latest;
    running.server.building();
    running.builder.request(latest.job);
  };

  const stop = async () => {
    hooks.stopping();
    const stopping = running;
    running = undefined;
    latest = undefined;
    requested = undefined;
    if (stopping === undefined) return;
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
          server.update(outcome, builder.busy());
          return;
        }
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
          server.failed();
        } else server.failed(problemMessage(problem, requested?.media ?? []));
      },
      (hash) => site.readMedia(hash),
    );
    // A browser that starts watching gets the latest edits built.
    server.onWatch(() => {
      build();
      return builder.busy();
    });
    server.onPhoneStopped(hooks.phoneStopped);
    running = { server, builder, sessionId, shown: false };
    return running;
  };

  return {
    running: () => running,
    start,
    stop,
    async take(site) {
      const turn = ++taken;
      const job = await deps.jobFor(snapshotOf(site));
      if (turn !== taken) return;
      latest = { job, media: site.media };
    },
    build,
    async listen(sessionId, scope, host) {
      const started = await start(sessionId);
      started.shown = true;
      const { server } = started;
      const port = await server.listen(scope, host);
      build();
      return { port, base: (scope === "network" ? server.phoneBase() : undefined) ?? server.base };
    },
  };
}
