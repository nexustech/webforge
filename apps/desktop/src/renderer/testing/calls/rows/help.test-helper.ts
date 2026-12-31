import type { ipcDomains } from "../../../../shared/ipc-contract.js";
import type { RowsOf } from "../call-row.test-helper.js";

/** The rows of `help`'s calls (#3100): see `call-row.test-helper.ts`. */
export const helpRows: RowsOf<typeof ipcDomains.help> = {
  open: "not covered yet",
};
