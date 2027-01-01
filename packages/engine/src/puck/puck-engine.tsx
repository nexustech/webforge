import { type Config, Puck, type PuckAction, type useGetPuck } from "@puckeditor/core";
// Puck's default stylesheet loads the Inter font from rsms.me; Webforge makes no external requests.
import "@puckeditor/core/no-external.css";
import { t } from "@webforge/i18n";
import {
  expandSharedCopies,
  findNode,
  type NodeDoc,
  SHARED_COPY_TYPE,
  type SharedSectionsDoc,
  sameJson,
} from "@webforge/model";
import { emitter } from "@webforge/model/emitter";
import {
  belowHeaderOf,
  type ComponentLibrary,
  componentLabel,
  EDITOR_RENDER_CONTEXT,
  footerColumnsOf,
  footerIn,
  joinedHeaderOf,
  pageHeadings,
  type RenderContext,
  type SiteBindings,
  samePreviews,
} from "@webforge/site-components";
import type { ComponentType, ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import type {
  CanvasContextMenu,
  CanvasEngine,
  ElementRequest,
  FieldDrag,
  GripPicker,
  HistoryCommandHandler,
  InsertPoint,
  TextSplit,
} from "../canvas-engine.js";
import { installHistoryKeys } from "../history-keys.js";
import { canHideIn } from "./action-bar.js";
import { createCanvasFrame } from "./canvas-frame.js";
import { listenInEditor } from "./canvas-listeners.js";
import { createCanvasPage } from "./canvas-page.js";
import { createCanvasScroll } from "./canvas-scroll.js";
import { createCanvasSelection } from "./canvas-selection.js";
import { createCanvasSync } from "./canvas-sync.js";
import { createCanvasView } from "./canvas-view.js";
import { canvasZoom } from "./canvas-zoom.js";
import { preserveCaret, refocusRichText } from "./caret.js";
import { outlineElement } from "./chrome.js";
import { toPuckConfig } from "./config.js";
import { deferredCommands } from "./deferred-commands.js";
import { puckDictionary } from "./dictionary.js";
import type { DragKeys } from "./drag-copies.js";
import { createDragSources } from "./drag-sources.js";
import { noRevisions } from "./editor-revisions.js";
import { elementNames } from "./element-names.js";
import {
  CONTENT_MODE_PERMISSIONS,
  DESIGN_MODE_PERMISSIONS,
  flushRichText,
  memoByDocs,
  NoBoundary,
  puckViewports,
  RICH_TEXT_FLUSH_TIMEOUT_MS,
  toPuckData,
} from "./engine-support.js";
import { heldByTyping } from "./held-by-typing.js";
import { runHistoryHandlers } from "./history-handlers.js";
import { hidePuckLayout } from "./layout-styles.js";
import { showDropMark, showOutlineChip } from "./marks.js";
import { oncePerTurn } from "./once-per-turn.js";
import type { SlotsOf } from "./page-actions.js";
import { pageFootOf } from "./page-foot.js";
import { COMPONENT, componentSelector } from "./puck-dom.js";
import { createPuckOverrides } from "./puck-overrides.js";
import { type CanvasParts, splitRenderContext, withParts } from "./render-context-sources.js";
import { createRenderContextStore } from "./render-context-store.js";
import { createRichTextTools } from "./rich-text-tools.js";
import type { CanvasDocs } from "./route-edit.js";
import { performOnCanvas } from "./selected-actions.js";
import { shownBox } from "./shown-box.js";
import { focusedRichTextId, richTextArrived } from "./stale-rich-text.js";
import { placeOf } from "./tree.js";
import { typingPauses } from "./typing-pauses.js";
import { usedRewrites } from "./used-rewrites.js";

/** Options of {@link createPuckEngine}. */
export type PuckEngineOptions = {
  /** Render the canvas in an iframe (default). Tests without layout may turn it off. */
  readonly iframe?: boolean;
};

type GetPuck = ReturnType<typeof useGetPuck>;

/**
 * The page's first node shown, a linked copy of a shared section expanded as the export draws it,
 * or none: all a joined Header needs of the page's content (HH-1). The copies after it stay as
 * they are, unexpanded.
 */
function firstShown(content: readonly NodeDoc[], shared: SharedSectionsDoc): readonly NodeDoc[] {
  for (const node of content) {
    const [drawn] = node.type === SHARED_COPY_TYPE ? expandSharedCopies([node], shared) : [node];
    if (drawn !== undefined && drawn.props.hidden !== true) return [drawn];
  }
  return [];
}

/** Whether two lists of the theme's dark colours (HH-2) are the same, in the same order. */
function sameDarkGrounds(
  one: RenderContext["darkGrounds"],
  other: RenderContext["darkGrounds"],
): boolean {
  const same = (a: readonly string[], b: readonly string[]) =>
    a.length === b.length && a.every((each, at) => each === b[at]);
  if (one === undefined || other === undefined) return one === other;
  return same(one.colors, other.colors) && same(one.inverse, other.inverse);
}

/** The canvas's looks while the theme has none (see `setLooks`). */
const NO_LOOKS: NonNullable<RenderContext["looks"]> = {};

/**
 * The Puck implementation of {@link CanvasEngine}: the wiring of the canvas's parts (R8).
 *
 * Puck stays in charge of drag-and-drop, selection and inline editing, but not of history:
 * - every user action arrives through `onAction` and is reported as an `EngineEdit` (see
 *   `canvas-page.ts`);
 * - undo, redo and jumps come back through `applyChange` as Puck's atomic actions (or `setData` for
 *   changes too big to translate), with `recordHistory: false`;
 * - Puck's header (with its Undo/Redo buttons) is replaced, and its Ctrl/Cmd+Z hotkeys never fire
 *   because {@link installHistoryKeys} takes those keys first, in the host and in the iframe.
 */
export function createPuckEngine(options: PuckEngineOptions = {}): CanvasEngine {
  let root: Root | null = null;
  /** What wraps the canvas (`MountOptions.errorBoundary`); nothing until one is given. */
  let ErrorBoundary: ComponentType<{ readonly children: ReactNode }> = NoBoundary;
  let host: HTMLElement | null = null;
  let library: ComponentLibrary | null = null;
  let config: Config | null = null;
  let slotsOf: SlotsOf = () => undefined;
  let getPuck: GetPuck | null = null;
  const puck = () => getPuck?.() ?? null;
  /** Which page Puck shows, and whose change is under way (see `canvas-sync.ts`). */
  const sync = createCanvasSync();
  /** Stops listening in the editor window (see `listenInEditor`). */
  let stopEditorListeners: (() => void) | null = null;
  // The editor's defaults, each on the side `render-context-sources.ts` says it comes from.
  const initial = splitRenderContext(EDITOR_RENDER_CONTEXT);
  /**
   * What the canvas renders with besides Site Settings: no navigation or links, the site's Media
   * images and what an Image without one shows, and the edit-only previews.
   */
  let parts: CanvasParts = { ...initial.parts, looks: initial.parts.looks ?? NO_LOOKS };
  /**
   * Site Settings' values (`setSettings`), kept apart from the other parts so that replacing them
   * replaces nothing else (#367). Which method gives each part is listed, and checked, in
   * `render-context-sources.ts`.
   */
  let bindings: SiteBindings = initial.bindings;
  /**
   * The two together: what the canvas's components render with. Each follows the parts it read, so
   * a change draws only the components that read what changed, and Puck's config stays (#727).
   */
  const renderContext = createRenderContextStore({ ...parts, ...bindings });
  /** Takes `next` parts or bindings, and draws again the components that read what changed. */
  const changeContext = (next: { parts: CanvasParts } | { bindings: SiteBindings }) => {
    if ("parts" in next) parts = next.parts;
    else bindings = next.bindings;
    // The caret of the text being typed in stays where it was, if its element draws again.
    preserveCaret(frame.document());
    renderContext.set({ ...parts, ...bindings });
  };
  const editorRevisions = noRevisions();

  const addRequests = emitter<InsertPoint>();
  const fieldDrags = emitter<FieldDrag>();
  const gripPickers = emitter<GripPicker>();
  const elementRequests = emitter<ElementRequest>();
  const textSplits = emitter<TextSplit>();
  const contextMenus = emitter<CanvasContextMenu>();
  const frameWindows = emitter<Window | null>();
  const dragSources = createDragSources((componentType) =>
    componentLabel(library?.components ?? {}, componentType),
  );

  const dispatch = (action: PuckAction) => {
    if (getPuck === null) {
      return; // Not ready yet: the Bridge sends the current page once it is.
    }
    if (sync.inAction()) {
      queueMicrotask(() => dispatch(action));
      return;
    }
    const get = getPuck;
    sync.apply(() => get().dispatch(action));
  };

  const selection = createCanvasSelection(dispatch, (id) => puck()?.getSelectorForId(id) ?? null);

  /**
   * The names the View menu's labels show, by id, for the page shown: made once per change, and
   * again for another list of components (`setLibrary`).
   */
  const namesFor = () => memoByDocs((docs: CanvasDocs) => elementNames(docs, library));
  let names = namesFor();
  // Whether the canvas has shown the site with its CSS and fonts yet (#1013), and who's told.
  let styled = false;
  const styledEvents = emitter<null>();
  const frame = createCanvasFrame(
    (id) => names(page.docs()).get(id),
    () => {
      styled = true;
      styledEvents.emit(null);
    },
  );

  const commandHandlers = new Set<HistoryCommandHandler>();
  /** True if any handler did something with the command (see installHistoryKeys). */
  const runHandlers: HistoryCommandHandler = (command) =>
    runHistoryHandlers(commandHandlers, command);
  // Undo and Redo pressed while typing rich text wait for its last keystrokes (#146).
  const commands = deferredCommands(
    runHandlers,
    () => getPuck !== null && flushRichText(getPuck()),
    () => richTextArrived(frame.document(), page.composed(), getPuck?.().appState.ui.field.focus),
    RICH_TEXT_FLUSH_TIMEOUT_MS,
  );
  const pauses = typingPauses();
  const rewrites = usedRewrites();
  /** The keys held while dragging on the canvas: Ctrl or Cmd copies (see `drag-copies.ts`). */
  const dragKeys: DragKeys = { copy: false, linked: false, pressed: false };

  /** The page and its shared parts, as the app and Puck both see them (see `canvas-page.ts`). */
  const page = createCanvasPage({
    sync,
    puck,
    dispatch,
    library: () => library,
    slotsOf: (type) => slotsOf(type),
    selection,
    commands,
    pauses,
    rewrites,
    dragKeys,
    editorRevisions,
    frameDocument: frame.document,
    onDocs: () => followPage(),
  });

  /** Whether any text being typed in holds back a new main heading (see `followPageHeading`). */
  const headingHeld = heldByTyping(
    () => canvasDocument(),
    () => followPageHeading(),
  );
  /**
   * Finds again the section whose title is the page's main heading (#1173), as `renderPage` does
   * for the export, once the docs have stopped changing for this turn, never while Puck reports an
   * action. Every section reads it, so all draw again when it changes: only when a page's own main
   * heading or its first title comes or goes, never while its text is typed.
   *
   * A title that becomes the heading, or stops being it, changes its tag (`h2`, `h1`), which
   * remounts the text typed in it: emptying the first title, or typing the first letter of one,
   * would leave the person typing into nothing. So a change waits while text on the canvas has the
   * focus, until it loses it. The two tags look the same, so nothing shows the wait.
   *
   * A blog post's page counts its Blog design too: the design's sections before and after the post
   * are in the canvas's layout (the desktop app's `shared-layout.ts`), which `composePage` puts in
   * the page this reads, as the export's page has them.
   */
  const followPageHeading: () => void = oncePerTurn(() => {
    const components = library?.components;
    const { promoted } =
      components === undefined
        ? { promoted: undefined }
        : pageHeadings([page.composed().content], (type) => components[type], parts.drawing);
    if (parts.pageHeading === promoted) return;
    if (headingHeld()) return;
    changeContext({ parts: withParts(parts, { pageHeading: promoted }) });
  });

  /**
   * Finds again the page's Header joined to its first section (HH-1), as `renderPage` does for the
   * export, once the docs or the library have changed for this turn: only when what it says
   * changes, which draws every component again (the Header and the section both read it).
   */
  const followJoinedHeader = oncePerTurn(() => {
    if (library === null) return;
    const { page: shown, layout, shared } = page.docs();
    const regions = { header: layout.header, content: firstShown(shown.content, shared) };
    const joined = joinedHeaderOf(regions, library, parts.looks);
    // A first section filling the window under the Header's own band (HH-4), found with it.
    const below = belowHeaderOf(regions, library, parts.looks);
    if (sameJson(parts.joinedHeader, joined) && parts.belowHeader === below) return;
    changeContext({ parts: withParts(parts, { joinedHeader: joined, belowHeader: below }) });
  });

  /**
   * Finds again what a page shorter than the window does with its spare height (#2809), as
   * `renderPage` does for the export ({@link pageFootOf}).
   */
  const followPageFoot = oncePerTurn(() => {
    if (library === null) return;
    frame.setPageFootCss(pageFootOf(page.composed().content, page.docs().layout, library, parts));
  });

  /**
   * Whether the Footer's own text is being typed in, which its other form would mount again. Not
   * text in one of its columns: those stay as they are, and an Undo may take that text away with
   * the focus in it.
   */
  const footerTextHeld = heldByTyping(
    () => canvasDocument(),
    () => followFooterColumns(),
    (text) => {
      const footer = footerIn(page.docs().layout.footer);
      return (
        footer !== undefined &&
        text.closest(COMPONENT)?.matches(componentSelector(footer.props.id)) === true
      );
    },
  );
  /**
   * Finds again whether the Footer's columns show anything (#2983), as the Footer does for itself
   * in the export, once the docs, the library or the menu have changed for this turn (its Menu
   * links show nothing on a site with no menu). Only when that changes is the Footer drawn again.
   */
  const followFooterColumns: () => void = oncePerTurn(() => {
    if (library === null) return;
    const { footer } = page.docs().layout;
    const footerColumns = footerColumnsOf(footer, library, renderContext.get());
    if (parts.footerColumns === footerColumns || footerTextHeld()) return;
    changeContext({ parts: withParts(parts, { footerColumns }) });
  });

  /** The page as it was when {@link followMoved} last looked. */
  let placedIn = page.composed();
  /**
   * Shows the selected element inside its Gallery's Row, or whatever box scrolls around it, once a
   * change has put it somewhere else (#1667): moved, duplicated, undone or redone. An edit that
   * leaves it where it was, typing among them, scrolls nothing.
   */
  const followMoved = oncePerTurn(() => {
    const before = placedIn;
    placedIn = page.composed();
    const id = selection.current();
    if (id === null || placeOf(before, id) === placeOf(placedIn, id)) return;
    scroll.revealMoved(id);
  });

  /** Finds again all that the page decides, once it or the list of components has changed. */
  const followPage = () => {
    followPageHeading();
    followJoinedHeader();
    followPageFoot();
    followFooterColumns();
    followMoved();
  };

  /** The canvas's width, zoom and size (see `canvas-view.ts`). */
  const view = createCanvasView(puck, dispatch);

  const overrides = createPuckOverrides({
    sync,
    view,
    page,
    selection,
    frame,
    reveal: (id) => scroll.reveal(id),
    setPuck: (get) => {
      getPuck = get;
    },
    host: () => host,
    library: () => library,
    dragSources,
    frameListeners: {
      dragKeys,
      watchClicks: selection.watchClicks,
      runCommand: commands.run,
      keystroke: (at) => {
        pauses.keystroke(at);
        rewrites.typed();
      },
      contextMenu: contextMenus.emit,
      menuEnabled: () => frame.mode() === "design",
      selected: selection.current,
      several: selection.several.get,
    },
    frameWindows,
    addRequest: addRequests.emit,
    elementRequest: elementRequests.emit,
    fieldDrag: fieldDrags.emit,
    gripPicker: gripPickers.emit,
  });

  const dictionary = puckDictionary();
  // Kept, not rebuilt per render: Puck resets the canvas width whenever these change.
  // Our patch to it reads `webforgeShownBox`: the box Puck draws an element's outline over (#1667).
  const iframe = {
    enabled: options.iframe ?? true,
    syncHostStyles: false,
    webforgeShownBox: shownBox,
  };
  const viewportOptions = puckViewports();

  /** The format toolbar and text keys of rich text on the canvas (see `rich-text-tools.ts`). */
  const richText = createRichTextTools(
    puck,
    textSplits.emit,
    commands.whenSent,
    (id) => editorRevisions.typedIn.add(id),
    rewrites,
  );

  /** The Puck config for `library`, rendering with the current editor revisions and context. */
  const configFor = (forLibrary: ComponentLibrary) =>
    toPuckConfig(
      forLibrary,
      (id) => editorRevisions.counts.get(id) ?? 0,
      renderContext,
      richText.tools,
      {
        shown: () => page.docs().page.content.length === 0,
        add: () => addRequests.emit({ index: 0 }),
      },
      // An unpublished element's badge shows it again as the element bar's *Show* does (#1512).
      {
        canShow: (id) => canHideIn(page.docs(), id),
        show: (id) => elementRequests.emit({ kind: "toggleHidden", nodeId: id }),
      },
      (id) => findNode(page.composed().content, (node) => node.props.id === id)?.props,
    );

  /** The list `setLibrary` was last given, drawn once the text being typed has been sent. */
  let wantedLibrary: ComponentLibrary | undefined;
  /** Draws with `next`'s components from now on: its slots, its Puck config and its names. */
  const takeLibrary = (next: ComponentLibrary) => {
    library = next;
    const slots = new Map(
      Object.entries(next.components).map(([type, def]) => [
        type,
        Object.entries(def.fields)
          .filter(([, field]) => field.kind === "slot")
          .map(([name]) => name),
      ]),
    );
    slotsOf = (type) => slots.get(type);
    config = configFor(next);
    names = namesFor();
  };

  const render = () => {
    if (root === null || config === null) {
      return;
    }
    root.render(
      <ErrorBoundary>
        <Puck
          config={config}
          data={toPuckData(page.composed())}
          onAction={page.handleAction}
          dictionary={dictionary}
          overrides={overrides}
          iframe={iframe}
          // The editor's own Edit panel shows the fields (1.14), not Puck's right sidebar; its Add
          // panel (1.13) and Layers (1.24) replace Puck's left one, and its rail is hidden (#274).
          ui={{
            leftSideBarVisible: false,
            rightSideBarVisible: false,
            // Puck starts with the app's width (the full canvas for Desktop, until measured);
            // without one it picks the view nearest the window's.
            viewports: {
              current: { width: view.startWidth(), height: "auto" },
              options: [],
              // The canvas toolbar chooses the view and zoom (1.15), not Puck's own controls.
              controlsVisible: false,
            },
          }}
          viewports={viewportOptions}
          height="100%"
          permissions={
            frame.mode() === "content" ? CONTENT_MODE_PERMISSIONS : DESIGN_MODE_PERMISSIONS
          }
        />
      </ErrorBoundary>,
    );
  };

  /** The canvas's document: the iframe's, or the editor's without one. */
  const canvasDocument = () => frame.document() ?? host?.ownerDocument;
  /** The canvas's scrolling: only its own frame's, never the editor's window. */
  const scroll = createCanvasScroll(() => frame.document() ?? undefined);
  /** The canvas's scale, which the marks drawn on it keep the same size on screen through. */
  const zoomOf = (doc: Document | undefined) =>
    doc === undefined ? 1 : canvasZoom(doc.documentElement);

  return {
    mount(el, opts) {
      if (root !== null) {
        throw new Error("The canvas engine is already mounted");
      }
      host = el;
      // Only Puck's canvas shows: the editor has its own Add, Layers and Edit panels (#274).
      hidePuckLayout(el);
      takeLibrary(opts.library);
      // A page given before the library was has its heading, and its joined Header, found now.
      followPage();
      const editorWindow = el.ownerDocument.defaultView;
      stopEditorListeners =
        editorWindow === null
          ? null
          : listenInEditor(editorWindow, { dragKeys, watchClicks: selection.watchClicks });
      ErrorBoundary = opts.errorBoundary ?? NoBoundary;
      const { onError } = opts;
      // Each error in the canvas's own React root goes to `onError`; React's defaults otherwise.
      root = createRoot(
        el,
        onError === undefined
          ? {}
          : {
              onCaughtError: (error) => onError(error, true),
              onUncaughtError: (error) => onError(error, false),
            },
      );
      render();
      // Puck starts with the current page.
      sync.shown();
    },

    loadPage(nextPage, nextLayout, nextShared = {}) {
      page.load({ page: nextPage, layout: nextLayout, shared: nextShared });
      // Another page opens at its top, not where the page before was scrolled to (#1176).
      scroll.toTop();
    },

    applyChange({ page: nextPage, layout, shared }) {
      const docs = page.docs();
      page.apply({ page: nextPage, layout: layout ?? docs.layout, shared: shared ?? docs.shared });
    },

    onUserEdit: page.onEdit,
    onSelectionChange: selection.onChange,

    showSelected: (others) => selection.showOthers(others, canvasDocument()),
    onHistoryCommand(handler) {
      commandHandlers.add(handler);
      return () => {
        commandHandlers.delete(handler);
      };
    },
    whenTextSent: commands.whenSent,

    outline(nodeId) {
      const doc = canvasDocument();
      outlineElement(doc, nodeId);
      const name = nodeId === null ? undefined : names(page.docs()).get(nodeId);
      showOutlineChip(doc, nodeId, name, () => zoomOf(doc));
    },
    markDrop: (mark) => {
      const doc = canvasDocument();
      showDropMark(doc, mark, () => zoomOf(doc));
    },

    select(id) {
      // The app selects an element the canvas didn't (Site Check, Layers, Find, an undo): it
      // shows, clear of its selection bar (#1176). One clicked on the canvas is selected already,
      // and one left selected by a Ctrl-click that takes another away was selected with it.
      const fromOutside = id !== null && !selection.has(id);
      selection.select(id);
      if (fromOutside) scroll.reveal(id);
    },

    setViewport: view.setViewport,
    onViewportChange: view.onViewport,

    setImages(image, emptyImage) {
      changeContext({ parts: withParts(parts, { image, emptyImage }) });
    },

    setNavigation(navigation, pageLinks) {
      changeContext({
        parts: { ...parts, navigation, ...(pageLinks === undefined ? {} : { pageLinks }) },
      });
      followFooterColumns();
    },

    setLinkPicker: richText.setLinkPicker,
    setTextRewriter: richText.setTextRewriter,

    // Replaces every binding: one left out goes. The other parts stay as they are.
    setSettings: (next) => {
      // The canvas's document is named after the site, in its language (#465).
      const name = next.setting("general.name")?.trim() ?? "";
      frame.setDocumentInfo({
        title: name === "" ? t("site.untitledName") : name,
        ...(next.language === undefined ? {} : { language: next.language }),
      });
      changeContext({ bindings: next });
    },

    setZoom(zoom) {
      view.zoom(zoom);
      // A chosen zoom keeps the middle of what was shown (#1829), and the selection then scrolls
      // just far enough to come back into view, only if that left none of it showing (#1834). Fit
      // shows the whole width.
      const id = selection.current();
      if (zoom !== "fit" && id !== null) scroll.reveal(id, zoom);
    },
    onCanvasSize: view.onSize,

    setSiteCss: (css, bodyClass) => frame.setSiteStyles({ css, bodyClass }),
    setCustomCss(css) {
      frame.setCustomCss(css);
    },
    setOwnMargins(ownMargins) {
      if ((parts.ownMargins ?? false) === ownMargins) return;
      changeContext({ parts: withParts(parts, { ownMargins }) });
      followPageFoot();
    },
    setThemePreviewCss: (css) => frame.setThemePreviewCss(css),
    setUncompiledCss: (css) => frame.setUncompiledCss(css),

    perform: (action) =>
      getPuck !== null && !sync.inAction() && performOnCanvas(getPuck, canvasDocument(), action),

    onAddRequest: addRequests.add,

    onElementRequest: elementRequests.add,
    onTextSplit: textSplits.add,

    onFieldDrag: fieldDrags.add,
    onGripPicker: gripPickers.add,

    onContextMenu: contextMenus.add,

    addDragSource: dragSources.add,

    onStyled(cb) {
      if (styled) cb();
      return styledEvents.add(() => cb());
    },

    onFrameWindow(cb) {
      const current = frame.document()?.defaultView;
      if (current) {
        cb(current);
      }
      return frameWindows.add(cb);
    },

    setLibrary(next) {
      // Before `mount`, nothing: it takes its list there.
      if (root === null) return;
      wantedLibrary = next;
      if (next === library) return;
      // Another list gives each component a new Puck render, so every element is drawn anew, a
      // rich-text editor being typed in too: first the keystrokes it holds reach the document, and
      // the caret is put back after (#2158). The page shown and the selection stay, as Puck keeps
      // both when only its config changes. The last list asked for wins; the same list as the one
      // drawn draws nothing again.
      commands.whenSent(() => {
        if (next !== wantedLibrary || next === library) return;
        takeLibrary(next);
        followPage();
        const doc = canvasDocument() ?? null;
        const typingIn = focusedRichTextId(doc);
        preserveCaret(doc);
        if (typingIn !== null) refocusRichText(doc, typingIn);
        // At once, not batched: the page change that comes with the list (the session sends both
        // together) is handed to Puck next. Puck inserts an element by reading its type's
        // `defaultProps` from the config it last drew, so an element only this list has crashed it
        // when the config came later (C1, #2159).
        flushSync(render);
      });
    },

    setMode(nextMode) {
      frame.setMode(nextMode);
      render();
    },

    setViewOptions: frame.setViewOptions,

    setLooks(looks) {
      // None as no kind's look, never as none at all: each element follows its own kind's look,
      // which a theme's first look would otherwise change for every one of them (#727).
      const next = looks ?? NO_LOOKS;
      // A theme change that leaves its looks as they were draws nothing again.
      if (parts.looks === next) return;
      changeContext({ parts: { ...parts, looks: next } });
      // A look's Colour can be the first section's text colour, which a joined Header takes.
      followJoinedHeader();
      // And a look's background colours a section at the page's end.
      followPageFoot();
    },

    setDarkGrounds(darkGrounds) {
      // A theme change that leaves its dark colours as they were draws nothing again.
      if (sameDarkGrounds(parts.darkGrounds, darkGrounds)) return;
      changeContext({ parts: withParts(parts, { darkGrounds }) });
    },

    setStriped(striped) {
      if ((parts.striped ?? false) === striped) return;
      changeContext({ parts: withParts(parts, { striped }) });
      followPageFoot();
    },

    setItem(next) {
      changeContext({
        parts: withParts(parts, {
          item: next.item,
          emptyItem: next.emptyItem,
          pageAddress: next.pageAddress,
        }),
      });
    },

    setPosts(posts) {
      changeContext({ parts: withParts(parts, { posts }) });
    },

    setDrawings(drawing) {
      changeContext({ parts: withParts(parts, { drawing }) });
      // What one drew may have a heading, or nothing to show.
      followPageHeading();
      followPageFoot();
    },

    setPreviews(previews) {
      // Drawing the page again is only worth it when what it previews changes.
      if (samePreviews(parts.previews ?? {}, previews)) return;
      changeContext({ parts: { ...parts, previews } });
    },

    destroy() {
      // An Undo still waiting for its rich-text edit goes with the canvas.
      commands.dispose();
      const mounted = root;
      const element = host;
      root = null;
      host = null;
      getPuck = null;
      stopEditorListeners?.();
      stopEditorListeners = null;
      scroll.cancel();
      frame.forget();
      // Unmount after the current render: the app destroys the engine from an effect cleanup.
      queueMicrotask(() => {
        mounted?.unmount();
        element?.replaceChildren();
      });
    },
  };
}
