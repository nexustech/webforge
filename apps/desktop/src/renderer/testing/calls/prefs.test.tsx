// @vitest-environment happy-dom
import { ipcDomains } from "../../../shared/ipc-contract.js";
import { prefsRows } from "./rows/prefs.test-helper.js";
import { describeCalls } from "./run-calls.test-helper.js";

describeCalls("prefs", ipcDomains.prefs, prefsRows);
