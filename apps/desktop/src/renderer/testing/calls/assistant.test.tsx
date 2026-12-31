// @vitest-environment happy-dom
import { ipcDomains } from "../../../shared/ipc-contract.js";
import { assistantRows } from "./rows/assistant.test-helper.js";
import { describeCalls } from "./run-calls.test-helper.js";

describeCalls("assistant", ipcDomains.assistant, assistantRows);
