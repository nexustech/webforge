import {
  Button,
  cn,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
  ToggleGroup,
  ToggleGroupItem,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@webforge/editor-ui";
import { type DisabledReasonText, reason } from "@webforge/i18n";
import { t } from "@webforge/i18n/components";
import { type NodeDoc, newId, nodesIn, pastedCopies } from "@webforge/model";
import {
  COLUMN_LAYOUTS,
  type ColumnLayout,
  columnLayoutsFor,
  MIN_COLUMNS,
} from "@webforge/site-components";
import { EllipsisIcon, MinusIcon, PlusIcon } from "lucide-react";
import { type ReactNode, useId, useRef } from "react";
import { useStore } from "zustand";
import type { StoreApi } from "zustand/vanilla";
import type { PreviewChoices } from "../editor/edit-previews.js";
import type { EditorSession } from "../editor/editor-session.js";
import { changeField, useFieldValue } from "../editor/field-change.js";
import { fieldTarget } from "../editor/field-target.js";
import { labelFor } from "../editor/labels.js";
import { breakpointOf } from "../editor/responsive-value.js";
import { useDocument, useUi } from "../editor/use-document.js";
import type { ContextualToolbar } from "../shell/contextual-toolbars.js";
import { TOOLBAR_CHOICE_CLASS, TOOLBAR_NAME_CLASS, useFitLevel } from "../shell/toolbar-fit.js";
import { holderOf } from "./element-holder.js";

/** The width and height of a layout's icon, and the gap between its columns. */
const ICON = { width: 28, height: 16, gap: 2 } as const;

/** Each column's share of the width with `layout`: a wide column takes two of the others'. */
function spans(layout: ColumnLayout, count: number): number[] {
  const each = Array.from({ length: count }, () => 1);
  if (layout === "wideFirst" && count > 1) each[0] = 2;
  if (layout === "wideLast" && count > 1) each[count - 1] = 2;
  if (layout === "wideMiddle" && count === 3) each[1] = 2;
  return each;
}

/** A layout drawn small: `count` columns as bars, a wide one twice as wide, or one under another. */
function LayoutIcon({ layout, count }: { readonly layout: ColumnLayout; readonly count: number }) {
  const { width, height, gap } = ICON;
  const bars: { x: number; y: number; w: number; h: number }[] = [];
  if (layout === "stacked") {
    const h = (height - gap * (count - 1)) / count;
    for (let index = 0; index < count; index++) {
      bars.push({ x: 0, y: index * (h + gap), w: width, h });
    }
  } else {
    const shares = spans(layout, count);
    const unit = (width - gap * (count - 1)) / shares.reduce((sum, share) => sum + share, 0);
    let x = 0;
    for (const share of shares) {
      bars.push({ x, y: 0, w: unit * share, h: height });
      x += unit * share + gap;
    }
  }
  return (
    <svg aria-hidden width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      {bars.map((bar) => (
        <rect
          key={`${bar.x}-${bar.y}`}
          x={bar.x}
          y={bar.y}
          width={bar.w}
          height={bar.h}
          rx={1}
          fill="currentColor"
        />
      ))}
    </svg>
  );
}

/**
 * A button named by a tooltip too: its icon is all it shows. The Footer's toolbar has them too.
 * Off, it says why, after its name (#2187).
 */
export function IconButton({
  name,
  unavailable,
  onClick,
  children,
}: {
  readonly name: string;
  readonly unavailable: false | DisabledReasonText;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <Button
      size="icon-sm"
      variant="outline"
      aria-label={name}
      tooltip={name}
      unavailable={unavailable}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

/** The one item of the outlines toggle, a toggle group of one so it looks like the others. */
const OUTLINES = "outlines";

/**
 * How compact the Columns toolbar is drawn, as its line runs short of room (#1577, with
 * {@link useFitLevel}): its group names only for a screen reader, then *Show column outlines* in a
 * "…" menu.
 */
const FIT = { names: 1, outlines: 2 } as const;

/**
 * A Columns element's toolbar under the canvas toolbar (SP-4, 2.17): its number of columns, with
 * Add and Remove; its layout on the device shown, from the presets that fit that number; and
 * *Show column outlines*, an edit-only preview.
 */
export function ColumnsTools({
  count,
  canAdd,
  layout,
  device,
  outlines,
  onAdd,
  onRemove,
  onLayout,
  onOutlines,
}: {
  readonly count: number;
  /** Whether a Columns has room for another column (its slot's `max`). */
  readonly canAdd: boolean;
  /** The layout on the device shown. */
  readonly layout: ColumnLayout;
  /** The device view the layout is set for. */
  readonly device: "desktop" | "tablet" | "mobile";
  readonly outlines: boolean;
  readonly onAdd: () => void;
  readonly onRemove: () => void;
  readonly onLayout: (layout: ColumnLayout) => void;
  readonly onOutlines: (shown: boolean) => void;
}) {
  const columnsId = useId();
  const layoutId = useId();
  const toolbar = useRef<HTMLDivElement>(null);
  // Clipped sideways, so what it needs is its scroll width; its words never wrap (#1577). A column
  // added or taken away, or another device's layouts, is fitted in its render, before paint (#2488).
  const fit = useFitLevel(toolbar, FIT.outlines, { shown: `${count}|${device}` });
  const layouts = columnLayoutsFor(count);
  // A layout that doesn't fit this many columns draws as equal widths.
  const shown = layouts.includes(layout) ? layout : "equal";
  // Named still, for a screen reader, once there's no room to show the name.
  const groupName = cn(TOOLBAR_NAME_CLASS, fit >= FIT.names && "sr-only");
  return (
    <div ref={toolbar} className="flex min-w-0 items-center gap-4 overflow-x-clip">
      <fieldset aria-labelledby={columnsId} className="flex shrink-0 items-center gap-1">
        <span id={columnsId} className={cn("mr-1", groupName)}>
          {t("columnsToolbar.columns")}
        </span>
        <IconButton
          name={t("columnsToolbar.removeColumn")}
          unavailable={count <= MIN_COLUMNS && reason("columnsToolbar.removeColumn.fewest")}
          onClick={onRemove}
        >
          <MinusIcon aria-hidden />
        </IconButton>
        <span className="w-4 text-center text-xs tabular-nums">{count}</span>
        <IconButton
          name={t("columnsToolbar.addColumn")}
          unavailable={!canAdd && reason("columnsToolbar.addColumn.most")}
          onClick={onAdd}
        >
          <PlusIcon aria-hidden />
        </IconButton>
      </fieldset>
      <div className="flex shrink-0 items-center gap-2">
        <span id={layoutId} className={groupName}>
          {t("columnsToolbar.layoutOn", { device: t(`device.${device}`) })}
        </span>
        <ToggleGroup
          type="single"
          aria-labelledby={layoutId}
          value={shown}
          onValueChange={(next) => {
            const chosen = layouts.find((each) => each === next);
            if (chosen !== undefined) onLayout(chosen);
          }}
        >
          {layouts.map((each) => (
            <Tooltip key={each}>
              <TooltipTrigger asChild>
                <ToggleGroupItem
                  value={each}
                  aria-label={t(`field.columnLayout.${each}`)}
                  className={TOOLBAR_CHOICE_CLASS}
                >
                  <LayoutIcon layout={each} count={count} />
                </ToggleGroupItem>
              </TooltipTrigger>
              <TooltipContent>{t(`field.columnLayout.${each}`)}</TooltipContent>
            </Tooltip>
          ))}
        </ToggleGroup>
      </div>
      {fit >= FIT.outlines ? (
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  size="icon-sm"
                  variant="outline"
                  className="shrink-0"
                  aria-label={t("columnsToolbar.more")}
                >
                  <EllipsisIcon aria-hidden />
                </Button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent>{t("columnsToolbar.more")}</TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="end">
            <DropdownMenuCheckboxItem checked={outlines} onCheckedChange={onOutlines}>
              {t("columnsToolbar.showOutlines")}
            </DropdownMenuCheckboxItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <ToggleGroup
          type="multiple"
          aria-label={t("columnsToolbar.previewLabel")}
          className="shrink-0"
          value={outlines ? [OUTLINES] : []}
          onValueChange={(next) => onOutlines(next.includes(OUTLINES))}
        >
          <ToggleGroupItem
            value={OUTLINES}
            className={cn("whitespace-nowrap", TOOLBAR_CHOICE_CLASS)}
          >
            {t("columnsToolbar.showOutlines")}
          </ToggleGroupItem>
        </ToggleGroup>
      )}
    </div>
  );
}

/** The Columns `nodeId` is or is in, and the Column if it is one (see `holderOf`). */
function columnsOf(session: EditorSession, nodeId: string) {
  const { pageId } = session.ui.getState();
  return holderOf(
    session.history.document.getState(),
    session,
    pageId,
    nodeId,
    "Columns",
    "Column",
  );
}

/** A Columns element's columns, as the document holds them. */
const columnsIn = (node: NodeDoc | undefined): readonly NodeDoc[] => nodesIn(node?.props.columns);

/** The column a new Columns has first: what Add column adds a copy of. */
function columnTemplate(library: EditorSession["library"]): NodeDoc | undefined {
  return nodesIn(library.components.Columns?.defaults.columns)[0];
}

/**
 * How many columns a Columns holds at most: its `columns` slot's `max`, which every way of adding
 * keeps to. Its own count is compared with it, so a column too many inside one of its columns (a
 * nested Columns from an old file) neither blocks nor allows one more here.
 */
function maxColumns(library: EditorSession["library"]): number {
  const slot = library.components.Columns?.fields.columns;
  return slot?.kind === "slot" && slot.max !== undefined ? slot.max : Number.POSITIVE_INFINITY;
}

/**
 * Adds a column at the end of the Columns `nodeId` is or is in, as one "Added Column" step that
 * selects it: with a Text in it, as a new Columns' columns have, every element with an id of its
 * own. It goes where the Edit panel writes the Columns: the page, the shared Header or Footer, or
 * a linked copy's shared section. `flush` ends a canvas text session first.
 */
function addColumn(session: EditorSession, flush: () => void, nodeId: string): void {
  flush();
  const found = columnsOf(session, nodeId);
  const site = session.history.document.getState();
  const { pageId, viewport } = session.ui.getState();
  const target =
    found === undefined ? undefined : fieldTarget(site, session.library, pageId, found.holderId);
  const template = columnTemplate(session.library);
  if (found === undefined || target === undefined || template === undefined) return;
  const id = newId("node");
  const ids = [id];
  const [column] = pastedCopies([template], new Set(), () => ids.shift() ?? newId("node"));
  if (column === undefined || columnsIn(target.node).length >= maxColumns(session.library)) {
    return;
  }
  const label =
    target.copyLabel ??
    labelFor(
      {
        kind: "insert",
        nodeId: id,
        componentType: "Column",
        field: null,
        page: target.page,
        selection: id,
      },
      session.library,
    );
  const prefix = found.holderId.slice(0, found.holderId.lastIndexOf("~") + 1);
  session.edit(
    "insert",
    label,
    target.recipe("columns", (stored) => [...nodesIn(stored), column]),
    { selectionAfter: { pageId, viewport, nodeId: `${prefix}${id}` }, apply: true },
  );
}

/**
 * Removes the last column of the Columns `nodeId` is or is in, with what's in it, as one "Deleted
 * Column" step; the Columns is selected after it if that column was.
 */
function removeColumn(session: EditorSession, flush: () => void, nodeId: string): void {
  flush();
  const found = columnsOf(session, nodeId);
  const site = session.history.document.getState();
  const { pageId, viewport, nodeId: selected } = session.ui.getState();
  const target =
    found === undefined ? undefined : fieldTarget(site, session.library, pageId, found.holderId);
  const columns = columnsIn(target?.node);
  const last = columns.at(-1);
  if (found === undefined || target === undefined || last === undefined) return;
  if (columns.length <= MIN_COLUMNS) return;
  const prefix = found.holderId.slice(0, found.holderId.lastIndexOf("~") + 1);
  const lastId = `${prefix}${last.props.id}`;
  const label =
    target.copyLabel ??
    labelFor(
      {
        kind: "remove",
        nodeId: lastId,
        componentType: "Column",
        field: null,
        page: target.page,
        selection: found.holderId,
      },
      session.library,
    );
  session.edit(
    "remove",
    label,
    target.recipe("columns", (stored) => nodesIn(stored).slice(0, -1)),
    {
      // The toolbar shows for the Columns or one of its columns: the one going hands it on.
      selectionAfter: { pageId, viewport, nodeId: selected === lastId ? found.holderId : selected },
      apply: true,
    },
  );
}

/**
 * The selected Columns', or Column's, toolbar in the row under the canvas toolbar (SP-4, 2.17), in
 * `session`: Add and Remove a column, the layout on the device shown (as from the Edit panel, one
 * undo step each), and *Show column outlines* in `previews`. Columns change the design, so it shows
 * in Design mode only.
 */
export function columnsToolbar({
  session,
  flush,
  previews,
}: {
  readonly session: EditorSession;
  readonly flush: () => void;
  readonly previews: StoreApi<PreviewChoices>;
}): ContextualToolbar {
  return {
    id: "columns",
    types: ["Columns", "Column"],
    component: function ColumnsToolbar({ nodeId }) {
      const pageId = useUi(session, (ui) => ui.pageId);
      const device = useUi(session, (ui) => breakpointOf(ui.viewport));
      const columnsId = useDocument(
        session,
        (site) => holderOf(site, session, pageId, nodeId, "Columns", "Column")?.holderId ?? nodeId,
      );
      const count = useDocument(
        session,
        (site) => columnsIn(fieldTarget(site, session.library, pageId, columnsId)?.node).length,
      );
      const canAdd = count < maxColumns(session.library);
      const stored = useFieldValue(session, columnsId, "layout");
      const outlines = useStore(previews, (choices) => choices.columnOutlines);
      const layout = COLUMN_LAYOUTS.find((each) => each === stored);
      return (
        <ColumnsTools
          count={count}
          canAdd={canAdd}
          layout={layout ?? "equal"}
          device={device}
          outlines={outlines}
          onAdd={() => addColumn(session, flush, nodeId)}
          onRemove={() => removeColumn(session, flush, nodeId)}
          onLayout={(next) => changeField(session, flush, columnsId, "layout", next)}
          onOutlines={(columnOutlines) => previews.setState({ columnOutlines })}
        />
      );
    },
  };
}
