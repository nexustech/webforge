import type { ipcDomains } from "../../../../shared/ipc-contract.js";
import type { RowsOf } from "../call-row.test-helper.js";

/** The rows of `versions`'s calls (#3100): see `call-row.test-helper.ts`. */
export const versionsRows: RowsOf<typeof ipcDomains.versions> = {
  list: "not covered yet",
  save: "not covered yet",
  update: "not covered yet",
  delete: "not covered yet",
  cleanUp: "not covered yet",
  addPicture: {
    nobodyWaits: "work behind the scenes",
    why: "A version's small picture, drawn after the version is saved",
    failureHeardBy: "Nobody: the version is kept, and listed without a picture",
  },
  readSite: "not covered yet",
  openAsNewSite: "not covered yet",
};
