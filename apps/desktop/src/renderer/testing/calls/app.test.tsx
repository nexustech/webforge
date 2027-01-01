// @vitest-environment happy-dom
import { ipcDomains } from "../../../shared/ipc-contract.js";
import { appRows } from "./rows/app.test-helper.js";
import { describeCalls } from "./run-calls.test-helper.js";

describeCalls("app", ipcDomains.app, appRows);
