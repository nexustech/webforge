import { reason } from "@webforge/i18n";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type AppApi, appChannels, type NativeMenus } from "../../shared/ipc/app.js";
import { reportFailure } from "../log.js";
import { COMMAND_IDS } from "./command-ids.js";
import { availability, createCommandRegistry, electronAccelerator } from "./commands.js";
import { nativeMenusOf, syncNativeMenus } from "./native-menus.js";
import { createPreferencesStore } from "./preferences-store.js";
import { registerInterfaceZoomCommands } from "./view-commands.js";

vi.mock("../log.js", () => ({ reportFailure: vi.fn() }));

describe("electronAccelerator (LF-13)", () => {
  it("writes a shortcut as Electron's menus take it", () => {
    expect(electronAccelerator("Mod+Shift+Z")).toBe("CmdOrCtrl+Shift+Z");
    expect(electronAccelerator("Mod+Plus")).toBe("CmdOrCtrl+Plus");
    expect(electronAccelerator("Mod+Alt+ArrowDown")).toBe("CmdOrCtrl+Alt+Down");
    expect(electronAccelerator("Delete")).toBe("Delete");
    expect(electronAccelerator("F2")).toBe("F2");
  });
});

describe("macOS's menu bar (LF-13)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** A registry with a File and a View command, and the app's menu bar calls. */
  function setUp() {
    // The shortcut standard gives Zoom In its keys.
    const registry = createCommandRegistry();
    const settings = vi.fn();
    registry.register({
      id: "site.settings",
      label: "Site Settings…",
      menu: "file",
      run: settings,
    });
    registry.register({ id: "view.zoomIn", label: "Zoom In", menu: "view", run: vi.fn() });
    registry.register({ id: COMMAND_IDS.clearText, label: "Not in a menu", run: vi.fn() });
    let chosen: (id: string) => void = () => undefined;
    const app = {
      setNativeMenus: vi.fn<AppApi["setNativeMenus"]>(async () => null),
      onRunCommand: vi.fn((run: (id: string) => void) => {
        chosen = run;
        return () => undefined;
      }),
    };
    // The editor window, with or without a dialog open.
    const doc = {
      querySelector: vi.fn((): Element | null => null),
      execCommand: vi.fn(() => true),
    };
    return { registry, settings, app, doc, choose: (id: string) => chosen(id) };
  }

  it("lists each menu's commands with their keys, leaving out empty menus and others", () => {
    const { registry } = setUp();

    expect(nativeMenusOf(registry)).toEqual([
      {
        id: "file",
        label: "File",
        items: [
          expect.objectContaining({ id: "site.settings", label: "Site Settings…", enabled: true }),
        ],
      },
      {
        id: "view",
        label: "View",
        items: [{ id: "view.zoomIn", label: "Zoom In", enabled: true, accelerator: "CmdOrCtrl+=" }],
      },
    ]);
  });

  it("says why a disabled command is, in a way the schema takes (#1010)", () => {
    const registry = createCommandRegistry();
    registry.register({
      id: "edit.undo",
      label: "Undo",
      menu: "edit",
      ...availability(reason("editor.undo.none")),
      run: vi.fn(),
    });
    registry.register({
      id: "edit.redo",
      label: "Redo",
      menu: "edit",
      enabled: false,
      disabledReason: reason("shell.disabled.noSelection"),
      run: vi.fn(),
    });

    const menus = nativeMenusOf(registry);

    expect(menus[0]?.items).toEqual([
      expect.objectContaining({
        id: "edit.undo",
        enabled: false,
        reason: "Nothing to undo.",
      }),
      // A disabled command always says why (#2187).
      expect.objectContaining({
        id: "edit.redo",
        enabled: false,
        reason: "Nothing selected: select an element first.",
      }),
    ]);
    expect(appChannels.setNativeMenus.request.safeParse([menus]).success).toBe(true);
  });

  it("shows a run's shared reason once, under its last item, as the title bar does (#2187)", () => {
    const registry = createCommandRegistry();
    const none = reason("shell.disabled.noSelection");
    for (const id of [COMMAND_IDS.cut, COMMAND_IDS.copy]) {
      registry.register({ id, label: id, menu: "edit", ...availability(none), run: vi.fn() });
    }

    const items = nativeMenusOf(registry)[0]?.items;
    expect(items?.map((item) => [item.id, item.enabled, item.reason])).toEqual([
      ["edit.cut", false, undefined],
      ["edit.copy", false, "Nothing selected: select an element first."],
    ]);
  });

  it("lists a submenu's commands under the item that opens it, the schema's way (3.18)", () => {
    const { registry } = setUp();
    registry.register({ id: "site.openRecent", label: "Open Recent", menu: "file", run: vi.fn() });
    registry.register({
      id: "site.clearRecent",
      label: "Clear Recent",
      submenu: "site.openRecent",
      separated: true,
      run: vi.fn(),
    });
    registry.register({
      id: "site.noRecent",
      label: "No Recent Sites",
      submenu: "site.openRecent",
      enabled: false,
      disabledReason: reason("shell.disabled.noSelection"),
      run: vi.fn(),
    });

    const menus = nativeMenusOf(registry);
    // File's groups put it first, before what setUp registered there (#1165).
    expect(menus[0]?.items.find((item) => item.id === "site.openRecent")).toEqual({
      id: "site.openRecent",
      label: "Open Recent",
      enabled: true,
      submenu: [
        { id: "site.clearRecent", label: "Clear Recent", enabled: true, separated: true },
        {
          id: "site.noRecent",
          label: "No Recent Sites",
          enabled: false,
          reason: "Nothing selected: select an element first.",
        },
      ],
    });
    expect(appChannels.setNativeMenus.request.safeParse([menus]).success).toBe(true);
  });

  it("lists Edit in its groups and the Site menu after View, the schema's way (#1016)", () => {
    const { registry } = setUp();
    registry.register({ id: "edit.findReplace", label: "Find…", menu: "edit", run: vi.fn() });
    registry.register({ id: "edit.undo", label: "Undo", menu: "edit", run: vi.fn() });
    registry.register({ id: "theme.show", label: "Show Theme Tab", menu: "site", run: vi.fn() });
    registry.register({
      id: "edit.renameSharedSection",
      label: "Rename Shared Section…",
      menu: "edit",
      ...availability(reason("canvas.sharedSection.selectCopy")),
      run: vi.fn(),
    });

    const menus = nativeMenusOf(registry);
    expect(menus.map((menu) => menu.id)).toEqual(["file", "edit", "view", "site"]);
    expect(menus.find((menu) => menu.id === "edit")?.items).toEqual([
      expect.not.objectContaining({ separated: true }),
      // Edit › Shared Section, its item named without its word, and saying why it's disabled.
      {
        id: "menu.edit.sharedSection",
        label: "Shared Section",
        enabled: true,
        separated: true,
        submenu: [
          {
            id: "edit.renameSharedSection",
            label: "Rename…",
            enabled: false,
            reason: "No shared section selected: select one on this page first.",
          },
        ],
      },
      expect.objectContaining({ id: "edit.findReplace", separated: true }),
    ]);
    expect(menus.find((menu) => menu.id === "site")?.label).toBe("Site");
    expect(appChannels.setNativeMenus.request.safeParse([menus]).success).toBe(true);
  });

  it("lists Settings… in the application menu, not in File (LF-12)", () => {
    const { registry } = setUp();
    registry.register({ id: "app.settings", label: "Settings…", menu: "file", run: vi.fn() });

    const menus = nativeMenusOf(registry);
    expect(menus[0]).toEqual({
      id: "app",
      label: "Webforge",
      items: [
        { id: "app.settings", label: "Settings…", enabled: true, accelerator: "CmdOrCtrl+," },
      ],
    });
    expect(menus.find((menu) => menu.id === "file")?.items.map((item) => item.id)).toEqual([
      "site.settings",
    ]);
  });

  it("reports menus main refuses, rather than leaving the menu bar stale in silence", async () => {
    const { registry, app, doc } = setUp();
    const refused = new Error("refused");
    app.setNativeMenus.mockRejectedValueOnce(refused);

    const stop = syncNativeMenus(registry, app, doc);
    await vi.waitFor(() => expect(reportFailure).toHaveBeenCalledWith("menus.native", refused));
    stop();
  });

  it("sends menus main accepts, one of each kind at most (#432 review)", () => {
    const registry = createCommandRegistry();
    for (const [id, menu] of [
      ["app.settings", "file"],
      ["site.settings", "file"],
      ["edit.undo", "edit"],
      ["view.zoomIn", "view"],
      ["help.shortcuts", "help"],
    ] as const) {
      registry.register({ id, label: id, menu, run: vi.fn() });
    }

    const menus = nativeMenusOf(registry);
    expect(menus.map((menu) => menu.id)).toEqual(["app", "file", "edit", "view", "help"]);
    expect(appChannels.setNativeMenus.request.safeParse([menus]).success).toBe(true);
  });

  it("leaves Reset Interface Zoom out at 100%, and sends it again once the zoom changes (#2187)", () => {
    const { registry, app, doc } = setUp();
    const preferences = createPreferencesStore();
    registerInterfaceZoomCommands(registry, preferences);
    const stop = syncNativeMenus(registry, app, doc);
    const viewIds = () =>
      app.setNativeMenus.mock.lastCall?.[0]
        .find((menu) => menu.id === "view")
        ?.items.map((item) => item.id);
    // "Hide Reset at 100%" (product owner): nothing to put back.
    expect(viewIds()).toEqual(["view.zoomIn", "view.interfaceZoomIn", "view.interfaceZoomOut"]);

    // The menus come from the renderer's registry, so a zoom changed there sends them again:
    // main rebuilds macOS's menu bar from what it's sent.
    registry.run("view.interfaceZoomIn");
    vi.runAllTimers();
    expect(viewIds()).toEqual([
      "view.zoomIn",
      "view.interfaceZoomIn",
      "view.interfaceZoomOut",
      "view.interfaceZoomReset",
    ]);
    stop();
  });

  it("sends the menus at once, then once per burst of changes, and runs what's chosen there", () => {
    const { registry, settings, app, doc, choose } = setUp();
    const stop = syncNativeMenus(registry, app, doc);
    expect(app.setNativeMenus).toHaveBeenCalledTimes(1);

    registry.update("site.settings", {
      enabled: false,
      disabledReason: reason("shell.disabled.noSelection"),
    });
    registry.update("view.zoomIn", {
      enabled: false,
      disabledReason: reason("shell.disabled.noSelection"),
    });
    vi.runAllTimers();
    expect(app.setNativeMenus).toHaveBeenCalledTimes(2);
    expect(app.setNativeMenus.mock.lastCall?.[0][0]?.items[0]?.enabled).toBe(false);

    // The same menus again aren't sent.
    registry.update("view.zoomIn", {
      enabled: false,
      disabledReason: reason("shell.disabled.noSelection"),
    });
    vi.runAllTimers();
    expect(app.setNativeMenus).toHaveBeenCalledTimes(2);

    registry.update("site.settings", { enabled: true });
    choose("site.settings");
    expect(settings).toHaveBeenCalledOnce();
    stop();
  });

  it("names Undo's step, sending the menus again for a new step and not for the same (#1739)", () => {
    const { registry, app, doc } = setUp();
    registry.register({ id: COMMAND_IDS.undo, label: "Undo", menu: "edit", run: vi.fn() });
    const stop = syncNativeMenus(registry, app, doc);
    const undoLabel = () =>
      app.setNativeMenus.mock.lastCall?.[0]
        .find((menu) => menu.id === "edit")
        ?.items.find((item) => item.id === COMMAND_IDS.undo)?.label;
    expect(undoLabel()).toBe("Undo");

    registry.update(COMMAND_IDS.undo, { fullLabel: "Undo Edited Heading text" });
    vi.runAllTimers();
    expect(app.setNativeMenus).toHaveBeenCalledTimes(2);
    expect(undoLabel()).toBe("Undo Edited Heading text");

    // The same step again: nothing to send.
    registry.update(COMMAND_IDS.undo, { fullLabel: "Undo Edited Heading text" });
    vi.runAllTimers();
    expect(app.setNativeMenus).toHaveBeenCalledTimes(2);
    stop();
  });

  it("sends the longest step whole, in a way the schema takes, and cuts only past it (#1739)", () => {
    const { registry } = setUp();
    const name = "N".repeat(100);
    const longest = `Undo Renamed “${name}” to “${name}”`;
    registry.register({
      id: COMMAND_IDS.undo,
      label: "Undo",
      menu: "edit",
      fullLabel: longest,
      run: vi.fn(),
    });
    const label = () =>
      nativeMenusOf(registry)
        .find((menu) => menu.id === "edit")
        ?.items.find((item) => item.id === COMMAND_IDS.undo)?.label;
    expect(label()).toBe(longest);
    expect(appChannels.setNativeMenus.request.safeParse([nativeMenusOf(registry)]).success).toBe(
      true,
    );

    // An AI app's words past any step's length: cut, still taken.
    registry.update(COMMAND_IDS.undo, { fullLabel: `Undo AI (App): ${"word ".repeat(80)}` });
    expect(label()).toHaveLength(240);
    expect(label()?.endsWith("…")).toBe(true);
    expect(appChannels.setNativeMenus.request.safeParse([nativeMenusOf(registry)]).success).toBe(
      true,
    );
  });

  it("leaves a dialog its keys: no command runs, and Undo and Redo are its text's", () => {
    const { registry, settings, app, doc, choose } = setUp();
    const undo = vi.fn();
    registry.register({ id: "edit.undo", label: "Undo", menu: "edit", run: undo });
    const stop = syncNativeMenus(registry, app, doc);
    doc.querySelector.mockReturnValue({} as Element);

    choose("site.settings");
    choose("edit.undo");
    choose("edit.redo");
    expect(settings).not.toHaveBeenCalled();
    expect(undo).not.toHaveBeenCalled();
    expect(doc.execCommand.mock.calls).toEqual([["undo"], ["redo"]]);

    // The dialog closed: the site's Undo again, while its closing animation still runs too.
    doc.querySelector.mockReturnValue(null);
    choose("edit.undo");
    expect(undo).toHaveBeenCalledOnce();
    stop();
  });
});
