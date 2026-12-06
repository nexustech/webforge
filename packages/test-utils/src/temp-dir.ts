import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach } from "vitest";

/**
 * How a test's temporary folder is removed: tried again, five times, 100 ms apart, as Windows
 * can refuse a moment while a file in it is still open or being read (ENOTEMPTY, EBUSY, #1353).
 * Node tries only once unless asked.
 */
export const TEST_DIR_REMOVAL = {
  recursive: true,
  force: true,
  maxRetries: 5,
  retryDelay: 100,
} as const;

/**
 * Creates fresh temporary directories for one test (call it at the top of a `describe`); each is
 * deleted after the test that created it. Call it before the file's own `afterEach` that closes
 * what's in a folder (a store, a session): Vitest runs after-hooks in reverse order (`sequence.hooks`
 * is pinned to `stack` in the shared configs, #1977), so the folder goes once it's closed.
 */
export function tempDirFactory(prefix = "webforge-test-"): () => string {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, TEST_DIR_REMOVAL);
    }
  });
  return () => {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    dirs.push(dir);
    return dir;
  };
}

/**
 * One temporary directory for a whole test file, or a `describe`: made now, deleted once every test
 * in it has run (#1977). For a fixture built once and shared, such as a bundle in `beforeAll`.
 */
export function tempDirForFile(prefix = "webforge-test-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  afterAll(() => {
    rmSync(dir, TEST_DIR_REMOVAL);
  });
  return dir;
}
