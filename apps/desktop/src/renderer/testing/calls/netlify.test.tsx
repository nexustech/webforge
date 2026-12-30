// @vitest-environment happy-dom
import { ipcDomains } from "../../../shared/ipc-contract.js";
import { netlifyRows } from "./rows/netlify.test-helper.js";
import { describeCalls } from "./run-calls.test-helper.js";

describeCalls("netlify", ipcDomains.netlify, netlifyRows);
