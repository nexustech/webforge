// @vitest-environment happy-dom
import { ipcDomains } from "../../../shared/ipc-contract.js";
import { versionsRows } from "./rows/versions.test-helper.js";
import { describeCalls } from "./run-calls.test-helper.js";

describeCalls("versions", ipcDomains.versions, versionsRows);
