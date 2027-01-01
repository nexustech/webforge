import type { ipcDomains } from "../../../../shared/ipc-contract.js";
import type { RowsOf } from "../call-row.test-helper.js";
import { clipboardEntries } from "../clipboard-entries.test-helper.js";

/** The rows of `clipboard`'s calls (#3100): see `call-row.test-helper.ts`. */
export const clipboardRows: RowsOf<typeof ipcDomains.clipboard> = {
  write: { covered: clipboardEntries.write },
  read: { covered: clipboardEntries.read },
  copyText: { covered: clipboardEntries.copyText },
};
