// @vitest-environment happy-dom
import { ipcDomains } from "../../../shared/ipc-contract.js";
import { trustRows } from "./rows/trust.test-helper.js";
import { describeCalls } from "./run-calls.test-helper.js";

describeCalls("trust", ipcDomains.trust, trustRows);
