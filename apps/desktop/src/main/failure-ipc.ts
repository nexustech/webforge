import { appChannels } from "../shared/ipc/app.js";
import type { CallsFeature } from "./app-feature.js";
import { registerDomain } from "./ipc.js";
import { log } from "./log.js";

/**
 * At most this many handled failures a minute reach the log, as for crash reports: a renderer
 * failing in a loop mustn't fill the 1 MB log and rotate out everything useful.
 */
const MAX_LOGGED_PER_MINUTE = 10;

/** What the failure log works with (#2003). */
export type FailureLogDeps = {
  /** The time, in milliseconds: `Date.now` unless a test sets it. */
  readonly now?: () => number;
};

/**
 * The failure log as a feature (R12, #2003), `app:log-failure`: a failure the renderer handled goes
 * into the app's log, by where it happened and the error's name and code. The contract lets nothing
 * else through. Past {@link MAX_LOGGED_PER_MINUTE}, failures are counted instead, and the next line
 * that is logged says how many were left out.
 */
export function failureLogFeature(deps: FailureLogDeps = {}): CallsFeature {
  return {
    register(ipc, isTrustedSender) {
      const now = deps.now ?? Date.now;
      let recent: number[] = [];
      let dropped = 0;
      registerDomain(
        ipc,
        isTrustedSender,
        { logFailure: appChannels.logFailure },
        {
          logFailure: (context, code) => {
            const time = now();
            recent = recent.filter((logged) => time - logged < 60_000);
            if (recent.length >= MAX_LOGGED_PER_MINUTE) {
              dropped += 1;
              return;
            }
            recent.push(time);
            if (dropped > 0) {
              log.warn("The editor handled more failures than the log keeps", { dropped });
              dropped = 0;
            }
            log.warn("The editor handled a failure", { context, code });
          },
        },
      );
    },
  };
}
