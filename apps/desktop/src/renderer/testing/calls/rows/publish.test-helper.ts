import type { ipcDomains } from "../../../../shared/ipc-contract.js";
import type { RowsOf } from "../call-row.test-helper.js";
import { publishEntries } from "../publish-entries.test-helper.js";

/** The rows of `publish`'s calls (#3100): see `call-row.test-helper.ts`. */
export const publishRows: RowsOf<typeof ipcDomains.publish> = {
  testConnection: { covered: publishEntries.testConnection },
  readHostKey: { covered: publishEntries.readHostKey },
  chooseKeyFile: { covered: publishEntries.chooseKeyFile },
  destinations: { covered: publishEntries.destinations },
  saveDestination: { covered: publishEntries.saveDestination },
  removeDestination: { covered: publishEntries.removeDestination },
  testSavedDestination: { covered: publishEntries.testSavedDestination },
  publish: { covered: publishEntries.publish },
  drawings: { covered: publishEntries.drawings },
  settle: {
    nobodyWaits: "work behind the scenes",
    why: "What became of earlier publishes, which nobody asked for: the next opening asks again",
  },
  cancel: { covered: publishEntries.cancel },
  openLive: { covered: publishEntries.openLive },
};
