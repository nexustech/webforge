import { test as setup } from "@playwright/test";
import { machineTcp } from "./failure-report.js";

// A fresh Windows runner's first `netstat` and `netsh` have taken over 10 s, and later ones about
// 100 ms (#1953). Run once here, their output dropped, so the exported site's tests read them warm:
// the live reading in failure-report.spec.ts, and a failed test's report.
setup("warms the machine's netstat and netsh on Windows (#1953)", async () => {
  setup.skip(process.platform !== "win32", "Only Windows reads the machine's connections.");
  await machineTcp();
});
