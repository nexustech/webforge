import type { ipcDomains } from "../../../../shared/ipc-contract.js";
import type { RowsOf } from "../call-row.test-helper.js";

/** The rows of `mcp`'s calls (#3100): see `call-row.test-helper.ts`. */
export const mcpRows: RowsOf<typeof ipcDomains.mcp> = {
  status: "not covered yet",
  setEnabled: "not covered yet",
  setUnasked: "not covered yet",
  add: "not covered yet",
  seenMoved: {
    nobodyWaits: "kept for next time",
    why: "The person has been told that AI Apps moved: if this fails, they're told once more",
  },
  install: "not covered yet",
  remove: "not covered yet",
};
