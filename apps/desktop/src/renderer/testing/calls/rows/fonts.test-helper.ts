import type { ipcDomains } from "../../../../shared/ipc-contract.js";
import type { RowsOf } from "../call-row.test-helper.js";
import { fontsEntries } from "../fonts-entries.test-helper.js";

/** The rows of `fonts`'s calls (#3100): see `call-row.test-helper.ts`. */
export const fontsRows: RowsOf<typeof ipcDomains.fonts> = {
  list: { covered: fontsEntries.list },
  browse: { covered: fontsEntries.browse },
  download: { covered: fontsEntries.download },
};
