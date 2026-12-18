import {
  ResizableHandle,
  type ResizableLayout,
  ResizablePanel,
  ResizablePanelGroup,
  type ResizablePanelGroupHandle,
  type ResizablePanelHandle,
} from "@webforge/editor-ui";
import { t } from "@webforge/i18n";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Preferences } from "../../shared/ipc-contract.js";
import { CanvasErrorBoundary } from "./CanvasErrorBoundary.js";
import {
  COLLAPSED_BELOW_PX,
  ColumnFolds,
  SIDE_DEFAULT_WIDTH,
  SIDE_MIN_PX,
  type Side,
  STRIP_PX,
  sideToFold,
  startsLeftCollapsed,
} from "./narrow-window.js";
import type { PanelControls } from "./panel-commands.js";
import { usePanelRegistry, usePanels } from "./panel-context.js";
import {
  AREAS,
  AreaButton,
  areaButton,
  PanelStrip,
  PanelTabs,
  RefocusContext,
  SLOTS,
} from "./panel-tabs.js";
import { type PanelSlot, panelsInSlot } from "./panels.js";
import { REGION_ATTRIBUTE } from "./regions.js";

/** The panel groups whose sizes are remembered, by id. */
export const PANEL_GROUPS = {
  columns: "shell.columns",
  center: "shell.center",
  /** The left column's tabs over its lower pane (ADR 0011). */
  left: "shell.left",
} as const;

/** Whether a side column's remembered size (a percentage of the window's width) is its strip. */
function savedCollapsed(size: number | undefined): boolean {
  return size !== undefined && (size / 100) * window.innerWidth < COLLAPSED_BELOW_PX;
}

/**
 * The default layout: 300 px side columns, the drawer closed. 300 px fits the Edit panel's fields
 * (#1007: a Hero's needed 278 px, and colour names were cut at 240). A saved layout keeps its own.
 * Side columns stay between 200 and 360 px and the canvas keeps at least 40% of the width, so it
 * is never squeezed to an unusable zoom (ADR 0008).
 */
const DEFAULTS = {
  sideWidth: SIDE_DEFAULT_WIDTH,
  sideMin: `${SIDE_MIN_PX}px`,
  sideMax: "360px",
  centerMin: "40%",
  // A third of the space under the canvas toolbar, and never less than READABLE_DRAWER_PX (#1164).
  drawer: "33%",
  // The left column's lower pane (Layers) keeps between 15% and 85% of its height (ADR 0011).
  lowerMin: "15%",
  lowerMax: "85%",
} as const;

/** The left column's tabs over its lower pane (Layers): UI1's 60/40 (ADR 0011). */
const LEFT_SPLIT = { tabs: 60, lower: 40 } as const;

/** Props of {@link ShellLayout}. */
export type ShellLayoutProps = {
  /** The canvas: the middle of the window. */
  readonly center: ReactNode;
  /** Remembered sizes, by panel group id (preferences). */
  readonly layout: Preferences["panelLayout"];
  /** Called after the person resizes, collapses or resets a group. */
  readonly onLayoutChange: (groupId: string, layout: ResizableLayout) => void;
  readonly editorLevel: Preferences["editorLevel"];
  /** The panel commands' way to the columns and the bottom panel (#2007): attached while drawn. */
  readonly controls: PanelControls;
};

/** Shows a collapsed panel at its last size (or `size`), hides an open one. */
function toggle(panel: ResizablePanelHandle | null, size: string): void {
  if (panel === null) {
    return;
  }
  if (!panel.isCollapsed()) {
    panel.collapse();
    return;
  }
  panel.expand();
  if (panel.isCollapsed()) {
    panel.resize(size);
  }
}

/**
 * The fewest pixels the drawer opens at (#1164): its tabs, a summary and at least three of Site
 * Check's findings, at 960 × 600 too.
 */
const READABLE_DRAWER_PX = 272;

/**
 * An open drawer at a height it can be read at (#1164). Opened for the first time, the library gave
 * it its smallest size, 10%: 73 px at 1366 × 768, its tabs and one line. Under
 * {@link READABLE_DRAWER_PX} it grows to a third of the space, or to that, if more.
 */
function readable(drawer: ResizablePanelHandle | null): void {
  if (drawer === null || drawer.isCollapsed()) return;
  if (drawer.getSize().inPixels >= READABLE_DRAWER_PX) return;
  drawer.resize(DEFAULTS.drawer);
  if (drawer.getSize().inPixels < READABLE_DRAWER_PX) drawer.resize(READABLE_DRAWER_PX);
}

/** Shows the drawer, or hides it, as {@link toggle} does: shown, at a height to read at. */
function toggleDrawer(drawer: ResizablePanelHandle | null): void {
  toggle(drawer, DEFAULTS.drawer);
  readable(drawer);
}

/**
 * The window below the title bar (UI1): left and right columns of tabbed panels around the
 * canvas, a bottom drawer under it, resizable splitters (also with the arrow keys) and
 * collapsible columns. Each column shows one panel at a time, as tabs (ADR 0008). Sizes are
 * remembered per person, and Reset Panels restores the defaults.
 * Areas fill the slots with `registerPanel`; a column shows once one of its slots has a panel, so
 * the canvas isn't squeezed by empty columns while Phase 1 fills them.
 */
export function ShellLayout({
  center,
  layout,
  onLayoutChange,
  editorLevel,
  controls,
}: ShellLayoutProps) {
  const drawer = useRef<ResizablePanelHandle | null>(null);
  const leftSplit = useRef<ResizablePanelGroupHandle | null>(null);
  /**
   * When the person last asked for a layout change through a command (toggle, Reset Panels).
   * Only their own changes are saved: the library also reports automatic ones, such as the first
   * layout or a column appearing when an area adds its first panel.
   */
  const commandAt = useRef(Number.NEGATIVE_INFINITY);
  const panelRegistry = usePanelRegistry();
  const panels = usePanels();
  const hasPanels = (slots: readonly PanelSlot[]) =>
    slots.some((slot) => panelsInSlot(panels, slot, editorLevel).length > 0);
  const showLeft = hasPanels(AREAS.left);
  const showRight = hasPanels(AREAS.right);
  // Layers, under the left column's tabs (ADR 0011).
  const showLower = hasPanels(SLOTS.leftLower);
  // Which side columns are collapsed to their strip, from the sizes the library reports: at first
  // the remembered ones, so a column left collapsed starts as its strip.
  // A first open in a narrow window starts with the left column as its strip (#1166), and so does
  // one with a saved layout of both columns open, for the window only (#1742): the layout it
  // starts with folds the left to its strip, giving its width to the canvas, and the saved one is
  // left as it is.
  // The window's width as it starts, which the start's fold and the resize listener both go by.
  const [startWidth] = useState(() => window.innerWidth);
  const [startFold] = useState(() => {
    const saved = layout[PANEL_GROUPS.columns];
    if (saved?.["left"] === undefined || saved["right"] === undefined) return undefined;
    const side = sideToFold(startWidth, {
      left: !savedCollapsed(saved["left"]),
      right: !savedCollapsed(saved["right"]),
    });
    if (side === undefined) return undefined;
    const strip = (STRIP_PX / startWidth) * 100;
    const folded: ResizableLayout = {
      ...saved,
      [side]: strip,
      center: (saved["center"] ?? 0) + (saved[side] ?? 0) - strip,
    };
    return { side, saved, folded };
  });
  const [leftStartsCollapsed] = useState(
    () =>
      startFold?.side === "left" ||
      startsLeftCollapsed(startWidth, layout[PANEL_GROUPS.columns] !== undefined),
  );
  const [collapsed, setCollapsed] = useState(() => ({
    left: leftStartsCollapsed || savedCollapsed(layout[PANEL_GROUPS.columns]?.left),
    right: savedCollapsed(layout[PANEL_GROUPS.columns]?.right),
  }));
  // Whether the bottom panel is shown, for the Panels menu's checkbox (#1195) and its bar (#1412):
  // as it was left, so a window opened with it open doesn't draw the bar for a frame.
  const [drawerShown, setDrawerShown] = useState(
    () => (layout[PANEL_GROUPS.center]?.["drawer"] ?? 0) > 0,
  );
  const refocus = useRef<string | null>(null);
  const refocusAfter = (target: string) => {
    refocus.current = target;
  };
  // What {@link RefocusContext} names, once its part has folded or opened: the button that undoes
  // the one just pressed (#1412), or the tab of the panel a strip's button opened (#1742).
  // biome-ignore lint/correctness/useExhaustiveDependencies: run when a part folds or opens.
  useEffect(() => {
    const target = refocus.current;
    if (target === null) return;
    const button = document.querySelector<HTMLElement>(target);
    if (button === null || button.closest("[hidden]") !== null) return;
    refocus.current = null;
    button.focus();
  }, [collapsed.left, collapsed.right, drawerShown]);
  // Which columns the app folded for the window, not the person, and how they open again (#1742).
  const [folds] = useState(
    () =>
      new ColumnFolds({
        windowWidth: startWidth,
        leftStartsFolded: leftStartsCollapsed,
        folded:
          startFold === undefined
            ? undefined
            : { side: startFold.side, width: `${startFold.saved[startFold.side]}%` },
      }),
  );
  const followCollapsed = (side: Side) => (size: { readonly inPixels: number }) => {
    const next = folds.sized(side, size.inPixels);
    setCollapsed((current) => (current[side] === next ? current : { ...current, [side]: next }));
  };
  const leftSection = useRef<HTMLElement>(null);
  const rightSection = useRef<HTMLElement>(null);

  // A window made narrow with both columns open folds one, and opens it again once wide (#1742).
  // Only as it crosses the line, with some leeway ({@link ColumnFolds.resized}): a column the person
  // opens in a narrow window stays open, and a window dragged across the line doesn't flap. What it
  // does isn't saved ({@link ColumnFolds.toSave}). Checked once at once too, for a window resized
  // between the first render, whose width the start went by, and this.
  useEffect(() => {
    const sections = { left: leftSection, right: rightSection };
    const onResize = () => {
      // What the window's resize does to the columns is the window's, not a command's just before
      // it, so it isn't saved as the person's (#1742).
      commandAt.current = Number.NEGATIVE_INFINITY;
      folds.resized(window.innerWidth, (side) => {
        // The keyboard's focus in it goes to the strip's button that opens it, never to the page.
        if (sections[side].current?.contains(document.activeElement) === true) {
          refocus.current = areaButton(`${side}-show`);
        }
      });
    };
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [folds]);

  // What the panel commands do (#2007), each marked as the person's own change.
  useEffect(
    () =>
      controls.attach({
        toggle: (side) => {
          commandAt.current = performance.now();
          if (side !== "drawer") {
            folds.toggle(side, window.innerWidth);
            return;
          }
          toggleDrawer(drawer.current);
          // Shown or hidden now, not when its size is next observed, as when one of its panels
          // is asked for: what's in it can be focused or read at once.
          const shown = drawer.current?.isCollapsed() === false;
          flushSync(() => setDrawerShown(shown));
        },
        reset: () => {
          commandAt.current = performance.now();
          for (const column of [folds.column("left"), folds.column("right")]) {
            column?.expand();
            column?.resize(DEFAULTS.sideWidth);
          }
          drawer.current?.collapse();
          leftSplit.current?.setLayout(LEFT_SPLIT);
        },
      }),
    [controls, folds],
  );

  // What the Panels menu ticks, each column and the bottom panel shown or not (#1195), and which
  // columns have panels to show.
  useEffect(() => {
    controls.show({
      shown: { left: !collapsed.left, right: !collapsed.right, drawer: drawerShown },
      filled: { left: showLeft, right: showRight },
    });
  }, [controls, collapsed, drawerShown, showLeft, showRight]);

  // A panel asked for is shown even if its column is collapsed.
  useEffect(
    () =>
      panelRegistry.onShow((id) => {
        for (const [side, column] of [
          ["left", folds.column("left")],
          ["right", folds.column("right")],
          ["drawer", drawer.current],
        ] as const) {
          const holds = AREAS[side].some((slot) =>
            panelsInSlot(panelRegistry.list(), slot, editorLevel).some((panel) => panel.id === id),
          );
          if (holds && column?.isCollapsed() === true) {
            // A side column shown in a narrow window folds the other first (#1166).
            if (side === "drawer") {
              toggle(column, DEFAULTS.drawer);
              // Shown now, not when its size is next observed: a panel that takes the focus as
              // it's shown, as Find and Replace does, can't focus inside a `hidden` section.
              flushSync(() => setDrawerShown(true));
            } else {
              folds.open(side, window.innerWidth);
            }
          }
          // The drawer at a height to read at, however small it was left (#1164).
          if (holds && side === "drawer") readable(column);
        }
      }),
    [panelRegistry, editorLevel, folds],
  );

  // A remembered layout only fits while the same columns are shown; when a column appears later,
  // the library applies the matching layout then.
  const columnIds = [showLeft && "left", "center", showRight && "right"].filter(
    (id): id is string => id !== false,
  );
  // The saved layout, or, while it's the one the window started with, the one it started with.
  const savedColumns =
    startFold !== undefined && layout[PANEL_GROUPS.columns] === startFold.saved
      ? startFold.folded
      : layout[PANEL_GROUPS.columns];
  const columnsLayout =
    savedColumns !== undefined &&
    Object.keys(savedColumns).length === columnIds.length &&
    columnIds.every((id) => id in savedColumns)
      ? savedColumns
      : undefined;

  /**
   * Saves a group's sizes when the person changed them (dragging, the arrow keys or a command),
   * unless they're what was saved already.
   */
  const remember =
    (groupId: string) =>
    (
      current: ResizableLayout,
      meta: {
        readonly isUserInteraction: boolean;
        readonly requestedLayout?: ResizableLayout | undefined;
      },
    ) => {
      const byPerson = meta.isUserInteraction || performance.now() - commandAt.current < 1_000;
      if (!byPerson) {
        return;
      }
      const saved = layout[groupId];
      const asked = meta.requestedLayout ?? current;
      // The columns the app folded for the window are saved as the person left them (#1742).
      const next =
        groupId === PANEL_GROUPS.columns ? folds.toSave(asked, saved, window.innerWidth) : asked;
      const same =
        saved !== undefined &&
        Object.keys(next).length === Object.keys(saved).length &&
        Object.entries(next).every(([id, size]) => Math.abs((saved[id] ?? -1) - size) < 0.01);
      if (!same) {
        onLayoutChange(groupId, next);
      }
    };

  return (
    <RefocusContext value={refocusAfter}>
      <ResizablePanelGroup
        id={PANEL_GROUPS.columns}
        orientation="horizontal"
        className="bg-panel-group"
        {...(columnsLayout === undefined ? {} : { defaultLayout: columnsLayout })}
        onLayoutChanged={remember(PANEL_GROUPS.columns)}
      >
        {showLeft && (
          <>
            <ResizablePanel
              id="left"
              panelRef={folds.attach.left}
              defaultSize={leftStartsCollapsed ? `${STRIP_PX}px` : DEFAULTS.sideWidth}
              minSize={DEFAULTS.sideMin}
              maxSize={DEFAULTS.sideMax}
              collapsible
              collapsedSize={`${STRIP_PX}px`}
              onResize={followCollapsed("left")}
              groupResizeBehavior="preserve-pixel-size"
            >
              {/* Kept while collapsed, so the panel chosen and the panels asked for are kept too. */}
              <section
                ref={leftSection}
                aria-label={t("panels.left")}
                {...{ [REGION_ATTRIBUTE]: "" }}
                className="h-full"
                hidden={collapsed.left}
              >
                {showLower ? (
                  // The tabs over the lower pane, both shown at once (ADR 0011).
                  <ResizablePanelGroup
                    id={PANEL_GROUPS.left}
                    groupRef={leftSplit}
                    orientation="vertical"
                    defaultLayout={layout[PANEL_GROUPS.left] ?? LEFT_SPLIT}
                    onLayoutChanged={remember(PANEL_GROUPS.left)}
                  >
                    <ResizablePanel id="tabs" minSize={DEFAULTS.lowerMin}>
                      <PanelTabs
                        slots={SLOTS.left}
                        editorLevel={editorLevel}
                        iconTabs
                        end={<AreaButton area="left" action="hide" />}
                      />
                    </ResizablePanel>
                    <ResizableHandle aria-label={t("panels.resizeLower")} />
                    <ResizablePanel
                      id="lower"
                      minSize={DEFAULTS.lowerMin}
                      maxSize={DEFAULTS.lowerMax}
                    >
                      <PanelTabs slots={SLOTS.leftLower} editorLevel={editorLevel} />
                    </ResizablePanel>
                  </ResizablePanelGroup>
                ) : (
                  <PanelTabs
                    slots={SLOTS.left}
                    editorLevel={editorLevel}
                    iconTabs
                    end={<AreaButton area="left" action="hide" />}
                  />
                )}
              </section>
              {collapsed.left ? (
                <PanelStrip
                  side="left"
                  editorLevel={editorLevel}
                  label={t("panels.leftCollapsed")}
                />
              ) : null}
            </ResizablePanel>
            <ResizableHandle aria-label={t("panels.resizeLeft")} />
          </>
        )}
        <ResizablePanel id="center" minSize={DEFAULTS.centerMin} className="flex flex-col">
          <ResizablePanelGroup
            id={PANEL_GROUPS.center}
            orientation="vertical"
            className="min-h-0 flex-1"
            {...(layout[PANEL_GROUPS.center] === undefined
              ? { defaultLayout: { canvas: 100, drawer: 0 } }
              : { defaultLayout: layout[PANEL_GROUPS.center] })}
            onLayoutChanged={remember(PANEL_GROUPS.center)}
          >
            <ResizablePanel id="canvas" minSize="30%" className="canvas-backdrop">
              <CanvasErrorBoundary>{center}</CanvasErrorBoundary>
            </ResizablePanel>
            <ResizableHandle aria-label={t("panels.resizeDrawer")} />
            <ResizablePanel
              id="drawer"
              panelRef={drawer}
              minSize="10%"
              maxSize="60%"
              collapsible
              onResize={(size) => setDrawerShown(size.inPixels > 0)}
            >
              {/* Kept while collapsed, as the side columns are, its bar standing in for it. */}
              <section
                aria-label={t("panels.drawer")}
                {...{ [REGION_ATTRIBUTE]: "" }}
                className="h-full"
                hidden={!drawerShown}
              >
                <PanelTabs
                  slots={SLOTS.drawer}
                  editorLevel={editorLevel}
                  end={<AreaButton area="drawer" action="hide" />}
                />
              </section>
            </ResizablePanel>
          </ResizablePanelGroup>
          {drawerShown ? null : (
            // Where the collapsed bottom panel was, the button that opens it (#1412): 32 px the
            // canvas can spare, as the side columns keep a strip.
            <nav
              aria-label={t("panels.drawerCollapsed")}
              {...{ [REGION_ATTRIBUTE]: "" }}
              className="flex h-8 shrink-0 items-center justify-end border-t border-border bg-panel px-1"
            >
              <AreaButton area="drawer" action="show" />
            </nav>
          )}
        </ResizablePanel>
        {showRight && (
          <>
            <ResizableHandle aria-label={t("panels.resizeRight")} />
            <ResizablePanel
              id="right"
              panelRef={folds.attach.right}
              defaultSize={DEFAULTS.sideWidth}
              minSize={DEFAULTS.sideMin}
              maxSize={DEFAULTS.sideMax}
              collapsible
              collapsedSize={`${STRIP_PX}px`}
              onResize={followCollapsed("right")}
              groupResizeBehavior="preserve-pixel-size"
            >
              {/* Kept while collapsed, so the panel chosen and the panels asked for are kept too. */}
              <section
                ref={rightSection}
                aria-label={t("panels.right")}
                {...{ [REGION_ATTRIBUTE]: "" }}
                className="h-full"
                hidden={collapsed.right}
              >
                <PanelTabs
                  slots={SLOTS.right}
                  editorLevel={editorLevel}
                  iconTabs="when-narrow"
                  start={<AreaButton area="right" action="hide" />}
                />
              </section>
              {collapsed.right ? (
                <PanelStrip
                  side="right"
                  editorLevel={editorLevel}
                  label={t("panels.rightCollapsed")}
                />
              ) : null}
            </ResizablePanel>
          </>
        )}
      </ResizablePanelGroup>
    </RefocusContext>
  );
}
