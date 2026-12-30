import type { ipcDomains } from "../../../../shared/ipc-contract.js";
import type { RowsOf } from "../call-row.test-helper.js";

/** The rows of `templates`'s calls (#3100): see `call-row.test-helper.ts`. */
export const templatesRows: RowsOf<typeof ipcDomains.templates> = {
  list: "not covered yet",
};
