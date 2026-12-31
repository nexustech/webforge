import type { ipcDomains } from "../../../../shared/ipc-contract.js";
import type { RowsOf } from "../call-row.test-helper.js";
import { projectEntries } from "../project-entries.test-helper.js";

/** The rows of `project`'s calls (#3100): see `call-row.test-helper.ts`. */
export const projectRows: RowsOf<typeof ipcDomains.project> = {
  create: { covered: projectEntries.create },
  newSiteLanguage: {
    nobodyWaits: "work behind the scenes",
    why: "Start a Site opens without its choice of language, and the site starts as New Site's does",
  },
  open: { covered: projectEntries.open },
  saveZip: { covered: projectEntries.saveZip },
  keptCopy: {
    nobodyWaits: "work behind the scenes",
    why: "Whether the site has a copy from before an update: without it, File doesn't offer one",
  },
  saveKeptCopy: { covered: projectEntries.saveKeptCopy },
  openZip: { covered: projectEntries.openZip },
  takeBusinessAbout: { covered: projectEntries.takeBusinessAbout },
  close: { covered: projectEntries.close },
  getCurrent: { covered: projectEntries.getCurrent },
  readSite: { covered: projectEntries.readSite },
  commit: { covered: projectEntries.commit },
  listRecent: { covered: projectEntries.listRecent },
  openRecent: { covered: projectEntries.openRecent },
  pinRecent: { covered: projectEntries.pinRecent },
  removeRecent: { covered: projectEntries.removeRecent },
  clearRecent: { covered: projectEntries.clearRecent },
  getUiState: {
    nobodyWaits: "work behind the scenes",
    why: "How the site was last worked on: without it, it opens in Design mode",
  },
  setUiState: { covered: projectEntries.setUiState },
};
