import type { ipcDomains } from "../../../../shared/ipc-contract.js";
import type { RowsOf } from "../call-row.test-helper.js";
import { themesEntries } from "../themes-entries.test-helper.js";

/** The rows of `themes`'s calls (#3100): see `call-row.test-helper.ts`. */
export const themesRows: RowsOf<typeof ipcDomains.themes> = {
  list: { covered: themesEntries.list },
  keep: { covered: themesEntries.keep },
  remove: { covered: themesEntries.remove },
};
