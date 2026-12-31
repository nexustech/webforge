// @vitest-environment happy-dom
import { ipcDomains } from "../../../shared/ipc-contract.js";
import { postsRows } from "./rows/posts.test-helper.js";
import { describeCalls } from "./run-calls.test-helper.js";

describeCalls("posts", ipcDomains.posts, postsRows);
