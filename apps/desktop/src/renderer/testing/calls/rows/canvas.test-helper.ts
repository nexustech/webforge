import type { ipcDomains } from "../../../../shared/ipc-contract.js";
import type { RowsOf } from "../call-row.test-helper.js";
import { canvasEntries } from "../canvas-entries.test-helper.js";

/** The rows of `canvas`'s calls (#3100): see `call-row.test-helper.ts`. */
export const canvasRows: RowsOf<typeof ipcDomains.canvas> = {
  compileCss: { covered: canvasEntries.compileCss },
  classCatalogue: { covered: canvasEntries.classCatalogue },
  classCss: { covered: canvasEntries.classCss },
  itemHtml: { covered: canvasEntries.itemHtml },
};
