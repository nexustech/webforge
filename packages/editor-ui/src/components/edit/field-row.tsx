import { type DisabledReasonText, reason, t } from "@webforge/i18n";
import { ChevronRightIcon, TriangleAlertIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { cn } from "../../lib/cn.js";
import { HelpLine } from "../ui/disabled-reason.js";
import { DropdownMenuItem } from "../ui/dropdown-menu.js";
import { PointMenu, type RowMenu } from "../ui/row-actions.js";
import { WithTooltip } from "../ui/tooltip.js";
import type {
  DeviceValue,
  EditPanelField,
  EditPanelProps,
  FieldSource,
} from "./edit-panel-types.js";
import { drawField, useFieldRenderers } from "./field-context.js";
import { fieldOff } from "./field-spec.js";

/**
 * A dot in a label's line of text (#1719): after its last word, on the line's middle, glued to it
 * so it never sits on a line alone. The label's cell is `whitespace-nowrap` and the label itself
 * wraps as usual: a break between the label's end, the {@link GLUE} and the dot is the cell's to
 * allow, and it allows none (a no-break space alone still let the dot go to the next line).
 */
const DOT_IN_LINE = "inline-flex p-1 align-middle";

/** A no-break space: keeps a label's dot on its last word's line (#1719). */
const GLUE = " ";

/**
 * A field's per-device dot (UX-19): grey while the device shown uses Desktop's value, the accent
 * colour once it has its own. A dot in the accent colour clears it (`onClear`): the device uses
 * Desktop's value again.
 */
function DeviceDot({
  label,
  device,
  overridden,
  onClear,
}: {
  readonly label: string;
  readonly device: string;
  readonly overridden: boolean;
  readonly onClear: (() => void) | undefined;
}) {
  const dot = (
    <span
      aria-hidden
      className={cn("block size-2 rounded-full", overridden ? "bg-ring" : "bg-muted-foreground/40")}
    />
  );
  if (!overridden || onClear === undefined) {
    const title = overridden
      ? t("editPanel.dot.set", { device, field: label })
      : t("editPanel.dot.inherits", { device, field: label });
    return (
      <WithTooltip tooltip={title}>
        <span
          role="img"
          aria-label={title}
          className={DOT_IN_LINE}
          data-device-dot={overridden ? "set" : "inherits"}
        >
          {dot}
        </span>
      </WithTooltip>
    );
  }
  const title = t("editPanel.dot.clear", { device, field: label });
  return (
    <WithTooltip tooltip={title}>
      <button
        type="button"
        aria-label={title}
        className={cn(DOT_IN_LINE, "rounded-full hover:bg-hover focus-visible:focus-ring")}
        data-device-dot="set"
        onClick={onClear}
      >
        {dot}
      </button>
    </WithTooltip>
  );
}

/**
 * `label` with the part the search found in it marked (SP-6), in the case the label has it; the
 * label as it is when the search is empty or isn't in it.
 */
function withMatch(label: string, query: string): ReactNode {
  const at = query === "" ? -1 : label.toLocaleLowerCase().indexOf(query);
  if (at < 0) return label;
  return (
    <>
      {label.slice(0, at)}
      <mark className="rounded-xs bg-ring/25 text-foreground">
        {label.slice(at, at + query.length)}
      </mark>
      {label.slice(at + query.length)}
    </>
  );
}

/**
 * Why a field can't be reset to its default, or nothing where it can (R11, #2251): that it's
 * already the default (the theme's look, where it resets to that), or, changed, its own reason
 * while it's off.
 */
export function resetReason(field: EditPanelField): DisabledReasonText | undefined {
  if (field.changed !== true) {
    return reason(
      field.resetLabel === undefined ? "editPanel.resetField.same" : "editPanel.resetToLook.same",
    );
  }
  return field.disabled === true ? field.disabledReason : undefined;
}

/** A field the person can reset to its default: changed, and not disabled (R11). */
export const resettable = (field: EditPanelField) => resetReason(field) === undefined;

/**
 * A field whose value is set where it's being edited, rather than coming from the theme (#1517):
 * changed, with the words that say where its value comes from (3.12, CT-3). A field without them
 * (what an element says, on Content) isn't marked, however it differs from its default.
 */
export const marked = (field: EditPanelField) =>
  field.changed === true && field.source !== undefined;

/** A field that shows a warning under its control: its own, or a theme colour's hard to read. */
export const warned = (field: EditPanelField) =>
  field.warning !== undefined || (field.kind === "themeColor" && field.warnings.length > 0);

/**
 * The mark beside a changed field's label, and a changed group's heading (#1517): a dot in the
 * accent, not a warning's colour. Hidden from screen readers, which read the field's source words,
 * or the group heading's own.
 */
export function ChangedDot() {
  return <span aria-hidden data-changed-dot className="size-1.5 shrink-0 rounded-full bg-ring" />;
}

/**
 * Kinds whose control needs the panel's width (LF-7): their label sits above them, not beside.
 * Lists, spacing boxes, images and a paragraph of text.
 */
const isWide = (field: EditPanelField) =>
  // A colour's names, a link's buttons and a long text need the panel's width (#1007).
  field.kind === "color" ||
  field.kind === "link" ||
  (field.kind === "text" && field.wide === true) ||
  field.kind === "list" ||
  field.kind === "box" ||
  field.kind === "image" ||
  field.kind === "imageChoice" ||
  field.kind === "multiChoice" ||
  (field.kind === "text" && field.multiline === true);

/** Help that is one of `among`, in the room the tallest of them takes ({@link FieldSpec}). */
function HelpAmong({ help, among }: { readonly help: string; readonly among: readonly string[] }) {
  return (
    <div className="grid text-2xs text-muted-foreground *:col-start-1 *:row-start-1">
      <p>{help}</p>
      {/* Each drawn unseen in the same place, so the room is right at any width and text size, and
          by CSS, so it's no text of the page's. */}
      {among.map((line) => (
        <span
          key={line}
          aria-hidden
          data-line={line}
          className="invisible before:content-[attr(data-line)]"
        />
      ))}
    </div>
  );
}

/**
 * One field (LF-7): its muted label on the left, about two fifths of the row, with its per-device
 * dot, and its control filling the right, in 24 px rows; a wide control under its label instead.
 * The label's menu resets it.
 */
export function FieldRow({
  idPrefix,
  field,
  onChange,
  onChangeOn,
  onCommit,
  device,
  onReset,
  onResetToDefault,
  resetMenu,
  query,
}: {
  readonly idPrefix: string;
  readonly field: EditPanelField;
  readonly onChangeOn: EditPanelProps["onChangeOn"] | undefined;
  /** The search's text, lower case: the part of the label it found is marked (SP-6). */
  readonly query: string;
  readonly onChange: EditPanelProps["onChange"];
  readonly onCommit: EditPanelProps["onCommit"];
  readonly device: string | undefined;
  readonly onReset: EditPanelProps["onReset"] | undefined;
  readonly onResetToDefault: EditPanelProps["onResetToDefault"] | undefined;
  /** Its label's right-click menu, from the list's `useRowMenus`: one open at a time. */
  readonly resetMenu: RowMenu;
}) {
  const renderers = useFieldRenderers();
  const id = `${idPrefix}-${field.name}`;
  const labelId = `${id}-label`;
  // The help (or why it's off, in its place) and the warning, read together as the control's
  // description.
  const helpId = [field.help, field.disabledReason, field.warning, field.source].every(
    (each) => each === undefined,
  )
    ? undefined
    : `${id}-help`;
  // An off field's reason takes its help's place, so it keeps no room for the other lines.
  const among = field.disabledReason === undefined ? field.helpAmong : undefined;
  const errorId = field.error === undefined ? undefined : `${id}-error`;
  // Why Reset is off, while it is (#2251).
  const resetOff = resetReason(field);
  const resetField =
    resetOff === undefined && onResetToDefault !== undefined
      ? () => onResetToDefault([field.name])
      : undefined;
  // The label's right-click menu, with Reset, only where the panel can reset: never an item that's
  // on and does nothing, nor a menu with nothing in it.
  const resetMenuOpener = onResetToDefault === undefined ? undefined : resetMenu.onContextMenu;
  const wide = isWide(field);
  // Its rows per device, open or not (SP-5).
  const [perDevice, setPerDevice] = useState(false);
  const devices =
    field.devices !== undefined && field.devices.length > 1 && onChangeOn !== undefined
      ? field.devices
      : undefined;
  const devicesId = `${id}-devices`;
  const control = drawField(renderers, field.kind, {
    id,
    labelId,
    ...(helpId === undefined ? {} : { helpId }),
    ...(errorId === undefined ? {} : { errorId }),
    ...fieldOff(field.disabledReason),
    name: field.name,
    field,
    value: field.value,
    onChange: (value) => onChange(field.name, value),
    onCommit: () => onCommit(field.name),
  });
  // A part of its own: the row's width, with no label, reset or lines under it.
  if (field.kind === "block") {
    return (
      <div className="col-span-2 min-w-0 [contain:inline-size]" data-field={field.name}>
        {control}
      </div>
    );
  }
  return (
    <div
      className={cn(
        // The group's columns (`FieldList`): a row is a subgrid of them. A wide one spans both,
        // and is kept from widening the label column with its own content (`contain`).
        wide
          ? "col-span-2 flex min-w-0 flex-col gap-1 [contain:inline-size]"
          : "col-span-2 grid min-h-7 grid-cols-subgrid items-center gap-y-1",
      )}
      data-field={field.name}
    >
      {/* The menu is the label's: a right-click in a text field keeps its own (spelling, F-ED-19).
          The label wraps between its words, never cut (#1719): "Text alignment" beside its device
          dot at 960 × 600. Its dots follow its last word, glued to it. The per-device arrows keep
          their column at the label column's right edge (the product owner, 30 Nov): the label
          wraps in the room to their left, and where even its longest word doesn't fit beside the
          arrow (the 200 px column), the arrow goes under it at the same edge, rather than a word
          breaking. A word breaks only if it's wider than the whole column. */}
      {/* Its label: a right-click on it opens its menu; one in the field is the field's own. */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a pointer's way to Reset, which the keyboard reaches with Cmd+Esc in the field (#290); it takes no input itself. */}
      <div className="flex min-w-0 flex-wrap items-center gap-x-1" onContextMenu={resetMenuOpener}>
        {/* Its longest word decides whether the arrow fits beside it (`min-content`). */}
        <span
          data-field-label
          className="min-w-0 grow basis-[min-content] break-words whitespace-nowrap text-xs"
        >
          <label id={labelId} htmlFor={id} className="whitespace-normal text-muted-foreground">
            {withMatch(field.label, query)}
          </label>
          {marked(field) ? (
            <>
              {GLUE}
              <span className="inline-flex align-middle">
                <ChangedDot />
              </span>
            </>
          ) : null}
          {field.responsive === true || field.overridden === true ? (
            <>
              {GLUE}
              <DeviceDot
                label={field.label}
                device={device ?? ""}
                overridden={field.overridden === true}
                onClear={
                  onReset === undefined || field.disabled === true
                    ? undefined
                    : () => onReset(field.name)
                }
              />
            </>
          ) : null}
        </span>
        {devices === undefined ? null : (
          <WithTooltip tooltip={t("editPanel.devices.show", { field: field.label })}>
            <button
              type="button"
              aria-expanded={perDevice}
              aria-controls={perDevice ? devicesId : undefined}
              aria-label={t("editPanel.devices.show", { field: field.label })}
              // A 24 px target round its small chevron (LF-18): over the row's padding and into
              // the gap before the field, so the label keeps its room.
              className="-my-1.5 -mr-1.5 ml-auto flex size-7 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-hover focus-visible:focus-ring"
              onClick={() => setPerDevice(!perDevice)}
            >
              <ChevronRightIcon
                aria-hidden
                className={cn("size-3 transition-transform", perDevice && "rotate-90")}
              />
            </button>
          </WithTooltip>
        )}
      </div>
      {onResetToDefault === undefined ? null : (
        <PointMenu
          menu={resetMenu}
          label={field.label}
          items={() => (
            // With nothing to put back, greyed out, its reason a tooltip (UR-15).
            <DropdownMenuItem unavailable={resetOff} reasonAs="tooltip" onSelect={resetField}>
              {field.resetLabel ?? t("editPanel.resetField")}
            </DropdownMenuItem>
          )}
        />
      )}
      <div className="min-w-0">{control}</div>
      {/* Under the control, in its column; words on the value chosen, across the row. */}
      {errorId === undefined ? null : (
        <p id={errorId} className={cn("text-2xs text-destructive-text", !wide && "col-start-2")}>
          {field.error}
        </p>
      )}
      {helpId === undefined ? null : (
        <div
          id={helpId}
          className={cn(
            "flex flex-col gap-1",
            !wide && (among === undefined ? "col-start-2" : "col-span-2"),
          )}
        >
          {field.warning === undefined ? null : (
            <p className="flex items-start gap-1 text-xs text-foreground">
              <TriangleAlertIcon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warning" />
              {field.warning}
            </p>
          )}
          {field.help === undefined || among === undefined ? (
            <HelpLine help={field.help} reason={field.disabledReason} />
          ) : (
            <HelpAmong help={field.help} among={among} />
          )}
          {field.source === undefined ? null : <SourceLine source={field.source} />}
        </div>
      )}
      {devices === undefined || !perDevice ? null : (
        <fieldset
          id={devicesId}
          aria-label={t("editPanel.devices.show", { field: field.label })}
          className={cn(
            // Its rows share a label column as wide as their longest name (#1719).
            "m-0 grid min-w-0 grid-cols-[minmax(min-content,2fr)_minmax(0,3fr)] gap-x-2 gap-y-1 border-0 border-l-2 border-border p-0 pl-2",
            !wide && "col-span-2",
          )}
        >
          {devices.map((each) => (
            <DeviceRow
              key={each.id}
              id={`${id}-${each.id}`}
              field={field}
              device={each}
              onChange={(value) => onChangeOn?.(field.name, each.id, value)}
              onCommit={() => onCommit(field.name)}
            />
          ))}
        </fieldset>
      )}
    </div>
  );
}

/** Where a field's value comes from (CT-3): plain words, or a link that shows it. */
function SourceLine({ source }: { readonly source: FieldSource }) {
  const { text, onReveal } = source;
  return (
    <p data-source className="text-2xs text-muted-foreground">
      {onReveal === undefined ? (
        text
      ) : (
        <WithTooltip tooltip={t("editPanel.source.reveal")}>
          <button
            type="button"
            // A 24 px target (LF-18) in the line's own room.
            className="-my-1 inline-flex min-h-7 cursor-pointer items-center text-left text-ring underline-offset-2 hover:underline focus-visible:underline"
            onClick={onReveal}
          >
            {text}
          </button>
        </WithTooltip>
      )}
    </p>
  );
}

/**
 * One device's row of a field (SP-5): the device's name, in the accent where it has a value of its
 * own, the dot on the device whose value the device shown takes, and the control for its value.
 */
function DeviceRow({
  id,
  field,
  device,
  onChange,
  onCommit,
}: {
  readonly id: string;
  readonly field: EditPanelField;
  readonly device: DeviceValue;
  readonly onChange: (value: unknown) => void;
  readonly onCommit: () => void;
}) {
  const renderers = useFieldRenderers();
  const labelId = `${id}-label`;
  return (
    <div className="col-span-2 grid min-h-7 grid-cols-subgrid items-center" data-device={device.id}>
      {/* As a field's label: wrapped between its words, its dot after its last (#1719). */}
      <span data-field-label className="min-w-0 break-words whitespace-nowrap text-xs">
        <label
          id={labelId}
          htmlFor={id}
          className={cn(
            "whitespace-normal",
            device.own ? "font-semibold text-ring" : "text-muted-foreground",
          )}
        >
          {device.label}
          {/* pieces: a screen reader's pause between the device's name and its state */}
          {device.own ? <span className="sr-only">{`, ${t("editPanel.devices.own")}`}</span> : null}
        </label>
        {device.inEffect ? (
          <>
            {GLUE}
            <WithTooltip tooltip={t("editPanel.devices.inEffect")}>
              <span role="img" aria-label={t("editPanel.devices.inEffect")} className={DOT_IN_LINE}>
                <span aria-hidden className="block size-2 rounded-full bg-ring" />
              </span>
            </WithTooltip>
          </>
        ) : null}
      </span>
      <div className="min-w-0">
        {drawField(renderers, field.kind, {
          id,
          labelId,
          ...fieldOff(field.disabledReason),
          name: field.name,
          field,
          value: device.value,
          onChange,
          onCommit,
        })}
      </div>
    </div>
  );
}
