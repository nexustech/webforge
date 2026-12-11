// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TooltipProvider } from "@webforge/editor-ui";
import { reason } from "@webforge/i18n";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CommandButton } from "./CommandButton.js";
import { CommandRegistryProvider } from "./command-context.js";
import { COMMAND_IDS } from "./command-ids.js";
import { createCommandRegistry } from "./commands.js";

afterEach(cleanup);

describe("CommandButton's More menu (LF-13, #2251)", () => {
  it("shows a reason shared by commands in a row once, under the last (UR-13)", async () => {
    const registry = createCommandRegistry();
    const why = reason("shell.disabled.noSelection");
    registry.register({ id: "site.export", label: "Export", run: vi.fn() });
    for (const [id, label] of [
      [COMMAND_IDS.saveSiteZip, "Export Again"],
      [COMMAND_IDS.saveKeptCopy, "Show Export Folder"],
    ] as const) {
      registry.register({
        id,
        label,
        more: "site.export",
        enabled: false,
        disabledReason: why,
        run: vi.fn(),
      });
    }
    render(
      <CommandRegistryProvider registry={registry}>
        <TooltipProvider>
          <CommandButton commandId="site.export" icon={null} text="Export" />
        </TooltipProvider>
      </CommandRegistryProvider>,
    );

    await userEvent.click(screen.getByRole("button", { name: "More Export options" }));
    const [first, last] = screen.getAllByRole("menuitem");
    expect([first, last].map((item) => item?.getAttribute("aria-description"))).toEqual([why, why]);
    expect(first?.textContent).not.toContain(why);
    expect(last?.textContent).toContain(why);
  });
});
