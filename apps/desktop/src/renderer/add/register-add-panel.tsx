import type { EditorLevel } from "@webforge/editor-ui";
import type { InsertPoint } from "@webforge/engine";
import { type DisabledReasonText, t } from "@webforge/i18n";
import type { ComponentId, SharedSectionsDoc, SiteDoc } from "@webforge/model";
import { emitter } from "@webforge/model/emitter";
import type { ComponentLibrary } from "@webforge/site-components";
import { SquarePlusIcon } from "lucide-react";
import { type ReactNode, useSyncExternalStore } from "react";
import type { StoreApi } from "zustand/vanilla";
import { type AddPreferences, MAX_FAVOURITES, MAX_RECENT } from "../../shared/ipc/prefs.js";
import type { AddItem } from "../editor/add-item.js";
import { disposers } from "../editor/disposers.js";
import { currentPage } from "../editor/editor-session.js";
import { quotedElementName } from "../editor/labels.js";
import type { SitePosts } from "../editor/site-posts.js";
import type { CommandId } from "../shell/command-ids.js";
import { availability, type CommandRegistry } from "../shell/commands.js";
import type { PanelRegistry } from "../shell/panels.js";
import type { PreferencesStore } from "../shell/preferences-store.js";
import {
  AddPanel,
  type AddPanelProps,
  type OwnComponentActions,
  type SharedSectionActions,
} from "./AddPanel.js";
import {
  type AddSession,
  type AddTab,
  addComponent,
  addItems,
  addRefusal,
  addSharedCopy,
  addTargetFor,
  forLevel,
  noElementReason,
  noElementWords,
  sharedSectionItems,
  suggestedItems,
  suggestedTypes,
  withFavourites,
} from "./add-items.js";

/** The Add panel's id in the panel registry. */
const ADD_PANEL_ID = "add";

/**
 * Where the canvas's + asked for a section: after the section with this id, or at the top of the
 * page (`null`). Kept by section, not by position, so it stays put while the page changes.
 */
type PointAfter = { readonly after: string | null };

/** What the panel shows besides the page: its tab, and the + button's place while it waits. */
type AddPanelState = {
  readonly tab: AddTab;
  readonly point: PointAfter | null;
  /** The item whose row to bring into view, a new one each time one is asked for (#2165). */
  readonly reveal: { readonly type: string } | null;
};

/**
 * What the panel shows, which changes with its state, the page and the selection; kept (same
 * object) while it would look the same, e.g. while typing on the canvas.
 */
type AddView = {
  readonly tab: AddTab;
  /** The Sections tab: favourites, recently used, the shared sections, then the library's. */
  readonly sections: readonly AddItem[];
  /** The Elements tab: favourites, recently used, then the library's. */
  readonly elements: readonly AddItem[];
  /** The + button's place, if its section is still on the page. */
  readonly point: InsertPoint | undefined;
  /** The section it follows, named; `null` at the top of the page. */
  readonly after: string | null;
  /** The types a click can add now, as `type,type`. */
  readonly addable: string;
  /** Why no element can be added now, if none can (#1012). */
  readonly noElements: string;
  /** The same in a reason's form, for each element's button then (#2187). */
  readonly noElementReason: DisabledReasonText;
  readonly favourites: readonly string[];
  readonly reveal: AddPanelState["reveal"];
  /** The site's own components whose code isn't trusted on this computer (#2165). */
  readonly notKept: ReadonlySet<ComponentId>;
};

/** The registered Add panel. */
export type AddPanelRegistration = {
  /** Shows the panel's Sections, ready to add one at `point` (the canvas's +, UI1). */
  openAt(point: InsertPoint): void;
  /** Shows the panel with the row of `type` in view, on the tab it's on (C7, #2165). */
  show(type: string, tab: AddTab): void;
  /** Removes the panel. */
  remove(): void;
};

/** What registering the Add panel takes besides the panels and the session. */
export type AddPanelOptions = {
  /** Records the canvas's pending edits before each add. */
  readonly flush: () => void;
  /** The canvas engine's `addDragSource`: lets the items be dragged onto the canvas. */
  readonly dragSource?: AddPanelProps["dragSource"];
  /** Rename and Delete for the shared sections listed (1.29). */
  readonly sharedActions: SharedSectionActions;
  /** Delete for the site's own components listed, and what opens *Add from a File…* (#2165). */
  readonly ownActions: OwnComponentActions;
  /** The site's own components whose code isn't trusted here: their rows say so. */
  readonly notKept: Pick<StoreApi<ReadonlySet<ComponentId>>, "getState" | "subscribe">;
  /** The person's favourites and recently added items (1.34, F-ED-26), saved in preferences. */
  readonly preferences: Pick<PreferencesStore, "getState" | "subscribe" | "change">;
  /** The command palette, which gets an *Add ‹item›* command for each item (UX-11). */
  readonly commands: CommandRegistry;
  /** A section's larger preview, shown on hover or focus (UX-10). */
  readonly preview: (item: AddItem) => ReactNode;
  /** The site's posts, as `preview` draws a shared Latest posts with them (#2856). */
  readonly postsNow: SitePosts;
};

/**
 * Adds the Add panel to the left column's top, first (UI1). Register it in Design mode only: it is
 * hidden in Content mode (M3), and so are the palette's Add commands it contributes.
 */
export function registerAddPanel(
  panels: PanelRegistry,
  session: AddSession,
  {
    flush,
    dragSource,
    sharedActions,
    ownActions,
    notKept,
    preferences,
    commands,
    preview,
    postsNow,
  }: AddPanelOptions,
): AddPanelRegistration {
  const { history, ui } = session;
  /** The site's components as the panel lists them, made again when the list is another (#2158). */
  let fromList:
    | {
        readonly library: ComponentLibrary;
        readonly sections: readonly AddItem[];
        readonly elements: readonly AddItem[];
      }
    | undefined;
  const listItems = () => {
    const { library } = session;
    if (fromList?.library !== library) {
      fromList = {
        library,
        sections: addItems(library, "sections"),
        elements: addItems(library, "elements"),
      };
    }
    return fromList;
  };
  let state: AddPanelState = { tab: "sections", point: null, reveal: null };
  const listeners = emitter();
  const setState = (next: Partial<AddPanelState>) => {
    state = { ...state, ...next };
    listeners.emit();
  };
  const onRevealed = () => setState({ reveal: null });
  // The + button's place belongs to the page it was clicked on.
  let pageId = ui.getState().pageId;
  const stopPageWatch = ui.subscribe((current) => {
    if (current.pageId !== pageId) {
      pageId = current.pageId;
      setState({ point: null });
    }
  });

  const content = () => currentPage(session)?.doc.content ?? [];
  /** Where the + button's place is now, or `undefined` once its section has gone. */
  const insertPoint = (point: PointAfter | null): InsertPoint | undefined => {
    if (point === null) return undefined;
    if (point.after === null) return { index: 0 };
    const index = content().findIndex((node) => node.props.id === point.after);
    return index === -1 ? undefined : { index: index + 1 };
  };
  /** The name of the section `id`, as undo labels name it; a copy by its shared section's name. */
  const nameOf = (id: string): string | null => {
    const node = content().find((candidate) => candidate.props.id === id);
    if (node === undefined) return null;
    return quotedElementName(node, session.library, history.document.getState().sharedSections);
  };
  const prefs = () => preferences.getState().preferences.add;
  /** Simple or Advanced mode (F-ED-11): what's offered in Advanced mode only is left out in Simple. */
  const level = () => preferences.getState().preferences.editorLevel;
  // Both tabs' items, rebuilt only when the site's components, the shared sections, the favourites
  // or the mode change; or what decides whether a shared section has a preview: the Site Settings
  // (one holding only Social links has none without a profile, #2837), and whether there's a Blog (a
  // Latest posts without a title has none until then, #2856).
  let listed:
    | {
        readonly components: ReturnType<typeof listItems>;
        readonly shared: SharedSectionsDoc;
        readonly settings: SiteDoc["settings"];
        readonly hasBlog: boolean;
        readonly prefs: AddPreferences;
        readonly level: EditorLevel;
        readonly sections: readonly AddItem[];
        readonly elements: readonly AddItem[];
      }
    | undefined;
  const items = () => {
    const { sharedSections: shared, settings } = history.document.getState();
    const current = prefs();
    const mode = level();
    const components = listItems();
    const hasBlog = postsNow() !== undefined;
    if (
      listed?.components !== components ||
      listed.shared !== shared ||
      listed.settings !== settings ||
      listed.hasBlog !== hasBlog ||
      listed.prefs !== current ||
      listed.level !== mode
    ) {
      const { favourites, recent } = current;
      const { sections, elements } = components;
      const all = [
        ...sharedSectionItems(history.document.getState(), session.library),
        ...sections,
      ];
      listed = {
        components,
        shared,
        settings,
        hasBlog,
        prefs: current,
        level: mode,
        sections: withFavourites(forLevel(all, mode), favourites, recent),
        elements: withFavourites(forLevel(elements, mode), favourites, recent),
      };
    }
    return listed;
  };
  // The Elements tab led by what fits inside the selection (SP-12), rebuilt only when that changes.
  let suggested:
    | { key: string; from: readonly AddItem[]; elements: readonly AddItem[] }
    | undefined;
  const withSuggested = (elements: readonly AddItem[]) => {
    // The Footer's elements too, whose columns suggest what they take (5.39).
    const footer = session.history.document.getState().layout.footer;
    const { library } = session;
    const types = suggestedTypes(library, [...content(), ...footer], ui.getState().nodeId);
    const key = types.join(",");
    if (suggested?.key !== key || suggested.from !== elements) {
      suggested = {
        key,
        from: elements,
        elements: types.length === 0 ? elements : [...suggestedItems(library, types), ...elements],
      };
    }
    return suggested.elements;
  };
  /** Whether a click on `item` has somewhere to add it now (at the + button's place, if any). */
  const canAdd = (item: AddItem, point?: InsertPoint) =>
    // A shared section goes wherever a section does: anywhere on a page.
    item.sharedSectionId !== undefined
      ? currentPage(session) !== undefined
      : addTargetFor(session, item.type, point) !== undefined;

  let view: AddView | undefined;
  const getView = (): AddView => {
    const point = insertPoint(state.point);
    const after = state.point?.after ?? null;
    const listed = items();
    const shown = { ...listed, elements: withSuggested(listed.elements) };
    const noElement = noElementWords(session);
    const next: AddView = {
      tab: state.tab,
      sections: shown.sections,
      elements: shown.elements,
      point,
      after: after === null ? null : nameOf(after),
      addable: [...shown.sections, ...shown.elements]
        .filter((item) => canAdd(item, point))
        .map((item) => item.type)
        .join(","),
      noElements: noElement.hint,
      noElementReason: noElement.reason,
      favourites: prefs().favourites,
      reveal: state.reveal,
      notKept: notKept.getState(),
    };
    if (
      view === undefined ||
      view.tab !== next.tab ||
      view.sections !== next.sections ||
      view.elements !== next.elements ||
      view.point?.index !== next.point?.index ||
      view.after !== next.after ||
      view.addable !== next.addable ||
      view.noElements !== next.noElements ||
      view.favourites !== next.favourites ||
      view.reveal !== next.reveal ||
      view.notKept !== next.notKept
    ) {
      view = next;
    }
    return view;
  };
  const subscribe = (listener: () => void) => {
    const stopListening = listeners.add(listener);
    const stopDocument = history.document.subscribe(listener);
    const stopUi = ui.subscribe(listener);
    const stopPreferences = preferences.subscribe(listener);
    const stopNotKept = notKept.subscribe(listener);
    return () => {
      stopNotKept();
      stopListening();
      stopDocument();
      stopUi();
      stopPreferences();
    };
  };

  /** Adds `item` (at `point`, if given) as one step, and remembers it as recently used. */
  const add = (item: AddItem, point?: InsertPoint): boolean => {
    flush();
    const added =
      item.sharedSectionId === undefined
        ? addComponent(session, item.type, point)
        : addSharedCopy(session, item.sharedSectionId, point);
    if (added) {
      const { favourites, recent } = prefs();
      const next = [item.type, ...recent.filter((key) => key !== item.type)];
      preferences.change({ add: { favourites, recent: next.slice(0, MAX_RECENT) } });
    }
    return added;
  };
  const toggleFavourite = (type: string) => {
    const { favourites, recent } = prefs();
    const next = favourites.includes(type)
      ? favourites.filter((key) => key !== type)
      : [...favourites, type].slice(-MAX_FAVOURITES);
    preferences.change({ add: { favourites: next, recent } });
  };

  function Add() {
    const shown = useSyncExternalStore(subscribe, getView, getView);
    const addable = new Set(shown.addable.split(","));
    const favourites = new Set(shown.favourites);
    return (
      <AddPanel
        sections={shown.sections}
        elements={shown.elements}
        tab={shown.tab}
        onTabChange={(tab) => setState({ tab })}
        onAdd={(type) => {
          const item = [...shown.sections, ...shown.elements].find((each) => each.type === type);
          if (item !== undefined && add(item, insertPoint(state.point))) setState({ point: null });
        }}
        canAdd={(type) => addable.has(type)}
        noElementsHint={shown.noElements}
        noElementReason={shown.noElementReason}
        point={shown.point === undefined ? null : { after: shown.after }}
        onCancelPoint={() => setState({ point: null })}
        dragSource={dragSource}
        sharedActions={sharedActions}
        ownActions={ownActions}
        notKept={shown.notKept}
        reveal={shown.reveal}
        onRevealed={onRevealed}
        favourites={{ has: (type) => favourites.has(type), toggle: toggleFavourite }}
        preview={preview}
      />
    );
  }

  const stopPalette = registerAddCommands({
    registry: commands,
    list: items,
    isAddable: canAdd,
    addItem: add,
  });

  const remove = panels.register({
    id: ADD_PANEL_ID,
    slot: "left.top",
    title: t("add.title"),
    description: t("add.description"),
    icon: SquarePlusIcon,
    order: -1,
    component: Add,
  });
  return {
    openAt(point) {
      const before = content()[point.index - 1];
      setState({ tab: "sections", point: { after: before?.props.id ?? null } });
      panels.show(ADD_PANEL_ID);
    },
    show(type, tab) {
      setState({ tab, point: null, reveal: { type } });
      panels.show(ADD_PANEL_ID);
    },
    remove() {
      stopPalette();
      stopPageWatch();
      remove();
    },
  };

  /** What the command palette's *Add* group takes, inside {@link registerAddPanel}. */
  type AddCommandsDeps = {
    readonly registry: CommandRegistry;
    /** The sections and elements the panel lists. */
    readonly list: () => {
      readonly sections: readonly AddItem[];
      readonly elements: readonly AddItem[];
    };
    /** Whether an item has somewhere to go now. */
    readonly isAddable: (item: AddItem) => boolean;
    /** Adds it where a click in the panel would; false when it couldn't. */
    readonly addItem: (item: AddItem) => boolean;
  };

  /**
   * The command palette's *Add* group (UX-11): *Add ‹item›* for every section and element, and
   * *Add a copy of ‹name›* for every shared section, each adding where a click in the panel would
   * (after the selection's section or at the end of the page; an element into the selection's
   * section). One with nowhere to go is off, and says why as the panel does (#2037): what's selected
   * doesn't take it, or, when no element can go anywhere, why not. Kept in step with the shared
   * sections and the page.
   */
  function registerAddCommands({
    registry,
    list,
    isAddable,
    addItem,
  }: AddCommandsDeps): () => void {
    const registered = new Map<
      string,
      { readonly remove: () => void; why: DisabledReasonText | undefined; label: string }
    >();
    const sync = () => {
      const { sections: shownSections, elements: shownElements } = list();
      // Each item once: not again for its place among the favourites or recently used.
      const unique = new Map<string, { readonly item: AddItem; readonly element: boolean }>();
      for (const [items, element] of [
        [shownSections, false],
        [shownElements, true],
      ] as const) {
        for (const item of items) {
          if (!unique.has(item.type)) unique.set(item.type, { item, element });
        }
      }
      // With no element able to go anywhere, an element's Add says why not, as the panel's hint
      // does; with some able to, one that can't says it doesn't fit (#1677, #2037).
      const someElement = shownElements.some((item) => isAddable(item));
      let noElement: DisabledReasonText | undefined;
      const noElementOnce = () => {
        noElement ??= noElementReason(session);
        return noElement;
      };
      for (const [type, entry] of registered) {
        if (!unique.has(type)) {
          entry.remove();
          registered.delete(type);
        }
      }
      for (const [type, { item, element }] of unique) {
        const why = isAddable(item) ? undefined : addRefusal(element, someElement, noElementOnce);
        const entry = registered.get(type);
        const id: CommandId = `add.item.${type}`;
        // A shared section's name can change, and one of the site's own components'.
        const label =
          item.sharedSectionId === undefined
            ? t("add.palette.add", { item: item.label })
            : t("add.palette.addCopy", { name: item.label });
        if (entry === undefined) {
          const removeCommand = registry.register({
            id,
            label,
            palette: "add",
            keywords: [item.category],
            ...availability(why),
            run: () => {
              addItem(item);
            },
          });
          registered.set(type, { remove: removeCommand, why, label });
        } else if (entry.why !== why || entry.label !== label) {
          entry.why = why;
          entry.label = label;
          registry.update(id, { ...availability(why), label });
        }
      }
    };
    sync();
    const stops = disposers(
      // A component the site's list gains or loses gains or loses its command: the list changes
      // with the site, and is the new one by then (#2158).
      history.document.subscribe(sync),
      ui.subscribe(sync),
      preferences.subscribe(sync),
    );
    return () => {
      stops.dispose();
      for (const entry of registered.values()) entry.remove();
    };
  }
}
