import type { ipcDomains } from "../../../../shared/ipc-contract.js";
import type { RowsOf } from "../call-row.test-helper.js";
import { trustEntries } from "../trust-entries.test-helper.js";

/** The rows of `trust`'s calls (#3100): see `call-row.test-helper.ts`. */
export const trustRows: RowsOf<typeof ipcDomains.trust> = {
  untrusted: { covered: trustEntries.untrusted },
  trust: { covered: trustEntries.trust },
};
