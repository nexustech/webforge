import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Input,
  type MenuPoint,
  ScrollArea,
  useMenuDialog,
} from "@webforge/editor-ui";
import { type DisabledReasonText, reason, refusal, t } from "@webforge/i18n";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronsDownUpIcon,
  ChevronsUpDownIcon,
  CopyIcon,
  EllipsisIcon,
  EyeIcon,
  EyeOffIcon,
  LayersIcon,
  PencilIcon,
  Trash2Icon,
} from "lucide-react";
import {
  type ComponentType,
  type ReactNode,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CanvasPointer } from "../editor/canvas-pointer.js";
import { type Layer, layerItem, layerItemFirst } from "../editor/layers.js";
import { useFitLevel } from "../shell/toolbar-fit.js";
import { LayerRow, type LayerRowEvents } from "./LayerRow.js";
import type { LayersPanelActions } from "./layer-rows.js";
import { useLayerDrag } from "./use-layer-drag.js";
import { useLayersTree } from "./use-layers-tree.js";

export type { LayersPanelActions } from "./layer-rows.js";

/** Props of {@link LayersPanel}. */
export type LayersPanelProps = {
  readonly layers: readonly Layer[];
  readonly selectedId: string | null;
  /** The other selected layers, while several are (1.31). */
  readonly alsoSelected?: readonly string[];
  readonly actions: LayersPanelActions;
  /**
   * Content mode locks the layout (M3): no dragging, moving or hiding. Selecting and naming layers
   * stay; the toolbar's commands are off as their commands are.
   */
  readonly layoutLocked?: boolean;
  /**
   * The element menu (1.35), the canvas's too: open `at` a point for the selected layer, closed
   * with `onClose`; its Rename renames the layer in place.
   */
  readonly menu?: ComponentType<{
    readonly at: MenuPoint | null;
    readonly onClose: () => void;
    readonly onRename: () => void;
    /**
     * Once the menu has closed: puts the focus back on the selected layer's row, or starts renaming
     * it if Rename was chosen.
     */
    readonly onCloseFocus: () => void;
  }>;
  /**
   * The canvas beside the panel: a row under the pointer outlines its element there with its chip
   * (SP-10), and a dragged layer's drop point shows there too (SP-8).
   */
  readonly canvas: CanvasPointer;
};

/**
 * Layers (F-ED-12, UI1; ADR 0011): the page's sections and elements as a tree, selected in
 * step with the canvas. Drag a layer, or press Mod+Alt+↑/↓, to move it among its siblings; while
 * dragging, the rows it can't go to are marked (1.35). F2 or double-click renames it; the eye
 * hides it (dimmed on the canvas, left out of the export). ←/→ and the arrows beside the names
 * collapse and expand the tree, the toolbar all of it at once; the filter shows the layers whose
 * name or kind matches. A right-click (or Shift+F10) opens the element menu. The toolbar moves,
 * duplicates and deletes the selected element; in a column too narrow for it, its Rename, Expand
 * all and Collapse all go into its "…" menu (#2729). Every change to the page is one undo step;
 * how the tree is shown is not.
 */
export function LayersPanel({
  layers,
  selectedId,
  alsoSelected = [],
  actions,
  layoutLocked = false,
  menu: Menu,
  canvas,
}: LayersPanelProps) {
  const {
    rows,
    selectedRow,
    treeRef,
    filter,
    setFilter,
    query,
    renaming,
    setRenaming,
    latestSelected,
    focusRow,
    focusRowOnly,
    focusSelected,
    setExpanded,
    expandAll,
    collapseAll,
    click,
    keyDown,
  } = useLayersTree({ layers, selectedId, alsoSelected, actions, layoutLocked });
  const drag = useLayerDrag({ layers, rows, actions, canvas });
  const { dragging } = drag;
  const [menuAt, setMenuAt] = useState<MenuPoint | null>(null);
  // Too narrow for every button (the side column's 200 px minimum, #2729): Rename, Expand all and
  // Collapse all, which have other ways in (F2, a double-click, the right-click menu; each row's
  // arrow), go into "…".
  const toolbar = useRef<HTMLDivElement>(null);
  const folded = useFitLevel(toolbar, 1) >= 1;
  /** Renames the element selected now, from a menu (the right-click one, or "…"). */
  const renameSelected = () => {
    const id = latestSelected();
    if (id !== null) setRenaming(id);
  };
  // Rename chosen from "…" starts once the menu has closed, so the focus goes to the name field,
  // not back to "…".
  const renameFromMenu = useMenuDialog<"rename">(renameSelected);

  const events: LayerRowEvents = {
    click,
    keyDown,
    startRename: setRenaming,
    rename: actions.rename,
    renamed: (id) => {
      setRenaming(null);
      focusRow(id);
    },
    // Selects the layer first, so the menu acts on it.
    openMenu:
      Menu === undefined
        ? undefined
        : (id, at) => {
            actions.select(id);
            setMenuAt(at);
          },
    setExpanded,
    hover: drag.hover,
    leave: drag.leave,
    setShown: (id, shown) => actions.setShown(id, shown),
    shownClosed: focusRowOnly,
  };
  // The rows get the same handlers every render, calling the panel's as they are now: so a row
  // draws again only when it changed, not whenever the selection does (#1406). Memoised by hand
  // (ADR 0010): the compiler makes this object again with `events`, and every row drew again.
  // Not `useLatest`: the compiler can't see a custom hook's ref is stable, and drops this memo.
  const latest = useRef(events);
  useLayoutEffect(() => {
    latest.current = events;
  });
  const hasMenu = Menu !== undefined;
  const rowEvents = useMemo(
    (): LayerRowEvents => ({
      click: (event, row) => latest.current.click(event, row),
      keyDown: (event, row) => latest.current.keyDown(event, row),
      startRename: (id) => latest.current.startRename(id),
      rename: (id, name) => latest.current.rename(id, name),
      renamed: (id) => latest.current.renamed(id),
      openMenu: hasMenu ? (id, at) => latest.current.openMenu?.(id, at) : undefined,
      setExpanded: (id, expanded) => latest.current.setExpanded(id, expanded),
      hover: (id) => latest.current.hover(id),
      leave: (id) => latest.current.leave(id),
      setShown: (id, shown) => latest.current.setShown(id, shown),
      shownClosed: (id) => latest.current.shownClosed(id),
    }),
    [hasMenu],
  );

  if (layers.length === 0) {
    return (
      <EmptyState icon={LayersIcon} className="h-full justify-center">
        {t("layers.empty")}
      </EmptyState>
    );
  }

  const selected = selectedRow?.layer;
  // Hiding changes the layout, so it's off without a selection or while Content mode locks it
  // (M3), and its tooltip says which (#1010). The canvas commands' reasons are their own.
  const hideOff =
    selected === undefined
      ? reason("shell.disabled.noSelection")
      : layoutLocked
        ? reason("shell.disabled.layoutLocked")
        : undefined;
  const renameOff = selected === undefined ? reason("shell.disabled.noSelection") : undefined;
  return (
    <div className="flex h-full flex-col">
      <ScrollArea className="min-h-0 flex-1">
        {rows.length === 0 ? <EmptyState>{t("layers.noMatches")}</EmptyState> : null}
        <div
          ref={treeRef}
          role="tree"
          aria-label={t("layers.title")}
          aria-multiselectable
          className="p-1"
        >
          {rows.map((row) => {
            const { layer } = row;
            const isSelected = layer.id === selectedId || alsoSelected.includes(layer.id);
            return (
              <LayerRow
                key={layer.id}
                row={row}
                events={rowEvents}
                selected={isSelected}
                focusable={isSelected || (selectedRow === undefined && row === rows[0])}
                // One drag moving several selected layers is for later (1.31): until then a
                // selected row can't be dragged while others are selected too.
                draggable={
                  !layoutLocked &&
                  renaming !== layer.id &&
                  !(isSelected && alsoSelected.length > 0) &&
                  drag.movable(row)
                }
                notAllowed={drag.notAllowed(row)}
                renaming={renaming === layer.id}
                filtering={query !== ""}
                layoutLocked={layoutLocked}
                drag={drag.rowDrag}
              />
            );
          })}
        </div>
      </ScrollArea>

      {/* Only the shared Header and Footer (#673), and a post's Blog design (#936): the page has no
      sections of its own yet. */}
      {layers.every((layer) => layer.region !== undefined || layer.design !== undefined) && (
        <EmptyState className="shrink-0">{t("layers.empty")}</EmptyState>
      )}

      {/* While a layer is over a row it can't go to, why: browsers show no tooltips in a drag. */}
      <p role="status" className="shrink-0 px-2 text-xs text-destructive-text empty:hidden">
        {dragging !== null && drag.rowDrag.drop?.allowed === false
          ? refusal("layers.dropNotAllowed", { item: layerItemFirst(dragging.layer) })
          : ""}
      </p>

      <div className="shrink-0 border-t border-border p-1">
        <Input
          type="search"
          aria-label={t("layers.filter")}
          placeholder={t("layers.filterPlaceholder")}
          value={filter}
          className="px-1.5 text-xs"
          onChange={(event) => setFilter(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && filter !== "") {
              event.stopPropagation();
              setFilter("");
            }
          }}
        />
      </div>

      <div
        ref={toolbar}
        role="toolbar"
        aria-label={t("layers.toolbar")}
        // Its overflow hidden: the fit measures its content as its scroll width.
        className="flex h-8 shrink-0 items-center gap-0.5 overflow-hidden border-t border-border px-1"
      >
        <ToolButton
          label={t("canvas.moveUp")}
          onClick={actions.moveUp}
          reason={actions.reasons?.moveUp}
        >
          <ArrowUpIcon />
        </ToolButton>
        <ToolButton
          label={t("canvas.moveDown")}
          onClick={actions.moveDown}
          reason={actions.reasons?.moveDown}
        >
          <ArrowDownIcon />
        </ToolButton>
        <ToolButton
          label={t("canvas.duplicate")}
          onClick={actions.duplicate}
          reason={actions.reasons?.duplicate}
        >
          <CopyIcon />
        </ToolButton>
        <ToolButton
          label={
            selected === undefined
              ? t("layers.hideSelected")
              : t(selected.hidden ? "layers.show" : "layers.hide", { item: layerItem(selected) })
          }
          onClick={
            selected === undefined || layoutLocked
              ? undefined
              : () => actions.setShown(selected.id, selected.hidden ? "shown" : "hidden")
          }
          reason={hideOff}
        >
          {/* What pressing it does, as the canvas's bar has it (#1753); a row's own eye says how it is. */}
          {selected?.hidden === true ? <EyeIcon /> : <EyeOffIcon />}
        </ToolButton>
        {folded ? null : (
          <ToolButton
            label={t("layers.rename")}
            onClick={selected === undefined ? undefined : () => setRenaming(selected.id)}
            reason={renameOff}
          >
            <PencilIcon />
          </ToolButton>
        )}
        <ToolButton
          label={t("canvas.delete")}
          onClick={actions.remove}
          reason={actions.reasons?.remove}
        >
          <Trash2Icon />
        </ToolButton>
        {/* At the far end, a group as wide as its buttons, as the fit asks of what's in a toolbar. */}
        <div className="ml-auto flex items-center gap-0.5">
          {folded ? (
            // Not modal, as a row's "…" isn't: a modal menu hides the window from screen readers
            // while its buttons stay focusable (axe: aria-hidden-focus).
            <DropdownMenu modal={false} onOpenChange={renameFromMenu.onOpenChange}>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="focus-visible:focus-ring-inset"
                  aria-label={t("layers.more")}
                  tooltip={t("layers.more")}
                >
                  <EllipsisIcon />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" onCloseAutoFocus={renameFromMenu.onCloseAutoFocus}>
                <DropdownMenuItem
                  unavailable={renameOff}
                  onSelect={() => renameFromMenu.choose("rename")}
                >
                  <PencilIcon aria-hidden />
                  {t("layers.rename")}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={expandAll}>
                  <ChevronsUpDownIcon aria-hidden />
                  {t("layers.menu.expandAll")}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={collapseAll}>
                  <ChevronsDownUpIcon aria-hidden />
                  {t("layers.menu.collapseAll")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <>
              <ToolButton label={t("layers.expandAll")} onClick={expandAll}>
                <ChevronsUpDownIcon />
              </ToolButton>
              <ToolButton label={t("layers.collapseAll")} onClick={collapseAll}>
                <ChevronsDownUpIcon />
              </ToolButton>
            </>
          )}
        </div>
      </div>
      {Menu === undefined ? null : (
        <Menu
          at={menuAt}
          onClose={() => setMenuAt(null)}
          onRename={renameSelected}
          onCloseFocus={focusSelected}
        />
      )}
    </div>
  );
}

/**
 * A toolbar button; disabled while its action is unavailable, its tooltip then saying why when
 * there's a `reason` (#1010).
 */
function ToolButton({
  label,
  onClick,
  reason: why,
  children,
}: {
  readonly label: string;
  readonly onClick: (() => void) | undefined;
  readonly reason?: DisabledReasonText | undefined;
  readonly children: ReactNode;
}) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      // The focus drawn inside: the bar sits at the foot of the Layers pane, which would cut an
      // outline drawn outside (#1734).
      className="focus-visible:focus-ring-inset"
      aria-label={label}
      tooltip={label}
      // Off, it says why: its command's reason, which a command that's off always has (#2187).
      // None only before its command is registered, at start-up, with nothing selected yet.
      unavailable={onClick === undefined && (why ?? reason("shell.disabled.noSelection"))}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}
