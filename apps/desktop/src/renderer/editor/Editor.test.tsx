// @vitest-environment happy-dom
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  EditorLevelProvider,
} from "@webforge/editor-ui";
import { copiedNodeId, newSharedCopy, type SharedSectionId } from "@webforge/model";
import { siteLibrary, starterPage } from "@webforge/site-components";
import { extraLibrary } from "@webforge/site-components/testing";
import { createFakeEngine, type FakeEngine } from "@webforge/test-utils/renderer";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PREFERENCES } from "../../shared/ipc/prefs.js";
import { starterSite } from "../../shared/starter-site.js";
import type { WebforgeApi } from "../../shared/webforge-api.js";
import { EDITOR_AREAS } from "../areas.js";
import { CommandRegistryProvider } from "../shell/command-context.js";
import { COMMAND_IDS, type CommandId } from "../shell/command-ids.js";
import { type CommandRegistry, createCommandRegistry } from "../shell/commands.js";
import { SiteWideConfirmDialog } from "../shell/confirm-site-wide.js";
import { ContextualToolbarsProvider } from "../shell/contextual-toolbar-context.js";
import { createContextualToolbars } from "../shell/contextual-toolbars.js";
import { PanelRegistryProvider, usePanels } from "../shell/panel-context.js";
import { createPanelRegistry, type PanelRegistry } from "../shell/panels.js";
import type { PreferencesStore } from "../shell/preferences-store.js";
import { preferencesForTest, sessionWith } from "../testing/fixtures.js";
import { fakePreloadApi } from "../testing/preload.js";
import { windowServicesForTest } from "../testing/window-services.js";
import type { WindowContext } from "./areas.js";
import { Editor } from "./Editor.js";
import { createEditorSession, type EditorSession } from "./editor-session.js";
import type { Services } from "./services.js";
import { saveAsSharedSection } from "./shared-sections.js";
import { EDITOR_SERVICES, SiteWide } from "./window-services.js";

const compileCss = vi.fn(async () => ({
  status: "compiled" as const,
  css: ".btn{}",
  bodyClass: "bg-base-100",
}));

/** Renders a panel the editor registers, as the window layout would. */
function PanelHost({ id }: { readonly id: string }) {
  const panel = usePanels().find((entry) => entry.id === id);
  return panel === undefined ? null : <panel.component />;
}

describe("Editor", () => {
  let container: HTMLDivElement;
  let root: Root;
  let session: EditorSession;
  let engine: FakeEngine;
  let registry: CommandRegistry;
  let panels: PanelRegistry;

  /** The window's services for the editor (#2006), made once per test, as App makes them. */
  let services: Services<WindowContext>;
  /** The main process as the editor reaches it: the canvas's CSS compiled by the test's stand-in. */
  let api: WebforgeApi;
  let createEngine: () => FakeEngine;
  /** The person's preferences, one store for every render: a new one mounts the engine again. */
  let preferences: PreferencesStore;

  beforeEach(async () => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    session = sessionWith();
    engine = createFakeEngine();
    createEngine = () => engine;
    registry = createCommandRegistry();
    panels = createPanelRegistry();
    api = fakePreloadApi({ canvas: { compileCss } });
    preferences = preferencesForTest();
    await renderEditor();
  });

  /** Draws the editor over `session`, with the window's services for it. */
  const renderEditor = async () => {
    services = windowServicesForTest({
      api,
      session,
      commands: registry,
      panels,
    });
    await act(async () =>
      root.render(
        <CommandRegistryProvider registry={registry}>
          <PanelRegistryProvider registry={panels}>
            <ContextualToolbarsProvider registry={createContextualToolbars()}>
              <Editor
                session={session}
                services={services}
                areas={EDITOR_AREAS}
                api={api}
                createEngine={createEngine}
                preferences={preferences}
              />
              <PanelHost id="undoHistory" />
              <PanelHost id="add" />
            </ContextualToolbarsProvider>
          </PanelRegistryProvider>
        </CommandRegistryProvider>,
      ),
    );
  };

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  const enabled = (id: CommandId) => registry.get(id)?.enabled;

  it("draws the canvas with the site's list of components as it changes (#2158)", async () => {
    await act(async () => root.unmount());
    root = createRoot(container);
    session = createEditorSession(
      (site) => (site.settings.general.name === "Own" ? extraLibrary : siteLibrary),
      starterSite(),
    );
    await renderEditor();
    vi.mocked(engine.setLibrary).mockClear();

    await act(async () =>
      session.edit("props", "Renamed", (draft) => {
        draft.settings.general.name = "Own";
      }),
    );
    expect(engine.setLibrary).toHaveBeenLastCalledWith(extraLibrary);

    await act(async () => session.history.undo());
    expect(engine.setLibrary).toHaveBeenLastCalledWith(siteLibrary);
  });

  const removeSection = () =>
    act(async () =>
      engine.edit({
        kind: "remove",
        componentType: "Section",
        page: { ...starterPage(), content: [] },
      }),
    );

  it("says how many copies a change reaches while an element of a copy is selected (F-ED-23)", async () => {
    // The status that says something: an empty search's stays on the page, empty (#1741).
    const banner = () =>
      [...container.querySelectorAll('[role="status"]')]
        .map((status) => status.textContent)
        .find((text) => text !== "") ?? null;
    await act(async () => {
      session.select("section-1");
      saveAsSharedSection(session, "Welcome");
    });
    const site = () => session.history.document.getState();
    const [shared] = Object.values(site().sharedSections);
    if (shared === undefined) throw new Error("not saved");
    const copyId = site().pages[site().homePageId]?.doc.content[0]?.props.id ?? "";
    await act(async () => session.select(copiedNodeId(copyId, "heading-1")));
    expect(banner()).toBe("Editing shared section “Welcome”: changes apply to 1 copy on 1 page");

    const place = (onHome: boolean) =>
      act(async () =>
        session.edit("insert", "Added a copy", (draft) => {
          const page = Object.values(draft.pages).find(
            (entry) => (entry.id === draft.homePageId) === onHome,
          );
          page?.doc.content.push(
            newSharedCopy(page.doc.content, shared.id, draft.sharedSections, draft.layout),
          );
        }),
      );
    await place(true);
    expect(banner()).toBe("Editing shared section “Welcome”: changes apply to 2 copies on 1 page");
    await place(false);
    expect(banner()).toBe("Editing shared section “Welcome”: changes apply to 3 copies on 2 pages");
  });

  it("saves the selected section as a shared section under the name it asks for, and detaches", async () => {
    const save = "edit.saveSharedSection";
    const detach = "edit.detachSharedSection";
    expect(enabled(save)).toBe(false);
    await act(async () => session.select("heading-1"));
    expect(enabled(save)).toBe(false);
    await act(async () => session.select("section-1"));
    expect(enabled(save)).toBe(true);
    expect(enabled(detach)).toBe(false);

    await act(async () => registry.run(save));
    const input = document.querySelector<HTMLInputElement>('[role="dialog"] input');
    expect(input?.value).toBe("Section");
    const form = input?.closest("form");
    await act(async () => {
      if (input === null || input === undefined) return;
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setValue?.call(input, "Opening hours");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => form?.requestSubmit());

    const site = session.history.document.getState();
    expect(Object.values(site.sharedSections).map((shared) => shared.name)).toEqual([
      "Opening hours",
    ]);
    expect(enabled(save)).toBe(false);
    expect(enabled(detach)).toBe(true);

    await act(async () => registry.run(detach));
    expect(enabled(detach)).toBe(false);
    expect(session.history.entries().at(-1)?.label).toBe("Detached “Opening hours”");
  });

  it("renames a shared section, refusing a name in use, and deletes it after asking (D7)", async () => {
    const siteWide = services.forArea(EDITOR_SERVICES)(SiteWide);
    await act(async () =>
      root.render(
        <CommandRegistryProvider registry={registry}>
          <PanelRegistryProvider registry={panels}>
            <ContextualToolbarsProvider registry={createContextualToolbars()}>
              <Editor
                areas={EDITOR_AREAS}
                session={session}
                services={services}
                api={api}
                createEngine={createEngine}
                preferences={preferences}
              />
            </ContextualToolbarsProvider>
          </PanelRegistryProvider>
        </CommandRegistryProvider>,
      ),
    );
    await act(async () => {
      session.select("section-1");
      saveAsSharedSection(session, "Welcome");
    });
    await act(async () =>
      session.edit("props", "Added a shared section", (draft) => {
        const [welcome] = Object.values(draft.sharedSections);
        const other = "shared-team" as SharedSectionId;
        if (welcome !== undefined)
          draft.sharedSections[other] = { ...welcome, id: other, name: "Team" };
      }),
    );
    expect(enabled("edit.renameSharedSection")).toBe(true);
    expect(enabled("edit.deleteSharedSection")).toBe(true);

    await act(async () => registry.run("edit.renameSharedSection"));
    const input = document.querySelector<HTMLInputElement>('[role="dialog"] input');
    expect(input?.value).toBe("Welcome");
    const type = (value: string) =>
      act(async () => {
        if (input === null) return;
        const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        setValue?.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    const confirm = () =>
      document.querySelector<HTMLButtonElement>('[role="dialog"] button[type="submit"]');
    await type(" TEAM ");
    // Rename off at once, saying why; the field's own message once it's left (#1756).
    expect(confirm()?.getAttribute("aria-disabled")).toBe("true");
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      "That name is taken: choose another.",
    );
    await act(async () => input?.blur());
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      "A shared section called “Team” already exists",
    );
    await type("Opening hours");
    expect(confirm()?.getAttribute("aria-disabled")).toBe("false");
    await act(async () => confirm()?.click());
    expect(session.history.entries().at(-1)?.label).toBe("Renamed “Welcome” to “Opening hours”");

    await act(async () => registry.run("edit.deleteSharedSection"));
    expect(siteWide.current()).toMatchObject({
      action: "Delete Shared Section “Opening hours”?",
      destructive: false,
      skippable: true,
      affectedPages: 1,
    });
    await act(async () => siteWide.answer(true));
    const site = session.history.document.getState();
    expect(Object.values(site.sharedSections).map((shared) => shared.name)).toEqual(["Team"]);
    expect(session.history.entries().at(-1)?.label).toBe("Deleted shared section “Opening hours”");
    expect(enabled("edit.deleteSharedSection")).toBe(false);
  });

  it("turns the shared-section commands off in Content mode (M3)", async () => {
    act(() => preferences.changeMode("content"));
    await act(async () =>
      root.render(
        <CommandRegistryProvider registry={registry}>
          <PanelRegistryProvider registry={panels}>
            <ContextualToolbarsProvider registry={createContextualToolbars()}>
              <Editor
                areas={EDITOR_AREAS}
                session={session}
                services={services}
                api={api}
                createEngine={createEngine}
                preferences={preferences}
              />
            </ContextualToolbarsProvider>
          </PanelRegistryProvider>
        </CommandRegistryProvider>,
      ),
    );
    await act(async () => session.select("section-1"));

    expect(enabled("edit.saveSharedSection")).toBe(false);
    // Nor anything else that changes shared sections; edits in a copy's content still work.
    await act(async () => {
      saveAsSharedSection(session, "Welcome");
    });
    for (const id of [
      COMMAND_IDS.renameSharedSection,
      COMMAND_IDS.detachSharedSection,
      COMMAND_IDS.deleteSharedSection,
    ]) {
      expect(enabled(id)).toBe(false);
    }
  });

  it("says how many pages a change reaches while a shared element is selected (F-ED-7)", async () => {
    // The status that says something: an empty search's stays on the page, empty (#1741).
    const banner = () =>
      [...container.querySelectorAll('[role="status"]')]
        .map((status) => status.textContent)
        .find((text) => text !== "") ?? null;
    const pages = Object.keys(session.history.document.getState().pages).length;
    expect(banner()).toBeNull();

    await act(async () => session.select("footer"));
    expect(banner()).toBe(`Editing shared Footer: changes apply to all ${pages} pages`);

    // Hidden on the page shown: not on the canvas, so nothing selected there to edit.
    await act(async () =>
      session.edit("props", "Changed page settings", (draft) => {
        const home = draft.pages[draft.homePageId];
        if (home !== undefined) home.settings.hideFooter = true;
      }),
    );
    expect(banner()).toBeNull();

    await act(async () => session.select("header"));
    expect(banner()).toBe(`Editing shared Header: changes apply to all ${pages} pages`);
    const notFound = Object.values(session.history.document.getState().pages).find(
      (page) => page.kind === "not-found",
    );
    await act(async () => {
      if (notFound === undefined) return;
      session.showPage(notFound.id);
      session.select("footer");
    });
    // The new site's two pages: Home hides the Footer, so only this one shows it.
    expect(pages).toBe(2);
    expect(banner()).toBe("Editing shared Footer: changes apply to 1 page");

    await act(async () => session.select("heading-1"));
    expect(banner()).toBeNull();
  });

  it("lists Undo and Redo first in the Edit menu, then the canvas's actions", () => {
    const edit = registry
      .list()
      .filter((command) => command.menu === "edit")
      .map((command) => command.id);

    expect(edit.slice(0, 2)).toEqual(["edit.undo", "edit.redo"]);
    expect(edit).toContain("edit.delete");
  });

  it("enables the canvas's edits only while an element is selected", async () => {
    expect(enabled("edit.delete")).toBe(false);

    await act(async () => engine.selectFromCanvas("heading-1"));

    expect(enabled("edit.delete")).toBe(true);
  });

  it("runs the canvas's shortcuts pressed inside the canvas iframe", async () => {
    const frame = document.createElement("iframe");
    // A document of its own: happy-dom 21 loads no iframe page by default, and an iframe without
    // a page has no window; a srcdoc document always gets one.
    frame.srcdoc = "<!doctype html><body></body>";
    document.body.append(frame);
    const frameWindow = frame.contentWindow;
    if (frameWindow === null) throw new Error("no iframe window");
    await act(async () => engine.showFrame(frameWindow));

    frameWindow.document.body.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "ArrowDown",
        bubbles: true,
        cancelable: true,
      }),
    );
    await act(async () => engine.showFrame(null));
    frameWindow.document.body.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true }),
    );

    expect(engine.perform).toHaveBeenCalledExactlyOnceWith("selectNext");
    frame.remove();
  });

  it("opens the Add panel where the floating + asks, and adds the section chosen there", async () => {
    const shown = vi.fn();
    panels.onShow(shown);

    await act(async () => engine.requestAdd({ index: 0 }));
    const hero = [...container.querySelectorAll("button")].find((b) => b.textContent === "Hero");
    await act(async () => hero?.click());

    expect(shown).toHaveBeenCalledWith("add");
    expect(session.history.entries().map((entry) => entry.label)).toEqual(["Added Hero"]);
    expect(
      session.history.document.getState().pages[session.ui.getState().pageId]?.doc.content[0]?.type,
    ).toBe("Hero");
  });

  it("shows the favourites it is given, and saves what the Add panel changes, once (1.34)", async () => {
    const preferences = preferencesForTest({
      preferences: { add: { favourites: ["Faq"], recent: [] } },
    });
    await act(async () =>
      root.render(
        <CommandRegistryProvider registry={registry}>
          <PanelRegistryProvider registry={panels}>
            <ContextualToolbarsProvider registry={createContextualToolbars()}>
              <Editor
                areas={EDITOR_AREAS}
                session={session}
                services={services}
                api={api}
                createEngine={createEngine}
                preferences={preferences}
              />
              <PanelHost id="add" />
            </ContextualToolbarsProvider>
          </PanelRegistryProvider>
        </CommandRegistryProvider>,
      ),
    );
    const firstGroup = () => container.querySelector("ul[aria-label]")?.getAttribute("aria-label");
    expect(firstGroup()).toBe("Favourites");
    expect(preferences.saved).toEqual([]);

    await act(async () => registry.run("add.item.Hero"));
    expect(preferences.saved).toEqual([{ add: { favourites: ["Faq"], recent: ["Hero"] } }]);

    // Preferences changed elsewhere are shown, and saved once, by what changed them.
    await act(async () => preferences.change({ add: { favourites: [], recent: ["Faq"] } }));
    expect(firstGroup()).toBe("Recently used");
    expect(preferences.saved).toHaveLength(2);
  });

  it("lets the Add panel's items be dragged onto the canvas", () => {
    expect(engine.addDragSource).toHaveBeenCalledWith(expect.any(HTMLButtonElement), "Hero");
  });

  it("hides the Add panel in Content mode", async () => {
    expect(panels.list().map((panel) => panel.id)).toContain("add");

    act(() => preferences.changeMode("content"));
    await act(async () =>
      root.render(
        <CommandRegistryProvider registry={registry}>
          <PanelRegistryProvider registry={panels}>
            <ContextualToolbarsProvider registry={createContextualToolbars()}>
              <Editor
                areas={EDITOR_AREAS}
                session={session}
                services={services}
                api={api}
                createEngine={createEngine}
                preferences={preferences}
              />
            </ContextualToolbarsProvider>
          </PanelRegistryProvider>
        </CommandRegistryProvider>,
      ),
    );

    expect(panels.list().map((panel) => panel.id)).not.toContain("add");
  });

  it("mounts the engine in the canvas and loads the page", () => {
    const canvas = container.querySelector(".editor__canvas");

    const site = session.history.document.getState();
    expect(engine.mount).toHaveBeenCalledWith(expect.anything(), {
      library: siteLibrary,
      theme: site.theme,
      // An error in the canvas stays there, and becomes a local crash report (R3).
      errorBoundary: expect.any(Function),
      onError: expect.any(Function),
    });
    expect(canvas?.querySelector(".editor__canvas-root")).not.toBeNull();
    expect(engine.loadPage).toHaveBeenCalledWith(starterPage(), site.layout, site.sharedSections);
  });

  it("mounts the engine already in Content mode when the site opens in it", async () => {
    await act(async () => root.unmount());
    root = createRoot(container);
    const content = createFakeEngine();
    const order: string[] = [];
    vi.mocked(content.mount).mockImplementation(() => {
      order.push("mount");
    });
    vi.mocked(content.setMode).mockImplementation((mode) => {
      order.push(`setMode ${mode}`);
    });
    vi.mocked(content.loadPage).mockImplementation(() => {
      order.push("loadPage");
    });

    await act(async () =>
      root.render(
        <CommandRegistryProvider registry={createCommandRegistry()}>
          <PanelRegistryProvider registry={createPanelRegistry()}>
            <ContextualToolbarsProvider registry={createContextualToolbars()}>
              <Editor
                areas={EDITOR_AREAS}
                session={session}
                services={services}
                api={api}
                createEngine={() => content}
                preferences={preferencesForTest({ mode: "content" })}
              />
            </ContextualToolbarsProvider>
          </PanelRegistryProvider>
        </CommandRegistryProvider>,
      ),
    );

    expect(order.slice(0, 3)).toEqual(["mount", "setMode content", "loadPage"]);
  });

  it("passes Design or Content mode to the engine, without remounting it", async () => {
    await act(async () =>
      root.render(
        <CommandRegistryProvider registry={registry}>
          <PanelRegistryProvider registry={panels}>
            <ContextualToolbarsProvider registry={createContextualToolbars()}>
              <Editor
                areas={EDITOR_AREAS}
                session={session}
                services={services}
                api={api}
                createEngine={createEngine}
                preferences={preferences}
              />
            </ContextualToolbarsProvider>
          </PanelRegistryProvider>
        </CommandRegistryProvider>,
      ),
    );
    expect(engine.setMode).toHaveBeenLastCalledWith("design");
    const mounted = vi.mocked(engine.mount).mock.calls.length;

    await act(async () => preferences.changeMode("content"));

    expect(engine.setMode).toHaveBeenLastCalledWith("content");
    expect(engine.mount).toHaveBeenCalledTimes(mounted);
  });

  it("passes the View menu's options to the engine, without remounting it (F-ED-25)", async () => {
    await act(async () =>
      root.render(
        <CommandRegistryProvider registry={registry}>
          <PanelRegistryProvider registry={panels}>
            <ContextualToolbarsProvider registry={createContextualToolbars()}>
              <Editor
                areas={EDITOR_AREAS}
                session={session}
                services={services}
                api={api}
                createEngine={createEngine}
                preferences={preferences}
              />
            </ContextualToolbarsProvider>
          </PanelRegistryProvider>
        </CommandRegistryProvider>,
      ),
    );
    const mounted = vi.mocked(engine.mount).mock.calls.length;

    await act(async () =>
      preferences.change({
        canvas: {
          ...DEFAULT_PREFERENCES.canvas,
          showOutlines: true,
          spacingOnHover: false,
          elementNames: true,
          extraBottomSpace: false,
        },
      }),
    );

    expect(engine.setViewOptions).toHaveBeenLastCalledWith({
      outlines: true,
      spacingOnHover: false,
      elementNames: true,
      extraBottomSpace: false,
      advanced: false,
    });
    expect(engine.mount).toHaveBeenCalledTimes(mounted);
  });

  it("tells the engine the editor's level, so the grips name px in Advanced mode (C4a)", async () => {
    // One API and one preferences store across renders: a new one mounts the engine again.
    const editor = (level: "simple" | "advanced") => (
      <EditorLevelProvider level={level}>
        <CommandRegistryProvider registry={registry}>
          <PanelRegistryProvider registry={panels}>
            <ContextualToolbarsProvider registry={createContextualToolbars()}>
              <Editor
                areas={EDITOR_AREAS}
                session={session}
                services={services}
                api={api}
                createEngine={createEngine}
                preferences={preferences}
              />
            </ContextualToolbarsProvider>
          </PanelRegistryProvider>
        </CommandRegistryProvider>
      </EditorLevelProvider>
    );
    await act(async () => root.render(editor("advanced")));
    expect(engine.setViewOptions).toHaveBeenLastCalledWith(
      expect.objectContaining({ advanced: true }),
    );
    const mounted = vi.mocked(engine.mount).mock.calls.length;

    await act(async () => root.render(editor("simple")));

    expect(engine.setViewOptions).toHaveBeenLastCalledWith(
      expect.objectContaining({ advanced: false }),
    );
    expect(engine.mount).toHaveBeenCalledTimes(mounted);
  });

  it("previews the Header's mobile menu on the canvas only at small widths (UX-26)", async () => {
    const toolbars = createContextualToolbars();
    await act(async () =>
      root.render(
        <CommandRegistryProvider registry={registry}>
          <PanelRegistryProvider registry={panels}>
            <ContextualToolbarsProvider registry={toolbars}>
              <Editor
                session={session}
                services={services}
                areas={EDITOR_AREAS}
                api={api}
                createEngine={createEngine}
                preferences={preferences}
              />
            </ContextualToolbarsProvider>
          </PanelRegistryProvider>
        </CommandRegistryProvider>,
      ),
    );
    const HeaderPreview = toolbars.forType("Header")?.component;
    if (HeaderPreview === undefined) throw new Error("No Header toolbar");
    const host = document.createElement("div");
    document.body.append(host);
    const toolbarRoot = createRoot(host);
    await act(async () => session.setViewport("mobile"));
    await act(async () => toolbarRoot.render(<HeaderPreview nodeId="header" />));
    expect(engine.setPreviews).toHaveBeenLastCalledWith({
      mobileMenu: false,
      columnOutlines: true,
    });

    await act(async () =>
      host
        .querySelector<HTMLButtonElement>("button")
        ?.dispatchEvent(new MouseEvent("click", { bubbles: true })),
    );
    expect(engine.setPreviews).toHaveBeenLastCalledWith({ mobileMenu: true, columnOutlines: true });
    // Wide screens show no small-screen menu to preview.
    await act(async () => session.setViewport("desktop"));
    expect(engine.setPreviews).toHaveBeenLastCalledWith({
      mobileMenu: false,
      columnOutlines: true,
    });

    await act(async () => toolbarRoot.unmount());
    host.remove();
  });

  it("styles the canvas with the site's compiled CSS", () => {
    expect(compileCss).toHaveBeenCalledWith(
      expect.objectContaining({ theme: session.history.document.getState().theme }),
    );
    expect(engine.setSiteCss).toHaveBeenCalledWith(".btn{}", "bg-base-100");
  });

  it("shows the site's own custom.css on the canvas as it changes (6.8)", async () => {
    expect(engine.setCustomCss).toHaveBeenLastCalledWith("");
    await act(async () =>
      session.edit("props", "Edited site CSS", (draft) => {
        draft.code.css = ".mine { color: red; }";
      }),
    );
    expect(engine.setCustomCss).toHaveBeenLastCalledWith(".mine { color: red; }");
    await act(async () => session.history.undo());
    expect(engine.setCustomCss).toHaveBeenLastCalledWith("");
  });

  it("tells the canvas whether any of the site's code sets margins, as the export reads it (#2809)", async () => {
    expect(engine.setOwnMargins).toHaveBeenLastCalledWith(false);
    await act(async () =>
      session.edit("props", "Edited site code", (draft) => {
        draft.code.bodyEnd = "<style>section { margin: 0 auto; }</style>";
      }),
    );
    expect(engine.setOwnMargins).toHaveBeenLastCalledWith(true);
    await act(async () => session.history.undo());
    expect(engine.setOwnMargins).toHaveBeenLastCalledWith(false);
  });

  it("offers Undo and Redo as commands, enabled as the history allows", async () => {
    expect(registry.get("edit.undo")).toMatchObject({ label: "Undo", menu: "edit" });
    expect(enabled("edit.undo")).toBe(false);
    expect(enabled("edit.redo")).toBe(false);

    await removeSection();
    expect(enabled("edit.undo")).toBe(true);

    await act(async () => registry.run("edit.undo"));
    expect(session.history.state.getState().cursor).toBe(0);
    expect(enabled("edit.redo")).toBe(true);

    await act(async () => registry.run("edit.redo"));
    expect(session.history.state.getState().cursor).toBe(1);
  });

  it("undoes with Ctrl+Z anywhere in the window (U4)", async () => {
    await removeSection();

    await act(async () => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true }));
    });

    expect(session.history.state.getState().cursor).toBe(0);
  });

  describe("with a dialog open (#3262)", () => {
    let over: HTMLDivElement;
    let overRoot: Root;
    beforeEach(() => {
      over = document.createElement("div");
      document.body.append(over);
      overRoot = createRoot(over);
    });
    afterEach(async () => {
      await act(async () => overRoot.unmount());
      over.remove();
    });

    /** A dialog over the editor with a button and a field, its button focused. */
    const openDialog = async (editsSite = false) => {
      await act(async () =>
        overRoot.render(
          <Dialog open>
            <DialogContent editsSite={editsSite}>
              <DialogTitle>Settings</DialogTitle>
              <DialogDescription>Your settings.</DialogDescription>
              <button type="button">Card</button>
              <input aria-label="Name" />
            </DialogContent>
          </Dialog>,
        ),
      );
      await act(async () => document.querySelector<HTMLElement>("[role=dialog] button")?.focus());
    };
    const closeDialog = () => act(async () => overRoot.render(null));
    const cursor = () => session.history.state.getState().cursor;
    /** Sends `event` where the focus is, and says whether the browser was stopped from acting. */
    const send = async (event: Event) => {
      await act(async () => void document.activeElement?.dispatchEvent(event));
      return event.defaultPrevented;
    };
    const press = (init: KeyboardEventInit) =>
      send(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
    const browser = (inputType: string) =>
      send(new InputEvent("beforeinput", { bubbles: true, cancelable: true, inputType }));

    /** Every way to undo, then to redo: Windows' own two only count there. */
    const WAYS = [
      ["Ctrl+Z", () => press({ key: "z", ctrlKey: true }), "undo"],
      ["Alt+Backspace", () => press({ key: "Backspace", altKey: true }), "undo"],
      ["the browser's undo", () => browser("historyUndo"), "undo"],
      ["Ctrl+Shift+Z", () => press({ key: "Z", ctrlKey: true, shiftKey: true }), "redo"],
      ["Ctrl+Y", () => press({ key: "y", ctrlKey: true }), "redo"],
      [
        "Alt+Shift+Backspace",
        () => press({ key: "Backspace", altKey: true, shiftKey: true }),
        "redo",
      ],
      ["the browser's redo", () => browser("historyRedo"), "redo"],
    ] as const;

    it.each(WAYS)(
      "%s does nothing behind one, and the site's in one that edits it",
      async (_way, go, command) => {
        // As on Windows, for its own two: read as the editor opens.
        vi.spyOn(window.navigator, "platform", "get").mockReturnValue("Win32");
        try {
          await act(async () => root.render(null));
          await renderEditor();
          await removeSection();
          if (command === "redo") await act(async () => void session.history.undo());
          const before = command === "undo" ? 1 : 0;
          expect(cursor()).toBe(before);

          await openDialog();
          // Stopped all the same: the browser's own would undo text that isn't focused.
          expect(await go()).toBe(true);
          expect(cursor()).toBe(before);

          // Closed, the same key is the site's at once.
          await closeDialog();
          await go();
          expect(cursor()).toBe(1 - before);
          await act(
            async () => void (command === "undo" ? session.history.redo() : session.history.undo()),
          );

          await openDialog(true);
          await go();
          expect(cursor()).toBe(1 - before);
        } finally {
          vi.restoreAllMocks();
        }
      },
    );

    it("leaves a field's Undo to it, in either", async () => {
      await removeSection();
      for (const editsSite of [false, true]) {
        await openDialog(editsSite);
        await act(async () => document.querySelector<HTMLElement>("[role=dialog] input")?.focus());
        expect(await press({ key: "z", ctrlKey: true })).toBe(false);
        expect(cursor()).toBe(1);
      }
    });

    it("gives Undo first to what holds a change that isn't a step yet", async () => {
      await removeSection();
      await openDialog(true);
      let held = true;
      const stop = session.onUndo(() => {
        const had = held;
        held = false;
        return had;
      });
      await press({ key: "z", ctrlKey: true });
      expect([held, cursor()]).toEqual([false, 1]);
      await press({ key: "z", ctrlKey: true });
      expect(cursor()).toBe(0);
      stop();
    });

    it.each([
      ["over Theme Studio", true],
      ["over the page", false],
    ])(
      "keeps an Undo pressed straight after a question %s is answered, until the change is made (#1344)",
      async (_where, studio) => {
        const siteWide = services.forArea(EDITOR_SERVICES)(SiteWide);
        let saved: () => void = () => undefined;
        siteWide.setBeforeSiteWideAction(
          () =>
            new Promise<void>((resolve) => {
              saved = resolve;
            }),
        );
        await act(async () =>
          overRoot.render(
            <>
              <Dialog open={studio}>
                <DialogContent editsSite>
                  <DialogTitle>Theme Studio</DialogTitle>
                  <DialogDescription>Your theme.</DialogDescription>
                </DialogContent>
              </Dialog>
              <SiteWideConfirmDialog
                confirm={siteWide}
                dontAskAgain={{ label: "Don't ask me again", onConfirmed: () => undefined }}
              />
            </>,
          ),
        );
        let change: Promise<void> = Promise.resolve();
        await act(async () => {
          change = siteWide
            .confirmSiteWide({
              action: "Switch theme?",
              confirm: "Switch Theme",
              destructive: false,
              affectedPages: 2,
              skippable: false,
            })
            .then(() => removeSection());
        });
        // Asked: nothing, over Theme Studio too.
        await press({ key: "z", ctrlKey: true });
        const answer = [...document.querySelectorAll("button")].find(
          (each) => each.textContent === "Switch Theme",
        );
        // In one go, as no key press can come between the click and what React draws for it.
        await act(async () => answer?.click());
        expect(siteWide.current()).toBeNull();
        await press({ key: "z", ctrlKey: true });
        expect(session.history.state.getState().entries).toHaveLength(0);

        saved();
        await act(async () => change);
        await act(async () => vi.waitFor(() => expect(cursor()).toBe(0)));
        expect(session.history.state.getState().entries).toHaveLength(1);
      },
    );
  });

  it("ignores Ctrl+Z while an answered site-wide change waits for its version (4.6)", async () => {
    const siteWide = services.forArea(EDITOR_SERVICES)(SiteWide);
    let saved: () => void = () => undefined;
    siteWide.setBeforeSiteWideAction(
      () =>
        new Promise<void>((resolve) => {
          saved = resolve;
        }),
    );
    await act(async () =>
      root.render(
        <CommandRegistryProvider registry={registry}>
          <PanelRegistryProvider registry={panels}>
            <ContextualToolbarsProvider registry={createContextualToolbars()}>
              <Editor
                areas={EDITOR_AREAS}
                session={session}
                services={services}
                api={api}
                createEngine={createEngine}
                preferences={preferences}
              />
            </ContextualToolbarsProvider>
          </PanelRegistryProvider>
        </CommandRegistryProvider>,
      ),
    );
    await removeSection();
    const pressUndo = () =>
      act(async () => {
        document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true }));
      });

    const answered = siteWide.confirmSiteWide({
      action: "Delete?",
      confirm: "Delete",
      destructive: false,
      affectedPages: 2,
      skippable: false,
    });
    await act(async () => siteWide.answer(true));
    // The question has closed, but the change isn't made yet: Ctrl+Z would undo the step before.
    expect(siteWide.current()).toBeNull();
    await pressUndo();
    expect(session.history.state.getState().cursor).toBe(1);

    saved();
    await act(async () => answered);
    await pressUndo();
    expect(session.history.state.getState().cursor).toBe(0);
  });

  it("jumps to a step clicked in Undo History", async () => {
    await removeSection();
    const opened = [...container.querySelectorAll<HTMLButtonElement>(".undo-history__step")].at(-1);

    await act(async () => opened?.click());

    expect(session.history.state.getState().cursor).toBe(0);
  });

  it("puts Add and Undo History on the left, and the Edit panel and Media on the right", () => {
    // The editor's panels and no others, each once, in any order: a panel an editor area adds
    // (EDITOR_AREAS, renderer/areas.ts) joins them here, as `pnpm scaffold panel` does.
    expect(
      panels
        .list()
        .map((panel) => panel.id)
        .toSorted(),
    ).toEqual(["add", "edit", "media", "undoHistory"]);
    expect(panels.list()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "undoHistory", slot: "left.bottom", title: "Undo History" }),
        expect.objectContaining({ id: "edit", slot: "right.top", title: "Edit" }),
        expect.objectContaining({ id: "add", slot: "left.top", title: "Add" }),
        expect.objectContaining({ id: "media", slot: "right.bottom", title: "Media" }),
      ]),
    );
  });

  it("redraws only the Edit panel when the editor level changes, keeping the other tabs in place", async () => {
    act(() => preferences.change({ editorLevel: "advanced" }));
    await act(async () =>
      root.render(
        <CommandRegistryProvider registry={registry}>
          <PanelRegistryProvider registry={panels}>
            <ContextualToolbarsProvider registry={createContextualToolbars()}>
              <Editor
                areas={EDITOR_AREAS}
                session={session}
                services={services}
                api={api}
                createEngine={createEngine}
                preferences={preferences}
              />
            </ContextualToolbarsProvider>
          </PanelRegistryProvider>
        </CommandRegistryProvider>,
      ),
    );

    // Undo History isn't registered again, so it keeps its place among its slot's tabs.
    expect(panels.list()[0]).toEqual(expect.objectContaining({ id: "undoHistory" }));
    expect(panels.list().map((panel) => panel.id)).toContain("edit");
  });

  it("lists the steps in Undo History", async () => {
    await removeSection();

    const steps = [...container.querySelectorAll(".undo-history__step")].map((s) => s.textContent);
    expect(steps).toEqual(["Deleted Section", "Opened page"]);
  });

  it("destroys the engine and stops listening to keys when unmounted", async () => {
    await removeSection();
    await act(async () => root.unmount());

    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true }));

    expect(engine.destroy).toHaveBeenCalledOnce();
    expect(session.history.state.getState().cursor).toBe(1);
    expect(registry.get("edit.undo")).toBeUndefined();
    expect(panels.list()).toEqual([]);
    root = createRoot(container);
  });
});
