import { vi } from "vitest";
import { WAIT_MS } from "./vitest.load.js";

// `vi.waitFor` waits as long as `WAIT_MS` by default (ADR 0014 §4, #1052), not its own one second,
// which Vitest has no setting for: a `setupFiles` entry of each project whose tests use it. A wait
// given its own limit keeps it.
const waitFor = vi.waitFor;
vi.waitFor = ((callback, options) =>
  waitFor(
    callback,
    typeof options === "number" ? options : { timeout: WAIT_MS, ...options },
  )) as typeof vi.waitFor;
