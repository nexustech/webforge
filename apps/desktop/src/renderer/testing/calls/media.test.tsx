// @vitest-environment happy-dom
import { internalChannels, ipcDomains } from "../../../shared/ipc-contract.js";
import { mediaInternalRows, mediaRows } from "./rows/media.test-helper.js";
import { describeCalls } from "./run-calls.test-helper.js";

describeCalls("media", ipcDomains.media, mediaRows);
describeCalls("media", internalChannels.media, mediaInternalRows);
