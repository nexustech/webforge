import { writeSync } from "node:fs";
import { ProjectStore } from "../../src/index.js";
import { holdInTransaction } from "./hold.js";

// Child process for crash and sync tests: commits to the project at argv[2] in a tight loop until
// it is killed, and prints the sequence number of every commit after it has returned.
//
// With argv[3], commit number argv[3] stops inside its asset's transaction, its blob written and
// its row not yet (#2331): it prints HOLDING and waits there to be killed, so a test kills it
// inside a transaction by design, whatever the disk's speed, not by the timing of its kill.

const path = process.argv[2];
if (path === undefined) {
  throw new Error("Usage: writer.ts <project.wforge> [commit to hold in]");
}
const holdAt = process.argv[3] === undefined ? undefined : Number(process.argv[3]);
// Large enough that every commit writes many pages, so a kill usually lands inside a transaction.
const FILLER = "Lorem ipsum dolor sit amet. ".repeat(10_000);

const store = ProjectStore.open(path);
for (let seq = 1; ; seq += 1) {
  // An import writes a blob and its assets row together; the kill may land in either transaction.
  const asset = {
    mediaId: "photo",
    data: new TextEncoder().encode(`${seq} ${FILLER}`),
    mime: "image/png",
    originalName: "photo.png",
  };
  store.putAsset(
    seq === holdAt
      ? {
          ...asset,
          // Read for the asset's row, after the blob is written: inside the transaction.
          get originalName() {
            return holdInTransaction();
          },
        }
      : asset,
  );
  store.commit([
    { type: "put", id: "page:home", kind: "page", content: { seq, body: `${seq} ${FILLER}` } },
    { type: "put", id: "menu", kind: "menu", content: { seq } },
  ]);
  // Synchronous write: the parent must see every acknowledgement sent before the kill.
  writeSync(1, `${seq}\n`);
}
