import type { ipcDomains } from "../../../../shared/ipc-contract.js";
import type { RowsOf } from "../call-row.test-helper.js";
import { previewEntries } from "../preview-entries.test-helper.js";

/** The rows of `preview`'s calls (#3100): see `call-row.test-helper.ts`. */
export const previewRows: RowsOf<typeof ipcDomains.preview> = {
  open: { covered: previewEntries.open },
  nextOpened: {
    nobodyWaits: "work behind the scenes",
    why: "An AI app waits for the preview's address, not the person, and is told there is none",
  },
  cancelNext: {
    nobodyWaits: "a clean-up",
    why: "Ends an AI app's wait for the preview's address, which main also ends by itself",
  },
  openVersion: { covered: previewEntries.openVersion },
  update: {
    nobodyWaits: "work behind the scenes",
    why: "The browser's preview follows the site: the next change sends the whole site again",
  },
  show: {
    nobodyWaits: "work behind the scenes",
    why: "The browser follows the page shown: without it, it stays on the page it had",
  },
  phone: { covered: previewEntries.phone },
  stopPhone: { covered: previewEntries.stopPhone },
  savePage: { covered: previewEntries.savePage },
  cancelSavePage: { covered: previewEntries.cancelSavePage },
};
