import { configure } from "@testing-library/react";
import { WAIT_MS } from "../../vitest.load.js";
import { settleToastsAfterEachTest } from "./src/testing.js";

// Testing Library's waits last `WAIT_MS` by default (ADR 0014 §4, #1052), not one second.
configure({ asyncUtilTimeout: WAIT_MS });

// No toast still closing as a test ends, nor any left for the next test's Toaster (#1477, #1487).
settleToastsAfterEachTest();
