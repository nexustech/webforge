// @vitest-environment happy-dom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { createSettingsRegistry, type SettingsRegistry } from "../editor/settings-registry.js";
import { registerAppSettings, registerSettingsHost } from "../settings/index.js";
import { CommandRegistryProvider } from "../shell/command-context.js";
import { COMMAND_IDS, type CommandId } from "../shell/command-ids.js";
import { type CommandRegistry, createCommandRegistry } from "../shell/commands.js";
import type { PreferencesStore } from "../shell/preferences-store.js";
import { createWindowDialogs, WindowDialogs } from "../shell/window-dialogs.js";
import { preferencesForTest, sessionWith } from "../testing/fixtures.js";
import { registerSiteSettings } from "./site-part.js";

afterEach(cleanup);

/** Settings… and its dialog as a window registers them (#2008), drawn with the window's dialogs. */
/** What the app's parts of Settings are registered with, as the window gives it, at version 1.0.0. */
const appSettingsDeps = (
  preferences: PreferencesStore = preferencesForTest(),
  openAiApps: () => void = () => undefined,
) => ({ preferences, openAiApps, appVersion: "1.0.0", updatesAutomatic: () => undefined });

function drawHost(commands: CommandRegistry, settings: SettingsRegistry, siteOpen: boolean) {
  const windowDialogs = createWindowDialogs();
  registerSettingsHost({ commands, windowDialogs, settings, siteOpen });
  render(
    <CommandRegistryProvider registry={commands}>
      <WindowDialogs registry={windowDialogs} />
    </CommandRegistryProvider>,
  );
}

/** The window's Settings, with the app's parts and `session`'s site's, and its commands. */
function setUp(session = sessionWith()) {
  const commands = createCommandRegistry();
  const preferences = preferencesForTest();
  const settings = createSettingsRegistry();
  // As the window's settings area does: the line runs AI apps' command (#752).
  registerAppSettings(
    settings,
    appSettingsDeps(preferences, () => {
      commands.run(COMMAND_IDS.aiApps);
    }),
  );
  registerSiteSettings(settings, session);
  drawHost(commands, settings, true);
  const run = (id: CommandId) =>
    act(() => {
      commands.run(id);
    });
  return {
    commands,
    preferences,
    settings,
    session,
    run,
    user: userEvent.setup({ delay: null }),
  };
}

describe("Settings… without a site (#1016)", () => {
  it("offers Settings… alone, on the app's parts, AI apps included (#2008), with no Site Settings… to grey out", async () => {
    const commands = createCommandRegistry();
    const settings = createSettingsRegistry();
    registerAppSettings(settings, appSettingsDeps());
    drawHost(commands, settings, false);

    expect(commands.list().map((command) => command.id)).toEqual([COMMAND_IDS.settings]);
    act(() => {
      commands.run(COMMAND_IDS.settings);
    });
    const dialog = await screen.findByRole("dialog", { name: "Settings" });
    expect(
      within(dialog)
        .getAllByRole("tab")
        .map((tab) => tab.textContent),
    ).toEqual(["Interface", "Devices", "Updates", "AI apps"]);
  });
});

describe("Settings… and its dialog (LF-12)", () => {
  it("opens on the section a step asks for, and tells it whether the person saved (3.3)", async () => {
    const { settings, user } = setUp();
    let saved: Promise<boolean> = Promise.resolve(false);

    act(() => {
      saved = settings.show("site", "address");
    });
    const tab = await screen.findByRole("tab", { name: "Web address" });
    expect(tab.getAttribute("aria-selected")).toBe("true");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await expect(saved).resolves.toBe(true);

    act(() => {
      saved = settings.show("site", "address");
    });
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    await expect(saved).resolves.toBe(false);
    // A part that isn't there: nothing opens.
    await expect(settings.show("nothing", "address")).resolves.toBe(false);
  });

  it("opens AI apps from Settings › App, by keyboard, and stays open under it (#752)", async () => {
    const { commands, run, user } = setUp();
    let opened = 0;
    commands.register({
      id: COMMAND_IDS.aiApps,
      label: "AI apps…",
      run: () => {
        opened += 1;
      },
    });
    run(COMMAND_IDS.settings);

    await user.click(await screen.findByRole("tab", { name: "AI apps" }));
    const open = screen.getByRole("button", { name: "Open AI Apps…" });
    open.focus();
    await user.keyboard("{Enter}");

    expect(opened).toBe(1);
    // Settings stays, with what it holds: AI apps opens over it.
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
  });

  it("keeps Site Settings… off while no site's part is there (#432 review)", () => {
    const commands = createCommandRegistry();
    const settings = createSettingsRegistry();
    registerAppSettings(settings, appSettingsDeps());
    drawHost(commands, settings, true);
    expect(commands.get(COMMAND_IDS.siteSettings)?.enabled).toBe(false);

    let remove: () => void = () => undefined;
    act(() => {
      remove = registerSiteSettings(settings, sessionWith());
    });
    expect(commands.get(COMMAND_IDS.siteSettings)?.enabled).toBe(true);
    act(() => remove());
    expect(commands.get(COMMAND_IDS.siteSettings)?.enabled).toBe(false);
  });

  it("writes no preferences for devices saved as they were, whatever their keys' order (#432 review)", async () => {
    const { preferences, run, user } = setUp();
    act(() =>
      preferences.change({
        canvas: {
          ...preferences.getState().preferences.canvas,
          // Keys in another order than the form gives them back.
          devices: [{ height: 915, width: 412, name: "Pixel", id: "pixel" }],
        },
      }),
    );
    const before = preferences.getState().preferences;
    run(COMMAND_IDS.settings);
    await user.click(await screen.findByRole("button", { name: "Save" }));

    expect(preferences.getState().preferences).toBe(before);
  });

  it("opens on App's Interface, saving the person's preferences, never an undo step", async () => {
    const { commands, preferences, session, run, user } = setUp();
    expect(commands.get(COMMAND_IDS.settings)).toMatchObject({
      label: "Settings…",
      menu: "file",
    });
    run(COMMAND_IDS.settings);

    const dialog = await screen.findByRole("dialog", { name: "Settings" });
    // Its sections down the side, under App and This site.
    expect(screen.getByRole("tab", { name: "Interface" }).getAttribute("aria-selected")).toBe(
      "true",
    );
    expect(screen.getByRole("tab", { name: "Devices" })).toBeDefined();
    expect(screen.getByRole("tab", { name: "General" })).toBeDefined();
    // The editor's own appearance, worded apart from a site's theme, the computer's first (#1169).
    const appearance = screen.getByLabelText("Webforge's appearance") as HTMLSelectElement;
    expect([...appearance.options].map((option) => option.text)).toEqual([
      "Same as my computer",
      "Dark",
      "Light",
    ]);
    await user.selectOptions(appearance, "light");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(preferences.getState().preferences.theme).toBe("light");
    expect(session.history.state.getState().entries).toEqual([]);
    expect(dialog.isConnected).toBe(false);
  });

  it("turns the tips off, and shows the tour and tips again from the start (OB-5)", async () => {
    const { preferences, run, user } = setUp();
    act(() =>
      preferences.change({
        onboarding: { tour: "done", tipsSeen: ["selection", "export"], showTips: true },
      }),
    );
    run(COMMAND_IDS.settings);
    await user.click(await screen.findByRole("checkbox", { name: "Show tips" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(preferences.getState().preferences.onboarding).toEqual({
      tour: "done",
      tipsSeen: ["selection", "export"],
      showTips: false,
    });

    run(COMMAND_IDS.settings);
    // Off once saved, as the person left it.
    expect(
      (await screen.findByRole<HTMLInputElement>("checkbox", { name: "Show tips" })).checked,
    ).toBe(false);
    await user.click(screen.getByRole("checkbox", { name: "Show the tour and tips again" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    // Offered when a site next opens, every tip unseen.
    expect(preferences.getState().preferences.onboarding).toEqual({
      tour: "offer",
      tipsSeen: [],
      showTips: false,
    });
  });

  it("keeps the person's devices, adding one and renaming another", async () => {
    const { preferences, run, user } = setUp();
    act(() =>
      preferences.change({
        canvas: {
          ...preferences.getState().preferences.canvas,
          devices: [{ id: "pixel", name: "Pixel", width: 412, height: 915 }],
        },
      }),
    );
    run(COMMAND_IDS.settings);
    await user.click(await screen.findByRole("tab", { name: "Devices" }));
    await user.click(screen.getByRole("button", { name: "Add a Device" }));
    await user.type(screen.getByLabelText("Name"), "Kiosk");
    await user.type(screen.getByLabelText("Width in pixels"), "1080");
    await user.type(screen.getByLabelText("Height in pixels"), "1920");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(
      preferences
        .getState()
        .preferences.canvas.devices.map(({ id, ...size }) => [id === "pixel", size]),
    ).toEqual([
      [true, { name: "Pixel", width: 412, height: 915 }],
      [false, { name: "Kiosk", width: 1080, height: 1920 }],
    ]);
  });

  it("opens Site Settings from the Site menu command and saves them as one undo step (#1016)", async () => {
    const { commands: registry, session, user } = setUp();

    expect(registry.get(COMMAND_IDS.siteSettings)).toMatchObject({
      label: "Site Settings…",
      menu: "site",
    });
    act(() => {
      registry.run(COMMAND_IDS.siteSettings);
    });
    await screen.findByRole("dialog");
    const name = await screen.findByLabelText("Site name");
    await user.clear(name);
    await user.type(name, "Rosa's");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(session.history.document.getState().settings.general.name).toBe("Rosa's");
    expect(session.history.state.getState().entries.map((entry) => entry.label)).toEqual([
      "Changed Site Settings: General",
    ]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("saves adding, moving and removing opening hours as one undo step (PH2-13)", async () => {
    const { commands: registry, session, user } = setUp();
    act(() => {
      registry.run(COMMAND_IDS.siteSettings);
    });

    await user.click(await screen.findByRole("tab", { name: "Contact & hours" }));
    // Each added item opens: a day for each, as hours need one.
    const add = screen.getByRole("button", { name: "Add Opening Hours" });
    for (const day of ["Mon", "Tue", "Wed"]) {
      await user.click(add);
      await user.click(screen.getByRole("checkbox", { name: day }));
    }
    await user.click(screen.getByRole("button", { name: "Move “Mon · 09:00 · 17:00” down" }));
    // Each Remove button says which hours it removes (#1736).
    await user.click(screen.getByRole("button", { name: "Remove “Wed · 09:00 · 17:00”" }));
    // Each row says its days and times.
    expect(
      screen.getAllByRole("button", { expanded: false }).map((row) => row.textContent),
    ).toEqual(["Tue · 09:00 · 17:00", "Mon · 09:00 · 17:00"]);
    // Nothing is a step until Save.
    expect(session.history.state.getState().entries).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Save" }));

    // Monday moved below Tuesday, and Wednesday removed.
    expect(
      session.history.document.getState().settings.contact.openingHours.map(({ days }) => days),
    ).toEqual([["tue"], ["mon"]]);
    expect(session.history.state.getState().entries.map((entry) => entry.label)).toEqual([
      "Changed Site Settings: Contact & hours",
    ]);
  });
});
