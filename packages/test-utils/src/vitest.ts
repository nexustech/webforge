// Helpers that run inside Vitest, at @webforge/test-utils/vitest: apart from the root entry, which
// Playwright's e2e imports too, so it never loads Vitest (#539).

export { reactCompiled, scaledTestTimeout } from "@webforge/test-run";
export { shortLimit } from "@webforge/test-run/limits";
export { TEST_DIR_REMOVAL, tempDirFactory, tempDirForFile } from "./temp-dir.js";
