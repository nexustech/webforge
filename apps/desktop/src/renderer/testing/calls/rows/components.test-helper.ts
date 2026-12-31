import type { ipcDomains } from "../../../../shared/ipc-contract.js";
import type { RowsOf } from "../call-row.test-helper.js";
import { componentsEntries } from "../components-entries.test-helper.js";

/** The rows of `components`'s calls (#3100): see `call-row.test-helper.ts`. */
export const componentsRows: RowsOf<typeof ipcDomains.components> = {
  draw: {
    nobodyWaits: "work behind the scenes",
    why: "The canvas draws a component by itself, and asks for one that failed again a minute later",
    failureHeardBy:
      "The canvas says in its place that it isn't ready to show yet, or why it can't be",
  },
  check: { covered: componentsEntries.check },
  cancelCheck: {
    nobodyWaits: "a clean-up",
    why: "The dialog has closed, or shows another file: main ends each check in time by itself",
  },
  chooseFile: { covered: componentsEntries.chooseFile },
};
