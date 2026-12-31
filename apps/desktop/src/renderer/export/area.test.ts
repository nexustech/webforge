import { toast } from "@webforge/editor-ui";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setFailureLog } from "../log.js";
import { openExported } from "./area.js";

afterEach(() => {
  setFailureLog(undefined);
  vi.restoreAllMocks();
});

describe("openExported: Preview from disk and Show the Folder (#1171, #1971)", () => {
  const watch = () => {
    const log = vi.fn(async () => null);
    setFailureLog(log);
    return { log, shown: vi.spyOn(toast, "error").mockImplementation(() => "") };
  };

  it("asks main for the open site's export, and says so when it isn't there any more", async () => {
    const { log, shown } = watch();
    const open = vi.fn(async () => "missing" as const);
    openExported(open, "session-1");
    await vi.waitFor(() =>
      expect(shown).toHaveBeenCalledWith(
        "The exported site isn't there any more: it was moved or deleted. Export it again to open it.",
      ),
    );
    expect(open).toHaveBeenCalledWith("session-1");
    expect(log).not.toHaveBeenCalled();
  });

  it("says to export again when main knows of no export of this site (#3138)", async () => {
    const { shown } = watch();
    openExported(async () => "none" as const, "session-1");
    await vi.waitFor(() =>
      expect(shown).toHaveBeenCalledWith(expect.stringContaining("Export it again to open it.")),
    );
  });

  it("says nothing once it's opened", async () => {
    const { shown } = watch();
    const open = vi.fn(async () => "opened" as const);
    openExported(open, "session-1");
    await vi.waitFor(() => expect(open).toHaveBeenCalled());
    await Promise.resolve();
    expect(shown).not.toHaveBeenCalled();
  });

  it("says it couldn't be opened, and logs the code but no path, when the call fails", async () => {
    const { log, shown } = watch();
    const failure = Object.assign(new Error("EACCES: 'C:\\Users\\ana\\Export\\index.html'"), {
      code: "EACCES",
    });
    openExported(() => Promise.reject(failure), "session-1");
    await vi.waitFor(() =>
      expect(shown).toHaveBeenCalledWith(
        "The exported site couldn't be opened. Open the folder you exported it to, and open it from there.",
      ),
    );
    expect(log.mock.calls).toEqual([["export.open", "Error EACCES"]]);
  });
});
