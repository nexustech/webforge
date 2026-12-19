import { spawn } from "node:child_process";
import { once } from "node:events";
import { expect, test } from "@playwright/test";
import { outputTail } from "../app-output.js";
import { devToolsUrl } from "../cdp-app.js";

// The packaged app's launcher keeps main's stderr read once DevTools is up (#2628). It once left a
// `for await` loop over the stream at the DevTools line, which destroys the stream: main's next
// write to stderr met a closed pipe, and Node's EPIPE, an uncaught exception, ended it. A Node
// child stands in for the app, as the launcher reads it the same way, so no app is launched.

/** Says it's listening, as Chromium does, writes to stderr again 300 ms later, then exits 0. */
const STAND_IN = `
process.stderr.write("\\nDevTools listening on ws://127.0.0.1:1/x\\n");
setTimeout(() => {
  process.stderr.write("written later\\n");
  setTimeout(() => process.exit(0), 200);
}, 300);
`;

test("keeps reading stderr past the DevTools line, so a later write doesn't end the app", async () => {
  const child = spawn(process.execPath, ["-e", STAND_IN], { stdio: ["ignore", "ignore", "pipe"] });
  const exited = once(child, "exit");
  // As startOverCdp reads it.
  const output = outputTail(child);

  expect(await devToolsUrl(child)).toBe("ws://127.0.0.1:1/x");
  // With the stream destroyed, the write 300 ms later raised EPIPE and the child exited 1.
  expect(await exited).toEqual([0, null]);
  expect(output()).toContain("written later");
});
