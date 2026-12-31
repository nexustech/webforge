// @vitest-environment happy-dom
import { ipcDomains } from "../../../shared/ipc-contract.js";
import { publishRows } from "./rows/publish.test-helper.js";
import { describeCalls } from "./run-calls.test-helper.js";

describeCalls("publish", ipcDomains.publish, publishRows);
