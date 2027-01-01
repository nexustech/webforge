import type { ipcDomains } from "../../../../shared/ipc-contract.js";
import type { RowsOf } from "../call-row.test-helper.js";

/** The rows of `updates`'s calls (#3100): see `call-row.test-helper.ts`. */
export const updatesRows: RowsOf<typeof ipcDomains.updates> = {
  status: {
    nobodyWaits: "work behind the scenes",
    why: "Only for the notice that an update has downloaded, which main also sends once one has. One downloaded before this window opened goes unsaid if this fails, and is installed as Webforge closes all the same",
  },
  automatic: {
    nobodyWaits: "work behind the scenes",
    why: "One line of Settings › Updates, which is left out when it isn't known",
    failureHeardBy:
      "Nobody needs to: false says this build doesn't look by itself, not that it failed",
  },
};
