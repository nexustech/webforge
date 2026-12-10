import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ipcContract } from "../shared/ipc-contract.js";
import { fakeIpc, trustedSender } from "./fake-ipc.test-helper.js";
import { licenceFiles, registerLicenceHandlers } from "./licences.js";

const tempDir = tempDirFactory("webforge-licences-");
let dir: string;

beforeEach(() => {
  dir = tempDir();
  // A failed read is logged by design; keep the output clean.
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

const REACT = {
  name: "react",
  version: "19.2.0",
  licence: "MIT",
  homepage: "https://react.dev/",
  text: "MIT License",
};

/** The handlers over notices in `dir`, Chromium's at `chromium`, opened with `openPath`. */
function setUp(openPath: (path: string) => Promise<string> = async () => "") {
  const fake = fakeIpc();
  registerLicenceHandlers(
    fake.ipc,
    trustedSender,
    { noticesDir: dir, chromium: join(dir, "LICENSES.chromium.html") },
    openPath,
  );
  return { invoke: fake.invoke };
}

const writeNotices = (content: unknown) =>
  writeFileSync(join(dir, "notices.json"), JSON.stringify(content));

describe("Open-Source Licences' calls (5.3)", () => {
  it("lists the packages from the build's notices, read once", async () => {
    writeNotices({ packages: [REACT] });
    const { invoke } = setUp();

    expect(await invoke(ipcContract.listLicences)).toEqual({ status: "listed", packages: [REACT] });
    // Read once: a later change to the file isn't read again while the app runs.
    writeNotices({ packages: [] });
    expect(await invoke(ipcContract.listLicences)).toEqual({ status: "listed", packages: [REACT] });
  });

  it("says so when the notices are missing or not as the build writes them, and tries again", async () => {
    const { invoke } = setUp();
    expect(await invoke(ipcContract.listLicences)).toEqual({ status: "failed" });

    writeNotices({ packages: [{ ...REACT, homepage: "javascript:alert(1)" }] });
    expect(await invoke(ipcContract.listLicences)).toEqual({ status: "failed" });

    writeNotices({ packages: [REACT] });
    expect(await invoke(ipcContract.listLicences)).toEqual({ status: "listed", packages: [REACT] });
  });

  it("opens Chromium's licences, its own file only, and says when it couldn't", async () => {
    const openPath = vi.fn(async (_path: string) => "");
    expect(await setUp(openPath).invoke(ipcContract.openChromiumLicences)).toBe(true);
    expect(openPath).toHaveBeenCalledWith(join(dir, "LICENSES.chromium.html"));

    expect(await setUp(async () => "No application").invoke(ipcContract.openChromiumLicences)).toBe(
      false,
    );
    expect(
      await setUp(async () => {
        throw new Error("gone");
      }).invoke(ipcContract.openChromiumLicences),
    ).toBe(false);
  });
});

describe("licenceFiles", () => {
  const where = { appPath: "/app", resourcesPath: "/res", execDir: "/program" };

  it("reads the build's notices and Electron's Chromium licences in development", () => {
    expect(licenceFiles({ ...where, packaged: false, platform: "win32" })).toEqual({
      noticesDir: join("/app", "out", "notices"),
      chromium: join("/app", "node_modules", "electron", "dist", "LICENSES.chromium.html"),
    });
  });

  it("finds Chromium's beside the program on Windows, and in the app's Resources on macOS", () => {
    expect(licenceFiles({ ...where, packaged: true, platform: "win32" })).toEqual({
      noticesDir: join("/res", "notices"),
      chromium: join("/program", "LICENSES.chromium.html"),
    });
    expect(licenceFiles({ ...where, packaged: true, platform: "darwin" })).toEqual({
      noticesDir: join("/res", "notices"),
      chromium: join("/res", "LICENSES.chromium.html"),
    });
  });
});

// The notices the real build writes are checked by the E2E tests (e2e/app/licences.spec.ts).
