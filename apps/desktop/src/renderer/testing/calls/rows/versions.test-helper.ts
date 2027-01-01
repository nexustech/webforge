import type { ipcDomains } from "../../../../shared/ipc-contract.js";
import type { RowsOf } from "../call-row.test-helper.js";
import { versionsEntries } from "../versions-entries.test-helper.js";

/** The rows of `versions`'s calls (#3100): see `call-row.test-helper.ts`. */
export const versionsRows: RowsOf<typeof ipcDomains.versions> = {
  list: { covered: versionsEntries.list },
  save: { covered: versionsEntries.save },
  update: { covered: versionsEntries.update },
  delete: { covered: versionsEntries.delete },
  cleanUp: { covered: versionsEntries.cleanUp },
  addPicture: {
    nobodyWaits: "work behind the scenes",
    why: "A version's small picture, drawn after the version is saved",
    failureHeardBy: "Nobody: the version is kept, and listed without a picture",
  },
  readSite: { covered: versionsEntries.readSite },
  openAsNewSite: { covered: versionsEntries.openAsNewSite },
};
