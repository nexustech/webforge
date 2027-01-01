import type { ipcDomains, windowChannels } from "../../../../shared/ipc-contract.js";
import type { RowsOf } from "../call-row.test-helper.js";
import { helpEntries, helpWindowEntries } from "../help-entries.test-helper.js";

/** The rows of `help`'s calls (#3100): see `call-row.test-helper.ts`. */
export const helpRows: RowsOf<typeof ipcDomains.help> = {
  open: { covered: helpEntries.open },
};

/** The rows of the Help window's own calls. */
export const helpWindowRows: RowsOf<typeof windowChannels.help> = {
  openExternal: { covered: helpWindowEntries.openExternal },
};
