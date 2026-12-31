// @vitest-environment happy-dom
import { ipcDomains } from "../../../shared/ipc-contract.js";
import { previewRows } from "./rows/preview.test-helper.js";
import { describeCalls } from "./run-calls.test-helper.js";

describeCalls("preview", ipcDomains.preview, previewRows);
