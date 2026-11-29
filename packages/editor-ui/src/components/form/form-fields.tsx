import { cn } from "../../lib/cn.js";
import type { FieldRendererProps } from "../edit/field-spec.js";
import { describedBy, fieldControlClass } from "../edit/text-field.js";
import { Button } from "../ui/button.js";
import { ImageChoice } from "./form.js";

// The renderers of the kinds only forms have (2.21), and a form's checkbox. Each draws its control
// only: the form draws its label, help and error around it (`Field`).

/** A whole number, as typed: the form's schema reads the number from the text. */
export function NumberField({
  id,
  helpId,
  errorId,
  disabled = false,
  field,
  value,
  onChange,
  onCommit,
}: FieldRendererProps<"number">) {
  return (
    <input
      id={id}
      type="number"
      inputMode="numeric"
      className={cn(fieldControlClass, "w-24")}
      value={typeof value === "string" || typeof value === "number" ? value : ""}
      min={field.min}
      max={field.max}
      disabled={disabled}
      aria-invalid={errorId !== undefined}
      aria-describedby={describedBy(errorId, helpId)}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onCommit}
    />
  );
}

/** A time of day, `HH:MM`, in the person's own 12- or 24-hour format. */
export function TimeField({
  id,
  helpId,
  errorId,
  disabled = false,
  value,
  onChange,
  onCommit,
}: FieldRendererProps<"time">) {
  return (
    <input
      id={id}
      type="time"
      // Wide enough for a 12-hour clock ("07:00 AM") as well as a 24-hour one.
      className={cn(fieldControlClass, "w-32")}
      value={typeof value === "string" ? value : ""}
      disabled={disabled}
      aria-invalid={errorId !== undefined}
      aria-describedby={describedBy(errorId, helpId)}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onCommit}
    />
  );
}

/**
 * Any number of its options, each a button-like checkbox in a row (the days a shop opens); the
 * value keeps the options' order.
 */
export function MultiChoiceField({
  labelId,
  helpId,
  errorId,
  disabled = false,
  field,
  value,
  onChange,
  onCommit,
}: FieldRendererProps<"multiChoice">) {
  const chosen = new Set(Array.isArray(value) ? value : []);
  return (
    <fieldset
      aria-labelledby={labelId}
      aria-describedby={describedBy(errorId, helpId)}
      className="m-0 flex flex-wrap items-center gap-1 border-0 p-0"
    >
      {field.options.map((option) => (
        <label
          key={option.value}
          className={cn(
            "flex h-7 cursor-pointer items-center rounded-sm border border-border px-2 text-xs",
            "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
            chosen.has(option.value) && "border-selected-edge bg-accent text-accent-foreground",
            // Disabled (#1010): muted text, and a chosen one a muted fill and edge.
            "has-[:disabled]:cursor-default has-[:disabled]:text-disabled",
            chosen.has(option.value) && "has-[:disabled]:border-disabled has-[:disabled]:bg-muted",
          )}
        >
          <input
            type="checkbox"
            className="sr-only"
            checked={chosen.has(option.value)}
            disabled={disabled}
            onChange={(event) => {
              const on = event.currentTarget.checked;
              onChange(
                field.options
                  .map((each) => each.value)
                  .filter((each) => (each === option.value ? on : chosen.has(each))),
              );
              onCommit();
            }}
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}

/** One of Media's images, or none, each a radio button showing the image. */
export function ImageChoiceField({
  id,
  labelId,
  helpId,
  errorId,
  disabled = false,
  field,
  value,
  onChange,
  onCommit,
}: FieldRendererProps<"imageChoice">) {
  const choose = (next: string | undefined) => {
    onChange(next);
    onCommit();
  };
  return (
    <div
      role="radiogroup"
      aria-labelledby={labelId}
      aria-describedby={describedBy(errorId, helpId)}
      className="flex flex-wrap gap-2"
    >
      <ImageChoice
        name={id}
        label={field.noneLabel}
        disabled={disabled}
        selected={value === undefined}
        onSelect={() => choose(undefined)}
      />
      {field.options.map((option) => (
        <ImageChoice
          key={option.value}
          name={id}
          label={option.label}
          thumbnail={option.thumbnail}
          disabled={disabled}
          selected={value === option.value}
          onSelect={() => choose(option.value)}
        />
      ))}
    </div>
  );
}

/**
 * A button that does something at once (#752): Settings › App's *AI apps…*, whose dialog acts as
 * soon as it's used, so isn't a part of Settings. It holds no value, and Save keeps none. Named by
 * what it says, and described by the field's help; the field's label is beside it.
 */
export function ActionField({ helpId, disabled = false, field }: FieldRendererProps<"action">) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={disabled}
      aria-describedby={describedBy(helpId)}
      onClick={field.run}
    >
      {field.button}
    </Button>
  );
}

/** A form's on/off field: a checkbox with the field's label to its right (dialogs, 2.21). */
export function CheckField({
  id,
  helpId,
  errorId,
  disabled = false,
  field,
  value,
  onChange,
  onCommit,
}: FieldRendererProps<"toggle">) {
  return (
    <label
      htmlFor={id}
      // The label is the checkbox's 24 px target too (LF-18).
      className="flex min-h-7 items-center gap-2 text-sm has-[:disabled]:text-disabled"
    >
      <input
        id={id}
        type="checkbox"
        className="size-4 accent-primary"
        checked={value === true}
        disabled={disabled}
        aria-invalid={errorId !== undefined}
        aria-describedby={describedBy(errorId, helpId)}
        onChange={(event) => {
          onChange(event.currentTarget.checked);
          onCommit();
        }}
      />
      {field.label}
    </label>
  );
}
