// @vitest-environment happy-dom
import { ipcDomains } from "../../../shared/ipc-contract.js";
import { templatesRows } from "./rows/templates.test-helper.js";
import { describeCalls } from "./run-calls.test-helper.js";

describeCalls("templates", ipcDomains.templates, templatesRows);
