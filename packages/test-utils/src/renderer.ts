/**
 * The renderer's test kit (2.20, B6): fakes of what the editor's renderer talks to, for its tests
 * and those of any package that drives a canvas. The app's own fixtures (an editor session, test
 * registries, a fake preload API, story helpers) are in `apps/desktop/src/renderer/testing/`,
 * since a package can't import the app.
 */
import type {
  CanvasContextMenu,
  CanvasEngine,
  ElementRequest,
  EngineEdit,
  FieldDrag,
  GripPicker,
  HistoryCommand,
  HistoryCommandHandler,
  InsertPoint,
  TextSplit,
  Unsubscribe,
  Viewport,
} from "@webforge/engine";
import type { PageDoc } from "@webforge/model";
import { vi } from "vitest";

/** A {@link CanvasEngine} driven by the test: it records calls and emits what the test says. */
export type FakeEngine = CanvasEngine & {
  edit(edit: Partial<EngineEdit> & Pick<EngineEdit, "kind" | "page">): void;
  /** A click on the canvas; `adding` for a Ctrl/Cmd- or Shift-click (1.31). */
  selectFromCanvas(nodeId: string | null, adding?: boolean): void;
  /** Presses a history key in the canvas; true if the app did something with it. */
  command(command: HistoryCommand): boolean;
  /** Clicks the floating + asking for a section at `at`. */
  requestAdd(at: InsertPoint): void;
  /** Reports the canvas iframe's window (or that it went). */
  showFrame(frameWindow: Window | null): void;
  /** Right-clicks an element on the canvas (1.35). */
  rightClick(menu: CanvasContextMenu): void;
  /** Drags a field's value with a handle on the canvas (1.32). */
  dragField(drag: FieldDrag): void;
  /** Clicks a spacing grip on the canvas, or presses Enter on it: its picker (#1830). */
  pickAtGrip(picker: GripPicker): void;
  /** A request from the selected element's quick actions (F-ED-25). */
  requestFromElement(request: ElementRequest): void;
  /** Alt + Enter in rich text on the canvas: split it. */
  splitText(split: TextSplit): void;
  /** Switches the device view with the canvas's own controls. */
  switchView(viewport: Viewport): void;
  /** The canvas shows the site with its CSS and fonts (#1013); a fake made `unstyled` waits for it. */
  showStyled(): void;
  readonly applied: PageDoc[];
};

function listeners<T>() {
  const set = new Set<(value: T) => void>();
  return {
    add: (listener: (value: T) => void): Unsubscribe => {
      set.add(listener);
      return () => set.delete(listener);
    },
    emit: (value: T) => {
      for (const listener of set) listener(value);
    },
  };
}

/**
 * A fake canvas engine. It shows the site styled at once, as a test seldom cares; one made with
 * `unstyled` waits for {@link FakeEngine.showStyled}, for the editor's cover (#1013).
 */
export function createFakeEngine(options: { readonly unstyled?: boolean } = {}): FakeEngine {
  let styled = options.unstyled !== true;
  const styledEvents = listeners<null>();
  const edits = listeners<EngineEdit>();
  const selections = listeners<{ id: string | null; adding: boolean }>();
  const commands = new Set<HistoryCommandHandler>();
  const adds = listeners<InsertPoint>();
  const frames = listeners<Window | null>();
  const views = listeners<Viewport>();
  const drags = listeners<FieldDrag>();
  const gripPickers = listeners<GripPicker>();
  const elementRequests = listeners<ElementRequest>();
  const textSplits = listeners<TextSplit>();
  const menus = listeners<CanvasContextMenu>();
  const applied: PageDoc[] = [];
  return {
    applied,
    mount: vi.fn(),
    loadPage: vi.fn(),
    applyChange: vi.fn(({ page }) => applied.push(page)),
    onUserEdit: edits.add,
    select: vi.fn(),
    onSelectionChange: (cb) => selections.add(({ id, adding }) => cb(id, adding)),
    showSelected: vi.fn(),
    onHistoryCommand: (handler) => {
      commands.add(handler);
      return () => commands.delete(handler);
    },
    // No rich text is ever held back here.
    whenTextSent: (action) => action(),
    setViewport: vi.fn(),
    onViewportChange: views.add,
    setZoom: vi.fn(),
    onCanvasSize: () => () => undefined,
    setSiteCss: vi.fn(),
    setCustomCss: vi.fn(),
    setThemePreviewCss: vi.fn(),
    setUncompiledCss: vi.fn(),
    setImages: vi.fn(),
    setSettings: vi.fn(),
    setNavigation: vi.fn(),
    setLibrary: vi.fn(),
    setViewOptions: vi.fn(),
    setPreviews: vi.fn(),
    setLooks: vi.fn(),
    setDarkGrounds: vi.fn(),
    setStriped: vi.fn(),
    setOwnMargins: vi.fn(),
    setItem: vi.fn(),
    setPosts: vi.fn(),
    setDrawings: vi.fn(),
    perform: vi.fn(() => true),
    onAddRequest: adds.add,
    onFieldDrag: drags.add,
    onGripPicker: gripPickers.add,
    onElementRequest: elementRequests.add,
    onTextSplit: textSplits.add,
    onContextMenu: menus.add,
    outline: vi.fn(),
    markDrop: vi.fn(),
    addDragSource: vi.fn(() => () => undefined),
    setLinkPicker: vi.fn(),
    setTextRewriter: vi.fn(),
    onFrameWindow: frames.add,
    onStyled: (cb) => {
      if (styled) cb();
      return styledEvents.add(() => cb());
    },
    showStyled: () => {
      styled = true;
      styledEvents.emit(null);
    },
    setMode: vi.fn(),
    destroy: vi.fn(),
    edit: (edit) =>
      edits.emit({ nodeId: null, componentType: null, field: null, selection: null, ...edit }),
    selectFromCanvas: (id, adding = false) => selections.emit({ id, adding }),
    command: (command) => [...commands].some((handler) => handler(command) === true),
    requestAdd: adds.emit,
    showFrame: frames.emit,
    switchView: views.emit,
    dragField: drags.emit,
    pickAtGrip: gripPickers.emit,
    requestFromElement: elementRequests.emit,
    splitText: textSplits.emit,
    rightClick: menus.emit,
  };
}

export { scaledTestTimeout } from "@webforge/test-run";
