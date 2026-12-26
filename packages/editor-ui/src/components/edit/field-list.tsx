import { type DisabledReasonText, reason, t } from "@webforge/i18n";
import {
  ChevronRightIcon,
  ClipboardCopyIcon,
  ClipboardPasteIcon,
  RotateCcwIcon,
  TriangleAlertIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../../lib/cn.js";
import { LabelWithReason, reasonsShown, tipWithReason } from "../ui/disabled-reason.js";
import { DropdownMenuItem, DropdownMenuSeparator } from "../ui/dropdown-menu.js";
import { EmptyState, LiveEmptyState } from "../ui/empty-state.js";
import { describedBy } from "../ui/field-control.js";
import { PointMenu, QUIET_CONTROL_CLASSES, useRowMenus } from "../ui/row-actions.js";
import { WithTooltip } from "../ui/tooltip.js";
import type {
  EditPanelField,
  EditPanelProps,
  FieldGroup,
  OptionGroup,
} from "./edit-panel-types.js";
import { ChangedDot, FieldRow, marked, resettable, warned } from "./field-row.js";
import type { FieldKind } from "./field-spec.js";

/** The groups of fields that name none (UX-13), by kind; each id is its translation key's. */
type FallbackGroup =
  | "advanced"
  | "image"
  | "link"
  | "items"
  | "spacing"
  | "colours"
  | "text"
  | "options";

const fallbackGroup = (id: FallbackGroup): OptionGroup => ({
  id,
  label: t(`editPanel.optionGroup.${id}`),
});

/** The option group a field is in: its own, or one by its kind (UX-13). */
function optionGroupOf(field: EditPanelField): OptionGroup {
  if (field.optionGroup !== undefined) return field.optionGroup;
  if (field.group === "advanced") return fallbackGroup("advanced");
  switch (field.kind) {
    case "image":
      return fallbackGroup("image");
    case "link":
      return fallbackGroup("link");
    case "list":
      return fallbackGroup("items");
    case "box":
    case "spacing":
      return fallbackGroup("spacing");
    case "color":
      return fallbackGroup("colours");
    case "select":
    case "slider":
    case "toggle":
      // A component's own options; "Appearance" is the group every section and element has (2.22).
      return fallbackGroup(field.group === "content" ? "text" : "options");
    default:
      return fallbackGroup("text");
  }
}

/**
 * What the option group `id` on `tab` is known by among the closed ones (`closedGroups`): `tab:id`,
 * for an app that starts one closed.
 */
export const optionGroupKey = (tab: FieldGroup, id: string): string => `${tab}:${id}`;

/**
 * `fields` by option group, in the order each group's first field comes. A group is known as
 * `tab:id`: each tab's groups are its own, so closing Style's Text leaves Content's open.
 */
function optionGroupsOf(tab: FieldGroup, fields: readonly EditPanelField[]) {
  const groups = new Map<string, { id: string; label: string; fields: EditPanelField[] }>();
  for (const field of fields) {
    const { id, label } = optionGroupOf(field);
    const key = optionGroupKey(tab, id);
    const group = groups.get(key) ?? { id, label, fields: [] };
    group.fields.push(field);
    groups.set(key, group);
  }
  return [...groups].map(([key, group]) => ({ key, ...group }));
}

/** An option group's values the person copied (SP-7): by field name, with each field's kind. */
export type CopiedGroup = {
  readonly group: string;
  readonly values: ReadonlyMap<string, { readonly kind: FieldKind; readonly value: unknown }>;
};

/**
 * One of a group header's icon buttons (SP-7): always there, quiet at rest and full strength while
 * the header is hovered or focused (#1697, {@link QUIET_CONTROL_CLASSES}), so it's found without
 * pointing at the header. A 24 px square around its 14 px icon, as LF-18 asks of an icon button
 * (#1454).
 */
function GroupButton({
  label,
  onClick,
  why,
  children,
}: {
  readonly label: string;
  readonly onClick: (() => void) | undefined;
  /** Why it's off, while it is: its tooltip says so under its name, as does a screen reader (#1714). */
  readonly why?: DisabledReasonText | undefined;
  readonly children: ReactNode;
}) {
  const tip = tipWithReason(label, onClick === undefined ? why : undefined);
  return (
    <WithTooltip tooltip={tip} disableable>
      <button
        type="button"
        aria-label={label}
        disabled={onClick === undefined}
        onClick={onClick}
        className={cn(
          "flex size-7 shrink-0 items-center justify-center rounded-sm",
          QUIET_CONTROL_CLASSES,
          // Inside, as its heading's is: a heading at the top of the panel would cut it (#1734).
          "hover:bg-hover focus-visible:focus-ring-inset",
          "disabled:pointer-events-none disabled:text-disabled [&_svg]:size-3.5",
        )}
      >
        {children}
      </button>
    </WithTooltip>
  );
}

/** Props of {@link FieldList}. */
type FieldListProps = Omit<EditPanelProps, "heading" | "kind" | "fields"> & {
  readonly idPrefix: string;
  /** The tab the fields are on: its option groups are its own. */
  readonly tab: FieldGroup;
  readonly fields: readonly EditPanelField[];
  readonly query?: string;
  /** The option groups shown closed, as `tab:id`. */
  readonly closed: readonly string[];
  onToggle(key: string): void;
  /** Opens every group, or closes them all if all are open (Ctrl/Cmd + Enter). */
  onToggleAll(keys: readonly string[]): void;
  /** Each group's heading kept in view while its fields are, in a dialog (H3). */
  readonly stickyHeadings: boolean;
  /** The group copied last, from any element (SP-7). */
  readonly copied: CopiedGroup | null;
  onCopy(copied: CopiedGroup): void;
};

/** An Edit panel tab's fields, by option group (UX-13), each group closing, copying and resetting. */
export function FieldList({
  idPrefix,
  tab,
  fields,
  onChange,
  onChangeOn,
  onCommit,
  device,
  onReset,
  onResetToDefault,
  onPaste,
  groupActions,
  query = "",
  closed,
  onToggle,
  onToggleAll,
  copied,
  onCopy,
  stickyHeadings,
}: FieldListProps) {
  // The right-click menus of its group headings and field labels, one open at a time.
  const menus = useRowMenus();
  const searching = query !== "";
  if (fields.length === 0 && !searching) {
    return <EmptyState>{t("editPanel.noFields")}</EmptyState>;
  }
  const groups = optionGroupsOf(tab, fields);
  const all = groups.map(({ key }) => key);
  return (
    <div className="flex flex-col pb-2">
      {/* There while searching, so a screen reader hears when nothing matches (#1741). */}
      {searching ? (
        <LiveEmptyState empty={fields.length === 0}>{t("editPanel.noMatches")}</LiveEmptyState>
      ) : null}
      {groups.map(({ key, id, label: name, fields: inGroup }, index) => {
        const actions = groupActions?.(id) ?? [];
        // A run of actions off for one reason shows it once, under the last (UR-13).
        const actionReasonsShown = reasonsShown(actions, (action) => action.unavailable);
        // Searching shows every group with a match open.
        const open = query !== "" || !closed.includes(key);
        const changed = inGroup.filter(resettable);
        // Marked as its fields are, with words for a screen reader (#1517).
        const dotted = inGroup.some(marked);
        // Why Reset is off, while it is (#1714, #2251), one reason for its button and its menu's
        // Reset Group: where a changed option is off by its own `unavailable`, that some options
        // are off for now, each saying why under it; else that nothing in it is changed.
        const resetOff =
          changed.length > 0
            ? undefined
            : reason(
                inGroup.some((field) => field.changed === true && field.disabled === true)
                  ? "editPanel.group.locked"
                  : "editPanel.group.reset.nothing",
              );
        const resetGroup =
          resetOff === undefined && onResetToDefault !== undefined
            ? () =>
                onResetToDefault(
                  changed.map((field) => field.name),
                  name,
                )
            : undefined;
        const bodyId = `${idPrefix}-group-${index}`;
        // Folded over a field that shows a warning, its heading has the sign, as no one would see
        // the field's own. Open, the field says what's wrong.
        const warns = !open && inGroup.some(warned);
        // Copy takes the group's values; paste sets those of them that this group has too, of the
        // same kind, and that can change now (SP-7). A line that leads elsewhere holds none, nor
        // does a block.
        const copy = () =>
          onCopy({
            group: key,
            values: new Map(
              inGroup
                .filter((field) => field.kind !== "action" && field.kind !== "block")
                .map((field) => [field.name, { kind: field.kind, value: field.value }]),
            ),
          });
        const pasted =
          copied === null
            ? []
            : inGroup.filter(
                (field) =>
                  field.disabled !== true && copied.values.get(field.name)?.kind === field.kind,
              );
        // Why Paste is off, while it is (#1714): where what would change is a field that's off by
        // its own `unavailable` (List style with an icon chosen, hover speed with an instant
        // effect, a badge on a plan that isn't featured), it says some options are off for now,
        // each saying why under it, not that nothing fits.
        const fitsLocked =
          copied !== null &&
          inGroup.some(
            (field) =>
              field.disabled === true && copied.values.get(field.name)?.kind === field.kind,
          );
        const pasteWhy =
          copied === null
            ? "editPanel.group.paste.nothing"
            : fitsLocked
              ? "editPanel.group.locked"
              : "editPanel.group.paste.notHere";
        const paste =
          onPaste === undefined || copied === null || pasted.length === 0
            ? undefined
            : () =>
                onPaste(
                  Object.fromEntries(
                    pasted.map((field) => [field.name, copied.values.get(field.name)?.value]),
                  ),
                  name,
                );
        return (
          <div key={key} className="border-b border-border" data-field-group="">
            <div
              data-field-group-heading=""
              className={cn(
                // `group` too: its buttons' quiet look follows the header (QUIET_CONTROL_CLASSES).
                "group group/header flex items-center gap-0.5 pr-1.5 hover:bg-hover",
                // In view at the top while its fields are, over them (H3); opaque, in the panel's
                // colour, as they pass under it.
                stickyHeadings &&
                  "sticky top-0 z-10 bg-panel shadow-[0_1px_0_var(--color-border)] hover:bg-[color-mix(in_oklab,var(--color-panel),var(--color-foreground)_6%)]",
              )}
            >
              <WithTooltip tooltip={warns ? t("editPanel.group.warned") : undefined}>
                <button
                  id={`${bodyId}-title`}
                  type="button"
                  aria-expanded={open}
                  aria-controls={open ? bodyId : undefined}
                  className={cn(
                    // At least 28 px: a long name takes a second line in a narrow column.
                    "flex min-h-7 min-w-0 flex-1 items-center gap-1 px-2 text-left text-base font-semibold",
                    "focus-visible:focus-ring-inset",
                    changed.length > 0 ? "text-ring" : "text-foreground",
                  )}
                  data-changed={changed.length > 0 ? "" : undefined}
                  aria-describedby={describedBy(
                    dotted ? `${bodyId}-changed` : undefined,
                    warns ? `${bodyId}-warned` : undefined,
                  )}
                  onClick={() => onToggle(key)}
                  onContextMenu={menus.of(`group:${key}`).onContextMenu}
                  onKeyDown={(event) => {
                    if (!(event.ctrlKey || event.metaKey)) return;
                    // Ctrl/Cmd + Enter opens or closes every group, Cmd + Esc resets this one
                    // (F-ED-27, UX-13). Not Ctrl + Esc: Windows opens the Start menu with it, and
                    // the group's right-click menu resets it there (#290).
                    if (event.key === "Enter") {
                      event.preventDefault();
                      onToggleAll(all);
                    } else if (
                      event.key === "Escape" &&
                      event.metaKey &&
                      resetGroup !== undefined
                    ) {
                      event.preventDefault();
                      event.stopPropagation();
                      resetGroup();
                    }
                  }}
                >
                  <ChevronRightIcon
                    aria-hidden
                    className={cn("size-3.5 shrink-0 transition-transform", open && "rotate-90")}
                  />
                  {name}
                  {dotted ? (
                    <>
                      <ChangedDot />
                      <span id={`${bodyId}-changed`} hidden>
                        {t("editPanel.group.changed")}
                      </span>
                    </>
                  ) : null}
                  {warns ? (
                    <>
                      <TriangleAlertIcon aria-hidden className="size-3.5 shrink-0 text-warning" />
                      <span id={`${bodyId}-warned`} hidden>
                        {t("editPanel.group.warned")}
                      </span>
                    </>
                  ) : null}
                </button>
              </WithTooltip>
              <PointMenu
                menu={menus.of(`group:${key}`)}
                label={name}
                items={() => (
                  <>
                    {/* Only where the panel can reset: never an item that's on and does nothing. */}
                    {onResetToDefault === undefined ? null : (
                      // With nothing to put back, greyed out, its reason a tooltip (UR-15).
                      <DropdownMenuItem
                        unavailable={resetOff}
                        reasonAs="tooltip"
                        onSelect={resetGroup}
                      >
                        {t("editPanel.resetGroup")}
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onSelect={() => onToggleAll(all)}>
                      {all.every((each) => !closed.includes(each))
                        ? t("editPanel.collapseAll")
                        : t("editPanel.expandAll")}
                    </DropdownMenuItem>
                    {actions.length === 0 ? null : <DropdownMenuSeparator />}
                    {actions.map((action, index) => (
                      <DropdownMenuItem
                        key={action.label}
                        unavailable={action.unavailable}
                        reasonShown={actionReasonsShown[index]}
                        onSelect={() => action.onSelect()}
                      >
                        <LabelWithReason
                          name={action.label}
                          reason={action.unavailable}
                          shown={actionReasonsShown[index] ?? true}
                        />
                      </DropdownMenuItem>
                    ))}
                  </>
                )}
              />
              {/* Both or neither: a copy with nowhere to paste it does nothing. */}
              {onPaste === undefined ? null : (
                <>
                  <GroupButton label={t("editPanel.group.copy", { group: name })} onClick={copy}>
                    <ClipboardCopyIcon />
                  </GroupButton>
                  <GroupButton
                    label={t("editPanel.group.paste", { group: name })}
                    onClick={paste}
                    why={reason(pasteWhy)}
                  >
                    <ClipboardPasteIcon />
                  </GroupButton>
                </>
              )}
              {onResetToDefault === undefined ? null : (
                <GroupButton
                  label={t("editPanel.group.reset", { group: name })}
                  onClick={resetGroup}
                  why={resetOff}
                >
                  <RotateCcwIcon />
                </GroupButton>
              )}
            </div>
            {open ? (
              // One label column for every row of the group (#1719): at least its longest word
              // and that word's dot, so no word breaks in any system's font, and the rows' controls
              // and per-device arrows line up. Each row is a subgrid of it.
              <div
                id={bodyId}
                className="grid grid-cols-[minmax(min-content,2fr)_minmax(0,3fr)] gap-x-2 gap-y-1.5 px-3 pt-1 pb-2.5"
              >
                {inGroup.map((field) => (
                  <FieldRow
                    key={field.name}
                    idPrefix={idPrefix}
                    field={field}
                    onChange={onChange}
                    onChangeOn={onChangeOn}
                    onCommit={onCommit}
                    device={device}
                    onReset={onReset}
                    onResetToDefault={onResetToDefault}
                    resetMenu={menus.of(`field:${field.name}`)}
                    query={query}
                  />
                ))}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
