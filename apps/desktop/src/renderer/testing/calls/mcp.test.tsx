// @vitest-environment happy-dom
import { ipcDomains } from "../../../shared/ipc-contract.js";
import { mcpRows } from "./rows/mcp.test-helper.js";
import { describeCalls } from "./run-calls.test-helper.js";

describeCalls("mcp", ipcDomains.mcp, mcpRows);
