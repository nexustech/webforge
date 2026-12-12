// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { WINDOW_AREAS } from "./areas.js";
import { createSettingsRegistry } from "./editor/settings-registry.js";
import { CommandRegistryProvider } from "./shell/command-context.js";
import { COMMAND_IDS } from "./shell/command-ids.js";
import { createCommandRegistry } from "./shell/commands.js";
import { createPreferencesStore } from "./shell/preferences-store.js";
import type { StartContext } from "./shell/shell-context.js";
import { createWindowDialogs, WindowDialogs } from "./shell/window-dialogs.js";
import { createRecentList } from "./start/recent-list.js";
import { connectStartAreas, START_AREAS } from "./start-areas.js";
import { fakePreloadApi } from "./testing/preload.js";

afterEach(cleanup);

/** An AI app paired with Webforge, whose own setting a site can be changed without asking under. */
const CLAUDE = {
  id: "0b0c8f4e-2a6d-4c1e-9e10-3f6b1b2c4d5e",
  name: "Claude",
  claimed: true,
  connected: false,
  unaskedUntil: null,
};

/** The start screen's context, with no session or panels, or the editor's window's as far as it goes. */
function shellContext(siteOpen: boolean): StartContext {
  const api = fakePreloadApi({
    // The templates main lists: none, so no example is offered.
    templates: { list: async () => [] },
    mcp: {
      status: async () => ({ enabled: true, address: null, moved: false, apps: [CLAUDE] }),
    },
  });
  return {
    api,
    commands: createCommandRegistry({ mac: false }),
    windowDialogs: createWindowDialogs(),
    info: { name: "Webforge", version: "1.0.0" },
    siteOpen,
    preferences: createPreferencesStore(),
    settings: createSettingsRegistry(),
    recentSites: createRecentList(api.project, "The list couldn't be read."),
    startOver: () => undefined,
  };
}

describe("the start screen's areas (#2008)", () => {
  it("are the editor's own, each wired once in both windows", () => {
    for (const area of START_AREAS) expect(WINDOW_AREAS).toContain(area);
  });

  it("register the Help menu's items, the site commands, AI apps and Settings with no site open, and remove them", () => {
    const ctx = shellContext(false);
    const remove = connectStartAreas(ctx);
    for (const id of [
      COMMAND_IDS.help,
      COMMAND_IDS.about,
      COMMAND_IDS.licences,
      COMMAND_IDS.shortcuts,
      COMMAND_IDS.diagnostics,
      COMMAND_IDS.aiApps,
      COMMAND_IDS.newSite,
      COMMAND_IDS.openSite,
      COMMAND_IDS.openRecent,
      COMMAND_IDS.settings,
    ]) {
      expect(ctx.commands.get(id)).toBeDefined();
    }
    expect(ctx.settings.list().map((entry) => entry.id)).toContain("interface");
    remove();
    expect(ctx.commands.list()).toEqual([]);
    expect(ctx.windowDialogs.list()).toEqual([]);
    expect(ctx.settings.list()).toEqual([]);
  });

  for (const [siteOpen, shown] of [
    [true, 1],
    [false, 0],
  ] as const) {
    it(`offers a paired app's working without asking ${shown === 1 ? "with" : "without"} a site open (5.35)`, async () => {
      const ctx = shellContext(siteOpen);
      const remove = connectStartAreas(ctx);
      render(
        <CommandRegistryProvider registry={ctx.commands}>
          <WindowDialogs registry={ctx.windowDialogs} />
        </CommandRegistryProvider>,
      );
      await act(async () => {
        await ctx.commands.run(COMMAND_IDS.aiApps);
      });
      expect(await screen.findByText("Claude")).toBeDefined();
      expect(screen.queryAllByText("No, ask first")).toHaveLength(shown);
      act(() => remove());
    });
  }
});
