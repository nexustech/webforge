import type { ipcDomains } from "../../../../shared/ipc-contract.js";
import type { RowsOf } from "../call-row.test-helper.js";

/** The rows of `components`'s calls (#3100): see `call-row.test-helper.ts`. */
export const componentsRows: RowsOf<typeof ipcDomains.components> = {
  draw: "not covered yet",
  check: { notUsed: "Adding a component calls it once that's built (6.28, #2166)" },
};
