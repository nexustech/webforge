import { type ComponentProps, type ReactNode, useRef } from "react";
import { cn } from "../../lib/cn.js";
import { FIELD_SELECT_CHROME_PX } from "../../lib/select-chrome.js";
import { useSelectTextCut } from "../../lib/select-text-fit.js";
import { fieldControlClass } from "./field-control.js";
import { WithTooltip } from "./tooltip.js";

/** One choice of a {@link Select}: its value, and what it says (already translated). */
export type SelectOption = {
  readonly value: string;
  readonly label: string;
};

/** A named group of a {@link Select}'s choices (an `<optgroup>`): Theme Studio's kinds by category. */
export type SelectGroup = {
  /** Already translated. */
  readonly group: string;
  readonly options: readonly SelectOption[];
};

/**
 * Props of {@link Select}: a `<select>`'s, with its choices given as data rather than children. No
 * `ref`: the select's own measures it, and would replace a caller's.
 */
export type SelectProps = Omit<
  ComponentProps<"select">,
  "children" | "value" | "multiple" | "ref"
> & {
  /** Its choices, in order: each an option, or a group of them. */
  readonly options: readonly (SelectOption | SelectGroup)[];
  /** The chosen option's value; the first option shows when it matches none, as React shows it. */
  readonly value: string;
  /** What it's for, already translated, where nothing beside it says so in words: its tooltip. */
  readonly tooltip?: string;
};

/** Every option of `options`, groups opened, in order. */
function selectOptions(options: readonly (SelectOption | SelectGroup)[]): readonly SelectOption[] {
  return options.flatMap((each) => ("group" in each ? each.options : [each]));
}

/**
 * A choice from a short list, as a native select (keyboard and screen readers for free), with
 * {@link Input}'s look (#2000). A choice too wide for the select ends in "…" and shows whole in a
 * tooltip, on pointing and on keyboard focus (#1781, #1769). A `className` is added last.
 */
export function Select({ options, value, className, tooltip, ...props }: SelectProps) {
  const flat = selectOptions(options);
  // With no match, the first option shows ("Same as theme"): chosen outright, so what's drawn and
  // what's measured are the same option, whatever its value.
  const shownOption = flat.find((option) => option.value === value) ?? flat[0];
  const shown = shownOption?.label ?? "";
  const select = useRef<HTMLSelectElement>(null);
  const cut = useSelectTextCut(select, shown, FIELD_SELECT_CHROME_PX);
  return (
    <WithTooltip tooltip={selectTip(tooltip, cut ? shown : undefined)}>
      <select
        {...props}
        // The cut choice, though its tooltip has more: what the checks for cut text read.
        {...(cut ? { "data-tooltip-text": shown } : {})}
        ref={select}
        value={shownOption?.value ?? ""}
        className={cn(fieldControlClass, "text-ellipsis", className)}
      >
        {options.map((each) =>
          "group" in each ? (
            <optgroup key={`group:${each.group}`} label={each.group}>
              {each.options.map(optionOf)}
            </optgroup>
          ) : (
            optionOf(each)
          ),
        )}
      </select>
    </WithTooltip>
  );
}

/** What the select is for, and under it the whole of a choice that's cut. */
function selectTip(tooltip: string | undefined, cut: string | undefined): ReactNode {
  if (tooltip === undefined || cut === undefined) return tooltip ?? cut;
  return (
    <span className="flex flex-col gap-0.5">
      <span>{tooltip}</span> <span>{cut}</span>
    </span>
  );
}

function optionOf(option: SelectOption) {
  return (
    <option key={option.value} value={option.value}>
      {option.label}
    </option>
  );
}
