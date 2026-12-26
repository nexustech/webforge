import { spawn } from "node:child_process";
import { once } from "node:events";
import { expect, it } from "vitest";
import { isRunning } from "./running.js";

it("tells a running process from an ended one, and from no process", async () => {
  expect(isRunning(process.pid)).toBe(true);
  const ended = spawn(process.execPath, ["-e", ""]);
  await once(ended, "exit");
  expect(isRunning(ended.pid)).toBe(false);
  expect(isRunning(undefined)).toBe(false);
  expect(isRunning(0)).toBe(false);
});
