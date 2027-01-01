// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  type ComponentId,
  copiedNodeId,
  type NodeDoc,
  SHARED_COPY_TYPE,
  type SharedSectionId,
  type SiteDoc,
} from "@webforge/model";
import { testComponent } from "@webforge/model/testing";
import { LucideIcon, siteLibrary } from "@webforge/site-components";
import { describedText } from "@webforge/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { starterSite } from "../../shared/starter-site.js";
import type { AddItem } from "../editor/add-item.js";
import { currentPage } from "../editor/editor-session.js";
import { saveAsSharedSection } from "../editor/shared-sections.js";
import { sitePostsOf } from "../editor/site-posts.js";
import { createCommandRegistry } from "../shell/commands.js";
import { PanelRegistryProvider, usePanels } from "../shell/panel-context.js";
import { createPanelRegistry, type PanelRegistry } from "../shell/panels.js";
import { addBlog } from "../site/index.js";
import { addPanelOptionsForTest } from "../testing/add-fixtures.js";
import { preferencesForTest, sessionWith } from "../testing/fixtures.js";
import { AddPanel } from "./AddPanel.js";
import { addComponent, addItems } from "./add-items.js";
import { registerAddPanel } from "./register-add-panel.js";

afterEach(cleanup);

const button = (name: string) => screen.getByRole("button", { name });

const HOURS = "shared-hours" as SharedSectionId;

/** The starter site with a shared section, "Opening hours", and a copy of it on the home page. */
function withHours(): SiteDoc {
  const site = starterSite();
  site.pages[site.homePageId]?.doc.content.push({
    type: SHARED_COPY_TYPE,
    props: { id: "c1", sharedSectionId: HOURS },
  });
  return {
    ...site,
    sharedSections: {
      [HOURS]: {
        id: HOURS,
        name: "Opening hours",
        section: { type: "Section", props: { id: "s", content: [] } },
      },
    },
  };
}

/** The drawings in the item named `name`, in order. */
const iconsOf = (name: string) =>
  [...button(name).querySelectorAll("svg")].map((svg) => svg.innerHTML);

/** The drawings of the Lucide icons named, as {@link iconsOf} gives them. */
const drawn = (...icons: string[]) =>
  icons.map((name) => {
    const { container, unmount } = render(<LucideIcon name={name} />);
    const drawing = container.querySelector("svg")?.innerHTML;
    unmount();
    return drawing;
  });

/**
 * The panel's note of where a section goes, from the + button: the status that says something, as
 * the empty search's status stays on the page, empty, while there are results.
 */
const placeNote = () =>
  screen.queryAllByRole("status").find((each) => each.textContent !== "") ?? null;

describe("AddPanel (F-ED-1)", () => {
  const setUp = (canAdd = (_type: string) => true) => {
    const onAdd = vi.fn();
    const onTabChange = vi.fn();
    const props = {
      sections: addItems(siteLibrary, "sections"),
      elements: addItems(siteLibrary, "elements"),
      onAdd,
      onTabChange,
      canAdd,
      point: null,
      onCancelPoint: vi.fn(),
    };
    const view = render(<AddPanel {...props} tab="sections" />);
    return {
      onAdd,
      onTabChange,
      show: (tab: "sections" | "elements") => view.rerender(<AddPanel {...props} tab={tab} />),
    };
  };

  it("closes a category with its triangle, and a search shows it open again (LF-6)", async () => {
    setUp();
    const heroes = screen
      .getByRole("list", { name: "All sections" })
      .closest("details") as HTMLElement;
    expect(heroes.hasAttribute("open")).toBe(true);

    await userEvent.click(heroes.querySelector("summary") as HTMLElement);
    expect(heroes.hasAttribute("open")).toBe(false);

    await userEvent.type(screen.getByRole("searchbox", { name: /Search/ }), "Hero");
    expect(heroes.hasAttribute("open")).toBe(true);
    await userEvent.clear(screen.getByRole("searchbox", { name: /Search/ }));
    expect(heroes.hasAttribute("open")).toBe(false);
  });

  it("keeps every category open while searching: a click on its name doesn't close it", async () => {
    setUp();
    const heroes = screen
      .getByRole("list", { name: "All sections" })
      .closest("details") as HTMLElement;
    const name = heroes.querySelector("summary") as HTMLElement;
    const search = screen.getByRole("searchbox", { name: /Search/ });

    await userEvent.type(search, "Hero");
    await userEvent.click(name);
    expect(heroes.hasAttribute("open")).toBe(true);
    // Nor once the search is cleared: the click during it changed nothing.
    await userEvent.clear(search);
    expect(heroes.hasAttribute("open")).toBe(true);
  });

  it("lists sections from A to Z, in one group, and adds the one clicked (#523)", async () => {
    const { onAdd } = setUp();

    const names = within(screen.getByRole("list", { name: "All sections" }))
      .getAllByRole("button")
      .map((each) => each.getAttribute("aria-label") ?? each.textContent ?? "");
    expect(names).toEqual(names.toSorted((a, b) => a.localeCompare(b)));
    expect(screen.queryByRole("list", { name: "Heroes" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Header" })).toBeNull();
    await userEvent.click(button("Hero"));

    expect(onAdd).toHaveBeenCalledExactlyOnceWith("Hero");
  });

  it("draws each item's own icon: a section's, an element's, a preset's (#1753)", () => {
    const { show } = setUp();
    expect(iconsOf("Hero")).toEqual(drawn("layout-template"));
    expect(iconsOf("FAQ")).toEqual(drawn("message-circle-question-mark"));

    show("elements");
    expect(iconsOf("Heading")).toEqual(drawn("letter-h"));
    expect(iconsOf("Button")).toEqual(drawn("mouse-pointer-click"));
    expect(iconsOf("Booking button")).toEqual(drawn("calendar-check"));
  });

  it("filters by what is typed, and says when nothing matches", async () => {
    setUp();

    await userEvent.type(
      screen.getByRole("searchbox", { name: "Search sections and elements" }),
      "hero",
    );
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Hero"]);
    await userEvent.type(screen.getByRole("searchbox"), "es and more");

    expect(
      screen.getByText("Nothing matches “heroes and more”. Try other words, or clear the search."),
    ).toBeTruthy();
  });

  it("says why one element can't go where others can, keeping it reachable (#1677)", async () => {
    const { onAdd, show } = setUp((type) => type !== "Heading");
    show("elements");
    const heading = button("Heading");

    expect(heading.getAttribute("aria-disabled")).toBe("true");
    expect((heading as HTMLButtonElement).disabled).toBe(false);
    expect(describedText(heading)).toBe(
      "Doesn't fit what's selected: select where it can go first.",
    );
    await userEvent.click(heading);
    expect(onAdd).not.toHaveBeenCalled();
    // Those that can go have no reason.
    const off = screen.getAllByRole("button").filter((each) => describedText(each) !== "");
    expect(off.map((each) => each.textContent)).toEqual(["Heading"]);
  });

  it("switches tabs, and disables elements with nowhere to go", async () => {
    const { onTabChange, show } = setUp(() => false);

    await userEvent.click(screen.getByRole("tab", { name: "Elements" }));
    expect(onTabChange).toHaveBeenCalledWith("elements");
    show("elements");

    // Each says why, as the hint does (#1677, #2187).
    expect(button("Heading").getAttribute("aria-disabled")).toBe("true");
    expect(describedText(button("Heading"))).toBe(
      "This page has no sections yet: add a Section, then elements inside it.",
    );
    expect(
      screen.getByText(
        "This page has no sections yet. Add a Section from Sections, then elements inside it.",
      ),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Question" })).toBeNull();
  });
});

describe("dragging from the Add panel", () => {
  it("makes every item it can add a drag source, until it goes", () => {
    const stops = new Map<string, ReturnType<typeof vi.fn>>();
    const dragSource = vi.fn((element: HTMLElement, type: string) => {
      const stop = vi.fn();
      stops.set(type, stop);
      expect(element.textContent).toContain(siteLibrary.components[type]?.label ?? type);
      return stop;
    });
    const props = {
      sections: [
        {
          type: HOURS,
          label: "Opening hours",
          icon: "rectangle-horizontal",
          category: "Shared sections",
          sharedSectionId: HOURS,
        },
        ...addItems(siteLibrary, "sections"),
      ],
      elements: addItems(siteLibrary, "elements"),
      tab: "sections" as const,
      onTabChange: vi.fn(),
      onAdd: vi.fn(),
      canAdd: (type: string) => type !== "Faq",
      point: null,
      onCancelPoint: vi.fn(),
      dragSource,
    };
    const view = render(<AddPanel {...props} />);

    // Not the FAQ, which has nowhere to go, nor a shared section: copies are placed by a click.
    expect(dragSource.mock.calls.map(([, type]) => type)).toEqual(
      addItems(siteLibrary, "sections")
        .map((item) => item.type)
        .filter((type) => type !== "Faq"),
    );
    expect(button("Hero").className).toContain("relative");
    view.unmount();

    expect(stops.get("Hero")).toHaveBeenCalledOnce();
    expect(stops.get("Section")).toHaveBeenCalledOnce();
  });
});

describe("registerAddPanel", () => {
  function AddHost() {
    const panel = usePanels().find((entry) => entry.id === "add");
    return panel === undefined ? null : <panel.component />;
  }
  const Host = ({ panels }: { readonly panels: PanelRegistry }) => (
    <PanelRegistryProvider registry={panels}>
      <AddHost />
    </PanelRegistryProvider>
  );

  it("opens at the + button's place and adds the chosen section there, then forgets the place", async () => {
    const session = sessionWith();
    const panels = createPanelRegistry();
    const shown = vi.fn();
    panels.onShow(shown);
    const flush = vi.fn();
    const addPanel = registerAddPanel(panels, session, addPanelOptionsForTest({ flush }));
    render(<Host panels={panels} />);

    act(() => addPanel.openAt({ index: 1 }));
    expect(shown).toHaveBeenCalledWith("add");
    expect(placeNote()?.textContent).toContain("Choose a section to add after Section.");
    await userEvent.click(button("FAQ"));

    expect(flush).toHaveBeenCalled();
    expect(currentPage(session)?.doc.content.map((node) => node.type)).toEqual(["Section", "Faq"]);
    expect(placeNote()).toBeNull();
    addPanel.remove();
    expect(panels.list()).toEqual([]);
  });

  it("leads the Elements tab with what fits inside the selection, which a click adds there (SP-12)", async () => {
    const session = sessionWith();
    const panels = createPanelRegistry();
    registerAddPanel(panels, session, addPanelOptionsForTest());
    render(<Host panels={panels} />);
    await userEvent.click(screen.getByRole("tab", { name: "Elements" }));
    expect(screen.queryByText("Suggested")).toBeNull();

    act(() => {
      addComponent(session, "List");
    });
    const list = currentPage(session)?.doc.content[0]?.props.content as NodeDoc[] | undefined;
    const listId = list?.find((node) => node.type === "List")?.props.id ?? "";
    act(() => session.select(listId));

    expect(screen.getByText("Suggested")).toBeTruthy();
    await userEvent.click(button("List item"));
    const items = () =>
      (
        (currentPage(session)?.doc.content[0]?.props.content as NodeDoc[] | undefined)?.find(
          (node) => node.type === "List",
        )?.props.items as NodeDoc[] | undefined
      )?.length;
    expect(items()).toBe(4);
  });

  it("asks for a shared section's preview again once Site Settings change, and not for a page's edit (#2837)", () => {
    const site = starterSite();
    const id = "shared-links" as SharedSectionId;
    const section: NodeDoc = { type: "Section", props: { id: "s", content: [] } };
    site.sharedSections = { [id]: { id, name: "Our links", section } };
    const session = sessionWith(site);
    const panels = createPanelRegistry();
    const preview = vi.fn(() => null);
    registerAddPanel(panels, session, addPanelOptionsForTest({ preview }));
    render(<Host panels={panels} />);
    preview.mockClear();

    act(() => {
      session.edit("props", "Renamed", (draft) => {
        const page = draft.pages[draft.homePageId];
        if (page !== undefined) page.title = "Welcome";
      });
    });
    expect(preview).not.toHaveBeenCalled();
    act(() => {
      session.edit("props", "Changed the phone", (draft) => {
        draft.settings.contact.phone = "+44 20 7946 0000";
      });
    });
    expect(preview).toHaveBeenCalledWith(expect.objectContaining({ sharedSectionId: id }));
  });

  it("offers no Favourites on a suggested item, which is listed only there (SP-12)", async () => {
    const session = sessionWith();
    const panels = createPanelRegistry();
    registerAddPanel(panels, session, addPanelOptionsForTest());
    render(<Host panels={panels} />);
    await userEvent.click(screen.getByRole("tab", { name: "Elements" }));
    act(() => {
      addComponent(session, "List");
    });
    const list = currentPage(session)?.doc.content[0]?.props.content as NodeDoc[] | undefined;
    act(() => session.select(list?.find((node) => node.type === "List")?.props.id ?? null));

    fireEvent.contextMenu(button("List item"));
    expect(screen.queryByRole("menuitem")).toBeNull();
    fireEvent.contextMenu(button("Heading"));
    expect(await screen.findByRole("menuitem", { name: "Add to Favourites" })).toBeTruthy();
  });

  it("keeps the + button's place with its section while the page changes, and drops it once gone", async () => {
    const session = sessionWith();
    const panels = createPanelRegistry();
    const addPanel = registerAddPanel(panels, session, addPanelOptionsForTest());
    render(<Host panels={panels} />);

    act(() => addPanel.openAt({ index: 1 }));
    // A Hero added at the top moves the Section down: the place stays after the Section.
    act(() => void addComponent(session, "Hero", { index: 0 }));
    await userEvent.click(button("FAQ"));
    expect(currentPage(session)?.doc.content.map((node) => node.type)).toEqual([
      "Hero",
      "Section",
      "Faq",
    ]);

    act(() => addPanel.openAt({ index: 3 }));
    expect(placeNote()?.textContent).toContain("after FAQ");
    act(() => session.history.undo());
    expect(placeNote()).toBeNull();
  });

  it("forgets the + button's place when cancelled or when another page is shown", async () => {
    const session = sessionWith();
    const panels = createPanelRegistry();
    const addPanel = registerAddPanel(panels, session, addPanelOptionsForTest());
    render(<Host panels={panels} />);

    act(() => addPanel.openAt({ index: 0 }));
    expect(placeNote()?.textContent).toContain("at the top of the page");
    await userEvent.click(button("Cancel"));
    expect(placeNote()).toBeNull();

    act(() => addPanel.openAt({ index: 0 }));
    const other = session.history.document.getState().pageOrder[1];
    if (other === undefined) throw new Error("no second page");
    act(() => session.showPage(other));

    expect(placeNote()).toBeNull();
  });

  it("lists the site's shared sections first, and places a copy of one at the + button's place", async () => {
    const session = sessionWith(withHours());
    const panels = createPanelRegistry();
    const addPanel = registerAddPanel(panels, session, addPanelOptionsForTest());
    render(<Host panels={panels} />);
    const groups = () =>
      screen.getAllByRole("list").map((list) => list.getAttribute("aria-label") ?? "");
    expect(groups()[0]).toBe("Shared sections");
    // Its section's own icon, then the mark that it's shared (#1753).
    expect(iconsOf("Opening hours")).toEqual(drawn("rectangle-horizontal", "link-2"));

    // The + after the copy names it after its shared section.
    act(() => addPanel.openAt({ index: 2 }));
    expect(placeNote()?.textContent).toContain("after “Opening hours”");
    await userEvent.click(button("Opening hours"));

    const content = currentPage(session)?.doc.content ?? [];
    expect(content.map((node) => node.props.sharedSectionId ?? node.type)).toEqual([
      "Section",
      HOURS,
      HOURS,
    ]);
    expect(session.ui.getState().nodeId).toBe(copiedNodeId(content[2]?.props.id ?? "", "s"));
    expect(placeNote()).toBeNull();
  });

  it("lists a shared section once the site has one, and none once it is gone", () => {
    const session = sessionWith();
    const panels = createPanelRegistry();
    registerAddPanel(panels, session, addPanelOptionsForTest());
    render(<Host panels={panels} />);
    expect(screen.queryByRole("list", { name: "Shared sections" })).toBeNull();

    act(() =>
      session.edit("insert", "Saved", (draft) => {
        draft.sharedSections[HOURS] = {
          id: HOURS,
          name: "Opening hours",
          section: { type: "Section", props: { id: "s", content: [] } },
        };
      }),
    );
    expect(screen.getByRole("list", { name: "Shared sections" }).textContent).toBe("Opening hours");
    act(() => session.history.undo());
    expect(screen.queryByRole("list", { name: "Shared sections" })).toBeNull();
  });

  it("renames and deletes a shared section from its menu, opening each once the menu has closed (1.29)", async () => {
    const session = sessionWith(withHours());
    const panels = createPanelRegistry();
    const sharedActions = { rename: vi.fn(), remove: vi.fn() };
    registerAddPanel(panels, session, addPanelOptionsForTest({ sharedActions }));
    render(<Host panels={panels} />);
    const user = userEvent.setup();

    // Its "…" says what it is on pointing at it (#1011).
    await user.hover(button("Actions for “Opening hours”"));
    expect((await screen.findByRole("tooltip")).textContent).toBe("Actions for “Opening hours”");
    await user.click(button("Actions for “Opening hours”"));
    await user.click(screen.getByRole("menuitem", { name: "Rename…" }));
    expect(sharedActions.rename).toHaveBeenCalledWith(HOURS);
    expect(screen.queryByRole("menu")).toBeNull();

    await user.click(button("Actions for “Opening hours”"));
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(sharedActions.remove).toHaveBeenCalledWith(HOURS);
    // The library's sections have no such menu.
    expect(screen.queryByRole("button", { name: "Actions for “Hero”" })).toBeNull();
  });

  const preferencesWith = (favourites: string[] = [], recent: string[] = []) =>
    preferencesForTest({
      preferences: { add: { favourites, recent } },
    });
  const groups = () =>
    screen.getAllByRole("list").map((list) => list.getAttribute("aria-label") ?? "");

  it("asks again for its items' previews once the site has a Blog, or has none (#2856)", () => {
    const session = sessionWith(withHours());
    const panels = createPanelRegistry();
    const postsNow = sitePostsOf(session);
    // As a shared Latest posts without a title: something to show only while there's a Blog.
    const preview = () => (postsNow() === undefined ? null : <span>Preview</span>);
    registerAddPanel(panels, session, addPanelOptionsForTest({ postsNow, preview }));
    render(<Host panels={panels} />);
    /** Whether the shared section's row opens a card. */
    const hasCard = () =>
      button("Opening hours").closest('[data-slot="hover-card-trigger"]') !== null;

    expect(hasCard()).toBe(false);
    act(() => void addBlog(session));
    expect(hasCard()).toBe(true);
    act(() => session.history.undo());
    expect(hasCard()).toBe(false);
  });

  it("leads with the person's favourites, added and removed from an item's context menu", async () => {
    const session = sessionWith();
    const panels = createPanelRegistry();
    const preferences = preferencesWith(["Faq"]);
    // With previews, as in the app: the menu and the card share the item.
    registerAddPanel(
      panels,
      session,
      addPanelOptionsForTest({ preferences, preview: () => <span>Preview</span> }),
    );
    render(<Host panels={panels} />);
    expect(groups()[0]).toBe("Favourites");

    const hero = within(screen.getByRole("list", { name: "All sections" })).getByRole("button", {
      name: "Hero",
    });
    fireEvent.contextMenu(hero);
    await userEvent.click(await screen.findByRole("menuitem", { name: "Add to Favourites" }));
    expect(preferences.getState().preferences.add.favourites).toEqual(["Faq", "Hero"]);
    expect(
      within(screen.getByRole("list", { name: "Favourites" }))
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual(["FAQ", "Hero"]);

    fireEvent.contextMenu(hero);
    await userEvent.click(await screen.findByRole("menuitem", { name: "Remove from Favourites" }));
    expect(preferences.getState().preferences.add.favourites).toEqual(["Faq"]);
  });

  it("shows a section's preview while the pointer rests on it, through the canvas's drag handle", () => {
    vi.useFakeTimers();
    try {
      const session = sessionWith();
      const panels = createPanelRegistry();
      registerAddPanel(
        panels,
        session,
        addPanelOptionsForTest({ preview: () => <span>Preview of it</span> }),
      );
      render(<Host panels={panels} />);
      const hero = within(screen.getByRole("list", { name: "All sections" })).getByRole("button", {
        name: "Hero",
      });
      // Only the pointer's own events: React reports none for a button under Puck's handle.
      const pointer = (type: string) =>
        act(() => {
          hero.dispatchEvent(new PointerEvent(type, { pointerType: "mouse" }));
        });

      pointer("pointerenter");
      expect(screen.queryByText("Preview of it")).toBeNull();
      act(() => vi.advanceTimersByTime(400));
      expect(screen.getByText("Preview of it")).toBeTruthy();
      pointer("pointerdown");
      act(() => vi.advanceTimersByTime(0));
      expect(screen.queryByText("Preview of it")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("remembers what the person adds as recently used, newest first", async () => {
    const session = sessionWith();
    const panels = createPanelRegistry();
    const preferences = preferencesWith();
    registerAddPanel(panels, session, addPanelOptionsForTest({ preferences }));
    render(<Host panels={panels} />);

    await userEvent.click(button("FAQ"));
    await userEvent.click(
      within(screen.getByRole("list", { name: "All sections" })).getByRole("button", {
        name: "Hero",
      }),
    );

    expect(preferences.getState().preferences.add.recent).toEqual(["Hero", "Faq"]);
    expect(groups().slice(0, 1)).toEqual(["Recently used"]);
  });

  it("offers every item in the palette's Add group, adding where a click would, as one step", () => {
    const session = sessionWith();
    const panels = createPanelRegistry();
    const registry = createCommandRegistry();
    const preferences = preferencesWith();
    const addPanel = registerAddPanel(
      panels,
      session,
      addPanelOptionsForTest({ commands: registry, preferences }),
    );
    const added = registry.list().filter((command) => command.palette === "add");
    expect(added.map((command) => command.label)).toContain("Add Hero");
    expect(added.map((command) => command.label)).toContain("Add Heading");

    expect(registry.run("add.item.Hero")).toBe(true);

    expect(currentPage(session)?.doc.content.map((node) => node.type)).toContain("Hero");
    expect(session.history.entries().map((entry) => entry.label)).toEqual(["Added Hero"]);
    expect(preferences.getState().preferences.add.recent).toEqual(["Hero"]);
    addPanel.remove();
    expect(registry.list().filter((command) => command.palette === "add")).toEqual([]);
  });

  it("names a shared section's Add in the palette by its name now", () => {
    const session = sessionWith();
    const registry = createCommandRegistry();
    registerAddPanel(
      createPanelRegistry(),
      session,
      addPanelOptionsForTest({ commands: registry }),
    );
    session.select("section-1");
    saveAsSharedSection(session, "Welcome");
    const [id] = Object.keys(session.history.document.getState().sharedSections);

    expect(registry.get(`add.item.${id}`)?.label).toBe("Add a copy of “Welcome”");
    session.edit("props", "Renamed", (draft) => {
      for (const shared of Object.values(draft.sharedSections)) shared.name = "Hello";
    });
    expect(registry.get(`add.item.${id}`)?.label).toBe("Add a copy of “Hello”");
  });

  it("turns an Add off in the palette while nothing on the page takes it", () => {
    const site = starterSite();
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("no home page");
    home.doc.content = [];
    const session = sessionWith(site);
    const registry = createCommandRegistry();
    registerAddPanel(
      createPanelRegistry(),
      session,
      addPanelOptionsForTest({ commands: registry }),
    );

    expect(registry.get("add.item.Heading")?.enabled).toBe(false);
    act(() => void addComponent(session, "Section"));
    expect(registry.get("add.item.Heading")?.enabled).toBe(true);
  });

  describe("says why an Add is off in the palette, as the panel does (#2037)", () => {
    /**
     * The starter site's home page, emptied, with the palette's Add commands registered; and its
     * Footer's id, with one column.
     */
    function emptyPage() {
      const site = starterSite();
      const home = site.pages[site.homePageId];
      if (home === undefined) throw new Error("no home page");
      home.doc.content = [];
      const footer = site.layout.footer.find((node) => node.type === "Footer");
      if (footer === undefined) throw new Error("no Footer");
      footer.props.columns = [{ type: "FooterColumn", props: { id: "col", content: [] } }];
      const session = sessionWith(site);
      const registry = createCommandRegistry();
      registerAddPanel(
        createPanelRegistry(),
        session,
        addPanelOptionsForTest({ commands: registry }),
      );
      const state = (type: string) => {
        const command = registry.get(`add.item.${type}`);
        return { enabled: command?.enabled, why: command?.disabledReason };
      };
      return { footerId: String(footer.props.id), session, state };
    }

    it("on a page with no sections: every element says so, as the hint does, and sections are on", () => {
      const { session, state } = emptyPage();

      expect(state("Heading")).toEqual({
        enabled: false,
        why: "This page has no sections yet: add a Section, then elements inside it.",
      });
      expect(state("Image").why).toBe(state("Heading").why);
      expect(state("Hero")).toEqual({ enabled: true, why: undefined });

      // A Section to put them in: on again, with nothing left of the reason.
      act(() => void addComponent(session, "Section"));
      expect(state("Heading")).toEqual({ enabled: true, why: undefined });
    });

    it("on a page whose sections hold no elements: every element says Elements go inside a Section", () => {
      const { session, state } = emptyPage();
      act(() => void addComponent(session, "Hero"));

      expect(state("Heading")).toEqual({
        enabled: false,
        why: "Elements go inside a Section, and this page has none: add one first.",
      });
    });

    it("where some elements fit what's selected and one doesn't: that one says it doesn't fit", () => {
      const { footerId, session, state } = emptyPage();
      // The Footer's columns take a Heading, but not a Button.
      act(() => session.select(footerId));

      expect(state("Heading")).toEqual({ enabled: true, why: undefined });
      expect(state("Button")).toEqual({
        enabled: false,
        why: "Doesn't fit what's selected: select where it can go first.",
      });
    });
  });
});

describe("the site's own in the Add panel (C7, #2165)", () => {
  const card = testComponent("card000000000000", {
    label: "Price card",
    place: "section",
    category: "Heroes",
  });
  const badge = testComponent("badge00000000000", { label: "Badge" });

  /** The panel as registered, on the starter site with a card and a badge of its own. */
  function setUp() {
    const session = sessionWith({
      ...starterSite(),
      components: { [card.id]: card, [badge.id]: badge },
    });
    const panels = createPanelRegistry();
    const notKept = createStore<ReadonlySet<ComponentId>>(() => new Set([card.id]));
    const ownActions = { addFromFile: vi.fn(), keepCode: vi.fn(), remove: vi.fn() };
    const preview = vi.fn((_item: AddItem) => null);
    const preferences = preferencesForTest();
    const options = { notKept, ownActions, preview, preferences };
    const addPanel = registerAddPanel(panels, session, addPanelOptionsForTest(options));
    function Shown() {
      const Add = usePanels()[0]?.component;
      return Add === undefined ? null : <Add />;
    }
    const show = () =>
      render(
        <PanelRegistryProvider registry={panels}>
          <Shown />
        </PanelRegistryProvider>,
      );
    show();
    const remount = () => {
      cleanup();
      show();
    };
    return { session, addPanel, remount, ...options };
  }
  const madeForSite = () => within(screen.getByRole("list", { name: "Made for your site" }));

  it("lists them in a group of their own on their tab, never by their file's category", async () => {
    const { session, preview } = setUp();
    const row = madeForSite().getByRole("button", { name: /^Price card/ });
    expect(madeForSite().queryByText("Badge")).toBeNull();
    expect(screen.queryByText("Heroes")).toBeNull();
    // A search finds it by that all the same.
    await userEvent.type(screen.getByRole("searchbox"), "price heroes");
    expect(madeForSite().getByRole("button", { name: /^Price card/ })).toBeDefined();
    await userEvent.clear(screen.getByRole("searchbox"));
    // No card draws it as the pointer passes.
    const drawn = preview.mock.calls.flat();
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn.filter((item) => item.ownComponent !== undefined)).toEqual([]);
    await userEvent.click(row);
    expect(currentPage(session)?.doc.content.map(({ type }) => type)).toContain(card.type);
    await userEvent.click(screen.getByRole("tab", { name: "Elements" }));
    expect(madeForSite().getByRole("button", { name: "Badge" })).toBeDefined();
  });

  it("says whose code isn't kept, until it is", () => {
    const { notKept } = setUp();
    expect(screen.getByText("Code not kept yet")).toBeDefined();
    act(() => notKept.setState(new Set(), true));
    expect(screen.queryByText("Code not kept yet")).toBeNull();
  });

  it("deletes and favours one from its menu, its button's and its right-click's", async () => {
    const { ownActions, preferences } = setUp();
    await userEvent.click(button("Actions for “Price card”"));
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    await vi.waitFor(() => expect(ownActions.remove).toHaveBeenCalledExactlyOnceWith(card.id));
    fireEvent.contextMenu(madeForSite().getByRole("button", { name: /^Price card/ }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Add to Favourites" }));
    expect(preferences.getState().preferences.add.favourites).toEqual([card.type]);
  });

  it("offers to keep the code of one that isn't kept, and of no other (#2170)", async () => {
    const { ownActions, notKept } = setUp();
    await userEvent.click(button("Actions for “Price card”"));
    await userEvent.click(screen.getByRole("menuitem", { name: "Keep the Code…" }));
    await vi.waitFor(() => expect(ownActions.keepCode).toHaveBeenCalledExactlyOnceWith(card.id));
    act(() => notKept.setState(new Set(), true));
    await userEvent.click(button("Actions for “Price card”"));
    expect(screen.getByRole("menuitem", { name: "Delete" })).toBeDefined();
    expect(screen.queryByRole("menuitem", { name: "Keep the Code…" })).toBeNull();
  });

  it("offers Add from a File… at the end of each tab", async () => {
    const { ownActions } = setUp();
    await userEvent.click(button("Add from a File…"));
    await userEvent.click(screen.getByRole("tab", { name: "Elements" }));
    await userEvent.click(button("Add from a File…"));
    expect(ownActions.addFromFile).toHaveBeenCalledTimes(2);
  });

  it("shows a new one's row, on its tab, out of a search and a closed group", async () => {
    const { addPanel, remount } = setUp();
    await userEvent.click(screen.getByRole("tab", { name: "Elements" }));
    await userEvent.click(screen.getByText("Made for your site"));
    // Another the person closed, which stays so.
    const groups = () => [...document.querySelectorAll("details")];
    const other = groups().find(({ textContent }) => !textContent.includes("Made for your site"));
    const heading = other?.querySelector("summary");
    if (!heading) throw new Error("no other group");
    const otherName = heading.textContent;
    await userEvent.click(heading);
    await userEvent.click(screen.getByRole("tab", { name: "Sections" }));
    await userEvent.type(screen.getByRole("searchbox"), "nothing at all");
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    act(() => addPanel.show(badge.type, "elements"));
    await vi.waitFor(() => expect(scrolled).toHaveBeenCalled());
    const row = scrolled.mock.contexts[0] as Element;
    expect(row.textContent).toContain("Badge");
    expect(row.closest("details")?.open).toBe(true);
    const others = groups().filter(
      (group) => group.querySelector("summary")?.textContent === otherName,
    );
    expect(others.map(({ open }) => open)).toEqual([false]);
    // Once: opened again later, the panel stays where it is.
    scrolled.mockClear();
    remount();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(scrolled).not.toHaveBeenCalled();
    scrolled.mockRestore();
  });
});
