// @vitest-environment happy-dom
import { ipcDomains } from "../../../shared/ipc-contract.js";
import { siteRows } from "./rows/site.test-helper.js";
import { describeCalls } from "./run-calls.test-helper.js";

describeCalls("site", ipcDomains.site, siteRows);
