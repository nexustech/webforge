// @vitest-environment happy-dom
import { ipcDomains } from "../../../shared/ipc-contract.js";
import { canvasRows } from "./rows/canvas.test-helper.js";
import { describeCalls } from "./run-calls.test-helper.js";

describeCalls("canvas", ipcDomains.canvas, canvasRows);
