import type { ProjectStore } from "@webforge/storage";
import { logFailure } from "./log.js";

/**
 * Work with the open site's store while it holds the gate's shared side (R13b), for the main
 * process's other users of the file, such as backups. Gives `undefined` without running `work`
 * when the site it was given for has closed meanwhile.
 */
export type SiteStoreAccess = <T>(
  work: (store: ProjectStore) => T | Promise<T>,
) => Promise<T | undefined>;

/**
 * What a {@link ProjectSession} tells its listeners, e.g. the backup schedule and the app's
 * features (A12).
 */
export type ProjectSessionEvents = {
  /** A site was opened or created; `access` reaches its store through the gate. */
  opened?(access: SiteStoreAccess, path: string): void;
  /** Changes to the open site were saved. */
  committed?(): void;
  /** The open site was closed. */
  closed?(): void;
};

/**
 * Tells every listener of `event`, in order. One that throws is logged by its code only, and the
 * others are still told: a feature's failure never stops a site opening, saving or closing.
 */
export function tell<E extends keyof ProjectSessionEvents>(
  listeners: readonly ProjectSessionEvents[],
  event: E,
  ...args: Parameters<NonNullable<ProjectSessionEvents[E]>>
): void {
  for (const listener of listeners) {
    try {
      (listener[event] as ((...each: typeof args) => void) | undefined)?.(...args);
    } catch (error) {
      logFailure(`Webforge could not act on the site being ${event}`, error);
    }
  }
}
