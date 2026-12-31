import type { ipcDomains } from "../../../../shared/ipc-contract.js";
import type { RowsOf } from "../call-row.test-helper.js";

/** The rows of `canvas`'s calls (#3100): see `call-row.test-helper.ts`. */
export const canvasRows: RowsOf<typeof ipcDomains.canvas> = {
  compileCss: "not covered yet",
  classCatalogue: "not covered yet",
  classCss: "not covered yet",
  itemHtml: "not covered yet",
};
