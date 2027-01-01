import type { ipcDomains } from "../../../../shared/ipc-contract.js";
import type { RowsOf } from "../call-row.test-helper.js";
import { prefsEntries } from "../prefs-entries.test-helper.js";

/** The rows of `prefs`'s calls (#3100): see `call-row.test-helper.ts`. */
export const prefsRows: RowsOf<typeof ipcDomains.prefs> = {
  get: { covered: prefsEntries.get },
  set: { covered: prefsEntries.set },
};
