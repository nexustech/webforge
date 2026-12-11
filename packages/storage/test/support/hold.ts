import { writeSync } from "node:fs";
import { HOLDING } from "./child-writer.js";

/**
 * Waits where it's called, inside the transaction a store has open, to be killed there (#1355,
 * #2331): a writer calls it from a getter its store reads after SQLite has opened its journal (an
 * asset's original name, read for its row after the blob is written). Says so first,
 * synchronously, so the parent sees it before it kills.
 */
export function holdInTransaction(): string {
  writeSync(1, `${HOLDING}\n`);
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 120_000);
  throw new Error("Held in the transaction for 2 minutes without being killed");
}
