// @vitest-environment happy-dom
import { ipcDomains } from "../../../shared/ipc-contract.js";
import { clipboardRows } from "./rows/clipboard.test-helper.js";
import { describeCalls } from "./run-calls.test-helper.js";

describeCalls("clipboard", ipcDomains.clipboard, clipboardRows);
