import { type DisabledReasonText, formatFacts, formatList, reason, t } from "@webforge/i18n";
import { firstTextOf, shortened } from "@webforge/model";
import { ArrowDownIcon, ArrowUpIcon, ChevronRightIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { cn } from "../../lib/cn.js";
import { Button } from "../ui/button.js";
import { CutText } from "../ui/cut-text.js";
import { EmptyState } from "../ui/empty-state.js";
import { describedBy } from "../ui/field-control.js";
import { drawField, useFieldRenderers } from "./field-context.js";
import {
  type FieldRendererProps,
  type FieldRenderers,
  fieldOff,
  type ListChange,
  type ListItem,
  type ListItemFieldSpec,
} from "./field-spec.js";
import { PLAIN_RENDERERS } from "./plain-renderers.js";

/**
 * Why Move Up and Move Down are off at an end of a list, and nothing where they can move (#2187,
 * #2251): a list's items here, and the Pages and Menu panels' rows.
 */
export function moveReasons(
  first: boolean,
  last: boolean,
): { readonly up: DisabledReasonText | undefined; readonly down: DisabledReasonText | undefined } {
  return {
    up: first ? reason("editPanel.list.first") : undefined,
    down: last ? reason("editPanel.list.last") : undefined,
  };
}

/** The items of a list's value; anything else is an empty list. */
function itemsOf(value: unknown): readonly ListItem[] {
  return Array.isArray(value)
    ? value.filter(
        (item): item is ListItem =>
          typeof item === "object" && item !== null && typeof item.id === "string",
      )
    : [];
}

/** A choice's or a time's value as its row shows it: the options' labels, or the time. */
function shownValue(field: ListItemFieldSpec, value: unknown): string {
  const labelOf = (choice: unknown) =>
    "options" in field ? field.options.find((option) => option.value === choice)?.label : undefined;
  switch (field.kind) {
    case "select":
      return labelOf(value) ?? "";
    case "multiChoice":
      return Array.isArray(value)
        ? formatList(value.flatMap((choice) => labelOf(choice) ?? []))
        : "";
    case "time":
      return typeof value === "string" ? value : "";
    default:
      return "";
  }
}

/**
 * What an item's row shows: its first text, as the user wrote it; without one, its choices and
 * times ("Tue and Wed · 07:00 · 15:00", PH2-13).
 */
function summaryOf(item: ListItem, fields: readonly ListItemFieldSpec[]): string {
  return (
    firstTextOf(item, fields) ??
    formatFacts(
      fields.map((field) => shownValue(field, item[field.name])).filter((shown) => shown !== ""),
    )
  );
}

/** The most characters of a row's name in its buttons' labels, before "…" (#1934). */
const BUTTON_NAME_MOST = 60;

/**
 * A row's name as its Move, Delete and Remove buttons say it (#1934, UI rules §8.3): its summary, so
 * each row's buttons are told apart, cut to {@link BUTTON_NAME_MOST} characters and "…". A summary
 * can be a whole testimonial, which a screen reader would otherwise read before every button; the
 * row shows it whole.
 */
function buttonNameOf(summary: string): string {
  return shortened(summary, BUTTON_NAME_MOST + 1);
}

function RowAction({
  label,
  unavailable,
  onClick,
  children,
}: {
  readonly label: string;
  /** Why it's off, while it is: the field's reason, or the item's place (first, last). */
  readonly unavailable: false | DisabledReasonText;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      tooltip={label}
      unavailable={unavailable}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

/** Which item shows its fields: one by id, or the one Add is about to create (at its index). */
type Open = { readonly id: string } | { readonly added: number } | null;

/** An item's problems, by its fields' names, if it has any. */
type ItemProblems = Readonly<Record<string, string>>;

const hasProblems = (problems: ItemProblems | undefined): problems is ItemProblems =>
  problems !== undefined && Object.keys(problems).length > 0;

/**
 * A repeating list (F-ED-6): a row per item with move up, move down and delete, the open item's
 * fields below its row, and Add at the end. Each action is one {@link ListChange}; so is a change
 * to an item's field, whose run of changes (typing) ends with `onCommit` as the field ends it.
 * In a form (2.21, PH2-13), an item's problems show by its fields: the first item with any opens as
 * the form shows every problem, and a closed one shows its first problem under its row. A problem
 * with the whole item shows under its row, open or closed (#2629). An item with any is marked: its
 * edge, with the words, so a Save's "Fix the ones marked" points at it.
 *
 * `shown` opens an item's row and brings it into view, each time it's a new object: Site Check's
 * finding clicked (#2942). One for an item that has gone opens nothing.
 */
export function ListField({
  id,
  labelId,
  helpId,
  errorId,
  disabledReason,
  field,
  value,
  onChange,
  onCommit,
  itemErrors,
  itemOwnErrors,
  problemsRevealed,
  shown,
}: FieldRendererProps<"list"> & { readonly shown?: { readonly id: string } | undefined }) {
  // Why its controls are off, while they are: the field's own reason (#2187).
  const off = disabledReason ?? false;
  const items = itemsOf(value);
  const { itemLabel: item, itemFields: fields } = field;
  const remove = (name: string) =>
    field.removeLabel?.(name) ?? t("editPanel.list.delete", { name });
  // The panel's renderers, over the plain ones a list drawn on its own has (R11).
  const renderers: FieldRenderers = { ...PLAIN_RENDERERS, ...useFieldRenderers() };
  const [open, setOpen] = useState<Open>(null);
  // Where focus goes once a deleted item's row (and its focused Delete button) has gone: the row
  // that took its place, else the one before, else Add.
  const [focusAfterDelete, setFocusAfterDelete] = useState<string | null>(null);
  const root = useRef<HTMLFieldSetElement>(null);
  // The first item with a problem opens as the form shows every problem, so its message shows by
  // its field. Not as one shows on leaving a field: the click that left it opened something else.
  const atFault = (entry: ListItem) =>
    itemOwnErrors?.[entry.id] !== undefined || hasProblems(itemErrors?.[entry.id]);
  const firstProblem = items.find(atFault)?.id;
  const [revealed, setRevealed] = useState(0);
  if (problemsRevealed !== undefined && problemsRevealed !== revealed) {
    setRevealed(problemsRevealed);
    if (firstProblem !== undefined) setOpen({ id: firstProblem });
  }
  const [lastShown, setLastShown] = useState<typeof shown>(undefined);
  if (shown !== lastShown) {
    setLastShown(shown);
    if (shown !== undefined) setOpen({ id: shown.id });
  }
  useEffect(() => {
    if (shown === undefined) return;
    root.current
      ?.querySelector(`[data-list-row="${CSS.escape(shown.id)}"]`)
      ?.closest("li")
      ?.scrollIntoView({ block: "nearest" });
  }, [shown]);
  useEffect(() => {
    if (focusAfterDelete === null) {
      return;
    }
    setFocusAfterDelete(null);
    const target =
      root.current?.querySelector<HTMLElement>(
        `[data-list-row="${CSS.escape(focusAfterDelete)}"]`,
      ) ?? root.current?.querySelector<HTMLElement>("[data-list-add]");
    target?.focus();
  }, [focusAfterDelete]);
  const change = (listChange: ListChange) => onChange(listChange);
  return (
    <fieldset
      ref={root}
      id={id}
      aria-labelledby={labelId}
      // A group can't be marked invalid; its message describes it.
      aria-describedby={describedBy(errorId, helpId)}
      className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0"
    >
      {items.length === 0 ? (
        <EmptyState className="py-2">{t("editPanel.list.empty")}</EmptyState>
      ) : (
        <ul className="flex flex-col gap-1">
          {items.map((entry, index) => {
            const moves = moveReasons(index === 0, index === items.length - 1);
            // The added item opens only as it arrives, the last of one more item than before.
            const expanded =
              open !== null &&
              ("id" in open
                ? open.id === entry.id
                : open.added === index && items.length === index + 1);
            const summary =
              summaryOf(entry, fields) || t("editPanel.list.untitled", { item, number: index + 1 });
            const name = buttonNameOf(summary);
            const contentId = `${id}-${entry.id}`;
            const problems = itemErrors?.[entry.id];
            const faulty = atFault(entry);
            // Under its row: the item's own problem, then a closed item's first field's.
            const underRow = [
              itemOwnErrors?.[entry.id],
              !expanded && hasProblems(problems) ? Object.values(problems)[0] : undefined,
            ].flatMap((problem, at) =>
              problem === undefined ? [] : [{ id: `${contentId}-problem-${at}`, problem }],
            );
            const rowProblemIds = underRow.map((each) => each.id).join(" ");
            return (
              <li
                key={entry.id}
                className={cn("rounded-sm border", faulty ? "border-destructive" : "border-border")}
              >
                <div className="flex items-center gap-0.5 pr-0.5">
                  <button
                    type="button"
                    data-list-row={entry.id}
                    aria-expanded={expanded}
                    aria-controls={expanded ? contentId : undefined}
                    aria-describedby={rowProblemIds === "" ? undefined : rowProblemIds}
                    // Where a Save puts the focus when no field of the form is marked before it.
                    data-item-problem={rowProblemIds === "" ? undefined : ""}
                    className={cn(
                      "flex min-w-0 flex-1 items-center gap-1 rounded-sm px-1.5 py-1 text-left text-xs",
                      "outline-none hover:bg-hover focus-visible:focus-ring",
                    )}
                    onClick={() => setOpen(expanded ? null : { id: entry.id })}
                  >
                    <ChevronRightIcon
                      aria-hidden
                      className={cn(
                        "size-3 shrink-0 transition-transform",
                        expanded && "rotate-90",
                      )}
                    />
                    {/* Cut short in a narrow panel: whole in a tooltip, on pointing at it and on
                        the keyboard's focus of its row (#1866). */}
                    <CutText text={summary} />
                  </button>
                  {field.orderless === true ? null : (
                    <>
                      <RowAction
                        label={t("editPanel.list.moveUp", { name })}
                        unavailable={off || (moves.up ?? false)}
                        onClick={() => change({ type: "move", id: entry.id, to: index - 1 })}
                      >
                        <ArrowUpIcon className="size-3.5" />
                      </RowAction>
                      <RowAction
                        label={t("editPanel.list.moveDown", { name })}
                        unavailable={off || (moves.down ?? false)}
                        onClick={() => change({ type: "move", id: entry.id, to: index + 1 })}
                      >
                        <ArrowDownIcon className="size-3.5" />
                      </RowAction>
                    </>
                  )}
                  <RowAction
                    label={remove(name)}
                    unavailable={off}
                    onClick={() => {
                      const next = items[index + 1] ?? items[index - 1];
                      setFocusAfterDelete(next?.id ?? "");
                      change({ type: "remove", id: entry.id });
                    }}
                  >
                    <Trash2Icon className="size-3.5" />
                  </RowAction>
                </div>
                {underRow.map((each) => (
                  <p
                    key={each.id}
                    id={each.id}
                    className="px-2 pb-1 text-2xs text-destructive-text"
                  >
                    {each.problem}
                  </p>
                ))}
                {expanded ? (
                  <div id={contentId} className="flex flex-col gap-2 px-2 pt-1 pb-2">
                    {fields.map((sub) => {
                      if (renderers[sub.kind] === undefined) return null;
                      const subId = `${contentId}-${sub.name}`;
                      const problem = problems?.[sub.name];
                      return (
                        // Which item's field this is, for a form that hears the focus leave it
                        // (#2617).
                        <div
                          key={sub.name}
                          data-list-item={entry.id}
                          data-item-field={sub.name}
                          className="flex flex-col gap-1"
                        >
                          <label
                            id={`${subId}-label`}
                            htmlFor={subId}
                            className="text-xs text-muted-foreground"
                          >
                            {sub.label}
                          </label>
                          {drawField(renderers, sub.kind, {
                            id: subId,
                            labelId: `${subId}-label`,
                            ...(problem === undefined ? {} : { errorId: `${subId}-error` }),
                            field: sub,
                            inItem: true,
                            ...fieldOff(disabledReason),
                            value: entry[sub.name],
                            onChange: (next) =>
                              change({ type: "edit", id: entry.id, name: sub.name, value: next }),
                            onCommit,
                          })}
                          {problem === undefined ? null : (
                            <p id={`${subId}-error`} className="text-2xs text-destructive-text">
                              {problem}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      <Button
        variant="ghost"
        size="sm"
        className="self-start"
        data-list-add
        unavailable={off || (field.addOff ?? false)}
        onClick={() => {
          setOpen({ added: items.length });
          change({ type: "add" });
        }}
      >
        <PlusIcon className="size-3.5" />
        {field.addLabel ?? t("editPanel.list.add", { item })}
      </Button>
    </fieldset>
  );
}
