import type { internalChannels, ipcDomains } from "../../../../shared/ipc-contract.js";
import type { RowsOf } from "../call-row.test-helper.js";
import { mediaEntries } from "../media-entries.test-helper.js";

/** The rows of `media`'s calls (#3100): see `call-row.test-helper.ts`. */
export const mediaRows: RowsOf<typeof ipcDomains.media> = {
  import: { covered: mediaEntries.import },
  choose: { covered: mediaEntries.choose },
  cancelImport: { covered: mediaEntries.cancelImport },
  prepareThumbnails: {
    nobodyWaits: "work behind the scenes",
    why: "Small pictures made ahead of time: one that isn't is made as it's first shown",
  },
};

/** The rows of the calls `media`'s hand-written methods make. */
export const mediaInternalRows: RowsOf<typeof internalChannels.media> = {
  // Files dropped on Media: made by `importFiles`, which an entry gives its fault to.
  importPaths: { covered: mediaEntries.importPaths },
};
