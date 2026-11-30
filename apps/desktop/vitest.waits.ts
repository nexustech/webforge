import { configure } from "@testing-library/react";
import { settleToastsAfterEachTest } from "@webforge/editor-ui/testing";
import { vi } from "vitest";
import { WAIT_MS } from "../../vitest.load.js";

// Waits as long as `WAIT_MS` by default (ADR 0014 §4, #1052): Testing Library's, and `vi.waitFor`,
// whose one second Vitest has no setting for. A wait given its own timeout keeps it.
configure({ asyncUtilTimeout: WAIT_MS });
const waitFor = vi.waitFor;
vi.waitFor = ((callback, options) =>
  waitFor(
    callback,
    typeof options === "number" ? options : { timeout: WAIT_MS, ...options },
  )) as typeof vi.waitFor;

// No toast still closing as a test ends, nor any left for the next test's Toaster (#1477, #1487).
settleToastsAfterEachTest();
