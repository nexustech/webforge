import type { ipcDomains } from "../../../../shared/ipc-contract.js";
import type { RowsOf } from "../call-row.test-helper.js";

/** The rows of `project`'s calls (#3100): see `call-row.test-helper.ts`. */
export const projectRows: RowsOf<typeof ipcDomains.project> = {
  create: "not covered yet",
  newSiteLanguage: {
    nobodyWaits: "work behind the scenes",
    why: "Start a Site opens without its choice of language, and the site starts as New Site's does",
  },
  open: "not covered yet",
  saveZip: "not covered yet",
  keptCopy: "not covered yet",
  saveKeptCopy: "not covered yet",
  openZip: "not covered yet",
  takeBusinessAbout: "not covered yet",
  close: "not covered yet",
  getCurrent: "not covered yet",
  readSite: "not covered yet",
  commit: "not covered yet",
  listRecent: "not covered yet",
  openRecent: "not covered yet",
  pinRecent: "not covered yet",
  removeRecent: "not covered yet",
  clearRecent: "not covered yet",
  getUiState: "not covered yet",
  setUiState: "not covered yet",
};
