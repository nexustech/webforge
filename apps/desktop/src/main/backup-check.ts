import type { BackupInfo } from "./backups.js";
import type { BackupState, SiteReaders } from "./site/site-readers.js";
import { defaultTimers, type Timers } from "./timers.js";

/**
 * How long a check of a site's backups may take in all, however many there are: the person waits for
 * it, with no window yet when the site was given at launch. Five backups of 402 MB took 2.1 s (#3164).
 */
export const CHECK_LIMIT_MS = 5_000;

/** What came of a check: see {@link BackupCheck}. */
export type BackupsChecked = {
  /** What's known of each backup looked at, by its path; one not looked at is missing. */
  readonly states: ReadonlyMap<string, BackupState>;
  /** Webforge is quitting, which stopped it. */
  readonly stopped: boolean;
};

/**
 * Checks which of a site's backups this version can read (#3164), in a thread: `backups` in their
 * order, until `enough` says one will do or {@link CHECK_LIMIT_MS} have passed.
 */
export type BackupCheck = (
  backups: readonly BackupInfo[],
  enough: (state: BackupState) => boolean,
) => Promise<BackupsChecked>;

/** Makes the check, each in a thread of its own that ends with it. */
export function createBackupCheck(
  readers: Pick<SiteReaders, "withReader">,
  timers: Timers = defaultTimers,
): BackupCheck {
  return (backups, enough) =>
    readers.withReader(async (reader) => {
      const states = new Map<string, BackupState>();
      const check = async (): Promise<BackupsChecked> => {
        for (const { path } of backups) {
          const state = await reader.checkSite(path);
          if (reader.stopped()) return { states, stopped: true };
          states.set(path, state);
          if (enough(state)) break;
        }
        return { states, stopped: false };
      };
      let timer: unknown;
      // Out of time, the thread is stopped as this ends, and what it says after is dropped.
      const late = new Promise<BackupsChecked>((resolve) => {
        timer = timers.setTimeout(
          () => resolve({ states: new Map(states), stopped: false }),
          CHECK_LIMIT_MS,
        );
      });
      try {
        return await Promise.race([check(), late]);
      } finally {
        timers.clearTimeout(timer);
      }
    });
}
