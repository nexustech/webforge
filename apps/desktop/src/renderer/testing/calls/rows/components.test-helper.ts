import type { ipcDomains } from "../../../../shared/ipc-contract.js";
import type { RowsOf } from "../call-row.test-helper.js";
import { componentsEntries } from "../components-entries.test-helper.js";

/** The rows of `components`'s calls (#3100): see `call-row.test-helper.ts`. */
export const componentsRows: RowsOf<typeof ipcDomains.components> = {
  draw: {
    nobodyWaits: "work behind the scenes",
    why: "The canvas draws a component by itself, and asks for one that failed again a minute later",
    failureHeardBy:
      "One never drawn says in its place that it isn't ready to show yet, or why it can't be. One drawn before keeps its old drawing, and a minute after it first failed a notice says some of the last changes may not look right (#3213)",
  },
  drawDraft: { covered: componentsEntries.drawDraft },
  check: { covered: componentsEntries.check },
  cancelCheck: {
    nobodyWaits: "a clean-up",
    why: "The dialog has closed, or shows another file: main ends each check in time by itself",
  },
  codeView: {
    nobodyWaits: "work behind the scenes",
    why: "It only starts the process that checks types, or ends it: a check starts one by itself",
    failureHeardBy: "The next check, whose answer says the types couldn't be checked (#2167)",
  },
  chooseFile: { covered: componentsEntries.chooseFile },
};
