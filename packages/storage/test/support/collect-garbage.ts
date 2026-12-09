import { collectGarbage, type GarbageReport } from "../../src/blob-reach.js";
import { configureWrites, connect } from "../../src/connection.js";
import { stamped } from "../../src/content-check.js";

/**
 * Garbage collection on the project at `path`, as the app's storage writer runs it as a site
 * closes (`SiteFileWriter.cleanUp`), on a connection of its own beside any open store, but never
 * with a VACUUM after it, so a test sees the space it left free (#1992: `ProjectStore` has no
 * `collectGarbage` of its own, since only tests called it).
 */
export function collectGarbageAt(path: string): GarbageReport {
  const db = connect(path);
  try {
    configureWrites(db);
    return stamped(db, () => collectGarbage(db));
  } finally {
    db.close();
  }
}
