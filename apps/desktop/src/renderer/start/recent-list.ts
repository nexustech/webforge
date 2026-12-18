import { createStore, type StoreApi } from "zustand/vanilla";
import type { ProjectApi } from "../../shared/ipc/project.js";
import type { RecentSite } from "../../shared/ipc-contract.js";
import { callMain } from "../call-main.js";
import { createGenerations } from "../editor/generations.js";

/**
 * The recent sites (3.18), one list for the window (#2008): the start screen's Recent list and File
 * › Open Recent show the same, and each reads it again after a change.
 */
export type RecentList = {
  /** The sites, `undefined` until first read. */
  readonly sites: StoreApi<readonly RecentSite[] | undefined>;
  /**
   * Reads them again: a site was opened, taken off the list, pinned or cleared. A list that can't
   * be read says so (#1971), and keeps what it showed, or is empty if it showed nothing yet.
   */
  relist(): Promise<void>;
};

/**
 * The window's recent sites, read from `project` when asked (`relist`), saying `unreadable` when
 * they can't be: each window names its own way to open a site instead.
 */
export function createRecentList(
  project: Pick<ProjectApi, "listRecent">,
  unreadable: string,
): RecentList {
  const sites = createStore<readonly RecentSite[] | undefined>(() => undefined);
  // The latest read wins (#2499): an older one that answers after it changes nothing.
  const reads = createGenerations(sites);
  return {
    sites,
    async relist() {
      reads.end();
      const set = reads.setter();
      const read = await callMain(() => project.listRecent(), {
        context: "site.recent",
        failed: unreadable,
      });
      // A new list each time, even one kept as it was: whoever follows it hears the read ended.
      // The store holds the list alone, so it's replaced.
      set.replace([...(read ?? sites.getState() ?? [])]);
    },
  };
}
