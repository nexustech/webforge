// @vitest-environment happy-dom
import { ipcDomains } from "../../../shared/ipc-contract.js";
import { fontsRows } from "./rows/fonts.test-helper.js";
import { describeCalls } from "./run-calls.test-helper.js";

describeCalls("fonts", ipcDomains.fonts, fontsRows);
