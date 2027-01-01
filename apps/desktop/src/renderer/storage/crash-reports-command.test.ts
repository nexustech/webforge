import { t } from "@webforge/i18n";
import { describe, expect, it, vi } from "vitest";
import { createCommandRegistry } from "../shell/commands.js";
import { registerCrashReportsCommand } from "./crash-reports-command.js";

const toast = vi.hoisted(() => ({ error: vi.fn() }));
vi.mock("@webforge/editor-ui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@webforge/editor-ui")>()),
  toast,
}));

describe("registerCrashReportsCommand", () => {
  it("adds Help → Open Crash Reports Folder, which asks main to show the folder", async () => {
    const registry = createCommandRegistry();
    const app = { openCrashReports: vi.fn(async () => true) };

    const unregister = registerCrashReportsCommand(registry, app);

    const command = registry.get("help.openCrashReports");
    expect(command).toMatchObject({ label: "Open Crash Reports Folder", menu: "help" });
    await command?.run();
    expect(app.openCrashReports).toHaveBeenCalledTimes(1);
    expect(toast.error).not.toHaveBeenCalled();

    // It didn't open, or main couldn't be asked (#3162).
    app.openCrashReports.mockResolvedValueOnce(false);
    await command?.run();
    app.openCrashReports.mockRejectedValueOnce(new Error("gone"));
    await command?.run();
    expect(toast.error.mock.calls.map(([message]) => message)).toEqual([
      t("diagnostics.status.folder-failed"),
      t("diagnostics.status.folder-failed"),
    ]);
    unregister();
    expect(registry.get("help.openCrashReports")).toBeUndefined();
  });
});
