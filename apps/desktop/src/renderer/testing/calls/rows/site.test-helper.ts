import type { ipcDomains } from "../../../../shared/ipc-contract.js";
import type { RowsOf } from "../call-row.test-helper.js";
import { siteEntries } from "../site-entries.test-helper.js";

/** The rows of `site`'s calls (#3100): see `call-row.test-helper.ts`. */
export const siteRows: RowsOf<typeof ipcDomains.site> = {
  export: { covered: siteEntries.export },
  pageSizes: { covered: siteEntries.pageSizes },
  exportChoices: { covered: siteEntries.exportChoices },
  setExportChoices: {
    nobodyWaits: "kept for next time",
    why: "The export goes on with what was chosen: the next one starts from the choices before",
  },
  openExport: { covered: siteEntries.openExport },
  showExport: { covered: siteEntries.showExport },
  cancelExport: { covered: siteEntries.cancelExport },
  bundleFile: { covered: siteEntries.bundleFile },
};
