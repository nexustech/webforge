import type { ipcDomains } from "../../../../shared/ipc-contract.js";
import type { RowsOf } from "../call-row.test-helper.js";

/** The rows of `clipboard`'s calls (#3100): see `call-row.test-helper.ts`. */
export const clipboardRows: RowsOf<typeof ipcDomains.clipboard> = {
  write: "not covered yet",
  read: "not covered yet",
  copyText: "not covered yet",
};
