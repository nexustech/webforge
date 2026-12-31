import type { ipcDomains } from "../../../../shared/ipc-contract.js";
import type { RowsOf } from "../call-row.test-helper.js";

/** The rows of `updates`'s calls (#3100): see `call-row.test-helper.ts`. */
export const updatesRows: RowsOf<typeof ipcDomains.updates> = {
  status: "not covered yet",
  automatic: "not covered yet",
};
