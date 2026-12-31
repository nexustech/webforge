import { toast } from "@webforge/editor-ui";
import { describe, expect, it, vi } from "vitest";
import { reportFailure } from "../log.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { createCommandRegistry } from "../shell/commands.js";
import { registerCloseSiteCommand } from "./close-site.js";
import { mainForTest } from "./say-while-slow.test-helper.js";

vi.mock("@webforge/editor-ui", async (original) => ({
  ...(await original<typeof import("@webforge/editor-ui")>()),
  toast: { error: vi.fn(), loading: vi.fn(), dismiss: vi.fn() },
}));
vi.mock("../log.js", () => ({ reportFailure: vi.fn() }));

describe("File › Close Site (#1016)", () => {
  it("closes the site, then starts the window over on the start screen", async () => {
    const registry = createCommandRegistry();
    const order: string[] = [];
    const close = vi.fn(async () => {
      order.push("closed");
      return "closed" as const;
    });
    const restart = vi.fn(() => {
      order.push("restarted");
    });
    registerCloseSiteCommand(registry, close, mainForTest(), restart);

    expect(registry.get(COMMAND_IDS.closeSite)).toMatchObject({
      label: "Close Site",
      menu: "file",
    });
    await registry.run(COMMAND_IDS.closeSite);
    await vi.waitFor(() => expect(order).toEqual(["closed", "restarted"]));
  });

  it("says so when the site can't be closed, and leaves it open with the command on", async () => {
    const registry = createCommandRegistry();
    const restart = vi.fn();
    registerCloseSiteCommand(
      registry,
      async () => {
        throw new Error("refused");
      },
      mainForTest(),
      restart,
    );

    await registry.run(COMMAND_IDS.closeSite);
    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("The site couldn't be closed. Try again."),
    );
    expect(reportFailure).toHaveBeenCalledExactlyOnceWith("site.close", expect.any(Error));
    expect(restart).not.toHaveBeenCalled();
    expect(registry.get(COMMAND_IDS.closeSite)?.enabled).not.toBe(false);
  });

  it("stays as it was, saying nothing, when the person kept the site open (#3018)", async () => {
    vi.mocked(toast.error).mockClear();
    const registry = createCommandRegistry();
    const close = vi.fn(async () => "kept" as const);
    const restart = vi.fn();
    registerCloseSiteCommand(registry, close, mainForTest(), restart);

    await registry.run(COMMAND_IDS.closeSite);
    await vi.waitFor(() => expect(registry.get(COMMAND_IDS.closeSite)?.enabled).toBe(true));
    expect(close).toHaveBeenCalledOnce();
    expect(restart).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });
});
