import { type DisabledReasonText, t } from "@webforge/i18n";
import { type ReactNode, useId } from "react";
import { cn } from "../../lib/cn.js";
import { Checkbox } from "../ui/checkbox.js";
import { choiceChipClass } from "../ui/choice-chip.js";
import { HelpLine } from "../ui/disabled-reason.js";
import { describedBy } from "../ui/field-control.js";
import { FileName } from "../ui/file-name.js";
import { Input } from "../ui/input.js";
import { Textarea } from "../ui/textarea.js";
import { WithTooltip } from "../ui/tooltip.js";

/**
 * What a form control gets from its {@link Field}: the id its label points at, and what describes
 * it (the hint, then the error) and marks it invalid while there is an error.
 */
type FieldControlProps = {
  readonly id: string;
  readonly "aria-describedby"?: string;
  readonly "aria-invalid"?: true;
};

/** The DOM ids of a {@link Field}'s label, and of its hint and error while it shows them. */
type FieldIds = {
  readonly labelId: string;
  readonly hintId?: string;
  readonly errorId?: string;
};

/** The label of a field that may be left empty, `label` already translated (UR-4, #1757). */
export const optionalLabel = (label: string) => t("ui.form.optional", { label });

/** Props of {@link Field}. */
export type FieldProps = {
  /** The form field it draws, by its name (`data-field`): what a form's `show` finds it by. */
  readonly name?: string | undefined;
  /** Already translated; none for a control that labels itself (a form's checkbox). */
  readonly label?: string | undefined;
  /** A line under the control that says what to type; already translated. */
  readonly hint?: string | undefined;
  /** Why it can't be changed now, while it can't: shown in the hint's place (UR-11, #2272). */
  readonly disabledReason?: DisabledReasonText | undefined;
  /** What to fix, if anything (already translated): shown under the control, which it describes. */
  readonly error?: string | undefined;
  /**
   * Whether it may be left empty: its label says so, after its name, so a screen reader hears it
   * too (UR-4, #1757). Every other field is needed, and says nothing.
   */
  readonly optional?: boolean | undefined;
  /**
   * Whether its error's line is kept, empty, while it has none, so an error appearing moves nothing
   * under the pointer (#1441).
   */
  readonly reserveError?: boolean;
  /**
   * Whether its error is read out as it appears: its line is a polite live region while true, and
   * `off` while false. For a form that shows a field's error as it's left (#1756), so a screen
   * reader hears it on the way to the next field. Left out, the line is no live region.
   */
  readonly announce?: boolean;
  /**
   * Draws the control, spreading `control` on it so the label, hint and error belong to it. A
   * group of controls (radios, a field renderer of the Edit panel) is named by `labelId` instead,
   * with `aria-labelledby`; a field renderer is described by the hint's and error's ids in `ids`.
   */
  readonly children: (control: FieldControlProps, ids: FieldIds) => ReactNode;
};

/**
 * A labelled form field (dialogs: Page Settings, Site Settings, links): the label above the control
 * the field draws, then its error and its hint, in one column (UR-4, #1757). The form engine of plan
 * item 2.21 draws its fields with it.
 */
export function Field({
  name,
  label,
  hint,
  disabledReason,
  error,
  optional = false,
  reserveError = false,
  announce,
  children,
}: FieldProps) {
  const id = useId();
  const labelId = useId();
  const hintId = useId();
  const errorId = useId();
  const hinted = hint !== undefined || disabledReason !== undefined;
  const description = describedBy(
    hinted ? hintId : undefined,
    error === undefined ? undefined : errorId,
  );
  return (
    <div
      data-field={name}
      // A field showing a problem, which a form brings into view after a Save when it can't be
      // focused, as a list's own can't (#2617).
      {...(error === undefined ? {} : { "data-field-problem": "" })}
      className="grid gap-1"
    >
      {label === undefined ? null : (
        <label id={labelId} htmlFor={id} className="text-xs text-muted-foreground">
          {optional ? optionalLabel(label) : label}
        </label>
      )}
      <div className="min-w-0">
        {children(
          {
            id,
            ...(description === undefined ? {} : { "aria-describedby": description }),
            ...(error === undefined ? {} : { "aria-invalid": true }),
          },
          {
            labelId,
            ...(hinted ? { hintId } : {}),
            ...(error === undefined ? {} : { errorId }),
          },
        )}
      </div>
      {announce === undefined ? (
        <ErrorText id={errorId} message={error} reserve={reserveError} />
      ) : (
        // Always there, so the error's appearing in it is heard; `contents`, so it adds no box,
        // and an empty one no gap.
        <div className="contents" aria-live={announce ? "polite" : "off"}>
          <ErrorText id={errorId} message={error} reserve={reserveError} />
        </div>
      )}
      <HelpLine id={hintId} help={hint} reason={disabledReason} />
    </div>
  );
}

/**
 * A field's error, if it has one; `id` is what its control's `aria-describedby` names. With
 * `reserve`, an empty line of the same height while it has none (#1441). With `role="alert"`, a
 * failure said where it happened, not under a field: read out as it comes (#2696).
 */
export function ErrorText({
  id,
  message,
  className,
  reserve = false,
  role,
}: {
  readonly id?: string;
  readonly message?: string | undefined;
  readonly className?: string | undefined;
  readonly reserve?: boolean;
  readonly role?: "alert";
}) {
  if (message === undefined) {
    return reserve ? (
      <p aria-hidden="true" data-slot="error-room" className={cn("m-0 text-xs", className)}>
        &nbsp;
      </p>
    ) : null;
  }
  return (
    <p id={id} role={role} className={cn("m-0 text-xs text-destructive-text", className)}>
      {message}
    </p>
  );
}

/** Props of {@link TextInput}. */
export type TextInputProps = Omit<FieldProps, "children" | "label"> & {
  /** Already translated. */
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** The longest text the field takes: the model's limit for it. */
  readonly maxLength?: number;
  readonly type?: "text" | "email" | "tel" | "url";
  /** Several lines, for a description or a postal address. */
  readonly multiline?: boolean;
  readonly placeholder?: string;
  /**
   * What's typed in it stays as it is for a moment, while it's being sent: it keeps the focus and
   * its look, and says nothing, unlike one that's off (`disabledReason`).
   */
  readonly readOnly?: boolean;
  /** Save stays off while it is empty (the form checks it). */
  readonly required?: boolean;
};

/**
 * A labelled text field, on one line or several, with its hint and error. It's off through
 * `disabledReason`, never without one (UR-11, #2801).
 */
export function TextInput({
  value,
  onChange,
  maxLength,
  type = "text",
  multiline = false,
  placeholder,
  readOnly,
  required,
  ...field
}: TextInputProps) {
  const shared = {
    value,
    ...(maxLength === undefined ? {} : { maxLength }),
    ...(placeholder === undefined ? {} : { placeholder }),
    ...(readOnly === undefined ? {} : { readOnly }),
    ...(field.disabledReason === undefined ? {} : { disabled: true }),
    ...(required === undefined ? {} : { required }),
  };
  return (
    <Field {...field}>
      {(control) =>
        multiline ? (
          <Textarea
            {...control}
            {...shared}
            onChange={(event) => onChange(event.currentTarget.value)}
          />
        ) : (
          <Input
            {...control}
            {...shared}
            type={type}
            onChange={(event) => onChange(event.currentTarget.value)}
          />
        )
      }
    </Field>
  );
}

/**
 * A checkbox with its label to the right, and a line under it: its `hint`, or, while it's off, why
 * (UR-11). It's off through `disabledReason`, never without one (#2801).
 */
export function Check({
  label,
  hint,
  checked,
  onChange,
  disabledReason,
}: {
  /** Already translated. */
  readonly label: string;
  /** What the label can't say, already translated: shown under it, and describing the checkbox. */
  readonly hint?: string;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
  /** Why it can't be changed, while it can't: shown in the hint's place. */
  readonly disabledReason?: DisabledReasonText | undefined;
}) {
  const hintId = useId();
  const lined = hint !== undefined || disabledReason !== undefined;
  const box = (
    <Checkbox
      label={label}
      checked={checked}
      disabled={disabledReason !== undefined}
      aria-describedby={lined ? hintId : undefined}
      onChange={(event) => onChange(event.currentTarget.checked)}
    />
  );
  return lined ? (
    <div className="grid gap-1">
      {box}
      <div className="pl-6">
        <HelpLine id={hintId} help={hint} reason={disabledReason} />
      </div>
    </div>
  ) : (
    box
  );
}

/**
 * One choice of image: a radio button showing the image, or the default (no `thumbnail`). `name`
 * groups the choices of one picker, so a form can have several. An image's label is its file's
 * name, on one line and cut in the middle when it's long, its whole name in a tooltip (#1452); its
 * box is filled while the picture loads, so the choices look the same from the first frame.
 */
export function ImageChoice({
  label,
  thumbnail,
  selected,
  onSelect,
  name,
  disabled = false,
}: {
  /** Already translated; an image's is its file's name. */
  readonly label: string;
  readonly thumbnail?: string;
  readonly selected: boolean;
  readonly onSelect: () => void;
  readonly name: string;
  readonly disabled?: boolean;
}) {
  return (
    <WithTooltip tooltip={label} whenCut>
      <label
        className={cn(
          choiceChipClass(selected),
          // 96 px: a name such as `breakfast.jpg` shows whole, only a longer one is cut (#1452).
          "flex w-24 flex-col items-center gap-1 p-1 text-center",
        )}
      >
        <input
          type="radio"
          name={name}
          className="sr-only"
          checked={selected}
          disabled={disabled}
          onChange={onSelect}
        />
        {thumbnail === undefined ? (
          <span
            className="flex size-12 items-center justify-center rounded-sm bg-input"
            aria-hidden
          />
        ) : (
          <img
            src={thumbnail}
            alt=""
            decoding="async"
            className="size-12 rounded-sm bg-input object-cover"
          />
        )}
        {thumbnail === undefined ? (
          <span className="line-clamp-2 break-words">{label}</span>
        ) : (
          <FileName name={label} className="w-full justify-center" />
        )}
      </label>
    </WithTooltip>
  );
}
