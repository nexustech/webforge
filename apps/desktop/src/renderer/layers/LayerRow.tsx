import {
  CutText,
  cn,
  Input,
  type MenuPoint,
  menuPointOf,
  tipWithReason,
  useDraft,
  WithTooltip,
} from "@webforge/editor-ui";
import { reason, t } from "@webforge/i18n";
import { LAYER_NAME_MAX } from "@webforge/model";
import { LucideIcon } from "@webforge/site-components";
import { ChevronRightIcon, Link2Icon, LockIcon, StickyNoteIcon, WindIcon } from "lucide-react";
import { type KeyboardEvent, type MouseEvent, memo, type ReactNode, useRef } from "react";
import { type Layer, type LayerShown, layerItem } from "../editor/layers.js";
import { DRAGGABLE_ROW_CLASS, type RowDrag } from "../shell/use-row-drag.js";
import type { TreeRow } from "./layer-rows.js";
import { ShownMenu } from "./ShownMenu.js";

/** What a row does when it's used: the panel's handlers, given the row or its layer's id. */
export type LayerRowEvents = {
  click(event: MouseEvent, row: TreeRow): void;
  keyDown(event: KeyboardEvent, row: TreeRow): void;
  startRename(id: string): void;
  /** Names the layer, its box still open until {@link renamed}. */
  rename(id: string, name: string): void;
  /** Renaming ended, its name given or not: the box closes, and the row takes the focus back. */
  renamed(id: string): void;
  /** Opens the element menu for `id` at `at`; undefined where the panel has none. */
  readonly openMenu: ((id: string, at: MenuPoint) => void) | undefined;
  setExpanded(id: string, expanded: boolean): void;
  hover(id: string): void;
  leave(id: string): void;
  setShown(id: string, shown: LayerShown): void;
  /** The row's eye menu has closed: the row takes the focus back. */
  shownClosed(id: string): void;
};

/** Props of {@link LayerRow}. */
type LayerRowProps = {
  readonly row: TreeRow;
  readonly events: LayerRowEvents;
  readonly selected: boolean;
  /** In the tab order: the selected row, or the first when none is. */
  readonly focusable: boolean;
  readonly draggable: boolean;
  /** While a layer is dragged: it can't go next to this row. */
  readonly notAllowed: boolean;
  readonly renaming: boolean;
  /** A filter is on: every row that matches shows, and none collapses. */
  readonly filtering: boolean;
  readonly layoutLocked: boolean;
  readonly drag: Pick<RowDrag<TreeRow>, "rowProps" | "indicatorClass">;
};

/**
 * A layer's row in the Layers panel's tree: its arrow, its name with what marks it (linked,
 * shared, locked, animated, a note), or the field renaming it, and its eye. It draws again only
 * when something it shows changed: the selection moving, or a change to the page, leaves the
 * other rows as they are (#1406). So its props are values, or kept the same between renders:
 * `events`, `drag`, and its row, which the tree gives again while its layer is unchanged.
 * Memoised by hand (ADR 0010): the compiler draws the panel's list of rows again whole, and on the
 * large page a jump in Undo History drew every one of its 227 rows; now it draws about 5.
 */
export const LayerRow = memo(LayerRowView);

function LayerRowView({
  row,
  events,
  selected,
  focusable,
  draggable,
  notAllowed,
  renaming,
  filtering,
  layoutLocked,
  drag,
}: LayerRowProps) {
  const { layer } = row;
  const hasChildren = layer.children.length > 0;
  return (
    <div
      role="treeitem"
      data-layer={layer.id}
      data-drop={notAllowed ? "not-allowed" : undefined}
      aria-level={row.depth}
      aria-selected={selected}
      aria-setsize={row.siblings}
      aria-posinset={row.index + 1}
      aria-expanded={hasChildren ? row.expanded : undefined}
      // A note's text (UX-17), read after the name: the name only says it has one.
      aria-description={layer.note}
      tabIndex={focusable ? 0 : -1}
      {...drag.rowProps(row, draggable)}
      className={cn(
        draggable && DRAGGABLE_ROW_CLASS,
        "group relative flex h-7 items-center gap-1 rounded-sm pr-1 text-xs outline-none",
        "hover:bg-hover focus-visible:focus-ring-inset",
        selected && "bg-accent text-accent-foreground",
        // Not published, or inside an item that isn't (#1512): dimmed, as on the canvas.
        (layer.hidden || row.insideUnpublished) && !selected && "text-muted-foreground",
        // Muted as any disabled control is, not faded (#1010).
        notAllowed && "cursor-not-allowed text-disabled",
        drag.indicatorClass(row),
      )}
      style={{ paddingLeft: `${(row.depth - 1) * 12 + 4}px` }}
      // Its element outlined on the canvas, with its chip, as a breadcrumb does (SP-10).
      onPointerEnter={() => events.hover(layer.id)}
      onPointerLeave={() => events.leave(layer.id)}
      onClick={(event) => events.click(event, row)}
      onDoubleClick={() => events.startRename(layer.id)}
      onContextMenu={(event) => {
        if (events.openMenu === undefined) return;
        event.preventDefault();
        // At the pointer, or from the keyboard (Shift+F10, the Menu key) below the row.
        events.openMenu(layer.id, menuPointOf(event));
      }}
      onKeyDown={(event) => events.keyDown(event, row)}
    >
      {hasChildren ? (
        // For the mouse: the row itself expands and collapses with →/←, and says
        // which it is (aria-expanded), so the arrow isn't part of its name. While Layers is
        // filtered it's off, says why (UR-11), and a press on it doesn't reach the row either.
        <WithTooltip
          tooltip={tipWithReason(
            t(row.expanded ? "layers.collapse" : "layers.expand", { item: layerItem(layer) }),
            filtering ? reason("layers.arrow.filtering") : undefined,
          )}
        >
          <button
            type="button"
            tabIndex={-1}
            aria-hidden
            aria-disabled={filtering || undefined}
            className="flex size-4 shrink-0 items-center justify-center rounded-sm hover:bg-hover aria-disabled:cursor-default aria-disabled:text-disabled aria-disabled:hover:bg-transparent [&_svg]:size-3"
            onDoubleClick={(event) => {
              if (filtering) event.stopPropagation();
            }}
            onKeyDown={(event) => {
              if (filtering && (event.key === "Enter" || event.key === " ")) {
                event.stopPropagation();
              }
            }}
            onClick={(event) => {
              event.stopPropagation();
              if (filtering) return;
              events.setExpanded(layer.id, !row.expanded);
            }}
          >
            <ChevronRightIcon className={cn(row.expanded && "rotate-90")} />
          </button>
        </WithTooltip>
      ) : (
        <span aria-hidden className="size-4 shrink-0" />
      )}
      <LucideIcon
        name={layer.icon}
        // Quieter than the name and its marks; the row's own colour where that says something.
        className="size-3.5 shrink-0 text-muted-foreground group-aria-selected:text-current group-data-[drop=not-allowed]:text-current"
      />
      {renaming ? (
        <RenameField
          layer={layer}
          onRename={(name) => events.rename(layer.id, name)}
          onDone={() => events.renamed(layer.id)}
        />
      ) : (
        <LayerName row={row} />
      )}
      <ShownMenu
        layer={layer}
        disabledReason={layoutLocked ? reason("shell.disabled.layoutLocked") : undefined}
        // Not the shared Header or Footer itself (its row has the region), which the
        // page's settings leave out.
        editorHiddenReason={
          layer.region === undefined
            ? undefined
            : reason("layers.shown.editorHidden.region", {
                region: t(`canvas.sharedRegion.${layer.region}`),
              })
        }
        onClosed={() => events.shownClosed(layer.id)}
        onShown={(shown) => events.setShown(layer.id, shown)}
      />
    </div>
  );
}

/** A mark before a layer's name: an icon, and its meaning for a screen reader and on pointing. */
function Mark({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <WithTooltip tooltip={label}>
      <span className="shrink-0">
        {children}
        <span className="sr-only">{label} </span>
      </span>
    </WithTooltip>
  );
}

const MARK_ICON = "mr-1 inline size-3.5 align-[-2px]";

/**
 * A layer's name and kind, with what marks it. The name and kind are cut short at the panel's
 * width with their own tooltip saying them whole (#2707), apart from the marks, whose tooltips
 * say what each means.
 */
function LayerName({ row }: { readonly row: TreeRow }) {
  const { layer } = row;
  const whole = layer.name === undefined ? layer.kind : `${layer.name} ${layer.kind}`;
  return (
    <span
      className={cn(
        "flex min-w-0 flex-1 items-center",
        layer.hidden && "line-through",
        layer.editorHidden === true && !layer.hidden && "italic text-muted-foreground",
      )}
    >
      {layer.sharedSection !== undefined && (
        // A linked copy of a shared section (F-ED-23): its section changes everywhere.
        <Mark
          label={t("layers.linkedCopy", {
            name: layer.sharedSection,
          })}
        >
          <Link2Icon aria-hidden className={MARK_ICON} />
        </Mark>
      )}
      {row.parent === "" && layer.region !== undefined && (
        // The shared Header or Footer (#673), marked as shared sections are (UX-12).
        <Mark label={t("layers.onEveryPage")}>
          <Link2Icon aria-hidden className={MARK_ICON} />
        </Mark>
      )}
      {row.parent === "" && layer.design !== undefined && (
        // A Blog's design (#936), drawn on every post.
        <Mark label={t("layers.onEveryPost")}>
          <Link2Icon aria-hidden className={MARK_ICON} />
        </Mark>
      )}
      {layer.locked === true && (
        // Can't be moved or deleted, only edited (UX-12).
        <Mark label={t("layers.locked")}>
          <LockIcon aria-hidden className={MARK_ICON} />
        </Mark>
      )}
      {layer.animated === true && (
        // Has an animation (UX-12, 2.12).
        <Mark label={t("layers.animated")}>
          <WindIcon aria-hidden className={MARK_ICON} />
        </Mark>
      )}
      <CutText text={whole} className="min-w-0">
        {layer.name === undefined ? (
          layer.kind
        ) : (
          <>
            {layer.name} <span className="text-muted-foreground">{layer.kind}</span>
          </>
        )}
      </CutText>
      {row.insideUnpublished && (
        // Said for a screen reader: the row's own eye only says how this layer itself shows.
        // pieces: a screen reader's pause between the layer's name and its state
        <span className="sr-only">{`, ${t("layers.insideUnpublished")}`}</span>
      )}
      {layer.note !== undefined && (
        // A note for the person (UX-17, #868), after the name, its text on pointing at it.
        <WithTooltip tooltip={layer.note}>
          <span className="shrink-0">
            <StickyNoteIcon
              aria-hidden
              className="ml-1 inline size-3.5 align-[-2px] text-warning"
            />
            {/* pieces: a screen reader's pause between the layer's name and its note */}
            <span className="sr-only">{`, ${t("notes.marker")}`}</span>
          </span>
        </WithTooltip>
      )}
    </span>
  );
}

/** Renames a layer in place: Enter or leaving the field keeps the name, Escape cancels. */
function RenameField({
  layer,
  onRename,
  onDone,
}: {
  readonly layer: Layer;
  readonly onRename: (name: string) => void;
  readonly onDone: () => void;
}) {
  const draft = useDraft(layer.name ?? "", (text) => {
    onRename(text);
    return { holds: text.trim() };
  });
  const done = useRef(false);
  const end = (keep: boolean) => {
    if (done.current) return;
    done.current = true;
    if (keep) draft.set();
    onDone();
  };
  return (
    <Input
      aria-label={t("layers.nameField", { item: layer.kind })}
      placeholder={layer.kind}
      // Renaming starts by typing the name.
      autoFocus
      maxLength={LAYER_NAME_MAX}
      value={draft.text}
      className="h-6 flex-1 px-1 text-xs"
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => draft.type(event.currentTarget.value)}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") end(true);
        else if (event.key === "Escape") end(false);
      }}
      onBlur={() => end(true)}
    />
  );
}
