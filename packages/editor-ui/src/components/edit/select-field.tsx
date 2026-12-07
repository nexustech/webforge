import { describedBy } from "../ui/field-control.js";
import { Select } from "../ui/select.js";
import type { FieldRendererProps } from "./field-spec.js";

/**
 * A choice from a short list: the shared {@link Select}, whose cut choice shows whole in a tooltip
 * (#1781). Choosing is a change and its end at once.
 */
export function SelectField({
  id,
  helpId,
  errorId,
  disabled = false,
  field,
  value,
  onChange,
  onCommit,
}: FieldRendererProps<"select">) {
  return (
    <Select
      id={id}
      options={field.options}
      value={typeof value === "string" ? value : ""}
      disabled={disabled}
      aria-invalid={errorId !== undefined}
      aria-describedby={describedBy(errorId, helpId)}
      onChange={(event) => {
        onChange(event.target.value);
        onCommit();
      }}
    />
  );
}
