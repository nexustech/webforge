// @vitest-environment happy-dom
import { ipcDomains } from "../../../shared/ipc-contract.js";
import { componentsRows } from "./rows/components.test-helper.js";
import { describeCalls } from "./run-calls.test-helper.js";

describeCalls("components", ipcDomains.components, componentsRows);
