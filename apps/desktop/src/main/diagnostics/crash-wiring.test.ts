import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { beforeEach, expect, it, vi } from "vitest";
import { appChannels } from "../../shared/ipc/app.js";
import { fakeIpc, trustedSender } from "../fake-ipc.test-helper.js";
import { startCrashReports } from "./crash-wiring.js";

const electron = vi.hoisted(() => ({ userData: "", openPath: vi.fn<() => Promise<string>>() }));
vi.mock("electron", () => ({
  app: {
    getPath: () => electron.userData,
    getVersion: () => "1.2.3",
    getAppPath: () => electron.userData,
    exit: () => undefined,
  },
  crashReporter: {},
  shell: { openPath: electron.openPath },
}));
// It listens to this process's own errors, the test run's; crash-handlers.test.ts tests it.
vi.mock("./crash-handlers.js", () => ({ installCrashHandlers: () => ({}) }));

const tempDir = tempDirFactory();
let folder: string;

beforeEach(() => {
  electron.userData = tempDir();
  folder = join(electron.userData, "crash-reports");
  electron.openPath.mockReset().mockResolvedValue("");
});

/** Help › Open Crash Reports Folder, as the window asks main for it. */
function openFolder(): Promise<boolean> {
  const { ipc, invoke } = fakeIpc();
  startCrashReports(false).registerHandlers(ipc, trustedSender);
  return invoke(appChannels.openCrashReports);
}

it("opens the crash reports folder, made first if there's none yet, and says it opened (#3162)", async () => {
  rmSync(folder, { recursive: true, force: true });
  electron.openPath.mockImplementation(async () => (existsSync(folder) ? "" : "Not found"));

  expect(await openFolder()).toBe(true);
  expect(electron.openPath).toHaveBeenCalledExactlyOnceWith(folder);
});

it("says so when the computer can't open the folder, by an answer or an error (#3162)", async () => {
  electron.openPath.mockResolvedValueOnce("No application is set to open folders");
  expect(await openFolder()).toBe(false);
  electron.openPath.mockRejectedValueOnce(new Error("gone"));
  expect(await openFolder()).toBe(false);
});

it("says so when the folder can't be made (#3162)", async () => {
  rmSync(folder, { recursive: true, force: true });
  writeFileSync(folder, "A file where the folder goes");

  expect(await openFolder()).toBe(false);
  expect(electron.openPath).not.toHaveBeenCalled();
});
