// @vitest-environment happy-dom
import { ipcDomains } from "../../../shared/ipc-contract.js";
import { projectRows } from "./rows/project.test-helper.js";
import { describeCalls } from "./run-calls.test-helper.js";

describeCalls("project", ipcDomains.project, projectRows);
