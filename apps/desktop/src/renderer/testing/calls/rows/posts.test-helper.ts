import type { ipcDomains } from "../../../../shared/ipc-contract.js";
import type { RowsOf } from "../call-row.test-helper.js";
import { postsEntries } from "../posts-entries.test-helper.js";

/** The rows of `posts`'s calls (#3100): see `call-row.test-helper.ts`. */
export const postsRows: RowsOf<typeof ipcDomains.posts> = {
  chooseFiles: { covered: postsEntries.chooseFiles },
};
