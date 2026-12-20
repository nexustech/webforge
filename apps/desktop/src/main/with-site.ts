import type { StaleReason } from "../shared/ipc/project.js";

/** What {@link withSite} asks: {@link ProjectSession.staleReason}. */
export type OpenSite = {
  staleReason(sessionId: string): StaleReason | undefined;
};

/**
 * A handler for a call about the open site (#1988), for a domain's `impl` (#1987): `work`, once the
 * opening the call names (its first argument) is the open site's; otherwise `onStale` answers, with
 * why it isn't (R6). The usual place a handler asks this before it starts; the few that ask for
 * themselves do something else first, count the answer inline, or hold the site rather than the
 * session (export, preview). `onStale` is each call's own, as calls answer it differently on
 * purpose (`canceled`, a failure with the reason, `null`).
 *
 * Only the check before the work: a call that then waits (for a dialog, the gate, a file) asks
 * again after, through its site's own `staleReason()`, as R6 and R13b need.
 */
export function withSite<A extends readonly unknown[], R, S>(
  session: OpenSite,
  work: (sessionId: string, ...args: A) => R,
  onStale: (reason: StaleReason) => S,
): (sessionId: string, ...args: A) => R | S {
  return (sessionId, ...args) => {
    const reason = session.staleReason(sessionId);
    return reason === undefined ? work(sessionId, ...args) : onStale(reason);
  };
}

/** What {@link withProject} asks: {@link OpenSite}, and the open site's project id. */
export type OpenProject = OpenSite & {
  projectId(): string | undefined;
};

/**
 * {@link withSite} for a call kept by the open site's project id in Webforge's own data, as code
 * trust (#649) and AI apps' *Work without asking* (UA-9) are: `work` with that id, once the call's
 * opening is the open site's; a failure saying why otherwise.
 */
export const withProject = <A extends readonly unknown[], R>(
  session: OpenProject,
  work: (projectId: string, ...args: A) => R,
) =>
  withSite(
    session,
    (_sessionId: string, ...args: A) => {
      const projectId = session.projectId();
      return projectId === undefined ? staleFailure("no-site") : work(projectId, ...args);
    },
    staleFailure,
  );

/** The usual `onStale`: the call failed, saying why ({@link siteFailure}'s first reasons). */
export const staleFailure = <R extends StaleReason>(reason: R) =>
  ({ status: "failed", reason }) as const;

/**
 * The `onStale` of a copy the person asked for (#663): `canceled` once another site has opened, as
 * the site they meant has gone; a failure when none is open.
 */
export const staleCanceled = (reason: StaleReason) =>
  reason === "stale-session" ? ({ status: "canceled" } as const) : staleFailure(reason);
