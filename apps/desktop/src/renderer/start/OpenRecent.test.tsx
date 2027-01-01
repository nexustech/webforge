// @vitest-environment happy-dom

import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Toaster, TooltipProvider } from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { siteNamed } from "@webforge/model/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProjectResult, RecentSite } from "../../shared/ipc-contract.js";
import { createSettingsRegistry } from "../editor/settings-registry.js";
import { reportFailure } from "../log.js";
import { CommandRegistryProvider } from "../shell/command-context.js";
import { COMMAND_IDS } from "../shell/command-ids.js";
import { type CommandRegistry, createCommandRegistry } from "../shell/commands.js";
import { TitleBar } from "../shell/TitleBar.js";
import { createWindowDialogs, WindowDialogs } from "../shell/window-dialogs.js";
import { LONG_NAMES, preferencesForTest, sessionWith } from "../testing/fixtures.js";
import { fakePreloadApi } from "../testing/preload.js";
import { endSiteOpening } from "./open-site.js";
import { createRecentList } from "./recent-list.js";
import { registerSiteCommands } from "./register-site-commands.js";

vi.mock("../log.js", () => ({ reportFailure: vi.fn() }));

afterEach(() => {
  cleanup();
  // A site opened keeps the window waiting until it starts over, which `restart` here doesn't do.
  endSiteOpening();
});

const project = {
  sessionId: "9b2f6c1e-4d3a-4f7b-8e21-5c6d7a8b9c0d",
  name: "Bakery",
  fileName: "Bakery.wforge",
  formatVersion: 1,
  syncService: null,
};

/** A recent site named `name`, opened `hour` o'clock on 21 Oct 2026. */
function site(name: string, hour: number, more: Partial<RecentSite> = {}): RecentSite {
  return {
    id: (hour % 16).toString(16).repeat(32),
    name,
    fileName: `${name}.wforge`,
    folder: "Sites",
    lastOpened: `2026-10-21T${String(hour).padStart(2, "0")}:00:00.000Z`,
    lastEdited: null,
    thumbnail: null,
    missing: false,
    pinned: false,
    open: false,
    ...more,
  };
}

function api(recent: RecentSite[], result: ProjectResult = { status: "opened", project }) {
  return {
    create: vi.fn(async () => result),
    open: vi.fn(async () => result),
    openZip: vi.fn(async () => result),
    listRecent: vi.fn(async () => recent),
    openRecent: vi.fn(async (_id: string) => result),
    clearRecent: vi.fn(async () => null),
  };
}

/** The editor's session with a site named `name` open. */
const sessionNamed = (name: string) => sessionWith(siteNamed(name));

/** The title bar's menus with the File menu's site commands, File › Open Recent among them. */
async function setUp(fake: ReturnType<typeof api>, session = sessionWith()) {
  const registry = createCommandRegistry();
  const restart = vi.fn();
  const windowDialogs = createWindowDialogs();
  // The editor's window's message, naming File › Open Site….
  const recentSites = createRecentList(fake, t("site.start.listUnreadable"));
  // As a window registers them (#2008): the site commands, Open Recent among them.
  const remove = registerSiteCommands({
    api: fakePreloadApi({ project: fake, templates: { list: async () => [] } }),
    commands: registry,
    windowDialogs,
    info: { name: "Webforge", version: "1.0.0" },
    siteOpen: true,
    preferences: preferencesForTest(),
    settings: createSettingsRegistry(),
    recentSites,
    openSite: session.history.document,
    startOver: restart,
  });
  render(
    <CommandRegistryProvider registry={registry}>
      <TooltipProvider>
        <TitleBar siteName="Bloom Bakery" />
        <WindowDialogs registry={windowDialogs} />
        <Toaster theme="dark" />
      </TooltipProvider>
    </CommandRegistryProvider>,
  );
  await waitFor(() => expect(fake.listRecent).toHaveBeenCalled());
  await act(async () => undefined);
  return { registry, restart, recentSites, remove };
}

/** Open Recent's submenu, as its commands. */
const submenu = (registry: CommandRegistry) =>
  registry.list().filter((command) => command.submenu === COMMAND_IDS.openRecent);

describe("File › Open Recent (3.18, PF-1)", () => {
  it("follows Open Site… and lists the 5 latest sites, pinned or not, then Clear Recent", async () => {
    const sites = [
      site("Pinned", 1, { pinned: true }),
      ...[2, 3, 4, 5, 6, 7].map((hour) => site(`Site ${hour}`, hour)),
    ];
    const { registry } = await setUp(api(sites));

    expect(
      registry
        .list()
        .filter((command) => command.menu === "file")
        .map((command) => command.label),
    ).toEqual(["New Site…", "Start a Site…", "Open Site…", "Open Recent", "Open Site from ZIP…"]);
    expect(submenu(registry).map((command) => [command.label, command.separated])).toEqual([
      ["Site 7", undefined],
      ["Site 6", undefined],
      ["Site 5", undefined],
      ["Site 4", undefined],
      ["Site 3", undefined],
      ["Clear Recent…", true],
    ]);
    // The renderer knows sites by id only.
    expect(submenu(registry)[0]?.id).toBe(`site.openRecent.${"7".repeat(32)}`);
  });

  it("opens a site's ZIP from File › Open Site from ZIP…, then starts the window over (4.7)", async () => {
    const fake = api([]);
    const { registry, restart } = await setUp(fake);

    await act(async () => {
      registry.run(COMMAND_IDS.openSiteZip);
    });

    expect(fake.openZip).toHaveBeenCalled();
    await waitFor(() => expect(restart).toHaveBeenCalled());
  });

  it("lists each site in the command box by the menu it's in, and opens it from there", async () => {
    const fake = api([site("Bakery", 2, { folder: "Shops" }), site("Florist", 1)]);
    await setUp(fake);

    await userEvent.click(screen.getByRole("button", { name: /^Search commands/ }));
    const options = screen.getAllByRole("option").map((option) => option.textContent);
    expect(options).toEqual(
      expect.arrayContaining(["Open Recent: Bakery", "Open Recent: Florist", "Clear Recent…"]),
    );
    // Open Recent itself opens a submenu, which the command box has no use for.
    expect(options).not.toContain("Open Recent");
    // Found by its folder too.
    await userEvent.type(screen.getByRole("combobox"), "shops");
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
      "Open Recent: Bakery",
    ]);
    await userEvent.keyboard("{Enter}");
    expect(fake.openRecent).toHaveBeenCalledWith("2".repeat(32));
  });

  it("shows the site open now, off: opening it again would only start the window over", async () => {
    const fake = api([site("Bakery", 2, { open: true }), site("Florist", 1)]);
    const { registry } = await setUp(fake, sessionNamed("Bakery"));

    expect(submenu(registry).map((command) => [command.label, command.enabled])).toEqual([
      ["Bakery", false],
      ["Florist", true],
      ["Clear Recent…", true],
    ]);
    // It says why, under it in the menu (#1714); the others don't.
    expect(submenu(registry).map((command) => command.disabledReason)).toEqual([
      "This site is open now.",
      undefined,
      undefined,
    ]);
    expect(registry.run(`site.openRecent.${"2".repeat(32)}`)).toBe(false);
    expect(fake.openRecent).not.toHaveBeenCalled();
    // In the command box, off and saying why, as other commands with a reason are (#1010, #1714).
    await userEvent.click(screen.getByRole("button", { name: /^Search commands/ }));
    const option = screen.getByRole("option", { name: /^Open Recent: Bakery/ });
    expect(option.getAttribute("aria-disabled")).toBe("true");
    expect(option.getAttribute("aria-description")).toBe("This site is open now.");
  });

  it("names a site's folder when another shown shares its name", async () => {
    const { registry } = await setUp(
      api([
        site("Bakery", 3),
        site("Bakery", 2, { folder: "Old" }),
        site("Florist", 1),
        site("Bakery", 4, { folder: "", fileName: "Bakery copy.wforge" }),
      ]),
    );

    expect(submenu(registry).map((command) => command.label)).toEqual([
      "Bakery (Bakery copy.wforge)",
      "Bakery (Sites)",
      "Bakery (Old)",
      "Florist",
      "Clear Recent…",
    ]);
  });

  it("names a site's file when another shown shares its name and its folder (#3147)", async () => {
    const { registry } = await setUp(
      api([
        site("Bakery", 4),
        // Cut as short as a folder is, both would end "…er).wforge".
        site("Bakery", 3, { fileName: "Bakery (Before Easter).wforge" }),
        site("Bakery", 1, { fileName: "Bakery (After the winter).wforge" }),
        site("Bakery", 2, { folder: "Old" }),
      ]),
    );

    expect(submenu(registry).map((command) => command.label)).toEqual([
      "Bakery (Bakery.wforge)",
      "Bakery (Bakery (Before Easter).wforge)",
      "Bakery (Old)",
      "Bakery (Bakery (After the winter).wforge)",
      "Clear Recent…",
    ]);
  });

  it("leaves a long name's file only the room the menu has (#3147)", async () => {
    const { registry } = await setUp(
      api([
        site(LONG_NAMES.site, 2, { fileName: LONG_NAMES.fileName }),
        site(LONG_NAMES.site, 1, { fileName: "Plumbing.wforge" }),
      ]),
    );

    expect(submenu(registry).map((command) => command.label)).toEqual([
      "Hightown Plumbing, Heating, and Bathroom Renovati… (Hightown Plumb…026.wforge)",
      "Hightown Plumbing, Heating, and Bathroom Renovati… (Plumbing.wforge)",
      "Clear Recent…",
    ]);
  });

  it("follows the open site's name as it changes and is undone, drawn again only then (#3147)", async () => {
    const session = sessionNamed("Bakery");
    const fake = api([site("Bakery", 2, { open: true }), site("Café", 1)]);
    const { registry } = await setUp(fake, session);
    const labels = () => submenu(registry).map((command) => command.label);
    const registered = vi.spyOn(registry, "register");

    act(() => {
      session.edit("props", "Edited the description", (draft) => {
        draft.settings.general.description = "Bread";
      });
    });
    expect(registered).not.toHaveBeenCalled();

    act(() => {
      session.edit("props", "Edited the site's name", (draft) => {
        draft.settings.general.name = "Café";
      });
    });
    // The other site of that name is told apart too, with the list not read again.
    expect(labels()).toEqual(["Café (Bakery.wforge)", "Café (Café.wforge)", "Clear Recent…"]);
    expect(fake.listRecent).toHaveBeenCalledOnce();

    act(() => {
      session.history.undo();
    });
    expect(labels()).toEqual(["Bakery", "Café", "Clear Recent…"]);
  });

  it.each([
    ["on several lines", "Rosa's\nBakery\u2028!", "Rosa's Bakery !"],
    ["that turns words round", "\u202EyrekaB", "yrekaB"],
    ["thousands of characters long", "A".repeat(5_000), `${"A".repeat(49)}…`],
    ["nobody can see", "\u200B\u202E", "My site"],
  ])("shows the open site's name made safe: a name %s (#3147)", async (_, name, label) => {
    const fake = api([site("Bakery", 2, { open: true })]);
    const { registry } = await setUp(fake, sessionNamed(name));

    expect(submenu(registry)[0]?.label).toBe(label);
  });

  it("stops following the open site once it's removed (#3147)", async () => {
    const session = sessionNamed("Bakery");
    const fake = api([site("Bakery", 2, { open: true })]);
    const { registry, remove } = await setUp(fake, session);

    act(() => remove());
    act(() => {
      session.edit("props", "Edited the site's name", (draft) => {
        draft.settings.general.name = "Café";
      });
    });

    expect(submenu(registry)).toEqual([]);
  });

  it("cuts a long file's name in the middle, never inside its .wforge (#1767)", async () => {
    const { registry } = await setUp(
      api([
        site("Bakery", 2, { folder: "", fileName: LONG_NAMES.fileName }),
        site("Bakery", 1, { folder: LONG_NAMES.folder }),
      ]),
    );

    expect(submenu(registry).map((command) => command.label)).toEqual([
      "Bakery (Hightown Plumb…026.wforge)",
      // A folder is cut at its end, as before.
      String.raw`Bakery (D:\Customer websites\202…)`,
      "Clear Recent…",
    ]);
  });

  it("keeps a long name short enough for the menu bar", async () => {
    const { registry } = await setUp(api([site("A".repeat(100), 1)]));

    const label = submenu(registry)[0]?.label ?? "";
    expect(label).toHaveLength(50);
    expect(label.endsWith("…")).toBe(true);
  });

  it("shows a disabled No Recent Sites when there are none", async () => {
    const { registry } = await setUp(api([]));

    expect(submenu(registry).map((command) => [command.label, command.enabled])).toEqual([
      ["No Recent Sites", false],
    ]);
  });

  it("opens a site from the keyboard in the title bar, as the start screen does", async () => {
    const fake = api([site("Bakery", 2), site("Florist", 1)]);
    const { restart } = await setUp(fake);

    await userEvent.click(screen.getByRole("menuitem", { name: "File" }));
    const recent = screen.getByRole("menuitem", { name: "Open Recent" });
    expect(recent.getAttribute("aria-haspopup")).toBe("menu");
    recent.focus();
    // The arrow keys open the submenu and leave it.
    await userEvent.keyboard("{ArrowRight}");
    const sub = await screen.findByRole("menu", { name: "Open Recent" });
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Bakery"));
    await userEvent.keyboard("{ArrowLeft}");
    await waitFor(() => expect(screen.queryByRole("menu", { name: "Open Recent" })).toBeNull());
    expect(document.activeElement).toBe(recent);
    await userEvent.keyboard("{ArrowRight}");
    await screen.findByRole("menu", { name: "Open Recent" });
    await userEvent.keyboard("{ArrowDown}{Enter}");

    expect(fake.openRecent).toHaveBeenCalledWith("1".repeat(32));
    expect(restart).toHaveBeenCalledOnce();
    expect(sub.isConnected).toBe(false);
  });

  it("shares one list with the start screen's: relisted there, its submenu follows (#2008)", async () => {
    const fake = api([site("Bakery", 2)]);
    const { registry, recentSites } = await setUp(fake);
    expect(submenu(registry).map((command) => command.label)).toEqual(["Bakery", "Clear Recent…"]);

    fake.listRecent.mockResolvedValue([site("Bakery", 2), site("Florist", 3)]);
    await act(async () => {
      await recentSites.relist();
    });
    expect(submenu(registry).map((command) => command.label)).toEqual([
      "Florist",
      "Bakery",
      "Clear Recent…",
    ]);
  });

  it("says when a site's file has gone, and lists the sites again without it", async () => {
    const fake = api([site("Bakery", 2), site("Florist", 1)], {
      status: "failed",
      reason: "not-found",
    });
    const { registry, restart } = await setUp(fake);
    fake.listRecent.mockResolvedValue([site("Florist", 1)]);

    await act(async () => {
      registry.run(`site.openRecent.${"2".repeat(32)}`);
    });

    expect(
      await screen.findByText(
        "The site file is no longer there, perhaps moved or deleted. Find it, then choose Open a Site… to open it.",
      ),
    ).toBeTruthy();
    expect(restart).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(submenu(registry).map((command) => command.label)).toEqual([
        "Florist",
        "Clear Recent…",
      ]),
    );
  });

  it("clears the unpinned sites after asking, saying the pinned ones stay", async () => {
    const pinned = site("Pinned", 1, { pinned: true });
    const fake = api([pinned, site("Bakery", 2)]);
    const { registry } = await setUp(fake);
    fake.listRecent.mockResolvedValue([pinned]);

    await act(async () => {
      registry.run(COMMAND_IDS.clearRecent);
    });
    const dialog = await screen.findByRole("alertdialog", {
      name: "Clear the List of Recent Sites?",
    });
    expect(dialog.textContent).toContain(
      "Sites you've pinned stay, in this menu and on the start screen.",
    );
    // Cancelling clears nothing.
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(fake.clearRecent).not.toHaveBeenCalled();

    await act(async () => {
      registry.run(COMMAND_IDS.clearRecent);
    });
    await userEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Clear Recent" }),
    );
    expect(fake.clearRecent).toHaveBeenCalledOnce();
    // Only the pinned site is left, and nothing more to clear.
    await waitFor(() =>
      expect(submenu(registry).map((command) => [command.label, command.enabled])).toEqual([
        ["Pinned", true],
        ["Clear Recent…", false],
      ]),
    );
  });

  it("says when the list can't be cleared", async () => {
    const fake = api([site("Bakery", 2)]);
    fake.clearRecent.mockRejectedValueOnce(new Error("disk full"));
    const { registry } = await setUp(fake);

    await act(async () => {
      registry.run(COMMAND_IDS.clearRecent);
    });
    await userEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Clear Recent" }),
    );

    expect(
      await screen.findByText("The list of recent sites couldn't be changed. Try again."),
    ).toBeTruthy();
  });
  it("says when the list can't be read, lists none, and logs it (#1971)", async () => {
    const fake = api([]);
    const failure = new Error("EPERM: 'C:Usersana\recent.json'");
    fake.listRecent.mockRejectedValue(failure);
    const { registry } = await setUp(fake);
    expect(
      await screen.findByText(
        "The list of recent sites couldn't be read. Open your site with Open Site… instead.",
      ),
    ).toBeTruthy();
    expect(submenu(registry).map((command) => command.id)).toEqual([COMMAND_IDS.noRecent]);
    expect(vi.mocked(reportFailure)).toHaveBeenCalledWith("site.recent", failure);
  });
});
