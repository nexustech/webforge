import type { ipcDomains } from "../../../../shared/ipc-contract.js";
import type { RowsOf } from "../call-row.test-helper.js";
import { componentsEntries } from "../components-entries.test-helper.js";

/** The rows of `components`'s calls (#3100): see `call-row.test-helper.ts`. */
export const componentsRows: RowsOf<typeof ipcDomains.components> = {
  draw: "not covered yet",
  drawDraft: { covered: componentsEntries.drawDraft },
  check: { covered: componentsEntries.check },
  cancelCheck: {
    nobodyWaits: "a clean-up",
    why: "The dialog has closed, or shows another file: main ends each check in time by itself",
  },
  chooseFile: { covered: componentsEntries.chooseFile },
};
