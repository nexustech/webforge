import type { ipcDomains } from "../../../../shared/ipc-contract.js";
import type { RowsOf } from "../call-row.test-helper.js";

/** The rows of `trust`'s calls (#3100): see `call-row.test-helper.ts`. */
export const trustRows: RowsOf<typeof ipcDomains.trust> = {
  untrusted: "not covered yet",
  trust: "not covered yet",
};
