import type { ipcDomains } from "../../../../shared/ipc-contract.js";
import type { RowsOf } from "../call-row.test-helper.js";

/** The rows of `themes`'s calls (#3100): see `call-row.test-helper.ts`. */
export const themesRows: RowsOf<typeof ipcDomains.themes> = {
  list: "not covered yet",
  keep: "not covered yet",
  remove: "not covered yet",
};
