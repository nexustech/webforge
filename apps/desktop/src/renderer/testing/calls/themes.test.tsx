// @vitest-environment happy-dom
import { ipcDomains } from "../../../shared/ipc-contract.js";
import { themesRows } from "./rows/themes.test-helper.js";
import { describeCalls } from "./run-calls.test-helper.js";

describeCalls("themes", ipcDomains.themes, themesRows);
