// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TooltipProvider } from "@webforge/editor-ui";
import { menusFadeOut } from "@webforge/editor-ui/testing";
import { reason } from "@webforge/i18n";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { TITLE_BAR_HEIGHT } from "../../shared/title-bar.js";
import { fakeResizeObservers } from "../testing/resize-observers.test-helper.js";
import { registerAbout } from "./AboutDialog.js";
import { CommandRegistryProvider } from "./command-context.js";
import { COMMAND_IDS } from "./command-ids.js";
import { availability, type CommandRegistry, createCommandRegistry } from "./commands.js";
import { REGION_ATTRIBUTE } from "./regions.js";
import { TitleBar } from "./TitleBar.js";
import { ToolRow } from "./ToolRow.js";
import { createWindowDialogs, WindowDialogs } from "./window-dialogs.js";

/** About {appName}, as the window's shell registers it (#2008). */
function aboutDialog(registry: CommandRegistry) {
  const dialogs = createWindowDialogs();
  registerAbout(
    { commands: registry, windowDialogs: dialogs },
    { name: "Webforge", version: "1.2.0" },
  );
  return dialogs;
}

afterEach(() => cleanup());

function renderTitleBar(
  registry: CommandRegistry = createCommandRegistry(),
  searchHelp?: (query: string) => void,
) {
  render(
    <CommandRegistryProvider registry={registry}>
      <TooltipProvider>
        <TitleBar
          siteName="Bloom Bakery"
          tools={<ToolRow saveStatus={<span>Saved</span>} />}
          searchHelp={searchHelp}
        />
        <WindowDialogs registry={aboutDialog(registry)} />
      </TooltipProvider>
    </CommandRegistryProvider>,
  );
  return registry;
}

describe("TitleBar", () => {
  it("shows a long site's name whole in a tooltip while the command box cuts it (#1731)", async () => {
    const name = "Hightown Plumbing, Heating, and Bathroom Renovations Limited";
    render(
      <CommandRegistryProvider registry={createCommandRegistry()}>
        <TooltipProvider delayDuration={0}>
          <TitleBar siteName={name} />
        </TooltipProvider>
      </CommandRegistryProvider>,
    );
    // A test's page lays nothing out: cut it short by hand.
    const shown = screen.getByText(name);
    expect(shown.className).toContain("truncate");
    Object.defineProperty(shown, "scrollWidth", { configurable: true, value: 400 });
    Object.defineProperty(shown, "clientWidth", { configurable: true, value: 120 });
    await userEvent.hover(shown);
    expect((await screen.findByRole("tooltip")).textContent).toBe(name);
  });

  it("is as tall as the native window controls, in pixels, whatever the type scale (#484)", () => {
    renderTitleBar();
    expect(TITLE_BAR_HEIGHT).toBe(40);
    // Its first row, which the window's controls are over; dialogs open below it.
    const row = screen.getByRole("banner").querySelector<HTMLElement>('[data-slot="title-bar"]');
    expect(row?.style.height).toBe(`${TITLE_BAR_HEIGHT}px`);
    // Not a rem class, which the editor's 14 px rem would shrink to 35 px.
    expect(row?.className).not.toMatch(/(^| )h-\d/);
  });

  it("leaves its menus to the system's menu bar when it has one (macOS, LF-13)", () => {
    const registry = createCommandRegistry();
    registry.register({ id: "site.settings", label: "Site Settings…", menu: "file", run: vi.fn() });
    const menuBar = {
      setNativeMenus: vi.fn(async () => null),
      onRunCommand: vi.fn(() => () => undefined),
    };
    render(
      <CommandRegistryProvider registry={registry}>
        <TooltipProvider>
          <TitleBar siteName="Bloom Bakery" menuBar={menuBar} />
        </TooltipProvider>
      </CommandRegistryProvider>,
    );

    expect(screen.queryByRole("menubar")).toBeNull();
    expect(menuBar.setNativeMenus).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ id: "file", label: "File" })]),
    );
  });

  it("shows its menus' titles once, in order, with no Menu button (UR-16)", () => {
    const registry = createCommandRegistry();
    registry.register({ id: COMMAND_IDS.help, label: "Help Topics", menu: "help", run: vi.fn() });
    registry.register({ id: "site.settings", label: "Settings…", menu: "file", run: vi.fn() });
    renderTitleBar(registry);

    const titles = within(screen.getByRole("menubar", { name: "App menu" })).getAllByRole(
      "menuitem",
    );
    expect(titles.map((title) => title.textContent)).toEqual(["File", "View", "Help"]);
  });

  it("is the window's banner, with the app name as its heading and the save status", () => {
    renderTitleBar();

    const banner = screen.getByRole("banner");
    expect(within(banner).getByRole("heading", { level: 1, name: "Webforge" })).toBeTruthy();
    expect(within(banner).getByText("Saved")).toBeTruthy();
  });

  it("has what comes and goes by itself after Undo, Redo and the modes, the AI apps last (#2846)", () => {
    const registry = createCommandRegistry();
    registry.register({ id: COMMAND_IDS.undo, label: "Undo", run: vi.fn() });
    registry.register({ id: COMMAND_IDS.redo, label: "Redo", run: vi.fn() });
    registry.register({ id: COMMAND_IDS.publish, label: "Publish…", run: vi.fn() });
    registry.register({ id: COMMAND_IDS.stopPhonePreview, label: "Stop", run: vi.fn() });
    registry.register({ id: COMMAND_IDS.showPhonePreview, label: "Show", run: vi.fn() });
    render(
      <CommandRegistryProvider registry={registry}>
        <TooltipProvider>
          <TitleBar
            siteName="Bloom Bakery"
            tools={
              <ToolRow
                saveStatus={<button type="button">Status</button>}
                modes={<button type="button">Modes</button>}
                aiStatus={<button type="button">AI</button>}
                canvasTools={<button type="button">Canvas</button>}
              />
            }
          />
        </TooltipProvider>
      </CommandRegistryProvider>,
    );
    // One part of the window, both rows in it (F6, 5.5).
    const banner = screen.getByRole("banner");
    expect(banner.hasAttribute(REGION_ATTRIBUTE)).toBe(true);
    const names = within(banner)
      .getAllByRole("button")
      .map((button) => button.getAttribute("aria-label") ?? button.textContent);
    expect(names.slice(names.indexOf("Publish"))).toEqual([
      "Publish",
      "Undo",
      "Redo",
      "Status",
      "Modes",
      "Phone preview on",
      "AI",
      "Canvas",
    ]);
    const editing = within(screen.getByRole("group", { name: "Editing" }));
    expect(editing.queryByRole("button", { name: "AI" })).not.toBeNull();
    expect(editing.queryByRole("button", { name: "Canvas" })).toBeNull();
  });

  it("is one row on the start screen, with New and Open in File only (#1009, UR-16)", async () => {
    const registry = createCommandRegistry();
    registry.register({ id: COMMAND_IDS.newSite, label: "New Site…", menu: "file", run: vi.fn() });
    registry.register({
      id: COMMAND_IDS.openSite,
      label: "Open Site…",
      menu: "file",
      run: vi.fn(),
    });
    render(
      <CommandRegistryProvider registry={registry}>
        <TooltipProvider>
          <TitleBar siteName="" />
        </TooltipProvider>
      </CommandRegistryProvider>,
    );

    const banner = screen.getByRole("banner");
    expect(banner.querySelector('[data-slot="tool-row"]')).toBeNull();
    // Search Commands only: no button for a command nobody has registered.
    expect(within(banner).getAllByRole("button")).toHaveLength(1);
    await userEvent.click(within(banner).getByRole("menuitem", { name: "File" }));
    expect(screen.getByRole("menuitem", { name: /^New Site…/ })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /^Open Site…/ })).toBeTruthy();
  });

  it("names Preview, Export and Publish at every width, Publish filled (#1009, UR-16)", () => {
    const registry = createCommandRegistry();
    registry.register({ id: COMMAND_IDS.preview, label: "Preview", run: vi.fn() });
    registry.register({ id: COMMAND_IDS.exportSite, label: "Export Site…", run: vi.fn() });
    registry.register({ id: COMMAND_IDS.publish, label: "Publish…", run: vi.fn() });
    renderTitleBar(registry);

    for (const name of ["Preview", "Export", "Publish"]) {
      const button = screen.getByRole("button", { name });
      expect(button.textContent).toBe(name);
      // No class of its own, so nothing hides it at any width.
      expect(within(button).getByText(name).className).toBe("");
      expect(button.className.includes("bg-primary")).toBe(name === "Publish");
    }
  });

  it("shows what Site Check found at every width, and opens it (#1009, #1166)", async () => {
    const registry = createCommandRegistry();
    const run = vi.fn();
    registry.register({
      id: COMMAND_IDS.siteCheck,
      label: "Site Check",
      status: "5 to fix · 13 tips",
      run,
    });
    renderTitleBar(registry);

    // Named by its label too, as its tooltip is: the count alone doesn't say what it counts.
    const button = screen.getByRole("button", { name: "Site Check: 5 to fix · 13 tips" });
    expect(within(button).getByText("5 to fix · 13 tips").className).toBe("");
    await userEvent.click(button);
    expect(run).toHaveBeenCalledOnce();

    act(() => registry.update(COMMAND_IDS.siteCheck, { status: "No problems" }));
    expect(screen.getByRole("button", { name: "Site Check: No problems" }).textContent).toBe(
      "No problems",
    );
  });

  it("shows only what most needs doing, named by the whole count (#1166)", () => {
    const registry = createCommandRegistry();
    registry.register({
      id: COMMAND_IDS.siteCheck,
      label: "Site Check",
      status: "12 to fix · 23 tips",
      shortStatus: "12 to fix",
      run: vi.fn(),
    });
    renderTitleBar(registry);

    const button = screen.getByRole("button", { name: "Site Check: 12 to fix · 23 tips" });
    expect(button.textContent).toBe("12 to fix");
  });

  describe("with less room than its widest form takes (#3080)", () => {
    /** Site Check's counts as its command gives them, tips and "No problems" with no number. */
    const COUNTS = {
      few: { status: "9 to fix · 13 tips", shortStatus: "9 to fix", leastStatus: "9" },
      many: { status: "99 to fix", shortStatus: "99 to fix", leastStatus: "99" },
      tips: { status: "13 tips", shortStatus: "13 tips", leastStatus: undefined },
      clear: { status: "No problems", shortStatus: "No problems", leastStatus: undefined },
    } as const;

    /**
     * The title bar in a row `width` px wide, where a letter is 10 px: the rest of its buttons and
     * its menus take 400 px, the command box its least, 140 or 91 (`min-w-26`), and Site Check's
     * button its words, or what's kept for them. Returns a way to resize it.
     */
    function inRowOf(width: number, count: keyof typeof COUNTS) {
      const room = { width };
      const observers = fakeResizeObservers();
      const isRow = (element: HTMLElement) => element.dataset.slot === "title-bar-row";
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (
        this: HTMLElement,
      ) {
        return isRow(this) ? room.width : 0;
      });
      vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (
        this: HTMLElement,
      ) {
        if (!isRow(this)) return 0;
        const box = this.querySelector(".min-w-26") === null ? 140 : 91;
        const words = this.querySelector('button[aria-label^="Site Check:"]')?.textContent ?? "";
        const kept = this.querySelector<HTMLElement>("[data-words]")?.dataset.words ?? "";
        const content = 400 + box + 10 * Math.max(words.length, kept.length);
        return Math.max(content, room.width);
      });
      onTestFinished(() => {
        vi.restoreAllMocks();
      });
      const registry = createCommandRegistry();
      registry.register({
        id: COMMAND_IDS.siteCheck,
        label: "Site Check",
        ...COUNTS[count],
        run: vi.fn(),
      });
      renderTitleBar(registry);
      return {
        registry,
        resize: (next: number) => {
          room.width = next;
          const row = document.querySelector('[data-slot="title-bar-row"]');
          if (row !== null) observers.resize(row);
        },
      };
    }

    const siteCheck = () => screen.getByRole("button", { name: /^Site Check:/ });
    const shortcut = () => document.querySelector('[data-slot="title-bar"] kbd')?.textContent;

    it("gives up Site Check's words, then the command box's shortcut, and has them back", () => {
      const { resize } = inRowOf(650, "many");
      expect([siteCheck().textContent, shortcut()]).toEqual(["99 to fix", "Ctrl+P"]);

      resize(600);
      expect([siteCheck().textContent, shortcut()]).toEqual(["99", "Ctrl+P"]);
      resize(540);
      expect([siteCheck().textContent, shortcut()]).toEqual(["99", undefined]);

      resize(600);
      expect([siteCheck().textContent, shortcut()]).toEqual(["99", "Ctrl+P"]);
      resize(650);
      expect([siteCheck().textContent, shortcut()]).toEqual(["99 to fix", "Ctrl+P"]);
    });

    it("shows the icon alone for tips and no problems, named and explained in full", async () => {
      const { registry } = inRowOf(600, "tips");
      expect(siteCheck().textContent).toBe("");
      expect(siteCheck().getAttribute("aria-label")).toBe("Site Check: 13 tips");
      await userEvent.hover(siteCheck());
      expect((await screen.findByRole("tooltip")).textContent).toBe("Site Check: 13 tips");

      act(() => registry.update(COMMAND_IDS.siteCheck, COUNTS.clear));
      expect(siteCheck().textContent).toBe("");
      expect(siteCheck().getAttribute("aria-label")).toBe("Site Check: No problems");

      act(() => registry.update(COMMAND_IDS.siteCheck, COUNTS.few));
      expect(siteCheck().textContent).toBe("9");
      expect(siteCheck().getAttribute("aria-label")).toBe("Site Check: 9 to fix · 13 tips");
    });

    // 630 px: "9 to fix" would fit there with its words, and "No problems" wouldn't. 560: a
    // one-digit number would fit beside the shortcut, and three digits wouldn't.
    it.each([
      [650, true, "Ctrl+P"],
      [630, false, "Ctrl+P"],
      [560, false, undefined],
    ])("keeps one form at %i px, whatever Site Check finds", (width, worded, key) => {
      const counts = Object.keys(COUNTS) as (keyof typeof COUNTS)[];
      for (const first of counts) {
        for (const then of counts) {
          const { registry, resize } = inRowOf(width, first);
          for (const count of [first, then, first]) {
            act(() => registry.update(COMMAND_IDS.siteCheck, COUNTS[count]));
            // As the button's new width would have it measured.
            resize(width);
            const shown = worded ? COUNTS[count].shortStatus : (COUNTS[count].leastStatus ?? "");
            expect([siteCheck().textContent, shortcut()], `${first}, ${then}`).toEqual([
              shown,
              key,
            ]);
          }
          cleanup();
        }
      }
    });
  });

  it("gives a button a caret once commands go with it, and none before (LF-13)", async () => {
    const registry = renderTitleBar();
    expect(screen.queryByRole("button", { name: "More Export options" })).toBeNull();

    const zip = vi.fn();
    act(() => {
      registry.register({ id: COMMAND_IDS.exportSite, label: "Export Site…", run: vi.fn() });
      registry.register({
        id: COMMAND_IDS.saveSiteZip,
        label: "Export as ZIP…",
        more: COMMAND_IDS.exportSite,
        run: zip,
      });
    });
    await userEvent.click(screen.getByRole("button", { name: "More Export options" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Export as ZIP…" }));

    expect(zip).toHaveBeenCalledOnce();
    // The caret is the only one: Preview and Publish have nothing to go with them.
    expect(screen.queryByRole("button", { name: /^More (Preview|Publish) options$/ })).toBeNull();
  });

  it("names the caret in a tooltip, as an icon-only control (UI rules §8.4, #1743)", async () => {
    const registry = renderTitleBar();
    act(() => {
      registry.register({ id: COMMAND_IDS.exportSite, label: "Export Site…", run: vi.fn() });
      registry.register({
        id: COMMAND_IDS.saveSiteZip,
        label: "Export as ZIP…",
        more: COMMAND_IDS.exportSite,
        run: vi.fn(),
      });
    });
    await userEvent.hover(screen.getByRole("button", { name: "More Export options" }));
    expect((await screen.findByRole("tooltip")).textContent).toBe("More Export options");
  });

  it("runs a registered command from its button, and labels icon buttons with the command", async () => {
    const registry = createCommandRegistry();
    const exportSite = vi.fn();
    const undo = vi.fn();
    registry.register({
      id: COMMAND_IDS.exportSite,
      label: "Export Site…",
      run: exportSite,
    });
    registry.register({ id: COMMAND_IDS.undo, label: "Undo", run: undo });
    renderTitleBar(registry);

    // Named by its own name (#1009); an icon button by its command.
    await userEvent.click(screen.getByRole("button", { name: "Export" }));
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));

    expect(exportSite).toHaveBeenCalledOnce();
    expect(undo).toHaveBeenCalledOnce();
  });

  it("follows a command becoming disabled", () => {
    const registry = createCommandRegistry();
    registry.register({ id: COMMAND_IDS.redo, label: "Redo", run: vi.fn() });
    renderTitleBar(registry);

    act(() =>
      registry.update(COMMAND_IDS.redo, {
        enabled: false,
        disabledReason: reason("shell.disabled.noSelection"),
      }),
    );

    // Off, saying why, and still in the keyboard's reach (#2187).
    expect(screen.getByRole("button", { name: "Redo" }).getAttribute("aria-disabled")).toBe("true");
  });

  it("says in a disabled button's tooltip why it's disabled (#1010)", async () => {
    const registry = createCommandRegistry();
    registry.register({
      id: COMMAND_IDS.undo,
      label: "Undo",
      enabled: false,
      disabledReason: reason("editor.undo.none"),
      run: vi.fn(),
    });
    renderTitleBar(registry);

    const undo = screen.getByRole("button", { name: "Undo" });
    await userEvent.hover(undo);

    expect((await screen.findByRole("tooltip")).textContent).toBe("Undo (Ctrl+Z) Nothing to undo.");
  });

  it("gives a command's full label, with its shortcut, in its tooltip (#1011, #1739)", async () => {
    const registry = createCommandRegistry();
    registry.register({
      id: COMMAND_IDS.undo,
      label: "Undo",
      fullLabel: "Undo Edited Heading text",
      run: vi.fn(),
    });
    renderTitleBar(registry);

    const undo = screen.getByRole("button", { name: "Undo" });
    await userEvent.hover(undo);

    expect((await screen.findByRole("tooltip")).textContent).toBe(
      "Undo Edited Heading text (Ctrl+Z)",
    );
  });

  it("shows no reason once the command is enabled again (#1010)", async () => {
    const registry = createCommandRegistry();
    registry.register({
      id: COMMAND_IDS.redo,
      label: "Redo",
      ...availability(reason("editor.redo.none")),
      run: vi.fn(),
    });
    renderTitleBar(registry);
    act(() => registry.update(COMMAND_IDS.redo, availability(undefined)));

    const redo = screen.getByRole("button", { name: "Redo" });
    await userEvent.hover(redo);

    expect((await screen.findByRole("tooltip")).textContent).toBe("Redo (Ctrl+Shift+Z)");
  });

  it("shows a run of items' shared reason once, under the last, each described by it (#2187)", async () => {
    const registry = createCommandRegistry();
    const none = reason("shell.disabled.noSelection");
    for (const [id, label] of [
      ["edit.cut", "Cut"],
      ["edit.copy", "Copy"],
    ] as const) {
      registry.register({ id, label, menu: "edit", ...availability(none), run: vi.fn() });
    }
    registry.register({ id: "edit.paste", label: "Paste", menu: "edit", run: vi.fn() });
    renderTitleBar(registry);

    await userEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
    const cut = screen.getByRole("menuitem", { name: /^Cut/ });
    const copy = screen.getByRole("menuitem", { name: /^Copy/ });
    // Each is described by it, for a screen reader on any of them.
    expect(cut.getAttribute("aria-description")).toBe(none);
    expect(copy.getAttribute("aria-description")).toBe(none);
    // Seen once, under the run's last: Paste, available, ends the run.
    expect(cut.textContent).not.toContain(none);
    expect(copy.textContent).toContain(none);
    expect(screen.getByRole("menuitem", { name: /^Paste/ }).textContent).not.toContain(none);
  });

  it("lists commands in the app menu, by menu", async () => {
    const registry = createCommandRegistry();
    const exportSite = vi.fn();
    registry.register({
      id: COMMAND_IDS.exportSite,
      label: "Export Site…",
      menu: "file",
      run: exportSite,
    });
    registry.register({
      id: COMMAND_IDS.saveKeptCopy,
      label: "Later",
      menu: "file",
      enabled: false,
      disabledReason: reason("shell.disabled.noSelection"),
      run: vi.fn(),
    });
    renderTitleBar(registry);

    await userEvent.click(screen.getByRole("menuitem", { name: "File" }));
    expect(screen.getByRole("menuitem", { name: "Later" }).getAttribute("aria-disabled")).toBe(
      "true",
    );
    // Its reason under its name, describing it (#1010).
    expect(screen.getByRole("menuitem", { name: "Later" }).textContent).toBe(
      "LaterNothing selected: select an element first.",
    );
    await userEvent.click(screen.getByRole("menuitem", { name: /Export Site…/ }));

    expect(exportSite).toHaveBeenCalledOnce();
    // Help holds About; menus without commands aren't shown.
    expect(screen.getByRole("menuitem", { name: "Help" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Edit" })).toBeNull();
  });

  it("says under a disabled menu item why it's disabled, describing it (#1010)", async () => {
    const registry = createCommandRegistry();
    registry.register({
      id: COMMAND_IDS.stylesheet,
      label: "Stylesheet",
      menu: "view",
      ...availability(reason("shell.disabled.layoutLocked")),
      run: vi.fn(),
    });
    renderTitleBar(registry);

    await userEvent.click(screen.getByRole("menuitem", { name: "View" }));
    const item = screen.getByRole("menuitem", { name: "Stylesheet" });

    expect(item.getAttribute("aria-disabled")).toBe("true");
    expect(item.getAttribute("aria-description")).toBe(
      "The layout is locked in Content mode: switch to Design mode to change it.",
    );
    expect(item.textContent).toBe(
      "StylesheetThe layout is locked in Content mode: switch to Design mode to change it.",
    );
  });

  it("names the step in Edit › Undo and Redo, or says there's none (UI rules §8.3, #1739)", async () => {
    const registry = createCommandRegistry();
    registry.register({
      id: COMMAND_IDS.undo,
      label: "Undo",
      menu: "edit",
      fullLabel: "Undo Edited Heading text",
      run: vi.fn(),
    });
    registry.register({
      id: COMMAND_IDS.redo,
      label: "Redo",
      menu: "edit",
      ...availability(reason("editor.redo.none")),
      run: vi.fn(),
    });
    renderTitleBar(registry);

    await userEvent.click(screen.getByRole("menuitem", { name: "Edit" }));

    const undo = screen.getByRole("menuitem", { name: /^Undo/ });
    expect(undo.textContent).toBe("Undo Edited Heading textCtrl+Z");
    // Its row grows to a second line for a long step, never cutting it (UI rules §3).
    expect(undo.className).toContain("min-h-7");
    expect(undo.className).not.toMatch(/(^|\s)h-/);
    // Nothing to redo: bare, off, and why.
    const redo = screen.getByRole("menuitem", { name: /^Redo/ });
    expect(redo.getAttribute("aria-disabled")).toBe("true");
    expect(redo.textContent).toContain("RedoNothing to redo.");
  });

  it("shows the app's icon and version in Help → About Webforge (#454)", async () => {
    const registry = renderTitleBar();

    act(() => {
      registry.run("help.about");
    });

    const dialog = await screen.findByRole("dialog", { name: "Webforge" });
    expect(within(dialog).getByText("Version 1.2.0")).toBeTruthy();
    // Decorative, beside the name that says what it is.
    const icon = dialog.querySelector("img");
    // The master, which the build inlines as a data: URL (the editor's img-src allows it).
    expect(decodeURIComponent(icon?.getAttribute("src") ?? "")).toMatch(/^data:image\/svg\+xml/);
    expect(icon?.getAttribute("alt")).toBe("");
  });
});

describe("CommandBox", () => {
  it("shows the site name and finds and runs a command by typing", async () => {
    const registry = createCommandRegistry();
    const exportSite = vi.fn();
    registry.register({
      id: COMMAND_IDS.exportSite,
      label: "Export Site…",
      run: exportSite,
    });
    renderTitleBar(registry);

    const box = screen.getByRole("button", { name: /^Search commands/ });
    expect(box.textContent).toContain("Bloom Bakery");
    await userEvent.click(box);
    await userEvent.type(screen.getByRole("combobox"), "export");
    await userEvent.keyboard("{Enter}");

    expect(exportSite).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens from its own command (Ctrl/Cmd+P, and Ctrl/Cmd+K) and says when nothing matches", async () => {
    const registry = renderTitleBar();

    act(() => {
      registry.run("view.commandBox");
    });
    await userEvent.type(await screen.findByRole("combobox"), "zzz");

    expect(screen.getByText("No matching commands")).toBeTruthy();
    expect(registry.get("view.commandBox")?.shortcut).toBe("Mod+P");
    expect(registry.get("view.commandBox")?.extraShortcuts).toEqual(["Mod+K"]);
  });

  it("finds a command by an everyday word for the app's own (UI rules §9.5, #1938)", async () => {
    const registry = createCommandRegistry();
    registry.register({ id: COMMAND_IDS.publish, label: "Publish…", run: vi.fn() });
    registry.register({ id: COMMAND_IDS.settings, label: "Settings…", run: vi.fn() });
    registry.register({ id: COMMAND_IDS.exportSite, label: "Export Site…", run: vi.fn() });
    renderTitleBar(registry);
    act(() => {
      registry.run("view.commandBox");
    });
    const box = await screen.findByRole("combobox");
    const options = () => screen.queryAllByRole("option").map((option) => option.textContent);

    await userEvent.type(box, "deploy");
    expect(options()).toEqual([expect.stringMatching(/^Publish…/)]);
    await userEvent.clear(box);
    await userEvent.type(box, "preferences");
    expect(options()).toEqual([expect.stringMatching(/^Settings…/)]);
    // As typed, too, and with a letter left out, as cmdk takes it.
    await userEvent.clear(box);
    await userEvent.type(box, "expor");
    expect(options()).toEqual([expect.stringMatching(/^Export Site…/)]);
  });

  it("offers to search Help for what matches no command, and only then (#1938)", async () => {
    const registry = createCommandRegistry();
    registry.register({ id: COMMAND_IDS.publish, label: "Publish…", run: vi.fn() });
    const searchHelp = vi.fn();
    renderTitleBar(registry, searchHelp);
    act(() => {
      registry.run("view.commandBox");
    });
    const box = await screen.findByRole("combobox");

    // Not while nothing is typed, nor while a command matches.
    expect(screen.queryByRole("option", { name: /^Search Help/ })).toBeNull();
    await userEvent.type(box, "publish");
    expect(screen.queryByRole("option", { name: /^Search Help/ })).toBeNull();

    await userEvent.clear(box);
    await userEvent.type(box, " volcano ");
    expect(screen.getByText("No matching commands")).toBeTruthy();
    expect(screen.getByRole("option", { name: "Search Help for “volcano”" })).toBeTruthy();
    await userEvent.keyboard("{Enter}");
    expect(searchHelp).toHaveBeenCalledExactlyOnceWith("volcano");
    expect(screen.queryByRole("dialog")).toBeNull();

    // Opened again, it starts empty.
    act(() => {
      registry.run("view.commandBox");
    });
    expect(((await screen.findByRole("combobox")) as HTMLInputElement).value).toBe("");
  });

  it("cuts a long search short in the offer, and searches Help for it whole (#1938)", async () => {
    const searchHelp = vi.fn();
    const registry = renderTitleBar(undefined, searchHelp);
    act(() => {
      registry.run("view.commandBox");
    });
    const long = "how do I put my opening hours and my prices beside each other";
    await userEvent.type(await screen.findByRole("combobox"), long);
    const offer = screen.getByRole("option", { name: /^Search Help for/ });
    expect(offer.textContent).toBe(`Search Help for “${long.slice(0, 40).trimEnd()}…”`);
    await userEvent.click(offer);
    expect(searchHelp).toHaveBeenCalledExactlyOnceWith(long);
  });

  it("offers nothing but says so when Help can't open there", async () => {
    const registry = renderTitleBar();
    act(() => {
      registry.run("view.commandBox");
    });
    await userEvent.type(await screen.findByRole("combobox"), "volcano");
    expect(screen.getByText("No matching commands")).toBeTruthy();
    expect(screen.queryByRole("option")).toBeNull();
  });

  it("groups commands, pages to go to and things to add, an Add with nowhere to go shown off", async () => {
    const registry = createCommandRegistry();
    const showAbout = vi.fn();
    const addHero = vi.fn();
    registry.register({
      id: "help.openCrashReports",
      label: "Open Crash Reports Folder",
      run: vi.fn(),
    });
    registry.register({
      id: "page.goto.about",
      label: "About",
      palette: "pages",
      keywords: ["about-us"],
      run: showAbout,
    });
    registry.register({ id: "add.item.Hero", label: "Add Hero", palette: "add", run: addHero });
    registry.register({
      id: "add.item.Text",
      label: "Add Text",
      palette: "add",
      enabled: false,
      disabledReason: reason("shell.disabled.noSelection"),
      run: vi.fn(),
    });
    renderTitleBar(registry);

    act(() => {
      registry.run("view.commandBox");
    });
    // Each group is named by its heading.
    const groups = (await screen.findAllByRole("group")).map((group) => [
      document.getElementById(group.getAttribute("aria-labelledby") ?? "")?.textContent,
      within(group)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ]);
    expect(groups).toEqual([
      ["Commands", ["Open Crash Reports Folder", "About Webforge"]],
      ["Go to page", ["About"]],
      ["Add", ["Add Hero", "Add TextNothing selected: select an element first."]],
    ]);
    expect(screen.getByRole("option", { name: "Add Text" }).getAttribute("aria-disabled")).toBe(
      "true",
    );

    // Found by name, never by id: "add hero" is spread through "…Folder help.openCrashReports".
    await userEvent.type(screen.getByRole("combobox"), "add hero");
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["Add Hero"]);
    await userEvent.clear(screen.getByRole("combobox"));

    // A page is found by its file name too.
    await userEvent.type(screen.getByRole("combobox"), "about-us");
    await userEvent.keyboard("{Enter}");
    expect(showAbout).toHaveBeenCalledOnce();
    expect(addHero).not.toHaveBeenCalled();
  });

  it("lists Undo by the step it will undo, found by either (#1739)", async () => {
    const registry = createCommandRegistry();
    registry.register({
      id: COMMAND_IDS.undo,
      label: "Undo",
      fullLabel: "Undo Edited Heading text",
      run: vi.fn(),
    });
    renderTitleBar(registry);

    act(() => {
      registry.run("view.commandBox");
    });
    const box = await screen.findByRole("combobox");
    await userEvent.type(box, "undo");
    expect((await screen.findByRole("option", { name: /^Undo/ })).textContent).toContain(
      "Undo Edited Heading text",
    );
    await userEvent.clear(box);
    await userEvent.type(box, "heading text");
    expect(screen.getByRole("option", { name: /^Undo Edited Heading text/ })).toBeTruthy();
  });

  it("leaves out a command hidden while it has nothing to do, its keys still running it (#2187)", async () => {
    const registry = createCommandRegistry();
    const reset = vi.fn();
    registry.register({
      id: "view.interfaceZoomReset",
      label: "Reset Interface Zoom",
      menu: "view",
      hidden: true,
      run: reset,
    });
    renderTitleBar(registry);

    act(() => {
      registry.run("view.commandBox");
    });
    await userEvent.type(await screen.findByRole("combobox"), "reset interface");
    expect(screen.queryByRole("option", { name: /^Reset Interface Zoom/ })).toBeNull();
    expect(registry.run("view.interfaceZoomReset")).toBe(true);
    expect(reset).toHaveBeenCalledOnce();
  });

  it("leaves out Open Recent's placeholder, which runs nothing (#2187)", async () => {
    const registry = createCommandRegistry();
    registry.register({ id: COMMAND_IDS.openRecent, label: "Open Recent", run: vi.fn() });
    registry.register({
      id: COMMAND_IDS.noRecent,
      label: "No Recent Sites",
      submenu: COMMAND_IDS.openRecent,
      ...availability(reason("command.noRecent.reason")),
      run: vi.fn(),
    });
    renderTitleBar(registry);

    act(() => {
      registry.run("view.commandBox");
    });
    await userEvent.type(await screen.findByRole("combobox"), "recent");
    expect(screen.queryByRole("option", { name: /^No Recent Sites/ })).toBeNull();
  });

  it("lists a disabled command off and with why, after those that can run (#1010)", async () => {
    const registry = createCommandRegistry();
    registry.register({
      id: COMMAND_IDS.undo,
      label: "Undo",
      ...availability(reason("editor.undo.none")),
      run: vi.fn(),
    });
    renderTitleBar(registry);

    act(() => {
      registry.run("view.commandBox");
    });
    // Named by its label and its keys; the reason describes it.
    const undo = await screen.findByRole("option", { name: /^Undo/ });

    expect(undo.getAttribute("aria-disabled")).toBe("true");
    expect(undo.getAttribute("aria-description")).toBe("Nothing to undo.");
    expect(undo.textContent).toContain("Nothing to undo.");
    // After the commands that can run, though registered first.
    expect(
      screen.getAllByRole("option").map((option) => option.getAttribute("data-value")),
    ).toEqual(["help.about", COMMAND_IDS.undo]);
  });
});

describe("the title bar's menus run a chosen command once the menu has closed (#2385)", () => {
  /** The title bar, a Preview button beside it, and a File command that notes where the focus is. */
  function drawWithPreview() {
    const registry = createCommandRegistry();
    const ran: { readonly focused: string | undefined; readonly menuOpen: boolean }[] = [];
    registry.register({
      id: "site.settings",
      label: "Site Settings…",
      menu: "file",
      run: () => {
        ran.push({
          focused: document.activeElement?.textContent ?? undefined,
          menuOpen: document.querySelector('[role="menu"]') !== null,
        });
      },
    });
    render(
      <CommandRegistryProvider registry={registry}>
        <TooltipProvider>
          <button type="button">Preview</button>
          <TitleBar siteName="Bloom Bakery" />
          <WindowDialogs registry={aboutDialog(registry)} />
        </TooltipProvider>
      </CommandRegistryProvider>,
    );
    return {
      ran,
      bar: screen.getByRole("menubar", { name: "App menu" }),
      preview: screen.getByRole("button", { name: "Preview" }),
    };
  }

  it("runs it with the menu closed and the focus back where it was, from the pointer", async () => {
    const { ran, bar, preview } = drawWithPreview();
    preview.focus();

    await userEvent.click(within(bar).getByRole("menuitem", { name: "File" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Site Settings…" }));

    expect(ran).toEqual([{ focused: "Preview", menuOpen: false }]);
  });

  it("gives the focus back to the menu's title when the menu was opened from it by the keyboard", async () => {
    const { ran, bar } = drawWithPreview();
    const file = within(bar).getByRole("menuitem", { name: "File" });
    file.focus();

    await userEvent.keyboard("{Enter}");
    await screen.findByRole("menuitem", { name: "Site Settings…" });
    await userEvent.keyboard("{Enter}");

    expect(ran).toEqual([{ focused: "File", menuOpen: false }]);
    expect(document.activeElement).toBe(file);
  });

  it("keeps where the focus was as the person moves from one menu to the next", async () => {
    const { ran, bar, preview } = drawWithPreview();
    preview.focus();

    await userEvent.click(within(bar).getByRole("menuitem", { name: "Help" }));
    await screen.findByRole("menu", { name: "Help" });
    await userEvent.keyboard("{ArrowRight}");
    await userEvent.click(await screen.findByRole("menuitem", { name: "Site Settings…" }));

    expect(ran).toEqual([{ focused: "Preview", menuOpen: false }]);
  });

  it("never gives a later opening an earlier one's place: with nothing focused, the title", async () => {
    const { ran, bar, preview } = drawWithPreview();
    preview.focus();
    await userEvent.click(within(bar).getByRole("menuitem", { name: "File" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Site Settings…" }));

    // The second opening begins with the focus on nothing.
    preview.blur();
    await userEvent.click(within(bar).getByRole("menuitem", { name: "File" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Site Settings…" }));

    expect(ran).toEqual([
      { focused: "Preview", menuOpen: false },
      { focused: "File", menuOpen: false },
    ]);
  });

  it("runs a chosen command once: a menu closed after it without a choice runs nothing", async () => {
    const { ran, bar, preview } = drawWithPreview();
    preview.focus();
    await userEvent.click(within(bar).getByRole("menuitem", { name: "File" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Site Settings…" }));

    await userEvent.click(within(bar).getByRole("menuitem", { name: "File" }));
    await screen.findByRole("menuitem", { name: "Site Settings…" });
    await userEvent.keyboard("{Escape}");

    expect(ran).toHaveLength(1);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("gives the focus back to where it was as a dialog opened from a menu closes", async () => {
    const { bar, preview } = drawWithPreview();
    preview.focus();

    await userEvent.click(within(bar).getByRole("menuitem", { name: "Help" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "About Webforge" }));
    await screen.findByRole("dialog");
    await userEvent.keyboard("{Escape}");

    await act(async () => undefined);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(preview);
  });
});

describe("the title bar's menus while a closed menu fades out (#2385, #689)", () => {
  const { fadeIn, endFade } = menusFadeOut("menubar-content");

  /** Opens `title`'s menu, its content fading in as in the app, which #689 tells closing by. */
  async function openMenu(title: HTMLElement) {
    await userEvent.click(title);
    await fadeIn();
  }

  function draw() {
    const registry = createCommandRegistry();
    const ran: (string | undefined)[] = [];
    for (const [id, label] of [
      ["site.settings", "Site Settings…"],
      ["site.check", "Site Check"],
    ] as const) {
      registry.register({
        id,
        label,
        menu: "file",
        run: () => {
          const active = document.activeElement;
          ran.push(
            `${label} from ${active?.getAttribute("aria-label") ?? active?.textContent ?? ""}`,
          );
        },
      });
    }
    registry.register({ id: COMMAND_IDS.help, label: "Help Topics", menu: "help", run: vi.fn() });
    render(
      <CommandRegistryProvider registry={registry}>
        <TooltipProvider>
          <button type="button">Preview</button>
          <input aria-label="Field" />
          <TitleBar siteName="Bloom Bakery" />
        </TooltipProvider>
      </CommandRegistryProvider>,
    );
    const bar = screen.getByRole("menubar", { name: "App menu" });
    return {
      ran,
      title: (name: string) => within(bar).getByRole("menuitem", { name }),
      preview: screen.getByRole("button", { name: "Preview" }),
    };
  }

  it("runs a choice whose menu is opened again while it fades out, at once, the menu kept open (#689)", async () => {
    const { ran, title, preview } = draw();
    preview.focus();
    await openMenu(title("File"));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Site Settings…" }));

    await userEvent.click(title("File"));

    // On the title pressed: moving the focus would close the menu just opened.
    expect(ran).toEqual(["Site Settings… from File"]);
    expect(screen.getByRole("menu", { name: "File" })).toBeTruthy();
  });

  it("runs both of two choices, the first never lost to the second", async () => {
    const { ran, title, preview } = draw();
    preview.focus();
    await openMenu(title("File"));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Site Settings…" }));
    await openMenu(title("File"));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Site Check" }));
    await endFade();

    // The second opening began on the fading menu's item, which it doesn't keep: its title.
    expect(ran).toEqual(["Site Settings… from File", "Site Check from File"]);
  });

  it("gives the focus back where it was after a double-click on an item", async () => {
    const { ran, title, preview } = draw();
    preview.focus();
    await openMenu(title("File"));
    const item = await screen.findByRole("menuitem", { name: "Site Settings…" });
    await userEvent.click(item);
    fireEvent.pointerDown(item);
    await userEvent.click(item);
    await endFade();

    expect(ran).toEqual(["Site Settings… from Preview"]);
    expect(document.activeElement).toBe(preview);
  });

  it("runs a choice at once when another menu's title is pressed during the fade, that menu kept open", async () => {
    const { ran, title, preview } = draw();
    preview.focus();
    await openMenu(title("File"));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Site Settings…" }));

    await userEvent.click(title("Help"));

    expect(ran).toEqual(["Site Settings… from Help"]);
    expect(screen.getByRole("menu", { name: "Help" })).toBeTruthy();
  });

  it("leaves the focus in a field the person clicked while the menu faded out", async () => {
    const { ran, title, preview } = draw();
    preview.focus();
    await openMenu(title("File"));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Site Settings…" }));
    const field = screen.getByRole("textbox", { name: "Field" });
    field.focus();
    await endFade();

    expect(ran).toEqual(["Site Settings… from Field"]);
    expect(document.activeElement).toBe(field);
  });
});
