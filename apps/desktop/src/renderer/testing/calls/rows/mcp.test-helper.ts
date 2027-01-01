import type { ipcDomains } from "../../../../shared/ipc-contract.js";
import type { RowsOf } from "../call-row.test-helper.js";
import { mcpEntries } from "../mcp-entries.test-helper.js";

/** The rows of `mcp`'s calls (#3100): see `call-row.test-helper.ts`. */
export const mcpRows: RowsOf<typeof ipcDomains.mcp> = {
  status: { covered: mcpEntries.status },
  setEnabled: { covered: mcpEntries.setEnabled },
  setUnasked: { covered: mcpEntries.setUnasked },
  add: { covered: mcpEntries.add },
  seen: {
    nobodyWaits: "kept for next time",
    why: "The person has been told that AI Apps moved, or its list was lost: if this fails, they're told once more",
  },
  install: { covered: mcpEntries.install },
  remove: { covered: mcpEntries.remove },
};
