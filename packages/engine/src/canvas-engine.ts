import type {
  BoxScope,
  BoxSide,
  EditorMode,
  LayoutDoc,
  NodeDoc,
  PageDoc,
  RichTextLink,
  SharedSectionId,
  SharedSectionsDoc,
  Theme,
} from "@webforge/model";
import type {
  ComponentLibrary,
  EditPreviews,
  RenderContext,
  ResolvedImage,
  SiteBindings,
} from "@webforge/site-components";
import type { ComponentType, ReactNode } from "react";

/** Where a layer dragged in Layers would land (SP-8): before or after element `nodeId`. */
export type DropMark = {
  readonly nodeId: string;
  readonly place: "before" | "after";
  /** The dragged element's name, for the chip at the drop point. */
  readonly name: string;
};

/** The rich-text field being edited on the canvas: its element and the field's name. */
export type RichTextAt = { readonly nodeId: string; readonly field: string };

/**
 * What the app hears of an answer it gave for selected text (#3104): one of the two is called, once,
 * before anything in the text changes.
 */
type AnswerOutcome = {
  /** The answer is sure to go in. The app prepares its undo step here. */
  readonly applying?: () => void;
  /** It isn't going in: the text changed after it was asked for, or its editor has gone. */
  readonly changed?: () => void;
};

/** The link chosen for rich text, or `null` to take the one there away. */
export type LinkAnswer = AnswerOutcome & { readonly link: RichTextLink | null };

/**
 * Asks the app for a link in rich text (F-ED-18), starting from `current`, the link at the caret if
 * there is one, in the field being edited (`at`, when known): resolves to what the person chose, or
 * `undefined` to leave it as it is.
 */
export type LinkPicker = (
  current: RichTextLink | null,
  at: RichTextAt | null,
) => Promise<LinkAnswer | undefined>;

/** How the assistant rewrites text selected in rich text (G25a, #873). */
export type RewriteHow = "friendlier" | "shorter" | "grammar";

/** What the format toolbar asks the app to rewrite: the selected text, as plain text. */
export type RewriteRequest = {
  readonly how: RewriteHow;
  /** Paragraphs, bullets and steps separated by a blank line, a line break as a new line. */
  readonly text: string;
  /** Whether the selection has formatting (bold, a link, a list) that using `answer` would lose. */
  readonly losesFormatting: (answer: string) => boolean;
  /** The rich-text field it's in, when known. */
  readonly at: RichTextAt | null;
};

/** The rewrite the person accepted, for the format toolbar to put in place of the selection. */
export type RewriteAnswer = AnswerOutcome & { readonly text: string };

/**
 * Asks the app to rewrite selected text (G25a, #873): resolves to what the person accepted, which
 * replaces the selection, or `undefined` to leave it as it is.
 */
export type TextRewriter = (request: RewriteRequest) => Promise<RewriteAnswer | undefined>;

/** Desktop · Tablet · Mobile, or a width in pixels. */
export type Viewport = "desktop" | "tablet" | "mobile" | number;

/** The canvas's size and zoom, as the canvas toolbar's readout shows them (1.15). */
export type CanvasSize = {
  /** The width of the page shown, in the page's CSS pixels: the device view's width. */
  readonly width: number;
  /** The height of the part of the page in view, in the page's CSS pixels. */
  readonly height: number;
  /** How the page is scaled on screen: 1 is its real size, 0.5 half of it. */
  readonly zoom: number;
};

/**
 * What the canvas shows besides the page (F-ED-25, the View menu): outlines around every element,
 * an element's margins and padding on hover, element names, and room below the page; and whether
 * the editor is in Advanced mode (F-ED-11), whose grips name a side's px where Simple mode says
 * "Custom" (C4a, #1830). They change only what the canvas shows: never the page, its export or its
 * history.
 */
export type ViewOptions = {
  readonly outlines: boolean;
  readonly spacingOnHover: boolean;
  readonly elementNames: boolean;
  readonly extraBottomSpace: boolean;
  readonly advanced: boolean;
};

/** Stops a subscription. */
export type Unsubscribe = () => void;

/** A document change from outside the engine (undo, redo, jump) to show on the canvas. */
type DocChange = {
  readonly page: PageDoc;
  /** The shared Header and Footer shown around it (F-ED-7); left as they are if left out. */
  readonly layout?: LayoutDoc;
  /** The shared sections its linked copies show (F-ED-23); left as they are if left out. */
  readonly shared?: SharedSectionsDoc;
};

/** What kind of edit the user made on the canvas; drives the undo label (D2). */
export type EngineEditKind =
  | "insert"
  | "move"
  | "remove"
  | "duplicate"
  | "text"
  | "props"
  | "root"
  /** A change the engine made that matches no user action; recorded so nothing drifts. */
  | "page";

/**
 * The whole of an edit that set one field of one element to a plain value (text, number, boolean
 * or `null`), such as a keystroke or a select field. The app can record just this instead of
 * comparing the whole page (ADR 0007).
 */
export type EnginePatch = {
  readonly nodeId: string;
  readonly field: string;
  readonly value: string | number | boolean | null;
};

/**
 * An edit the user made on the canvas. The engine has already applied it to its own view; the app
 * records it in the history and the document store, which then becomes the source of truth.
 */
export type EngineEdit = {
  readonly kind: EngineEditKind;
  /** The element or section that changed, or `null` for the page itself. */
  readonly nodeId: string | null;
  /** Its component type, e.g. "Heading". */
  readonly componentType: string | null;
  /** The changed field for `text` and `props` edits. */
  readonly field: string | null;
  /** The whole page after the edit: its own content, without the shared Header and Footer. */
  readonly page: PageDoc;
  /**
   * True if the edit changed the shared Header or Footer (F-ED-7): it belongs in the site's layout,
   * which every page shows, not in the page. `layout` then holds the layout after the edit.
   */
  readonly shared?: boolean;
  /** The shared Header and Footer after a `shared` edit. */
  readonly layout?: LayoutDoc;
  /**
   * Set when the edit was inside a linked copy (F-ED-23): it changed that copy's shared section,
   * and so every copy of it. `section` is the shared section after the edit; `page` is unchanged.
   */
  readonly sharedSection?: { readonly id: SharedSectionId; readonly section: NodeDoc };
  /** Set when the edit placed another linked copy of this shared section (a copy duplicated). */
  readonly copyOf?: SharedSectionId;
  /** Set when the edit changed nothing but one field of one element to a plain value. */
  readonly patch?: EnginePatch;
  /**
   * For a `text` edit typed on the canvas: the longest pause in ms before or between the keystrokes
   * it holds, timed by the keys themselves. The app splits typing into undo chunks by it, not by
   * when edits arrive, which on a busy computer can be late (#307). Unset if no key was pressed.
   */
  readonly typingPauseMs?: number;
  /**
   * Set on the `text` edit a rewrite the person used makes (#3122), with nothing typed in it: the
   * words are the assistant's, so a mark as an example stays on them.
   */
  readonly rewritten?: true;
  /** The selection after the edit. */
  readonly selection: string | null;
};

/**
 * History commands from the keyboard: undo, redo, and `cancel` (Esc), which cancels a gesture in
 * progress such as a slider drag (U2).
 */
export type HistoryCommand = "undo" | "redo" | "cancel";

/**
 * Runs a history command. Returns true if it did something with it: an Esc that cancelled
 * nothing is left to the rest of the page (closing a menu, deselecting).
 */
export type HistoryCommandHandler = (command: HistoryCommand) => boolean | undefined | undefined;

/**
 * What the user can do to the selected element from the keyboard (1.12): select the element
 * before or after it in the page, move it within its list, duplicate it or delete it.
 */
export type CanvasAction =
  | "selectPrevious"
  | "selectNext"
  /** The element around the selected one (F-ED-27: Mod + ↑); never past the page's sections. */
  | "selectParent"
  /** The selected element's first element inside (Mod + ↓). */
  | "selectChild"
  /** The selected element's neighbours in its own list (Mod + ← / →), stopping at its ends. */
  | "selectPreviousSibling"
  | "selectNextSibling"
  /** Starts editing the selected element's text, the caret at its end (Enter). */
  | "editText"
  /** Empties the selected element's text and starts editing it (Backspace): one text step. */
  | "clearText"
  | "moveUp"
  | "moveDown"
  | "duplicate"
  | "delete";

/**
 * A drag on the canvas that sets one field of one element, such as a spacing handle (1.32). From
 * `start` to `commit` it is one change; `cancel` (Esc) puts the value from before back.
 */
export type FieldDrag = {
  readonly phase: "start" | "update" | "commit" | "cancel";
  /** The element, as the canvas shows it. */
  readonly nodeId: string;
  readonly field: string;
  /**
   * The field's value for the device the canvas shows, as the Edit panel sets it: at `start` and
   * `cancel` the value from before, at `update` and `commit` the value the drag sets.
   */
  readonly value: unknown;
};

/**
 * What the selected element's quick actions ask the app to do (F-ED-25), since the app owns it:
 * hide or show the element (as Layers does), open the image picker for its image (*Edit* on an
 * element with an image and no text), or open *Style this ‹kind›…* for it (3.13a).
 */
export type ElementRequest = {
  readonly kind: "toggleHidden" | "pickImage" | "style";
  readonly nodeId: string;
};

/**
 * Alt + Enter in rich text being edited (F-ED-27): the element splits in two at the caret, as one
 * step the app records. `before` stays in field `field` of element `nodeId`; `after` goes into a
 * copy of it placed just after it. Both are rich-text HTML.
 */
export type TextSplit = {
  /** The element, as the canvas shows it. */
  readonly nodeId: string;
  readonly field: string;
  readonly before: string;
  readonly after: string;
};

/** A right-click on an element of the canvas (1.35), at its point in the editor window. */
export type CanvasContextMenu = {
  /** The element, as the canvas shows it. */
  readonly nodeId: string;
  readonly x: number;
  readonly y: number;
};

/**
 * A spacing grip asks for its picker (#1830): pressed and let go without a drag, or Enter or Space
 * on it. The app shows the sizes at the point, in the editor window, and records what is chosen as
 * one step, as a drag is.
 */
export type GripPicker = {
  /** The element, as the canvas shows it. */
  readonly nodeId: string;
  /** The box field (its padding or its margin) and the side whose grip it is. */
  readonly field: string;
  readonly side: BoxSide;
  /** The field's label ("Space inside") and the sides it has. */
  readonly label: string;
  readonly sides: readonly BoxSide[];
  /**
   * The sides the keys held chose, as for a drag: this side; with Shift the side across too; with
   * Ctrl/Cmd+Shift every side the field has.
   */
  readonly scope: BoxScope;
  /** The field's value for the device the canvas shows, as the Edit panel sets it. */
  readonly value: unknown;
  /**
   * The grip's box in the editor window, its top left corner and its size: the picker opens beside
   * it, on the grip's side of the element, and never over it.
   */
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Puts the keyboard's focus back on the grip, in the canvas's frame, as the picker closes. */
  readonly focusGrip: () => void;
};

/** Where the floating + asks to add a section: a position in the page's top-level list. */
export type InsertPoint = { readonly index: number };

/** Options of {@link CanvasEngine.mount}. */
type MountOptions = {
  readonly library: ComponentLibrary;
  readonly theme: Theme;
  /**
   * Keeps an error inside the canvas (R3): it wraps everything the canvas draws, and shows its own
   * fallback instead after an error, so the rest of the editor keeps working. Without one, an
   * error takes the canvas down. When the boundary tries again, the canvas shows the current page.
   */
  readonly errorBoundary?: ComponentType<{ readonly children: ReactNode }>;
  /** Told about each error in the canvas: caught by `errorBoundary` (`caught`), or not. */
  readonly onError?: (error: unknown, caught: boolean) => void;
};

/**
 * The canvas: shows one page, lets the user arrange and edit it, and reports every edit. Webforge
 * owns the document and its history; the engine never keeps its own undo stack (decision C6,
 * architecture §6). Puck is one implementation; an own canvas would be another.
 */
export interface CanvasEngine {
  mount(el: HTMLElement, opts: MountOptions): void;
  /**
   * Shows `page` with the shared Header and Footer around it, and its linked copies as the shared
   * sections in `shared` (F-ED-23; none if left out).
   */
  loadPage(page: PageDoc, layout: LayoutDoc, shared?: SharedSectionsDoc): void;
  /**
   * Shows a change made outside the engine, e.g. by undo. Keeps the selection if it still exists.
   *
   * Called while an {@link onUserEdit} listener runs, it is that edit's echo: the canvas shows it
   * already, so it shows nothing new, whatever the change holds. That makes the echo contract
   * (A24): the change must be the edit's result unchanged, but for the edited text's mark as an
   * example, which goes (#1228). A development or test build throws when
   * it isn't. Any other change, at any other time, is shown as it is.
   */
  applyChange(change: DocChange): void;
  /**
   * Calls `cb` with each edit made on the canvas, which shows it already. The app owns the document
   * (C6): `cb` takes the edit over at once and unchanged, recording `edit.page` (with its `layout`
   * and `sharedSection`) as it is, and hands the result back through {@link applyChange} before it
   * returns. Where an edit can't be taken over as it is (refused, or waiting for an answer), `cb`
   * records nothing and later hands back the document as it is then, which the canvas shows.
   */
  onUserEdit(cb: (edit: EngineEdit) => void): Unsubscribe;
  select(nodeId: string | null): void;
  /**
   * Outlines element `nodeId` on the canvas as a hovered element is, with its name chip (SP-10),
   * or none (`null`): for a pointer over something outside the canvas that names it, such as a
   * breadcrumb (1.30) or a Layers row.
   */
  outline(nodeId: string | null): void;
  /**
   * Marks where a layer dragged in Layers would land (SP-8): a line in the accent along the edge of
   * the element it would go before or after, with the dragged element's chip; `null` for none.
   */
  markDrop(mark: DropMark | null): void;
  /**
   * The selection changed on the canvas. `adding` for a Ctrl/Cmd- or Shift-click (1.31): it adds
   * `nodeId` to the selection, or takes it out if it is in it already; the app keeps the set.
   */
  onSelectionChange(cb: (nodeId: string | null, adding: boolean) => void): Unsubscribe;
  /**
   * The other selected elements, while several are (1.31): outlined as the selected one is, and
   * the selected one's quick actions give way to the Edit menu's, which act on all. None: `[]`.
   */
  showSelected(others: readonly string[]): void;
  /** Undo/redo shortcuts and Esc pressed inside the canvas (U4). */
  onHistoryCommand(cb: HistoryCommandHandler): Unsubscribe;
  /**
   * Runs `action` once the rich text being typed has all reached the document, as Undo and
   * Alt + Enter wait for it (#146): the editor holds the last keystrokes back for a moment, and a
   * save mustn't miss them (#2430). At once when none is held, and at most
   * `RICH_TEXT_FLUSH_TIMEOUT_MS` later if they don't arrive.
   */
  whenTextSent(action: () => void): void;
  setViewport(v: Viewport): void;
  /**
   * The user switched the canvas to another device view with the canvas's own controls. A view
   * change is not a history step (U6). Not called for {@link setViewport}.
   */
  onViewportChange(cb: (viewport: Viewport) => void): Unsubscribe;
  /**
   * Scales the canvas (1.15): a factor (1 is real size), or `"fit"` to fit the device view's width
   * into the space the canvas has. The canvas starts fitted, and fits again whenever that space or
   * the view changes. Before the canvas is ready, this does nothing.
   *
   * Shaped by Puck (ADR 0004, R8): its canvas zooms in its own store, reached through our patch
   * (`puck-dom.ts`); another engine would scale its own canvas.
   */
  setZoom(zoom: number | "fit"): void;
  /** Reports the canvas's size and zoom now, if known, and whenever any of them changes. */
  onCanvasSize(cb: (size: CanvasSize) => void): Unsubscribe;
  /**
   * Styles the canvas with the site's own compiled CSS and the classes exported pages put on
   * `<body>`, so the page looks as it will when exported (1.12). Replaces the previous styles.
   */
  setSiteCss(css: string, bodyClass: string): void;
  /**
   * Styles the canvas with the site's own `custom.css` too (F-ED-15, 6.8), after its compiled CSS,
   * as the export links it. Replaces the previous one; an empty string shows none.
   */
  setCustomCss(css: string): void;
  /**
   * Shows a theme being chosen (5.30, OL-18): `css`, the theme's values as `themeValuesCss` writes
   * them, over the site's compiled CSS with no compile, as a colour is dragged in a picker; before
   * `custom.css`. An empty string ends it, showing the site's CSS alone.
   */
  setThemePreviewCss(css: string): void;
  /**
   * Shows rules the site's compiled CSS doesn't have yet (#1944), such as a side's new px size,
   * right after it, until the CSS compiled with them is shown: so the change shows at once. Before
   * a theme preview and `custom.css`; an empty string shows none.
   */
  setUncompiledCss(css: string): void;
  /**
   * Shows the site's Media images on the canvas (1.16): `image` turns a placed image's media id
   * into an image to show, or `null`; `emptyImage` is what an Image element without its image shows
   * instead (2.9, a hint). Called again when Media changes; the elements whose image changed draw
   * again (#727).
   */
  setImages(
    image: (mediaId: string) => ResolvedImage | null,
    emptyImage?: RenderContext["emptyImage"],
  ): void;
  /**
   * Lets the app pick links in rich text (F-ED-3, F-ED-18): the format toolbar's Link button calls
   * `picker` with the link at the caret, if any, and sets what it resolves to on the selected text
   * (`null` removes the link, `undefined` leaves it). Without a picker the toolbar has no Link
   * button.
   */
  setLinkPicker(picker: LinkPicker | null): void;
  /**
   * Lets the app rewrite selected rich text with the assistant (G25a, #873): the format toolbar's
   * Rewrite menu calls `rewriter` with the selection, and puts what it resolves to in its place, if
   * the text there hasn't changed meanwhile. Without a rewriter the toolbar has no Rewrite menu.
   */
  setTextRewriter(rewriter: TextRewriter | null): void;
  /**
   * Shows the site's Site Settings on the canvas (1.17, 2.8): the values elements are bound to,
   * what an empty one shows instead (a hint), and the opening hours. Called again when Site
   * Settings change; the elements that read a value that changed draw again (#727).
   */
  setSettings(bindings: SiteBindings): void;
  /**
   * Shows the site's navigation menu in the Header on the canvas (1.21), as the export draws it,
   * and `pageLinks`, a link to each page, which a Footer's Menu links can add (HF-8). Called again
   * when the menu, the pages or the page shown change; what shows them draws again.
   */
  setNavigation(
    navigation: RenderContext["navigation"],
    pageLinks?: RenderContext["pageLinks"],
  ): void;
  setMode(mode: EditorMode): void;
  /**
   * Draws the canvas with `library`'s components from now on (#2158): the site's list, which
   * changes as its own components do (ADR 0028). The page shown and the selection stay; the same
   * list as before draws nothing again. Before {@link mount}, nothing.
   */
  setLibrary(library: ComponentLibrary): void;
  /** Shows the View menu's options on the canvas (F-ED-25); none until called. */
  setViewOptions(options: ViewOptions): void;
  /**
   * Shows the edit-only previews on the canvas (UX-26): the Header's small-screen menu open, for
   * one. View state, never an undo step (U6), and never in the export. None until called; the
   * elements that show a preview draw again.
   */
  setPreviews(previews: EditPreviews): void;
  /**
   * Draws each element with its kind's look from the theme (3.12, CT-1) under what it sets itself,
   * as the export does. Called again when the theme's looks change; the elements of a kind whose
   * look changed draw again (#727).
   */
  setLooks(looks: RenderContext["looks"]): void;
  /**
   * Draws the Header with Site Settings' logo for dark backgrounds on the theme's dark colours
   * (HH-2), as the export does: called again when the theme changes, with `darkGroundsOf` from
   * `@webforge/themes`. The Header draws again only when they change.
   */
  setDarkGrounds(darkGrounds: RenderContext["darkGrounds"]): void;
  /**
   * Whether the theme stripes the page (2.13d), which decides what is coloured at a short page's
   * end (#2809): called again when the theme changes, with `isStriped` from `@webforge/themes`.
   */
  setStriped(striped: boolean): void;
  /**
   * Whether the site's own code sets margins, which leaves a short page's end as it falls (#2809):
   * called again when the code changes, with `codeSetsMargins` from `@webforge/site-components`.
   * All of its code, as in the export, though the canvas shows only its `custom.css`.
   */
  setOwnMargins(ownMargins: boolean): void;
  /**
   * Shows the fields of the post shown (6.10a, ADR 0025) in its Blog's design's bound elements,
   * and what an empty one shows instead (a hint), with its address on the web when the site has
   * one (Share buttons', 6.17b). Called with none on a page that isn't an item, and again when the
   * page shown, its fields or its address change; what reads them draws again (#727).
   */
  setItem(item: Pick<RenderContext, "item" | "emptyItem" | "pageAddress">): void;
  /**
   * Shows the site's posts in Latest posts sections (6.10b), as they are on the site, drafts too.
   * Called with none while the site has no Blog, and again when its posts change.
   */
  setPosts(posts: RenderContext["posts"]): void;
  /**
   * Shows what the site's own components drew (C4, ADR 0028), by element: their code never runs in
   * the canvas, which cleans each drawing's HTML as it writes it, and says in the element's place
   * why one has nothing to show. Called again as drawings arrive, with another function; only the
   * elements whose drawing changed draw again.
   */
  setDrawings(drawing: RenderContext["drawing"]): void;
  /**
   * Does `action` to the selected element. Edits are reported through {@link onUserEdit} as one
   * step each, like the same action done with the mouse. Returns false if there is nothing to do:
   * no selection, the end of the list, or an action Content mode doesn't allow.
   *
   * Shaped by Puck (ADR 0004, R8): the actions are those Puck's own selection and dispatch can do
   * (`selected-actions.ts`); another engine would map them onto its own.
   */
  perform(action: CanvasAction): boolean;
  /**
   * The user drags a field's value on the canvas (1.32): the app records each drag as one history
   * step, and the canvas shows each value as the document changes.
   */
  onFieldDrag(cb: (drag: FieldDrag) => void): Unsubscribe;
  /**
   * A spacing grip asks for its picker (#1830): the app shows the sizes there, and sets the one
   * chosen as one history step.
   */
  onGripPicker(cb: (picker: GripPicker) => void): Unsubscribe;
  /** The selected element's quick actions ask for something only the app can do (F-ED-25). */
  onElementRequest(cb: (request: ElementRequest) => void): Unsubscribe;
  /** Rich text being edited is split in two at the caret (Alt + Enter, F-ED-27). */
  onTextSplit(cb: (split: TextSplit) => void): Unsubscribe;
  /**
   * The element menu was asked for on the canvas (1.35): a right-click on an element, or Shift+F10
   * or the menu key for the selected one. The app selects it and shows its menu there. Not in
   * Content mode, nor in text being edited, where the browser's own menu opens (its spelling
   * suggestions among it).
   */
  onContextMenu(cb: (menu: CanvasContextMenu) => void): Unsubscribe;
  /** The floating + between sections was clicked; the app decides what to add there. */
  onAddRequest(cb: (at: InsertPoint) => void): Unsubscribe;
  /**
   * Makes `element`, outside the canvas (an Add panel item, 1.13), drag a new `componentType` onto
   * it, with the canvas's drop indicators and only where that element may go (F-ED-1). The drop is
   * reported through {@link onUserEdit} as one `insert` edit that selects the new element. The
   * engine fills `element` with a see-through handle, so give it `position: relative`; clicks still
   * reach the element, though a click doesn't focus it (Puck's handle prevents the mouse-down). The
   * handle can't be focused or seen by screen readers: the element keeps its own keyboard use.
   * Until the returned call, which removes the handle.
   *
   * Shaped by Puck (ADR 0004, R8): a drag into Puck must start from one of its drawer items, which
   * the handle is (`drag-sources.tsx`); another engine could take the element's own drag events.
   */
  addDragSource(element: HTMLElement, componentType: string): Unsubscribe;
  /**
   * The canvas iframe's window whenever it changes (`null` when it goes), so the app can handle its
   * keyboard shortcuts there too.
   *
   * Shaped by Puck (ADR 0004, R8): Puck draws the page in an iframe of its own; an engine without
   * one would never call `cb`.
   */
  onFrameWindow(cb: (frameWindow: Window | null) => void): Unsubscribe;
  /**
   * Calls `cb` once the canvas shows the site with its CSS and the fonts it uses (#1013), and each
   * time a new canvas document does; at once if it already has. Until then the canvas shows the
   * page's markup unstyled, which the editor covers.
   */
  onStyled(cb: () => void): Unsubscribe;
  destroy(): void;
}
