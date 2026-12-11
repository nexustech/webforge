import { t } from "@webforge/i18n";
import { createStore, type StoreApi } from "zustand/vanilla";
import type { ProjectApi } from "../../shared/ipc/project.js";
import type { RecentSite } from "../../shared/ipc-contract.js";
import { callMain } from "../call-main.js";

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

/** The window's recent sites, read from `project` when asked (`relist`). */
export function createRecentList(project: Pick<ProjectApi, "listRecent">): RecentList {
  const sites = createStore<readonly RecentSite[] | undefined>(() => undefined);
  return {
    sites,
    async relist() {
      const read = await callMain(() => project.listRecent(), {
        context: "site.recent",
        failed: t("site.start.listUnreadable"),
      });
      sites.setState(read ?? sites.getState() ?? [], true);
    },
  };
}
