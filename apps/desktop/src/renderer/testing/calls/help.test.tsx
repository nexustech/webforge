// @vitest-environment happy-dom
import { ipcDomains, windowChannels } from "../../../shared/ipc-contract.js";
import { helpRows, helpWindowRows } from "./rows/help.test-helper.js";
import { describeCalls } from "./run-calls.test-helper.js";

describeCalls("help", ipcDomains.help, helpRows);
describeCalls("help", windowChannels.help, helpWindowRows);
