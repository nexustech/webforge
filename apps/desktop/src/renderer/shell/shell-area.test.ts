import { describe, expect, it } from "vitest";
import { fakePreloadApi } from "../testing/preload.js";
import { COMMAND_IDS } from "./command-ids.js";
import { createCommandRegistry } from "./commands.js";
import { shellArea } from "./shell-area.js";
import type { ShellContext } from "./shell-context.js";
import { createWindowDialogs } from "./window-dialogs.js";

describe("the shell's area (#2007)", () => {
  it("registers the Help menu's own items and their dialogs on its four fields alone, and removes them", () => {
    // No session, panels or preferences: what the start screen can give it too (#2008).
    const ctx: ShellContext = {
      api: fakePreloadApi(),
      commands: createCommandRegistry({ mac: false }),
      windowDialogs: createWindowDialogs(),
      info: { name: "Webforge", version: "1.0.0" },
      siteOpen: true,
    };
    const remove = shellArea.register(ctx);

    for (const id of [
      COMMAND_IDS.help,
      COMMAND_IDS.about,
      COMMAND_IDS.licences,
      COMMAND_IDS.shortcuts,
      COMMAND_IDS.diagnostics,
    ]) {
      expect(ctx.commands.get(id)?.menu).toBe("help");
    }
    expect(ctx.windowDialogs.list().map((dialog) => dialog.id)).toEqual([
      "about",
      "licences",
      "shortcuts",
      "diagnostics",
    ]);

    remove();
    expect(ctx.commands.list()).toEqual([]);
    expect(ctx.windowDialogs.list()).toEqual([]);
  });
});
