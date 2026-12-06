import { useRef } from "react";
import { cn } from "../../lib/cn.js";
import {
  FIELD_SELECT_CHROME_PX,
  isSelectTextCut,
  useSelectTextFit,
} from "../../lib/select-text-fit.js";
import { WithTooltip } from "../ui/tooltip.js";
import { describedBy, fieldControlClass } from "./field-control.js";
import type { FieldRendererProps } from "./field-spec.js";

/**
 * A choice from a short list, as a native select (keyboard and screen readers for free). A choice
 * its select is too narrow to show ends in an ellipsis, and shows whole in a tooltip, on pointing
 * and on keyboard focus, as the page picker's does (#1781, #1769).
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
  const { options } = field;
  const chosen = options.find((option) => option.value === value);
  // With no choice of its own, React shows the first option ("Same as theme"): that's what's read.
  const shown = (chosen ?? options[0])?.label ?? "";
  const select = useRef<HTMLSelectElement>(null);
  const fit = useSelectTextFit(select, shown, FIELD_SELECT_CHROME_PX);
  return (
    <WithTooltip tooltip={isSelectTextCut(fit) ? shown : undefined}>
      <select
        ref={select}
        id={id}
        className={cn(fieldControlClass, "text-ellipsis")}
        disabled={disabled}
        aria-invalid={errorId !== undefined}
        aria-describedby={describedBy(errorId, helpId)}
        value={chosen === undefined ? "" : (value as string)}
        onChange={(event) => {
          onChange(event.target.value);
          onCommit();
        }}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </WithTooltip>
  );
}
